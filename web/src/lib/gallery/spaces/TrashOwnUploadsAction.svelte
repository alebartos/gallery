<script lang="ts">
  import { removeSpaceAlbumPhotos, trashOwnSpaceUploads } from '#lib/gallery/spaces/space-contributions.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { getRemovableFromSpaceAlbums, getTrashableUploads } from '@immich/sdk';
  import { IconButton } from '@immich/ui';
  import { mdiDeleteOutline, mdiImageRemoveOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    spaceId: string;
    canTrash?: boolean;
    canRemove?: boolean;
    onTrash?: (assetIds: string[]) => void;
    onRemove?: (assetIds: string[]) => void;
  }

  let { spaceId, canTrash = false, canRemove = false, onTrash, onRemove }: Props = $props();

  // Each button shows only when the server says every selected photo qualifies for it: trash (own uploads, or the
  // creator's photos when the owner chose trash) or removal from the space's albums (when the owner chose that).
  let allTrashable = $state(false);
  let allRemovable = $state(false);

  $effect(() => {
    const ids = assetMultiSelectManager.assets.map((asset) => asset.id);
    allTrashable = false;
    allRemovable = false;
    if (ids.length === 0) {
      return;
    }
    const count = new Set(ids).size;
    let current = true;
    if (canTrash) {
      getTrashableUploads({ id: spaceId, bulkIdsDto: { ids } })
        .then(({ ids: allowed }) => {
          if (current) {
            allTrashable = allowed.length === count;
          }
        })
        .catch(() => {});
    }
    if (canRemove) {
      getRemovableFromSpaceAlbums({ id: spaceId, bulkIdsDto: { ids } })
        .then(({ ids: allowed }) => {
          if (current) {
            allRemovable = allowed.length === count;
          }
        })
        .catch(() => {});
    }
    return () => {
      current = false;
    };
  });

  const selected = () => assetMultiSelectManager.assets.map((asset) => asset.id);

  const trash = async () => {
    const trashed = await trashOwnSpaceUploads(spaceId, selected());
    if (trashed.length > 0) {
      assetMultiSelectManager.clear();
      onTrash?.(trashed);
    }
  };

  const remove = async () => {
    const removed = await removeSpaceAlbumPhotos(spaceId, selected());
    if (removed.length > 0) {
      assetMultiSelectManager.clear();
      onRemove?.(removed);
    }
  };
</script>

{#if allRemovable}
  <IconButton
    shape="round"
    color="secondary"
    variant="ghost"
    aria-label={$t('spaces_remove_from_space_albums')}
    icon={mdiImageRemoveOutline}
    onclick={remove}
    data-testid="space-remove-from-albums"
  />
{/if}
{#if allTrashable}
  <IconButton
    shape="round"
    color="secondary"
    variant="ghost"
    aria-label={$t('spaces_trash_own_uploads')}
    icon={mdiDeleteOutline}
    onclick={trash}
    data-testid="space-trash-own-uploads"
  />
{/if}
