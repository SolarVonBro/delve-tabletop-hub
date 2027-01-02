<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTabs,
  useI18n,
  useWindows,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import { LIGHT_COLORATION_TECHNIQUES } from '@delve/engine';
import {
  lightAnimationsFor,
  type AmbientLightDocument,
  type LightAnimationType,
} from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('basic');

const light = computed<AmbientLightDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getLights().find((l) => l.id === props.objectId) ?? null;
});

const tabs = computed<TabItem[]>(() => [
  { id: 'basic', label: t('game.windows.light.tabs.basic'), icon: 'sun' },
  { id: 'animation', label: t('game.windows.light.tabs.animation'), icon: 'sparkles' },
  { id: 'advanced', label: t('game.windows.light.tabs.advanced'), icon: 'sliders-horizontal' },
]);

const colorationOptions = computed<SelectOption<number>[]>(() =>
  LIGHT_COLORATION_TECHNIQUES.map(({ id, key }) => ({
    value: id,
    label: t(`game.windows.light.colorations.${key}`),
  })),
);

const animOptions = computed<SelectOption<LightAnimationType>[]>(() =>
  lightAnimationsFor(light.value?.config.negative === true).map((type) => ({
    value: type,
    label: t(`game.windows.light.animations.${type}`),
  })),
);

function patchLight(
  patch: Parameters<SceneEditorContext['engine']['updateLight']>[1],
  coalesceKey?: string,
): void {
  props.editor.engine.updateLight(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

/** A light and a darkness have animations of their own. */
function setNegative(negative: boolean): void {
  if (!light.value) return;
  const { animation } = light.value.config;
  const type = lightAnimationsFor(negative).includes(animation.type) ? animation.type : 'none';
  patchLight({ config: { negative, animation: { ...animation, type } } });
}
</script>

<template>
  <div v-if="light" class="cfg-win">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.windows.light.title')">
      <div v-if="activeTab === 'basic'" class="cfg-stack">
        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="Math.round(light.x)"
            :label="t('game.windows.light.x')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchLight({ x: $event }, 'lt:x')"
          />
          <DuiNumberField
            :model-value="Math.round(light.y)"
            :label="t('game.windows.light.y')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchLight({ y: $event }, 'lt:y')"
          />
          <DuiNumberField
            :model-value="light.elevation"
            :label="t('game.windows.light.elevation')"
            :step="5"
            size="sm"
            @update:model-value="$event !== null && patchLight({ elevation: $event }, 'lt:el')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="light.config.bright"
            :label="t('game.windows.light.bright')"
            :min="0"
            :max="300"
            :step="5"
            size="sm"
            @update:model-value="
              $event !== null && patchLight({ config: { bright: $event } }, 'lt:br')
            "
          />
          <DuiNumberField
            :model-value="light.config.dim"
            :label="t('game.windows.light.dim')"
            :min="0"
            :max="400"
            :step="5"
            size="sm"
            @update:model-value="
              $event !== null && patchLight({ config: { dim: $event } }, 'lt:dim')
            "
          />
          <DuiNumberField
            :model-value="light.config.angle"
            :label="t('game.windows.light.angle')"
            :min="15"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="
              $event !== null && patchLight({ config: { angle: $event } }, 'lt:ang')
            "
          />
          <DuiNumberField
            :model-value="Math.round(light.rotation)"
            :label="t('game.windows.light.rotation')"
            :min="0"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="$event !== null && patchLight({ rotation: $event }, 'lt:rot')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="light.config.color ?? '#f5b864'"
            :label="t('game.windows.light.color')"
            :presets="['#f5b864', '#ffd89b', '#79c2ff', '#a8ff9e', '#d58cff', '#120a24']"
            @update:model-value="patchLight({ config: { color: $event } }, 'lt:col')"
          />
          <DuiSlider
            :model-value="light.config.alpha"
            :label="t('game.windows.light.alpha')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="patchLight({ config: { alpha: $event } }, 'lt:alpha')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="light.config.negative"
            :label="t('game.windows.light.negative')"
            @update:model-value="setNegative"
          />
          <DuiSwitch
            :model-value="light.walls"
            :label="t('game.windows.light.walls')"
            @update:model-value="patchLight({ walls: $event })"
          />
          <DuiNumberField
            :model-value="light.config.priority"
            :label="t('game.windows.light.priority')"
            :hint="t('game.windows.light.priorityHint')"
            :min="0"
            :step="1"
            size="sm"
            data-testid="light-priority"
            @update:model-value="
              $event !== null && patchLight({ config: { priority: Math.round($event) } }, 'lt:pri')
            "
          />
          <DuiNumberField
            :model-value="light.config.darknessRank"
            :label="t('game.windows.light.darknessRank')"
            :min="0"
            :max="10"
            :step="1"
            size="sm"
            @update:model-value="
              $event !== null && patchLight({ config: { darknessRank: $event } })
            "
          />
        </div>
        <div class="cfg-grid-2">
          <DuiSlider
            :model-value="light.config.darkness.min"
            :label="t('game.windows.light.darknessMin')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="
              patchLight(
                { config: { darkness: { ...light.config.darkness, min: $event } } },
                'lt:dmin',
              )
            "
          />
          <DuiSlider
            :model-value="light.config.darkness.max"
            :label="t('game.windows.light.darknessMax')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="
              patchLight(
                { config: { darkness: { ...light.config.darkness, max: $event } } },
                'lt:dmax',
              )
            "
          />
        </div>
        <DuiSwitch
          :model-value="light.hidden"
          :label="t('game.windows.light.hidden')"
          @update:model-value="patchLight({ hidden: $event })"
        />
      </div>

      <div v-else-if="activeTab === 'animation'" class="cfg-stack">
        <DuiSelect
          :model-value="light.config.animation.type"
          :options="animOptions"
          :label="t('game.windows.light.animType')"
          size="sm"
          @update:model-value="
            patchLight({ config: { animation: { ...light.config.animation, type: $event } } })
          "
        />
        <p v-if="light.config.animation.type === 'reactivepulse'" class="cfg-hint">
          {{ t('game.windows.light.animSoundHint') }}
        </p>
        <DuiSlider
          :model-value="light.config.animation.speed"
          :label="t('game.windows.light.animSpeed')"
          :min="0"
          :max="10"
          :step="1"
          @update:model-value="
            patchLight(
              { config: { animation: { ...light.config.animation, speed: $event } } },
              'lt:spd',
            )
          "
        />
        <DuiSlider
          :model-value="light.config.animation.intensity"
          :label="t('game.windows.light.animIntensity')"
          :min="0"
          :max="10"
          :step="1"
          @update:model-value="
            patchLight(
              { config: { animation: { ...light.config.animation, intensity: $event } } },
              'lt:int',
            )
          "
        />
        <DuiSwitch
          :model-value="light.config.animation.reverse"
          :label="t('game.windows.light.animReverse')"
          @update:model-value="
            patchLight({ config: { animation: { ...light.config.animation, reverse: $event } } })
          "
        />
      </div>

      <div v-else-if="activeTab === 'advanced'" class="cfg-stack">
        <DuiSwitch
          :model-value="light.vision"
          :label="t('game.windows.light.vision')"
          :description="t('game.windows.light.visionHint')"
          :disabled="light.config.negative"
          @update:model-value="patchLight({ vision: $event })"
        />
        <DuiSelect
          :model-value="light.config.coloration"
          :options="colorationOptions"
          :label="t('game.windows.light.coloration')"
          size="sm"
          @update:model-value="patchLight({ config: { coloration: $event } })"
        />
        <DuiSlider
          :model-value="light.config.attenuation"
          :label="t('game.windows.light.attenuation')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="patchLight({ config: { attenuation: $event } }, 'lt:att')"
        />
        <DuiSlider
          :model-value="light.config.luminosity"
          :label="t('game.windows.light.luminosity')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="patchLight({ config: { luminosity: $event } }, 'lt:lum')"
        />
        <DuiSlider
          :model-value="light.config.saturation"
          :label="t('game.windows.light.saturation')"
          :min="-1"
          :max="1"
          :step="0.05"
          @update:model-value="patchLight({ config: { saturation: $event } }, 'lt:sat')"
        />
        <DuiSlider
          :model-value="light.config.contrast"
          :label="t('game.windows.light.contrast')"
          :min="-1"
          :max="1"
          :step="0.05"
          @update:model-value="patchLight({ config: { contrast: $event } }, 'lt:con')"
        />
        <DuiSlider
          :model-value="light.config.shadows"
          :label="t('game.windows.light.shadows')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="patchLight({ config: { shadows: $event } }, 'lt:shd')"
        />
      </div>
    </DuiTabs>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('light', objectId, windowId)"
      >
        {{ t('game.windows.deleteObject') }}
      </DuiButton>
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
