<script lang="ts">
  import { SpaceCreatorPhotoAction, type SharedSpaceResponseDto, type SharedSpaceUpdateDto } from '@immich/sdk';
  import { Field, Select, Switch, type SelectOption } from '@immich/ui';
  import { t } from 'svelte-i18n';

  interface Props {
    space: SharedSpaceResponseDto;
    onChange: (dto: SharedSpaceUpdateDto) => Promise<void>;
  }

  const { space, onChange }: Props = $props();

  // One choice, so removing from the space's albums and trashing are never on together (design §2.3).
  const actionOptions: SelectOption<SpaceCreatorPhotoAction>[] = $derived([
    { label: $t('spaces_creator_photo_action_remove'), value: SpaceCreatorPhotoAction.RemoveFromAlbum },
    { label: $t('spaces_creator_photo_action_trash'), value: SpaceCreatorPhotoAction.Trash },
  ]);
</script>

<!-- Owner only. Absent fields (older server) hide the block: the caller checks contributionsOwnedBySpace !== undefined. -->
<div
  class="mb-4 flex flex-col gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800"
  data-testid="contribution-settings"
>
  <Field
    label={$t('spaces_contributions_owned_by_space')}
    description={$t('spaces_contributions_owned_by_space_description')}
  >
    <Switch
      checked={!!space.contributionsOwnedBySpace}
      onCheckedChange={(checked) => void onChange({ contributionsOwnedBySpace: checked })}
    />
  </Field>
  {#if space.contributionsOwnedBySpace}
    <Field
      label={$t('spaces_contributors_can_trash_own_uploads')}
      description={$t('spaces_contributors_can_trash_own_uploads_description')}
    >
      <Switch
        checked={!!space.contributorsCanTrashOwnUploads}
        onCheckedChange={(checked) => void onChange({ contributorsCanTrashOwnUploads: checked })}
      />
    </Field>
  {/if}
  {#if space.contributionsOwnedBySpace && space.creatorPhotoAction !== undefined}
    <Field label={$t('spaces_creator_photo_action')} description={$t('spaces_creator_photo_action_description')}>
      <Switch
        checked={space.creatorPhotoAction !== SpaceCreatorPhotoAction.None}
        onCheckedChange={(checked) =>
          void onChange({
            creatorPhotoAction: checked ? SpaceCreatorPhotoAction.RemoveFromAlbum : SpaceCreatorPhotoAction.None,
          })}
      />
    </Field>
    {#if space.creatorPhotoAction !== SpaceCreatorPhotoAction.None}
      <Field class="w-64">
        <Select
          value={space.creatorPhotoAction}
          options={actionOptions}
          onChange={(action) => void onChange({ creatorPhotoAction: action })}
        />
      </Field>
    {/if}
  {/if}
</div>
