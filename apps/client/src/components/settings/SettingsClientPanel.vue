<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiField,
  DuiIcon,
  DuiSlider,
  DuiSwitch,
  pushToast,
  useI18n,
  useWindows,
} from '@delve/ui';
import type { DesktopRuntime } from '../../desktop/runtime';
import {
  HEAVY_WINDOW_LIMIT_RANGE,
  type AppPreferencesController,
} from '../../state/appPreferences';
import AppSettingsSection from '../menu/AppSettingsSection.vue';
import SettingFieldList, { type SettingEntry } from './SettingFieldList.vue';
import type { GameSettingsHost } from './settingsHost';

const props = defineProps<{
  host: GameSettingsHost;
  appPrefs: AppPreferencesController;
  desktop: DesktopRuntime | null;
  appVersion: string;
}>();

const { t, n } = useI18n();
const windows = useWindows();

const volumePct = computed({
  get: () => Math.round(props.appPrefs.state.masterVolume * 100),
  set: (v: number) => props.appPrefs.patch({ masterVolume: v / 100 }),
});

const heavyLimit = computed({
  get: () => props.appPrefs.state.heavyWindowLimit,
  set: (v: number) => props.appPrefs.patch({ heavyWindowLimit: v }),
});

const showActionHud = computed({
  get: () => props.appPrefs.state.showActionHud,
  set: (v: boolean) => props.appPrefs.patch({ showActionHud: v }),
});

const showCheckDialogs = computed({
  get: () => props.appPrefs.state.showCheckDialogs,
  set: (v: boolean) => props.appPrefs.patch({ showCheckDialogs: v }),
});

const showDamageDialogs = computed({
  get: () => props.appPrefs.state.showDamageDialogs,
  set: (v: boolean) => props.appPrefs.patch({ showDamageDialogs: v }),
});

const showToolClips = computed({
  get: () => props.appPrefs.state.showToolClips,
  set: (v: boolean) => props.appPrefs.patch({ showToolClips: v }),
});
const showDicePanel = computed({
  get: () => props.appPrefs.state.showDicePanel,
  set: (v: boolean) => props.appPrefs.patch({ showDicePanel: v }),
});

/** Plugins' own per-device settings (scope `client`). */
const clientSettings = computed<SettingEntry[]>(() => {
  void props.host.worldSettings.revision.value;
  return props.host.registry.listSettings().filter((s) => s.scope === 'client' && !s.hidden);
});
const hudSettings = computed(() => clientSettings.value.filter((s) => s.key.startsWith('hud.')));
const chatSettings = computed(() => clientSettings.value.filter((s) => s.key.startsWith('chat')));
const moduleSettings = computed(() =>
  clientSettings.value.filter((s) => !/^(?:hud\.|chat)/.test(s.key)),
);

function setClientSetting(payload: { pluginId: string; key: string; value: unknown }): void {
  props.host.registry.setSetting(payload.pluginId, payload.key, payload.value);
}

function resetWindows(): void {
  windows.stack.forgetLayouts();
  pushToast({ tone: 'success', title: t('settings.client.resetWindowsDone') });
}
</script>

<template>
  <div class="client-panel">
    <p class="scope-note">
      <DuiIcon name="monitor" :size="14" />
      <span>{{ t('settings.scope.clientHint') }}</span>
    </p>

    <div class="group-card">
      <h2 class="group-title">
        <DuiIcon name="volume-2" :size="18" />
        <span>{{ t('settings.client.audioHeading') }}</span>
      </h2>
      <DuiField
        :label="t('settings.client.masterVolume')"
        :hint="t('settings.client.masterVolumeHint')"
        inline
      >
        <div class="slider-wrap">
          <DuiSlider
            v-model="volumePct"
            :min="0"
            :max="100"
            :step="5"
            :format="(v: number) => `${n(v)}%`"
          />
        </div>
      </DuiField>
    </div>

    <div class="group-card">
      <h2 class="group-title">
        <DuiIcon name="layers" :size="18" />
        <span>{{ t('settings.client.windowsHeading') }}</span>
      </h2>
      <DuiField
        :label="t('settings.client.heavyWindows')"
        :hint="t('settings.client.heavyWindowsHint')"
        inline
      >
        <div class="slider-wrap">
          <DuiSlider
            v-model="heavyLimit"
            :min="HEAVY_WINDOW_LIMIT_RANGE.min"
            :max="HEAVY_WINDOW_LIMIT_RANGE.max"
            :step="1"
          />
        </div>
      </DuiField>
      <DuiField
        :label="t('settings.client.showActionHud')"
        :hint="t('settings.client.showActionHudHint')"
        inline
      >
        <DuiSwitch v-model="showActionHud" />
      </DuiField>
      <DuiField
        :label="t('settings.client.showCheckDialogs')"
        :hint="t('settings.client.showCheckDialogsHint')"
        inline
      >
        <DuiSwitch v-model="showCheckDialogs" />
      </DuiField>
      <DuiField
        :label="t('settings.client.showDamageDialogs')"
        :hint="t('settings.client.showDamageDialogsHint')"
        inline
      >
        <DuiSwitch v-model="showDamageDialogs" />
      </DuiField>
      <DuiField
        :label="t('settings.client.showDicePanel')"
        :hint="t('settings.client.showDicePanelHint')"
        inline
      >
        <DuiSwitch v-model="showDicePanel" />
      </DuiField>
      <DuiField
        :label="t('settings.client.showToolClips')"
        :hint="t('settings.client.showToolClipsHint')"
        inline
      >
        <DuiSwitch v-model="showToolClips" />
      </DuiField>
      <DuiField
        :label="t('settings.client.resetWindows')"
        :hint="t('settings.client.resetWindowsHint')"
        inline
      >
        <DuiButton variant="secondary" size="sm" icon="undo-2" @click="resetWindows">
          {{ t('settings.client.resetWindows') }}
        </DuiButton>
      </DuiField>
    </div>

    <div v-if="hudSettings.length > 0" class="group-card" data-testid="hud-settings">
      <h2 class="group-title">
        <DuiIcon name="heart-pulse" :size="18" />
        <span>{{ t('game.hudSettings.heading') }}</span>
      </h2>
      <SettingFieldList :entries="hudSettings" @change="setClientSetting" />
    </div>

    <div v-if="chatSettings.length > 0" class="group-card" data-testid="chat-settings">
      <h2 class="group-title">
        <DuiIcon name="message-square" :size="18" />
        <span>{{ t('settings.world.chatHeading') }}</span>
      </h2>
      <SettingFieldList :entries="chatSettings" @change="setClientSetting" />
    </div>

    <div v-if="moduleSettings.length > 0" class="group-card">
      <h2 class="group-title">
        <DuiIcon name="puzzle" :size="18" />
        <span>{{ t('settings.client.moduleHeading') }}</span>
      </h2>
      <SettingFieldList :entries="moduleSettings" @change="setClientSetting" />
    </div>

    <AppSettingsSection
      embedded
      :app-prefs="appPrefs"
      :desktop="desktop"
      :app-version="appVersion"
    />
  </div>
</template>

<style scoped>
.client-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.scope-note {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.group-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  padding: var(--dui-space-5);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.group-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text);
}

.slider-wrap {
  max-width: 18rem;
}
</style>
