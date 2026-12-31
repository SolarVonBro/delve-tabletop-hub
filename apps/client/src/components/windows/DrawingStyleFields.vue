<script setup lang="ts">
import { computed } from 'vue';
import type { DrawingStyle } from '@delve/engine';
import {
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  useI18n,
  type SelectOption,
} from '@delve/ui';

/** The look of a drawing: of one that is there, or of those the person will draw. */
defineProps<{ look: DrawingStyle }>();
const emit = defineEmits<{ patch: [patch: Partial<DrawingStyle>, key: string] }>();

const { t } = useI18n();

const fillTypeOptions = computed<SelectOption<DrawingStyle['fillType']>[]>(() => [
  { value: 'none', label: t('game.windows.drawing.fillTypes.none') },
  { value: 'solid', label: t('game.windows.drawing.fillTypes.solid') },
  { value: 'pattern', label: t('game.windows.drawing.fillTypes.pattern') },
]);
</script>

<template>
  <div class="cfg-grid-2">
    <DuiColorPicker
      :model-value="look.strokeColor"
      :label="t('game.windows.drawing.strokeColor')"
      @update:model-value="emit('patch', { strokeColor: $event }, 'sc')"
    />
    <DuiNumberField
      :model-value="look.strokeWidth"
      :label="t('game.windows.drawing.strokeWidth')"
      :min="0"
      :max="32"
      :step="1"
      size="sm"
      @update:model-value="$event !== null && emit('patch', { strokeWidth: $event }, 'sw')"
    />
  </div>

  <DuiSlider
    :model-value="look.strokeAlpha"
    :label="t('game.windows.drawing.strokeAlpha')"
    :min="0"
    :max="1"
    :step="0.05"
    @update:model-value="emit('patch', { strokeAlpha: $event }, 'sa')"
  />

  <div class="cfg-grid-2">
    <DuiSelect
      :model-value="look.fillType"
      :options="fillTypeOptions"
      :label="t('game.windows.drawing.fillType')"
      size="sm"
      @update:model-value="emit('patch', { fillType: $event }, 'ft')"
    />
    <DuiColorPicker
      :model-value="look.fillColor"
      :label="t('game.windows.drawing.fillColor')"
      @update:model-value="emit('patch', { fillColor: $event }, 'fc')"
    />
  </div>

  <DuiSlider
    :model-value="look.fillAlpha"
    :label="t('game.windows.drawing.fillAlpha')"
    :disabled="look.fillType === 'none'"
    :min="0"
    :max="1"
    :step="0.05"
    @update:model-value="emit('patch', { fillAlpha: $event }, 'fa')"
  />

  <slot />

  <div class="cfg-grid-3">
    <DuiNumberField
      :model-value="look.fontSize"
      :label="t('game.windows.drawing.fontSize')"
      :min="8"
      :max="256"
      :step="2"
      size="sm"
      @update:model-value="$event !== null && emit('patch', { fontSize: $event }, 'fs')"
    />
    <DuiColorPicker
      :model-value="look.textColor"
      :label="t('game.windows.drawing.textColor')"
      @update:model-value="emit('patch', { textColor: $event }, 'tc')"
    />
    <DuiSwitch
      :model-value="look.overhead"
      :label="t('game.windows.drawing.overhead')"
      @update:model-value="emit('patch', { overhead: $event }, 'over')"
    />
  </div>
</template>

<style scoped src="./configWindow.css"></style>
