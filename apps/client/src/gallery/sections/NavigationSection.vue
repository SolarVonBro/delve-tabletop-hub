<script setup lang="ts">
import { DuiAccordion, DuiAccordionItem, DuiEmptyState, DuiTabs, useI18n } from '@delve/ui';
import { computed, ref } from 'vue';
import GalleryBlock from '../GalleryBlock.vue';

const { t } = useI18n();
const sidebar = ref('chat');
const settings = ref('general');
const open = ref<string[]>(['senses']);

const sidebarTabs = computed(() => [
  { id: 'chat', label: t('gallery.navigation.chat'), icon: 'message-square', badge: 3 },
  { id: 'combat', label: t('gallery.navigation.combat'), icon: 'swords' },
  { id: 'actors', label: t('gallery.navigation.actors'), icon: 'users' },
  { id: 'items', label: t('gallery.navigation.items'), icon: 'backpack' },
  { id: 'journal', label: t('gallery.navigation.journal'), icon: 'scroll-text' },
]);
const settingsTabs = computed(() => [
  { id: 'general', label: t('gallery.navigation.general'), icon: 'settings' },
  { id: 'grid', label: t('gallery.navigation.grid'), icon: 'grid-3x3' },
  { id: 'lighting', label: t('gallery.navigation.lighting'), icon: 'lightbulb' },
  { id: 'sound', label: t('gallery.navigation.sound'), icon: 'volume-2' },
]);
const SECTIONS = [
  { id: 'senses', icon: 'eye' },
  { id: 'light', icon: 'lightbulb' },
  { id: 'bars', icon: 'heart-pulse' },
];
const nameOf = (tabs: { id: string; label: string }[], id: string) =>
  tabs.find((x) => x.id === id)?.label ?? '';
</script>

<template>
  <div class="grid">
    <GalleryBlock :title="t('gallery.navigation.tabs')">
      <DuiTabs v-model="sidebar" :tabs="sidebarTabs" :label="t('gallery.navigation.tabs')">
        <DuiEmptyState
          compact
          :icon="sidebarTabs.find((x) => x.id === sidebar)?.icon"
          :title="t('gallery.navigation.panel', { name: nameOf(sidebarTabs, sidebar) })"
        />
      </DuiTabs>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.navigation.vertical')">
      <DuiTabs
        v-model="settings"
        :tabs="settingsTabs"
        :label="t('gallery.navigation.vertical')"
        orientation="vertical"
      >
        <p class="panel-text">
          {{ t('gallery.navigation.panel', { name: nameOf(settingsTabs, settings) }) }}
        </p>
      </DuiTabs>
    </GalleryBlock>
    <GalleryBlock :title="t('gallery.navigation.accordion')" wide>
      <DuiAccordion v-model="open">
        <DuiAccordionItem
          v-for="s in SECTIONS"
          :id="s.id"
          :key="s.id"
          :icon="s.icon"
          :title="t(`gallery.navigation.sections.${s.id}`)"
          :description="t(`gallery.navigation.sections.${s.id}Desc`)"
        >
          <p class="panel-text">{{ t(`gallery.navigation.sections.${s.id}Body`) }}</p>
        </DuiAccordionItem>
      </DuiAccordion>
    </GalleryBlock>
  </div>
</template>

<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(26rem, 1fr));
  gap: var(--dui-space-4);
}
.panel-text {
  margin: var(--dui-space-3) 0 0;
  color: var(--dui-text-secondary);
}
</style>
