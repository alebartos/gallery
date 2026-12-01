import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import {
  SharedSpaceRole,
  SpaceCreatorPhotoAction,
  removeFromSpaceAlbums,
  trashOwnUploads,
  type SharedSpaceResponseDto,
} from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';

// Space contributors (specs/2026-12-01-space-contributors-design.md). A field the server lacks reads as off.

const isEditorOrOwner = (role: string | undefined) => role === SharedSpaceRole.Owner || role === SharedSpaceRole.Editor;

export const canUploadToSpace = (space: SharedSpaceResponseDto, role: string | undefined) =>
  !!space.contributionsOwnedBySpace && isEditorOrOwner(role);

export const canTrashOwnUploads = (space: SharedSpaceResponseDto, role: string | undefined) =>
  canUploadToSpace(space, role) &&
  (!!space.contributorsCanTrashOwnUploads || space.creatorPhotoAction === SpaceCreatorPhotoAction.Trash);

export const canRemoveFromSpaceAlbums = (space: SharedSpaceResponseDto, role: string | undefined) =>
  canUploadToSpace(space, role) && space.creatorPhotoAction === SpaceCreatorPhotoAction.RemoveFromAlbum;

const hintKey = (spaceId: string) => `gallery-space-upload-hint-${spaceId}`;

/**
Picks files and uploads them into the space; the space page refreshes through its SpaceAddAssets listener. The first
time in a space it says whose library the photos land in, because they are no longer the uploader's.
*/
export const uploadToSpace = async (space: SharedSpaceResponseDto) => {
  if (!localStorage.getItem(hintKey(space.id))) {
    const $t = get(t);
    const owner = space.members?.find((member) => member.userId === space.createdById)?.name ?? '';
    const confirmed = await modalManager.showDialog({
      title: $t('spaces_upload_to_space'),
      prompt: $t('spaces_upload_owner_hint', { values: { name: owner } }),
    });
    if (!confirmed) {
      return;
    }
    localStorage.setItem(hintKey(space.id), '1');
  }
  const assetIds = await openFileUploadDialog({ spaceId: space.id });
  if (assetIds.length > 0) {
    eventManager.emit('SpaceAddAssets', { assetIds, spaceId: space.id, hiddenFromMyTimeline: false });
  }
};

/** Asks, then moves the photos to the space custodian's trash, as the server allows. Returns the trashed ids. */
export const trashOwnSpaceUploads = async (spaceId: string, ids: string[]): Promise<string[]> => {
  const $t = get(t);
  const confirmed = await modalManager.showDialog({
    title: $t('spaces_trash_own_uploads'),
    prompt: $t('spaces_trash_own_uploads_confirmation', { values: { count: ids.length } }),
  });
  if (!confirmed) {
    return [];
  }
  try {
    await trashOwnUploads({ id: spaceId, bulkIdsDto: { ids } });
    toastManager.success($t('assets_moved_to_trash_count', { values: { count: ids.length } }));
    return ids;
  } catch (error) {
    // The server explains a refusal (not your upload, or also in an album or another space).
    handleError(error, $t('errors.unable_to_trash_asset'));
    return [];
  }
};

/** Asks, then takes the creator's photos out of the space's albums; they stay in the creator's library. */
export const removeSpaceAlbumPhotos = async (spaceId: string, ids: string[]): Promise<string[]> => {
  const $t = get(t);
  const confirmed = await modalManager.showDialog({
    title: $t('spaces_remove_from_space_albums'),
    prompt: $t('spaces_remove_from_space_albums_confirmation', { values: { count: ids.length } }),
  });
  if (!confirmed) {
    return [];
  }
  try {
    await removeFromSpaceAlbums({ id: spaceId, bulkIdsDto: { ids } });
    toastManager.success($t('spaces_removed_from_space_albums_count', { values: { count: ids.length } }));
    return ids;
  } catch (error) {
    handleError(error, $t('errors.error_removing_assets_from_album'));
    return [];
  }
};
