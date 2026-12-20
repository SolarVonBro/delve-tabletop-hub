<script setup lang="ts">
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiDivider,
  DuiEmptyState,
  DuiKbd,
  DuiProgressBar,
  DuiSpinner,
  useI18n,
} from '@delve/ui';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();
const PEOPLE = [
  { key: 'a', status: 'online' as const },
  { key: 'b', status: 'away' as const },
  { key: 'c', status: 'offline' as const },
  { key: 'd', status: undefined },
];
const HOTKEYS = [
  { key: 'search', combo: 'Ctrl+K' },
  { key: 'pause', combo: 'Space' },
  { key: 'undo', combo: 'Ctrl+Z' },
];
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.data.badges')">
      <div class="row">
        <DuiBadge tone="accent" icon="crown">{{ t('gallery.data.gm') }}</DuiBadge>
        <DuiBadge tone="success">{{ t('gallery.data.online') }}</DuiBadge>
        <DuiBadge tone="danger" icon="skull">{{ t('gallery.data.dying') }}</DuiBadge>
        <DuiBadge tone="info" variant="solid">{{ t('gallery.data.fresh') }}</DuiBadge>
        <DuiBadge tone="warning" variant="outline" icon="eye-off">{{
          t('gallery.data.secret')
        }}</DuiBadge>
        <DuiBadge>{{ t('gallery.data.level') }}</DuiBadge>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.data.avatars')">
      <div class="row">
        <DuiAvatar
          v-for="p in PEOPLE"
          :key="p.key"
          :name="t(`gallery.data.people.${p.key}`)"
          :status="p.status"
          size="lg"
        />
      </div>
      <div class="row">
        <DuiAvatar :name="t('gallery.data.people.a')" size="xs" />
        <DuiAvatar :name="t('gallery.data.people.a')" size="sm" />
        <DuiAvatar :name="t('gallery.data.people.a')" />
        <DuiAvatar :name="t('gallery.data.people.b')" size="xl" shape="rounded" />
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.data.progress')">
      <div class="stack">
        <span class="dui-label">{{ t('gallery.data.upload') }}</span>
        <DuiProgressBar :value="0.62" :label="t('gallery.data.upload')" />
      </div>
      <div class="stack">
        <span class="dui-label">{{ t('gallery.data.sync') }}</span>
        <DuiProgressBar :value="null" tone="info" :label="t('gallery.data.sync')" />
      </div>
      <div class="row">
        <DuiSpinner :size="20" :label="t('ui.loading')" />
        <span class="dui-caption">{{ t('ui.loading') }}</span>
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.data.kbd')">
      <div v-for="h in HOTKEYS" :key="h.key" class="kbd-row">
        <span>{{ t(`gallery.overlays.${h.key}`) }}</span>
        <DuiKbd :combo="h.combo" />
      </div>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.data.empty')">
      <DuiEmptyState
        icon="scroll-text"
        :title="t('gallery.data.emptyTitle')"
        :description="t('gallery.data.emptyText')"
      >
        <DuiButton variant="primary" icon="plus">{{ t('gallery.data.emptyAction') }}</DuiButton>
      </DuiEmptyState>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.data.dividers')">
      <DuiDivider />
      <DuiDivider :label="t('gallery.data.or')" />
      <DuiDivider ornate />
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
.stack {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}
.kbd-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
</style>
