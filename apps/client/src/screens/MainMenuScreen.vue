<script setup lang="ts">
import { computed, ref } from 'vue';
import type { WorldDocument } from '@delve/shared';
import { DuiBadge, DuiButton, DuiDialog, DuiIcon, DuiLogo, useI18n } from '@delve/ui';
import type { DesktopRuntime } from '../desktop/runtime';
import type { AppPreferencesController } from '../state/appPreferences';
import type { MenuSectionId } from '../state/appRouter';
import type { DelveAccountService } from '../state/delveAccount';
import type { PackageHub } from '../state/packageHub';
import type { WorldRepository } from '../state/worldRepository';
import AppSettingsSection from '../components/menu/AppSettingsSection.vue';
import DelveAccountSection from '../components/menu/DelveAccountSection.vue';
import HelpSection from '../components/menu/HelpSection.vue';
import PackagesSection from '../components/menu/PackagesSection.vue';
import WorldsSection from '../components/menu/WorldsSection.vue';

const props = defineProps<{
  section: MenuSectionId;
  repo: WorldRepository;
  packages: PackageHub;
  delve: DelveAccountService;
  appPrefs: AppPreferencesController;
  desktop: DesktopRuntime | null;
  appVersion: string;
}>();

const emit = defineEmits<{
  'update:section': [section: MenuSectionId];
  openWorld: [world: WorldDocument];
  startTrial: [];
  openJoin: [roomCodeOrUrl: string];
  launchDemo: [kind: 'tavern' | 'citadel8k'];
}>();

const { t } = useI18n();

const tourOpen = ref(false);
const tourStep = ref(0);
const worldsSectionRef = ref<InstanceType<typeof WorldsSection> | null>(null);

const NAV_ITEMS: ReadonlyArray<{ id: MenuSectionId; icon: string; labelKey: string }> = [
  { id: 'worlds', icon: 'globe', labelKey: 'app.nav.worlds' },
  { id: 'systems', icon: 'swords', labelKey: 'app.nav.systems' },
  { id: 'modules', icon: 'puzzle', labelKey: 'app.nav.modules' },
  { id: 'settings', icon: 'settings', labelKey: 'app.nav.settings' },
  { id: 'account', icon: 'user', labelKey: 'app.nav.account' },
  { id: 'help', icon: 'circle-help', labelKey: 'app.nav.help' },
];

const TOUR_STEPS = [
  {
    icon: 'globe',
    titleKey: 'app.help.tour.step1Title',
    bodyKey: 'app.help.tour.step1Body',
    section: 'worlds' as MenuSectionId,
  },
  {
    icon: 'swords',
    titleKey: 'app.help.tour.step2Title',
    bodyKey: 'app.help.tour.step2Body',
    section: 'systems' as MenuSectionId,
  },
  {
    icon: 'wifi',
    titleKey: 'app.help.tour.step3Title',
    bodyKey: 'app.help.tour.step3Body',
    section: 'worlds' as MenuSectionId,
  },
  {
    icon: 'link',
    titleKey: 'app.help.tour.step4Title',
    bodyKey: 'app.help.tour.step4Body',
    section: 'account' as MenuSectionId,
  },
];

const currentTour = computed(() => TOUR_STEPS[tourStep.value] ?? TOUR_STEPS[0]!);

function startTour(): void {
  tourStep.value = 0;
  tourOpen.value = true;
  emit('update:section', TOUR_STEPS[0]!.section);
}

function advanceTour(delta: number): void {
  const next = tourStep.value + delta;
  if (next >= TOUR_STEPS.length) {
    finishTour();
    return;
  }
  if (next >= 0) {
    tourStep.value = next;
    emit('update:section', TOUR_STEPS[next]!.section);
  }
}

function finishTour(): void {
  tourOpen.value = false;
  props.appPrefs.patch({ tourSeenMenu: true });
}

defineExpose({
  reloadWorlds: () => worldsSectionRef.value?.reload(),
});
</script>

<template>
  <div class="menu-shell">
    <aside class="sidebar" :aria-label="t('app.nav.label')">
      <div class="brand">
        <DuiLogo :size="32" />
        <div class="brand-text">
          <span class="brand-name">{{ t('app.brand') }}</span>
          <span class="dui-caption">{{ t('app.version', { version: appVersion }) }}</span>
        </div>
      </div>

      <nav class="nav-list">
        <button
          v-for="item in NAV_ITEMS"
          :key="item.id"
          type="button"
          class="nav-item"
          :class="{ active: section === item.id }"
          :aria-current="section === item.id ? 'page' : undefined"
          @click="emit('update:section', item.id)"
        >
          <DuiIcon :name="item.icon" :size="18" />
          <span class="nav-label">{{ t(item.labelKey) }}</span>
          <DuiBadge v-if="item.id === 'account' && delve.state.user" tone="success" size="sm">
            {{ t('app.common.online') }}
          </DuiBadge>
        </button>
      </nav>

      <div class="sidebar-footer">
        <DuiButton variant="secondary" icon="log-in" block @click="emit('openJoin', '')">
          {{ t('app.nav.joinGame') }}
        </DuiButton>
      </div>
    </aside>

    <main class="content">
      <div class="content-inner">
        <WorldsSection
          v-if="section === 'worlds'"
          ref="worldsSectionRef"
          :repo="repo"
          :packages="packages"
          :delve="delve"
          :is-desktop="Boolean(desktop)"
          @open-world="emit('openWorld', $event)"
          @start-trial="emit('startTrial')"
          @open-join="emit('openJoin', $event)"
        />
        <PackagesSection
          v-else-if="section === 'systems'"
          kind="system"
          :packages="packages"
          :catalog-url="appPrefs.state.catalogUrl"
        />
        <PackagesSection
          v-else-if="section === 'modules'"
          kind="module"
          :packages="packages"
          :catalog-url="appPrefs.state.catalogUrl"
        />
        <AppSettingsSection
          v-else-if="section === 'settings'"
          :app-prefs="appPrefs"
          :desktop="desktop"
          :app-version="appVersion"
          @launch-demo="emit('launchDemo', $event)"
        />
        <DelveAccountSection v-else-if="section === 'account'" :delve="delve" :repo="repo" />
        <HelpSection v-else :app-version="appVersion" @start-tour="startTour" />
      </div>
    </main>

    <DuiDialog
      v-model:open="tourOpen"
      :title="t('app.help.tour.title')"
      :description="
        t('app.help.tour.stepCounter', { current: tourStep + 1, total: TOUR_STEPS.length })
      "
      size="sm"
      @close="finishTour"
    >
      <div class="tour-body">
        <span class="tour-icon">
          <DuiIcon :name="currentTour.icon" :size="24" />
        </span>
        <h3 class="tour-title">{{ t(currentTour.titleKey) }}</h3>
        <p class="tour-text">{{ t(currentTour.bodyKey) }}</p>
      </div>
      <template #footer>
        <div class="tour-footer">
          <DuiButton variant="ghost" size="sm" @click="finishTour">
            {{ t('app.help.tour.skip') }}
          </DuiButton>
          <div class="tour-nav">
            <DuiButton v-if="tourStep > 0" variant="secondary" size="sm" @click="advanceTour(-1)">
              {{ t('app.common.back') }}
            </DuiButton>
            <DuiButton variant="primary" size="sm" @click="advanceTour(1)">
              {{
                tourStep + 1 >= TOUR_STEPS.length ? t('app.help.tour.finish') : t('app.common.next')
              }}
            </DuiButton>
          </div>
        </div>
      </template>
    </DuiDialog>
  </div>
</template>

<style scoped>
.menu-shell {
  display: flex;
  height: 100vh;
  width: 100vw;
  overflow: hidden;
  background: var(--dui-bg);
}

.sidebar {
  width: 15.5rem;
  flex: none;
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-5);
  padding: var(--dui-space-5) var(--dui-space-3);
  background: var(--dui-panel);
  border-right: 1px solid var(--dui-border);
}

.brand {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  padding: 0 var(--dui-space-2);
}

.brand-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.brand-name {
  font-weight: var(--dui-weight-semibold);
  font-size: var(--dui-text-md);
  color: var(--dui-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
  flex: 1;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2-5);
  height: 2.375rem;
  padding: 0 var(--dui-space-3);
  border: 1px solid transparent;
  border-radius: var(--dui-radius-md);
  background: transparent;
  color: var(--dui-text-secondary);
  font-weight: var(--dui-weight-medium);
  text-align: left;
  cursor: pointer;
  transition:
    background var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease);
}

.nav-item:hover {
  background: var(--dui-hover);
  color: var(--dui-text);
}

.nav-item.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent-soft-strong);
}

.nav-label {
  margin-right: auto;
}

.sidebar-footer {
  padding-top: var(--dui-space-3);
  border-top: 1px solid var(--dui-divider);
}

.content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
}

.content-inner {
  max-width: 74rem;
  margin: 0 auto;
  padding: var(--dui-space-8) var(--dui-space-8) var(--dui-space-12);
}

.tour-body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--dui-space-3);
}

.tour-icon {
  display: grid;
  place-items: center;
  width: 3rem;
  height: 3rem;
  border-radius: var(--dui-radius-md);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.tour-title {
  margin: 0;
  font-size: var(--dui-text-lg);
}

.tour-text {
  margin: 0;
  color: var(--dui-text-secondary);
  line-height: 1.55;
}

.tour-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.tour-nav {
  display: flex;
  gap: var(--dui-space-2);
}
</style>
