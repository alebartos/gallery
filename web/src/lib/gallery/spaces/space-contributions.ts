import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { openFileUploadDialog } from '#lib/utils/file-uploader.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { SharedSpaceRole, trashOwnUploads, type SharedSpaceResponseDto } from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import { t } from 'svelte-i18n';
import { get } from 'svelte/store';

// Space contributors (specs/2026-12-01-space-contributors-design.md). A field the server lacks reads as off.

const isEditorOrOwner = (role: string | undefined) => role === SharedSpaceRole.Owner || role === SharedSpaceRole.Editor;

export const canUploadToSpace = (space: SharedSpaceResponseDto, role: string | undefined) =>
  !!space.contributionsOwnedBySpace && isEditorOrOwner(role);

export const canTrashOwnUploads = (space: SharedSpaceResponseDto, role: string | undefined) =>
  canUploadToSpace(space, role) && !!space.contributorsCanTrashOwnUploads;

/** Picks files and uploads them into the space; the space page refreshes through its SpaceAddAssets listener. */
export const uploadToSpace = async (spaceId: string) => {
  const assetIds = await openFileUploadDialog({ spaceId });
  if (assetIds.length > 0) {
    eventManager.emit('SpaceAddAssets', { assetIds, spaceId, hiddenFromMyTimeline: false });
  }
};

/** Asks, then moves the caller's own uploads to the space custodian's trash. Returns the trashed ids. */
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
