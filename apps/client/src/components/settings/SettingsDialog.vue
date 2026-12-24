<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { WorldDocument } from '@delve/shared';
import { DuiBadge, DuiDialog, DuiIcon, DuiTabs, useI18n, type TabItem } from '@delve/ui';
import type { DesktopRuntime } from '../../desktop/runtime';
import type { AppPreferencesController } from '../../state/appPreferences';
import type { DelveAccountService } from '../../state/delveAccount';
import type { WorldRepository } from '../../state/worldRepository';
import SettingFieldList, { type SettingEntry } from './SettingFieldList.vue';
import SettingsClientPanel from './SettingsClientPanel.vue';
import SettingsControlsPanel from './SettingsControlsPanel.vue';
import SettingsDeveloperPanel from './SettingsDeveloperPanel.vue';
import SettingsModulesPanel from './SettingsModulesPanel.vue';
import SettingsPermissionsPanel from './SettingsPermissionsPanel.vue';
import SettingsPlayersPanel from './SettingsPlayersPanel.vue';
import SettingsWorldPanel from './SettingsWorldPanel.vue';
import type { GameSettingsHost } from './settingsHost';

export type SettingsTabId =
  'world' | 'system' | 'modules' | 'client' | 'controls' | 'players' | 'permissions' | 'developer';

const props = defineProps<{
  open: boolean;
  host: GameSettingsHost | null;
  world: WorldDocument;
  systemName: string;
  appPrefs: AppPreferencesController;
  desktop: DesktopRuntime | null;
  appVersion: string;
  repo: WorldRepository | null;
  delve: DelveAccountService | null;
  initialTab?: SettingsTabId;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  launchDemo: [kind: 'tavern' | 'citadel8k'];
  invite: [];
}>();

const { t } = useI18n();

const isGm = computed(() => props.host?.isGm ?? false);
const activeTab = ref<SettingsTabId>('client');
const allowGuests = ref(props.world.allowGuests ?? true);

const tabs = computed<TabItem[]>(() => {
  const gm = isGm.value;
  const list: Array<TabItem & { id: SettingsTabId; show: boolean }> = [
    { id: 'world', label: t('settings.tabs.world'), icon: 'globe', show: gm },
    { id: 'system', label: t('settings.tabs.system'), icon: 'dices', show: true },
    { id: 'modules', label: t('settings.tabs.modules'), icon: 'puzzle', show: gm },
    { id: 'client', label: t('settings.tabs.client'), icon: 'monitor', show: true },
    { id: 'controls', label: t('settings.tabs.controls'), icon: 'keyboard', show: true },
    { id: 'players', label: t('settings.tabs.players'), icon: 'users', show: gm && !!props.repo },
    { id: 'permissions', label: t('settings.tabs.permissions'), icon: 'shield', show: gm },
    { id: 'developer', label: t('settings.tabs.developer'), icon: 'bug', show: true },
  ];
  return list.filter((tab) => tab.show).map(({ show: _show, ...tab }) => tab);
});

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const wanted = props.initialTab ?? (isGm.value ? 'world' : 'client');
    activeTab.value = tabs.value.some((tab) => tab.id === wanted) ? wanted : 'client';
    allowGuests.value = props.world.allowGuests ?? true;
  },
  { immediate: true },
);

const systemSettings = computed<SettingEntry[]>(() => {
  const host = props.host;
  if (!host) return [];
  void host.worldSettings.revision.value;
  return host.registry.listSettings(host.systemId).filter((s) => s.scope !== 'client');
});

function changeSetting(payload: { pluginId: string; key: string; value: unknown }): void {
  props.host?.registry.setSetting(payload.pluginId, payload.key, payload.value);
}

async function setAllowGuests(next: boolean): Promise<void> {
  allowGuests.value = next;
  props.host?.publishWorld({ allowGuests: next });
  if (props.repo) await props.repo.updateWorld(props.world.id, { allowGuests: next });
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('settings.title')"
    size="xl"
    @update:open="emit('update:open', $event)"
  >
    <DuiTabs
      v-model="activeTab"
      class="settings-tabs"
      :tabs="tabs"
      :label="t('settings.navLabel')"
      orientation="vertical"
    >
      <div v-if="host" class="tab-body" :data-settings-tab="activeTab">
        <SettingsWorldPanel
          v-if="activeTab === 'world'"
          :host="host"
          :allow-guests="allowGuests"
          @update:allow-guests="setAllowGuests"
          @close="emit('update:open', false)"
        />

        <div v-else-if="activeTab === 'system'" class="system-panel">
          <header class="system-head">
            <DuiIcon name="dices" :size="18" />
            <span class="system-name">{{ systemName }}</span>
            <DuiBadge size="sm" tone="accent" icon="globe">{{
              t('settings.scope.world')
            }}</DuiBadge>
          </header>
          <p class="note">
            {{ isGm ? t('settings.scope.worldHint') : t('settings.scope.gmOnly') }}
          </p>
          <SettingFieldList
            v-if="systemSettings.length > 0"
            :entries="systemSettings"
            :readonly="!isGm"
            @change="changeSetting"
          />
          <p v-else class="note">{{ t('settings.system.empty') }}</p>
        </div>

        <SettingsModulesPanel v-else-if="activeTab === 'modules'" :host="host" />

        <SettingsClientPanel
          v-else-if="activeTab === 'client'"
          :host="host"
          :app-prefs="appPrefs"
          :desktop="desktop"
          :app-version="appVersion"
        />

        <SettingsControlsPanel
          v-else-if="activeTab === 'controls'"
          :hotkeys="host.hotkeys"
          :layer-label-keys="host.layerLabelKeys"
        />

        <SettingsPlayersPanel
          v-else-if="activeTab === 'players' && repo && delve"
          :host="host"
          :repo="repo"
          :delve="delve"
          :world="world"
          @invite="emit('invite')"
        />

        <SettingsPermissionsPanel
          v-else-if="activeTab === 'permissions'"
          :world-settings="host.worldSettings"
          :readonly="!isGm"
        />

        <SettingsDeveloperPanel
          v-else-if="activeTab === 'developer'"
          :host="host"
          :app-prefs="appPrefs"
          @launch-demo="emit('launchDemo', $event)"
        />
      </div>
    </DuiTabs>
  </DuiDialog>
</template>

<style scoped>
.settings-tabs {
  flex: 1;
  min-height: 0;
}

.settings-tabs :deep(> .panel) {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 0 var(--dui-space-2) 0 var(--dui-space-5);
}

.tab-body {
  padding-bottom: var(--dui-space-4);
}

.system-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.system-head {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

.system-name {
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
}

.note {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}
</style>
