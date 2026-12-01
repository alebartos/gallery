<script lang="ts">
  import { trashOwnSpaceUploads } from '#lib/gallery/spaces/space-contributions.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { getTrashableUploads } from '@immich/sdk';
  import { IconButton } from '@immich/ui';
  import { mdiDeleteOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';

  interface Props {
    spaceId: string;
    onTrash?: (assetIds: string[]) => void;
  }

  let { spaceId, onTrash }: Props = $props();

  // Shown only when the server says every selected photo is trashable: an own upload, or any of the creator's photos
  // when the space allows it.
  let allTrashable = $state(false);

  $effect(() => {
    const ids = assetMultiSelectManager.assets.map((asset) => asset.id);
    allTrashable = false;
    if (ids.length === 0) {
      return;
    }
    let current = true;
    getTrashableUploads({ id: spaceId, bulkIdsDto: { ids } })
      .then(({ ids: trashable }) => {
        if (current) {
          allTrashable = trashable.length === new Set(ids).size;
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  });

  const trash = async () => {
    const trashed = await trashOwnSpaceUploads(
      spaceId,
      assetMultiSelectManager.assets.map((asset) => asset.id),
    );
    if (trashed.length > 0) {
      assetMultiSelectManager.clear();
      onTrash?.(trashed);
    }
  };
</script>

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
