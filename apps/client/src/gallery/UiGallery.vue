<script setup lang="ts">
import {
  DuiButton,
  DuiLogo,
  DuiOverlayRoot,
  DuiSegmented,
  DuiSlider,
  DuiTabs,
  DuiWindowHost,
  useI18n,
  usePreferences,
  type ThemePreference,
} from '@delve/ui';
import { computed, ref, type Component } from 'vue';
import ButtonsSection from './sections/ButtonsSection.vue';
import ChoiceSection from './sections/ChoiceSection.vue';
import DataSection from './sections/DataSection.vue';
import DocumentsSection from './sections/DocumentsSection.vue';
import FoundationsSection from './sections/FoundationsSection.vue';
import InputsSection from './sections/InputsSection.vue';
import ListsSection from './sections/ListsSection.vue';
import NavigationSection from './sections/NavigationSection.vue';
import OverlaysSection from './sections/OverlaysSection.vue';
import WindowsSection from './sections/WindowsSection.vue';

const { t } = useI18n();
const prefs = usePreferences();

const SECTIONS: { id: string; icon: string; component: Component }[] = [
  { id: 'foundations', icon: 'palette', component: FoundationsSection },
  { id: 'buttons', icon: 'mouse-pointer-2', component: ButtonsSection },
  { id: 'inputs', icon: 'type', component: InputsSection },
  { id: 'choice', icon: 'sliders-horizontal', component: ChoiceSection },
  { id: 'navigation', icon: 'panel-left', component: NavigationSection },
  { id: 'overlays', icon: 'layers', component: OverlaysSection },
  { id: 'data', icon: 'circle-dot', component: DataSection },
  { id: 'lists', icon: 'list-tree', component: ListsSection },
  { id: 'windows', icon: 'copy', component: WindowsSection },
  { id: 'documents', icon: 'scroll-text', component: DocumentsSection },
];

const active = ref(new URLSearchParams(location.search).get('section') ?? 'foundations');
const tabs = computed(() =>
  SECTIONS.map((s) => ({ id: s.id, icon: s.icon, label: t(`gallery.sections.${s.id}.title`) })),
);
const current = computed(() => SECTIONS.find((s) => s.id === active.value) ?? SECTIONS[0]!);

const themeOptions = computed(() => [
  {
    value: 'dark' as ThemePreference,
    label: t('gallery.theme.dark'),
    icon: 'moon',
    iconOnly: true,
  },
  {
    value: 'light' as ThemePreference,
    label: t('gallery.theme.light'),
    icon: 'sun',
    iconOnly: true,
  },
  {
    value: 'system' as ThemePreference,
    label: t('gallery.theme.system'),
    icon: 'monitor',
    iconOnly: true,
  },
]);
const LANGUAGES = computed(() => [
  { value: 'ru', label: t('ui.language.ru') },
  { value: 'en', label: t('ui.language.en') },
]);
const scalePct = computed({
  get: () => Math.round(prefs.state.scale * 100),
  set: (v: number) => (prefs.state.scale = v / 100),
});

function openApp(): void {
  location.href = location.pathname;
}
</script>

<template>
  <div class="gallery">
    <header class="top">
      <div class="brand">
        <DuiLogo :size="30" />
        <div class="names">
          <span class="product">{{ t('gallery.product') }}</span>
          <span class="dui-caption">{{ t('gallery.title') }}</span>
        </div>
      </div>
      <div class="controls">
        <DuiSegmented
          v-model="prefs.state.theme"
          :options="themeOptions"
          :label="t('gallery.theme.label')"
          size="sm"
        />
        <DuiSegmented
          v-model="prefs.state.locale"
          :options="LANGUAGES"
          :label="t('gallery.language.label')"
          size="sm"
        />
        <div class="scale">
          <DuiSlider
            v-model="scalePct"
            :min="80"
            :max="150"
            :step="5"
            :label="t('gallery.scale')"
            inline
            :format="(v: number) => `${v}%`"
          />
        </div>
        <DuiButton variant="ghost" icon="external-link" size="sm" @click="openApp">{{
          t('gallery.openApp')
        }}</DuiButton>
      </div>
    </header>
    <DuiTabs
      v-model="active"
      class="nav"
      :tabs="tabs"
      :label="t('gallery.nav')"
      orientation="vertical"
    >
      <main class="content">
        <div class="intro">
          <h1 class="dui-title-lg">{{ t(`gallery.sections.${current.id}.title`) }}</h1>
          <p class="lead">{{ t(`gallery.sections.${current.id}.description`) }}</p>
        </div>
        <component :is="current.component" />
      </main>
    </DuiTabs>
    <DuiWindowHost :inset="{ top: 56 }" />
    <DuiOverlayRoot />
  </div>
</template>

<style scoped>
.gallery {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--dui-bg);
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-4);
  height: 3.5rem;
  flex: none;
  padding: 0 var(--dui-space-5);
  background: var(--dui-panel);
  border-bottom: 1px solid var(--dui-border);
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
}
.names {
  display: flex;
  flex-direction: column;
}
.product {
  font-weight: var(--dui-weight-semibold);
}
.controls {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
}
.scale {
  width: 13rem;
}
.nav {
  flex: 1;
  min-height: 0;
}
.nav :deep(> .list) {
  padding: var(--dui-space-4) var(--dui-space-3);
  background: var(--dui-panel);
  border-right: 1px solid var(--dui-border);
  min-width: 14rem;
}
.nav :deep(> .panel) {
  padding-left: 0;
  overflow: auto;
}
.content {
  max-width: 76rem;
  padding: var(--dui-space-8) var(--dui-space-10) var(--dui-space-12);
}
.intro {
  margin-bottom: var(--dui-space-6);
}
.intro h1 {
  margin: 0 0 var(--dui-space-2);
}
.lead {
  margin: 0;
  max-width: 62ch;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-lg);
  line-height: var(--dui-leading-lg);
}
</style>
