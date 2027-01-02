<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  pushToast,
  useI18n,
  useWindows,
} from '@delve/ui';
import { SOUND_EFFECT_TYPES, type AmbientSoundDocument, type SoundEffect } from '@delve/shared';
import { soundPreview } from '../../state/soundPreview';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const sound = computed<AmbientSoundDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getSounds().find((s) => s.id === props.objectId) ?? null;
});
const units = computed(() => {
  void props.editor.revision.value;
  return props.editor.engine.getCanvasLabels().distanceUnit;
});

const isPlaying = computed(() => soundPreview.playingId.value === props.objectId);

function patchSound(patch: Partial<AmbientSoundDocument>, coalesceKey?: string): void {
  props.editor.engine.updateSound(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

const EFFECT_SLOTS = ['base', 'muffled'] as const;
type EffectSlot = (typeof EFFECT_SLOTS)[number];
const effectOptions = computed(() =>
  SOUND_EFFECT_TYPES.map((type) => ({
    value: type,
    label: t(`game.windows.sound.effects.${type}`),
  })),
);
/** A sound that walls stop is never heard through one. */
const isLocked = (slot: EffectSlot): boolean => slot === 'muffled' && sound.value?.walls === true;

function patchEffect(slot: EffectSlot, patch: Partial<SoundEffect>, coalesceKey?: string): void {
  if (!sound.value) return;
  const { effects } = sound.value;
  patchSound({ effects: { ...effects, [slot]: { ...effects[slot], ...patch } } }, coalesceKey);
}

function pickFile(): void {
  props.editor.pickAsset?.('audio', (path) => patchSound({ path }));
}

function togglePreview(): void {
  if (!sound.value) return;
  if (isPlaying.value) soundPreview.stop();
  else {
    soundPreview.play(sound.value, () =>
      pushToast({ tone: 'danger', title: t('game.windows.sound.cannotPlay') }),
    );
  }
}

watch(sound, (now) => now && soundPreview.tune(now));
onBeforeUnmount(() => {
  if (isPlaying.value) soundPreview.stop();
});
</script>

<template>
  <div v-if="sound" class="cfg-win" data-testid="sound-config">
    <div class="cfg-pick-row">
      <DuiTextField
        :model-value="sound.path"
        :label="t('game.windows.sound.path')"
        size="sm"
        data-testid="sound-path"
        @update:model-value="patchSound({ path: $event.trim() }, 'snd:path')"
      />
      <div class="cfg-row">
        <DuiIconButton
          v-if="editor.pickAsset"
          icon="folder-open"
          size="sm"
          :label="t('files.pickFromLibrary')"
          @click="pickFile"
        />
        <DuiIconButton
          :icon="isPlaying ? 'square' : 'play'"
          size="sm"
          :disabled="!sound.path"
          :label="t(`game.windows.sound.${isPlaying ? 'previewStop' : 'previewPlay'}`)"
          @click="togglePreview"
        />
      </div>
    </div>
    <p v-if="!sound.path" class="cfg-hint">{{ t('game.windows.sound.needsFile') }}</p>

    <section class="cfg-card">
      <div class="cfg-section-head">{{ t('game.windows.sound.placement') }}</div>
      <div class="cfg-grid-2">
        <DuiNumberField
          :model-value="Math.round(sound.x)"
          :label="t('game.windows.sound.x')"
          :step="10"
          size="sm"
          @update:model-value="$event !== null && patchSound({ x: $event }, 'snd:x')"
        />
        <DuiNumberField
          :model-value="Math.round(sound.y)"
          :label="t('game.windows.sound.y')"
          :step="10"
          size="sm"
          @update:model-value="$event !== null && patchSound({ y: $event }, 'snd:y')"
        />
        <DuiNumberField
          :model-value="sound.radius"
          :label="`${t('game.windows.sound.radius')} (${units})`"
          :min="0"
          :step="5"
          size="sm"
          @update:model-value="$event !== null && patchSound({ radius: $event }, 'snd:rad')"
        />
        <DuiNumberField
          :model-value="sound.elevation"
          :label="`${t('game.windows.sound.elevation')} (${units})`"
          :step="5"
          size="sm"
          @update:model-value="$event !== null && patchSound({ elevation: $event }, 'snd:el')"
        />
      </div>
    </section>

    <section class="cfg-card">
      <DuiSlider
        :model-value="sound.volume"
        :label="t('game.windows.sound.volume')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="patchSound({ volume: $event }, 'snd:vol')"
      />
      <DuiSwitch
        :model-value="sound.easing"
        :label="t('game.windows.sound.easing')"
        :description="t('game.windows.sound.easingHint')"
        @update:model-value="patchSound({ easing: $event })"
      />
      <DuiSwitch
        :model-value="sound.walls"
        :label="t('game.windows.sound.walls')"
        :description="t('game.windows.sound.wallsHint')"
        @update:model-value="patchSound({ walls: $event })"
      />
    </section>

    <section class="cfg-card">
      <div class="cfg-section-head">{{ t('game.windows.sound.activation') }}</div>
      <DuiSwitch
        :model-value="sound.hidden"
        :label="t('game.windows.sound.hidden')"
        @update:model-value="patchSound({ hidden: $event })"
      />
      <div class="cfg-grid-2">
        <DuiSlider
          :model-value="sound.darkness.min"
          :label="t('game.windows.sound.darknessMin')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="
            patchSound({ darkness: { ...sound.darkness, min: $event } }, 'snd:dmin')
          "
        />
        <DuiSlider
          :model-value="sound.darkness.max"
          :label="t('game.windows.sound.darknessMax')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="
            patchSound({ darkness: { ...sound.darkness, max: $event } }, 'snd:dmax')
          "
        />
      </div>
    </section>

    <section class="cfg-card">
      <div class="cfg-section-head">{{ t('game.windows.sound.effectsHeading') }}</div>
      <div v-for="slot in EFFECT_SLOTS" :key="slot" class="cfg-grid-2">
        <DuiSelect
          :model-value="sound.effects[slot].type"
          :options="effectOptions"
          :label="t(`game.windows.sound.${slot}Effect`)"
          :disabled="isLocked(slot)"
          size="sm"
          @update:model-value="patchEffect(slot, { type: $event })"
        />
        <DuiSlider
          :model-value="sound.effects[slot].intensity"
          :label="t('game.windows.sound.effectIntensity')"
          :min="1"
          :max="10"
          :step="1"
          :disabled="isLocked(slot) || sound.effects[slot].type === 'none'"
          @update:model-value="patchEffect(slot, { intensity: $event }, `snd:${slot}`)"
        />
      </div>
      <p class="cfg-hint">{{ t('game.windows.sound.muffledHint') }}</p>
    </section>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('sound', objectId, windowId)"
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
