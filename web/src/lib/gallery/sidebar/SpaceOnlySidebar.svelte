<script lang="ts">
  import Sidebar from '#lib/components/sidebar/sidebar-shell.svelte';
  import BottomInfo from '#lib/gallery/sidebar/SidebarBottomInfo.svelte';
  import SpacesNavItem from '#lib/gallery/sidebar/SpacesNavItem.svelte';
  import { t } from 'svelte-i18n';
</script>

<!-- A space-only account has only Spaces (specs/2026-12-01-space-contributors-design.md §6.2). -->
<Sidebar ariaLabel={$t('primary')}>
  <SpacesNavItem />
  <BottomInfo />
</Sidebar>
