<script lang="ts">
  import { handleError } from '#lib/utils/handle-error.ts';
  import { getUserSpaceOnly, setUserSpaceOnly } from '@immich/sdk';
  import { Field, Switch } from '@immich/ui';
  import { t } from 'svelte-i18n';

  // Space-only accounts (specs/2026-12-01-space-contributors-design.md §6). Saved on toggle, apart from the form,
  // because it is its own route. An older server answers 404: the switch stays hidden.
  interface Props {
    userId: string;
    isAdmin: boolean;
  }

  const { userId, isAdmin }: Props = $props();

  let spaceOnly = $state<boolean | undefined>();

  $effect(() => {
    getUserSpaceOnly({ id: userId })
      .then((result) => (spaceOnly = result.spaceOnly))
      .catch(() => (spaceOnly = undefined));
  });

  const onChange = async (checked: boolean) => {
    try {
      ({ spaceOnly } = await setUserSpaceOnly({ id: userId, spaceOnlyDto: { spaceOnly: checked } }));
    } catch (error) {
      handleError(error, $t('errors.unable_to_update_user'));
    }
  };
</script>

{#if spaceOnly !== undefined && !isAdmin}
  <Field label={$t('admin.space_only_account')} description={$t('admin.space_only_account_description')} class="mt-4">
    <Switch checked={spaceOnly} onCheckedChange={(checked) => void onChange(checked)} />
  </Field>
{/if}
