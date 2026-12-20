<script setup lang="ts">
import {
  DuiButton,
  DuiCheckbox,
  DuiDialog,
  DuiIconButton,
  DuiPopover,
  DuiTextField,
  confirmDialog,
  openContextMenu,
  openMenuAt,
  pushToast,
  useI18n,
  type MenuEntry,
} from '@delve/ui';
import { ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();
const filtersOpen = ref(false);
const onlyPcs = ref(true);
const onlyHostile = ref(false);
const onlyHidden = ref(false);
const inviteOpen = ref(false);
const lightMode = ref('torch');
/** Example room code and address: technical strings, not translated. */
const ROOM_CODE = 'DLV-7K2Q';
const LAN_URL = 'http://192.168.1.20:30120/';

function tokenMenu(): MenuEntry[] {
  const chosen = (key: string) => () =>
    pushToast({
      tone: 'info',
      title: t('gallery.overlays.menuItems.done', { name: t(`gallery.overlays.menuItems.${key}`) }),
      timeout: 2500,
    });
  const light = (mode: string): MenuEntry => ({
    id: mode,
    label: t(`gallery.overlays.menuItems.${mode}`),
    checked: lightMode.value === mode,
    onSelect: () => (lightMode.value = mode),
  });
  return [
    { heading: t('gallery.overlays.menuItems.heading') },
    {
      id: 'sheet',
      label: t('gallery.overlays.menuItems.sheet'),
      icon: 'file-text',
      kbd: 'Enter',
      onSelect: chosen('sheet'),
    },
    {
      id: 'target',
      label: t('gallery.overlays.menuItems.target'),
      icon: 'crosshair',
      kbd: 'T',
      onSelect: chosen('target'),
    },
    {
      id: 'hide',
      label: t('gallery.overlays.menuItems.hide'),
      icon: 'eye-off',
      kbd: 'H',
      onSelect: chosen('hide'),
    },
    {
      id: 'light',
      label: t('gallery.overlays.menuItems.light'),
      icon: 'lightbulb',
      children: [light('torch'), light('lantern'), light('none')],
    },
    { separator: true },
    {
      id: 'remove',
      label: t('gallery.overlays.menuItems.remove'),
      icon: 'trash-2',
      kbd: 'Del',
      danger: true,
      onSelect: chosen('remove'),
    },
  ];
}

async function deleteWorld(): Promise<void> {
  const ok = await confirmDialog({
    title: t('gallery.overlays.confirmTitle'),
    message: t('gallery.overlays.confirmMessage'),
    confirmLabel: t('gallery.overlays.deleteWorld'),
    danger: true,
  });
  pushToast(
    ok
      ? { tone: 'success', title: t('gallery.overlays.deleted') }
      : { tone: 'info', title: t('gallery.overlays.kept') },
  );
}

function toast(tone: 'info' | 'success' | 'warning' | 'danger'): void {
  pushToast({
    tone,
    title: t(`gallery.overlays.${tone}`),
    message: t(`gallery.overlays.${tone}Text`),
    action:
      tone === 'danger'
        ? { label: t('gallery.overlays.retry'), onSelect: () => toast('success') }
        : undefined,
  });
}
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.overlays.tooltips')" :hint="t('gallery.overlays.tooltipHint')">
      <div class="row">
        <DuiIconButton
          icon="search"
          :label="t('gallery.overlays.search')"
          kbd="Ctrl+K"
          variant="secondary"
        />
        <DuiIconButton
          icon="pause"
          :label="t('gallery.overlays.pause')"
          kbd="Space"
          variant="secondary"
        />
        <DuiIconButton
          icon="undo-2"
          :label="t('gallery.overlays.undo')"
          kbd="Ctrl+Z"
          variant="secondary"
        />
      </div>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.overlays.popover')">
      <DuiPopover v-model:open="filtersOpen" :label="t('gallery.overlays.filters')">
        <template #trigger>
          <DuiButton icon="filter" icon-end="chevron-down" @click="filtersOpen = !filtersOpen">
            {{ t('gallery.overlays.filters') }}
          </DuiButton>
        </template>
        <div class="popover-body">
          <span class="dui-overline">{{ t('gallery.overlays.showOnly') }}</span>
          <DuiCheckbox v-model="onlyPcs" :label="t('gallery.overlays.onlyPcs')" />
          <DuiCheckbox v-model="onlyHostile" :label="t('gallery.overlays.onlyHostile')" />
          <DuiCheckbox v-model="onlyHidden" :label="t('gallery.overlays.onlyHidden')" />
        </div>
      </DuiPopover>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.overlays.menu')">
      <div
        class="menu-area"
        tabindex="0"
        @contextmenu.prevent="openContextMenu($event, tokenMenu())"
      >
        {{ t('gallery.overlays.menuArea') }}
      </div>
      <DuiButton
        icon="ellipsis"
        @click="openMenuAt($event.currentTarget as HTMLElement, tokenMenu())"
      >
        {{ t('gallery.overlays.menuButton') }}
      </DuiButton>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.overlays.dialog')">
      <div class="row">
        <DuiButton variant="primary" icon="user-plus" @click="inviteOpen = true">{{
          t('gallery.overlays.invite')
        }}</DuiButton>
      </div>
      <DuiDialog
        v-model:open="inviteOpen"
        :title="t('gallery.overlays.invite')"
        :description="t('gallery.overlays.inviteDesc')"
      >
        <div class="dialog-fields">
          <DuiTextField :model-value="ROOM_CODE" :label="t('gallery.overlays.roomCode')" readonly>
            <template #end>
              <DuiIconButton icon="copy" :label="t('gallery.overlays.copy')" size="sm" />
            </template>
          </DuiTextField>
          <DuiTextField :model-value="LAN_URL" :label="t('gallery.overlays.lanLink')" readonly />
        </div>
        <template #footer>
          <DuiButton variant="primary" @click="inviteOpen = false">{{
            t('gallery.overlays.done')
          }}</DuiButton>
        </template>
      </DuiDialog>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.overlays.confirm')">
      <div class="row">
        <DuiButton variant="danger" icon="trash-2" @click="deleteWorld">{{
          t('gallery.overlays.deleteWorld')
        }}</DuiButton>
      </div>
    </GalleryBlock>

    <GalleryBlock :title="t('gallery.overlays.toasts')">
      <div class="row">
        <DuiButton size="sm" @click="toast('info')">{{ t('gallery.overlays.info') }}</DuiButton>
        <DuiButton size="sm" @click="toast('success')">{{
          t('gallery.overlays.success')
        }}</DuiButton>
        <DuiButton size="sm" @click="toast('warning')">{{
          t('gallery.overlays.warning')
        }}</DuiButton>
        <DuiButton size="sm" @click="toast('danger')">{{ t('gallery.overlays.danger') }}</DuiButton>
      </div>
    </GalleryBlock>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(22rem, 1fr));
  gap: var(--dui-space-4);
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}
.popover-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3);
  min-width: 14rem;
}
.menu-area {
  display: grid;
  place-items: center;
  height: 6rem;
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-md);
  color: var(--dui-text-muted);
  user-select: none;
}
.dialog-fields {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}
</style>
