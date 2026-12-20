<script setup lang="ts">
import { DuiButton, DuiIconButton, DuiSegmented, openMenuAt, useI18n } from '@delve/ui';
import { computed, ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();
const tool = ref('select');
const view = ref('list');
const visible = ref(true);

const viewOptions = computed(() => [
  { value: 'list', label: t('gallery.buttons.view.list'), icon: 'list' },
  { value: 'grid', label: t('gallery.buttons.view.grid'), icon: 'grid-3x3' },
  { value: 'tree', label: t('gallery.buttons.view.tree'), icon: 'list-tree' },
]);
const TOOLS = [
  { id: 'select', icon: 'mouse-pointer-2', kbd: 'V' },
  { id: 'ruler', icon: 'ruler', kbd: 'R' },
  { id: 'walls', icon: 'brick-wall', kbd: 'W' },
  { id: 'light', icon: 'lightbulb', kbd: 'L' },
  { id: 'fog', icon: 'cloud-fog', kbd: 'F' },
];

function more(ev: MouseEvent): void {
  openMenuAt(ev.currentTarget as HTMLElement, [
    { id: 'a', label: t('gallery.buttons.secondary'), icon: 'settings' },
    { id: 'b', label: t('gallery.buttons.danger'), icon: 'trash-2', danger: true },
  ]);
}
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.buttons.variants')">
      <div class="row">
        <DuiButton variant="primary" icon="plus">{{ t('gallery.buttons.primary') }}</DuiButton>
        <DuiButton>{{ t('gallery.buttons.secondary') }}</DuiButton>
        <DuiButton variant="ghost">{{ t('gallery.buttons.ghost') }}</DuiButton>
        <DuiButton variant="danger" icon="trash-2">{{ t('gallery.buttons.danger') }}</DuiButton>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.buttons.sizes')">
      <div class="row">
        <DuiButton size="sm">{{ t('gallery.buttons.small') }}</DuiButton>
        <DuiButton>{{ t('gallery.buttons.medium') }}</DuiButton>
        <DuiButton size="lg" variant="primary">{{ t('gallery.buttons.large') }}</DuiButton>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.buttons.states')">
      <div class="row">
        <DuiButton variant="primary" loading>{{ t('gallery.buttons.loading') }}</DuiButton>
        <DuiButton disabled>{{ t('gallery.buttons.disabled') }}</DuiButton>
        <DuiButton icon="user-plus">{{ t('gallery.buttons.withIcon') }}</DuiButton>
        <DuiButton variant="ghost" icon-end="chevron-down" @click="more">{{
          t('gallery.buttons.more')
        }}</DuiButton>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.buttons.iconButtons')">
      <div class="row toolbar" role="toolbar" :aria-label="t('gallery.buttons.iconButtons')">
        <DuiIconButton
          v-for="tl in TOOLS"
          :key="tl.id"
          :icon="tl.icon"
          :label="t(`gallery.buttons.tools.${tl.id}`)"
          :kbd="tl.kbd"
          :pressed="tool === tl.id"
          @click="tool = tl.id"
        />
      </div>
      <div class="row">
        <DuiIconButton
          :icon="visible ? 'eye' : 'eye-off'"
          :label="t('gallery.buttons.visible')"
          variant="secondary"
          :pressed="visible"
          @click="visible = !visible"
        />
        <DuiIconButton icon="trash-2" :label="t('gallery.buttons.danger')" variant="danger" />
        <DuiIconButton icon="plus" :label="t('gallery.buttons.primary')" variant="primary" />
        <DuiIconButton icon="settings" :label="t('gallery.buttons.secondary')" size="sm" />
        <DuiIconButton
          icon="settings"
          :label="t('gallery.buttons.secondary')"
          size="lg"
          variant="secondary"
        />
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.buttons.segmented')">
      <DuiSegmented
        v-model="view"
        :options="viewOptions"
        :label="t('gallery.buttons.view.label')"
      />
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
  align-items: center;
  gap: var(--dui-space-2);
}
.toolbar {
  padding: var(--dui-space-1);
  width: fit-content;
  gap: 2px;
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
}
</style>
