<script lang="ts">
  import type { SharedSpaceResponseDto, SharedSpaceUpdateDto } from '@immich/sdk';
  import { Field, Switch } from '@immich/ui';
  import { t } from 'svelte-i18n';

  interface Props {
    space: SharedSpaceResponseDto;
    onChange: (dto: SharedSpaceUpdateDto) => Promise<void>;
  }

  const { space, onChange }: Props = $props();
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
    {#if space.contributorsCanTrashOwnUploads && space.contributorsCanTrashSpaceAssets !== undefined}
      <Field
        label={$t('spaces_contributors_can_trash_space_assets')}
        description={$t('spaces_contributors_can_trash_space_assets_description')}
      >
        <Switch
          checked={space.contributorsCanTrashSpaceAssets}
          onCheckedChange={(checked) => void onChange({ contributorsCanTrashSpaceAssets: checked })}
        />
      </Field>
    {/if}
  {/if}
</div>
