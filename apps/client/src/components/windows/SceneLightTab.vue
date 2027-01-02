<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTabs,
  useI18n,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import { LIGHT_COLORATION_TECHNIQUES } from '@delve/engine';
import type { SceneAmbience, SceneDocument } from '@delve/shared';
import { isDarknessSynced } from '../../state/darknessSync';
import type { SceneEditorContext, ScenePatch } from './editorContext';

/** Darkness, light and colours of the scene (Foundry v13, tab «Lighting» with «Ambience»). */
const props = defineProps<{ scene: SceneDocument; editor: SceneEditorContext }>();
const emit = defineEmits<{
  patch: [patch: ScenePatch, coalesceKey?: string];
}>();

const { t } = useI18n();
const percent = (value: number): string => `${Math.round(value * 100)}%`;
const degrees = (value: number): string => `${Math.round(value)}°`;

const clockSyncs = computed(() => props.editor.getWorldClock?.().syncDarkness === true);
const synced = computed(() => isDarknessSynced(props.scene, { syncDarkness: clockSyncs.value }));
const syncOptions = computed<SelectOption<SceneDocument['syncDarkness']>[]>(() => {
  const enabled = t('game.windows.scene.sync.enabled');
  const disabled = t('game.windows.scene.sync.disabled');
  return [
    {
      value: 'default',
      label: t('game.windows.scene.sync.default', { value: clockSyncs.value ? enabled : disabled }),
    },
    { value: 'enabled', label: enabled },
    { value: 'disabled', label: disabled },
  ];
});

/** A rule of the game system in place of the switch and the range of the scene. */
const lightRule = computed(() => {
  void props.editor.revision.value;
  const rule = props.editor.getTokenSyncProvider?.()?.globalLight;
  const { tokenVision, flags } = props.scene;
  const scope = props.editor.getSceneFields?.()?.scope;
  return rule?.isManaged({ tokenVision, flags: (scope && flags[scope]) || {} }) ? rule : null;
});
const light = computed(() => props.scene.globalLight);

function patchLight(patch: Partial<SceneDocument['globalLight']>, coalesceKey?: string): void {
  emit('patch', { globalLight: { ...light.value, ...patch } }, coalesceKey);
}

const colorationOptions = computed<SelectOption<number>[]>(() =>
  LIGHT_COLORATION_TECHNIQUES.map(({ id, key }) => ({
    value: id,
    label: t(`game.windows.light.colorations.${key}`),
  })),
);
const LIGHT_LOOK = [
  { key: 'luminosity', min: 0 },
  { key: 'saturation', min: -1 },
  { key: 'contrast', min: -1 },
  { key: 'shadows', min: 0 },
] as const;

const hour = ref('base');
const hours = computed<TabItem[]>(() => [
  { id: 'base', label: t('game.windows.scene.ambience.base'), icon: 'sun' },
  { id: 'dark', label: t('game.windows.scene.ambience.dark'), icon: 'moon' },
]);
const shownHour = computed(() => (hour.value === 'dark' ? 'dark' : 'base'));
const ambience = computed(() => props.scene.environment[shownHour.value]);
const AMBIENCE_LOOK = [
  { key: 'intensity', min: 0 },
  { key: 'luminosity', min: -1 },
  { key: 'saturation', min: -1 },
  { key: 'shadows', min: 0 },
] as const;

function patchAmbience(key: keyof SceneAmbience, value: number): void {
  const { environment } = props.scene;
  const at = shownHour.value;
  emit(
    'patch',
    { environment: { ...environment, [at]: { ...environment[at], [key]: value } } },
    `scene:${at}:${key}`,
  );
}
</script>

<template>
  <div class="cfg-card" data-testid="scene-darkness">
    <DuiSlider
      :model-value="scene.darkness"
      :label="t('game.windows.scene.darkness')"
      :min="0"
      :max="1"
      :step="0.05"
      :format="percent"
      :disabled="scene.darknessLock || synced"
      @update:model-value="emit('patch', { darkness: $event }, 'scene:darkness')"
    />
    <div v-if="synced" class="cfg-row">
      <span class="cfg-hint">{{ t('game.windows.scene.sync.active') }}</span>
      <DuiButton
        v-if="editor.openWorldClockSettings"
        variant="ghost"
        size="sm"
        icon="settings"
        @click="editor.openWorldClockSettings()"
      >
        {{ t('game.clock.settingsTitle') }}
      </DuiButton>
    </div>
    <div class="cfg-grid-2">
      <DuiSwitch
        :model-value="scene.darknessLock"
        :label="t('game.windows.scene.darknessLock')"
        :description="t('game.windows.scene.darknessLockHint')"
        @update:model-value="emit('patch', { darknessLock: $event })"
      />
      <DuiSelect
        :model-value="scene.syncDarkness"
        :options="syncOptions"
        :label="t('game.windows.scene.sync.label')"
        :disabled="scene.darknessLock"
        size="sm"
        @update:model-value="emit('patch', { syncDarkness: $event })"
      />
    </div>
  </div>

  <div class="cfg-card" data-testid="scene-global-light">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.globalLight') }}</span>
      <DuiButton
        v-if="lightRule && editor.openSystemSettings"
        size="sm"
        variant="secondary"
        icon="settings"
        @click="editor.openSystemSettings()"
      >
        {{ t('game.windows.token.openAutomationSettings') }}
      </DuiButton>
    </div>
    <span v-if="lightRule" class="cfg-hint">{{ t('game.windows.scene.lightManaged') }}</span>
    <div class="cfg-grid-2">
      <DuiSwitch
        :model-value="lightRule ? true : light.enabled"
        :label="t('game.windows.scene.globalLightEnabled')"
        :disabled="lightRule !== null"
        @update:model-value="patchLight({ enabled: $event })"
      />
      <DuiSwitch
        :model-value="light.bright"
        :label="t('game.windows.scene.globalLightBright')"
        @update:model-value="patchLight({ bright: $event })"
      />
      <DuiSlider
        :model-value="lightRule ? 0 : light.darknessMin"
        :label="t('game.windows.scene.globalLightMin')"
        :min="0"
        :max="1"
        :step="0.05"
        :format="percent"
        :disabled="lightRule !== null"
        @update:model-value="
          patchLight(
            { darknessMin: $event, darknessMax: Math.max($event, light.darknessMax) },
            'scene:gl:min',
          )
        "
      />
      <DuiSlider
        :model-value="lightRule?.darknessMax ?? light.darknessMax"
        :label="t('game.windows.scene.globalLightMax')"
        :min="0"
        :max="1"
        :step="0.05"
        :format="percent"
        :disabled="lightRule !== null"
        @update:model-value="
          patchLight(
            { darknessMax: $event, darknessMin: Math.min($event, light.darknessMin) },
            'scene:gl:max',
          )
        "
      />
      <DuiColorPicker
        :model-value="light.color ?? '#ffffff'"
        :label="t('game.windows.light.color')"
        :presets="['#ffffff', '#ffd89b', '#79c2ff', '#a8ff9e', '#d58cff']"
        @update:model-value="
          patchLight({ color: $event === '#ffffff' ? null : $event }, 'scene:gl:color')
        "
      />
      <DuiSlider
        :model-value="light.alpha"
        :label="t('game.windows.scene.globalLightAlpha')"
        :min="0"
        :max="1"
        :step="0.05"
        :format="percent"
        :disabled="!light.color"
        @update:model-value="patchLight({ alpha: $event }, 'scene:gl:alpha')"
      />
    </div>
    <DuiSelect
      :model-value="light.coloration"
      :options="colorationOptions"
      :label="t('game.windows.light.coloration')"
      :disabled="!light.color"
      size="sm"
      @update:model-value="patchLight({ coloration: $event })"
    />
    <div class="cfg-grid-2">
      <DuiSlider
        v-for="{ key, min } in LIGHT_LOOK"
        :key="key"
        :model-value="light[key]"
        :label="t(`game.windows.scene.look.${key}`)"
        :min="min"
        :max="1"
        :step="0.05"
        :format="percent"
        @update:model-value="patchLight({ [key]: $event }, `scene:gl:${key}`)"
      />
    </div>
  </div>

  <div class="cfg-card" data-testid="scene-ambience">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.ambience.heading') }}</span>
    </div>
    <DuiSwitch
      :model-value="scene.environment.cycle"
      :label="t('game.windows.scene.ambience.cycle')"
      :description="t('game.windows.scene.ambience.cycleHint')"
      @update:model-value="emit('patch', { environment: { ...scene.environment, cycle: $event } })"
    />
    <DuiTabs v-model="hour" :tabs="hours" :label="t('game.windows.scene.ambience.heading')">
      <div class="cfg-grid-2 hour">
        <DuiSlider
          :model-value="ambience.hue"
          :label="t('game.windows.scene.look.hue')"
          :min="0"
          :max="360"
          :step="1"
          :format="degrees"
          @update:model-value="patchAmbience('hue', $event)"
        />
        <DuiSlider
          v-for="{ key, min } in AMBIENCE_LOOK"
          :key="key"
          :model-value="ambience[key]"
          :label="t(`game.windows.scene.look.${key}`)"
          :min="min"
          :max="1"
          :step="0.05"
          :format="percent"
          @update:model-value="patchAmbience(key, $event)"
        />
      </div>
    </DuiTabs>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.hour {
  padding-top: var(--dui-space-2);
}
</style>
