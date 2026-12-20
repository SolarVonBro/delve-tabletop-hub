<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import {
  DuiButton,
  DuiNumberField,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
} from '@delve/ui';
import type { AmbientSoundDocument } from '@delve/shared';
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

const isPlaying = computed(() => soundPreview.playingId.value === props.objectId);

function patchSound(patch: Partial<AmbientSoundDocument>, coalesceKey?: string): void {
  props.editor.engine.updateSound(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function togglePreview(): void {
  if (!sound.value) return;
  if (isPlaying.value) {
    soundPreview.stop();
  } else {
    soundPreview.play(sound.value.id, sound.value.path, sound.value.volume);
  }
}

onBeforeUnmount(() => {
  if (isPlaying.value) soundPreview.stop();
});
</script>

<template>
  <div v-if="sound" class="cfg-win">
    <DuiTextField
      :model-value="sound.path"
      :label="t('game.windows.sound.path')"
      size="sm"
      @update:model-value="patchSound({ path: $event }, 'snd:path')"
    />

    <div class="cfg-row">
      <DuiButton
        variant="secondary"
        :icon="isPlaying ? 'pause' : 'play'"
        size="sm"
        @click="togglePreview"
      >
        {{ isPlaying ? t('game.windows.sound.previewStop') : t('game.windows.sound.previewPlay') }}
      </DuiButton>
    </div>

    <div class="cfg-grid-3">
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
        :model-value="sound.elevation"
        :label="t('game.windows.sound.elevation')"
        :step="5"
        size="sm"
        @update:model-value="$event !== null && patchSound({ elevation: $event }, 'snd:el')"
      />
    </div>

    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="sound.radius"
        :label="t('game.windows.sound.radius')"
        :min="5"
        :max="300"
        :step="5"
        size="sm"
        @update:model-value="$event !== null && patchSound({ radius: $event }, 'snd:rad')"
      />
      <DuiSlider
        :model-value="sound.volume"
        :label="t('game.windows.sound.volume')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="patchSound({ volume: $event }, 'snd:vol')"
      />
    </div>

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

    <div class="cfg-stack">
      <DuiSwitch
        :model-value="sound.repeat"
        :label="t('game.windows.sound.repeat')"
        @update:model-value="patchSound({ repeat: $event })"
      />
      <DuiSwitch
        :model-value="sound.walls"
        :label="t('game.windows.sound.walls')"
        @update:model-value="patchSound({ walls: $event })"
      />
      <DuiSwitch
        :model-value="sound.easing"
        :label="t('game.windows.sound.easing')"
        @update:model-value="patchSound({ easing: $event })"
      />
      <DuiSwitch
        :model-value="sound.hidden"
        :label="t('game.windows.sound.hidden')"
        @update:model-value="patchSound({ hidden: $event })"
      />
    </div>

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
