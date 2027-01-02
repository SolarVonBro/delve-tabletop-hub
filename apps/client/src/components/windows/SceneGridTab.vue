<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { GRID_STYLES, type GridStyle, type GridType, type SceneDocument } from '@delve/shared';
import type { ScenePatch } from './editorContext';

const props = defineProps<{ scene: SceneDocument }>();
const emit = defineEmits<{ patch: [patch: ScenePatch, coalesceKey?: string]; calibrate: [] }>();
const { t } = useI18n();

const grid = computed(() => props.scene.grid);
function patchGrid(patch: Partial<SceneDocument['grid']>, key?: string): void {
  emit('patch', { grid: { ...grid.value, ...patch } }, key && `scene:grid:${key}`);
}

const TYPES: readonly GridType[] = [
  'square',
  'gridless',
  'hex-odd-r',
  'hex-even-r',
  'hex-odd-q',
  'hex-even-q',
];
const typeOptions = computed<SelectOption<GridType>[]>(() =>
  TYPES.map((value) => ({ value, label: t(`game.windows.scene.gridTypes.${value}`) })),
);
const styleOptions = computed<SelectOption<GridStyle>[]>(() =>
  GRID_STYLES.map((value) => ({ value, label: t(`game.windows.scene.gridStyles.${value}`) })),
);
const diagonalOptions = computed<SelectOption<'5-10-5' | '5-5-5' | 'euclidean'>[]>(() =>
  (['5-10-5', '5-5-5', 'euclidean'] as const).map((value) => ({
    value,
    label: t(`game.windows.scene.diagonals.${value}`),
  })),
);
</script>

<template>
  <div class="cfg-grid-2">
    <DuiSelect
      :model-value="grid.type"
      :options="typeOptions"
      :label="t('game.windows.scene.gridType')"
      size="sm"
      @update:model-value="patchGrid({ type: $event })"
    />
    <DuiSelect
      :model-value="grid.diagonals"
      :options="diagonalOptions"
      :label="t('game.windows.scene.gridDiagonals')"
      size="sm"
      @update:model-value="patchGrid({ diagonals: $event })"
    />
  </div>
  <div class="cfg-grid-3">
    <DuiNumberField
      :model-value="grid.size"
      :label="t('game.windows.scene.gridSize')"
      :min="20"
      :max="500"
      :step="5"
      size="sm"
      @update:model-value="$event !== null && patchGrid({ size: $event }, 'size')"
    />
    <DuiNumberField
      :model-value="grid.distance"
      :label="t('game.windows.scene.gridDistance')"
      :min="1"
      :max="100"
      size="sm"
      @update:model-value="$event !== null && patchGrid({ distance: $event }, 'distance')"
    />
    <DuiTextField
      :model-value="grid.units"
      :label="t('game.windows.scene.gridUnits')"
      size="sm"
      @update:model-value="patchGrid({ units: $event }, 'units')"
    />
  </div>
  <div class="cfg-card" data-testid="scene-grid-offset">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.gridOffsetHeading') }}</span>
      <DuiButton variant="secondary" icon="grid-3x3" size="sm" @click="emit('calibrate')">
        {{ t('game.windows.scene.calibrateBtn') }}
      </DuiButton>
    </div>
    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="grid.offsetX"
        :label="t('game.windows.scene.gridOffsetX')"
        size="sm"
        @update:model-value="patchGrid({ offsetX: $event ?? 0 }, 'offsetX')"
      />
      <DuiNumberField
        :model-value="grid.offsetY"
        :label="t('game.windows.scene.gridOffsetY')"
        size="sm"
        @update:model-value="patchGrid({ offsetY: $event ?? 0 }, 'offsetY')"
      />
    </div>
  </div>
  <div class="cfg-card" data-testid="scene-grid-look">
    <div class="cfg-section-head">
      <span>{{ t('game.windows.scene.gridLookHeading') }}</span>
    </div>
    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="grid.style"
        :options="styleOptions"
        :label="t('game.windows.scene.gridStyle')"
        size="sm"
        @update:model-value="patchGrid({ style: $event })"
      />
      <DuiNumberField
        :model-value="grid.thickness"
        :label="t('game.windows.scene.gridThickness')"
        :min="0.5"
        :max="10"
        :step="0.5"
        size="sm"
        @update:model-value="$event !== null && patchGrid({ thickness: $event }, 'thickness')"
      />
      <DuiColorPicker
        :model-value="grid.color"
        :label="t('game.windows.scene.gridColor')"
        :presets="['#c9b07a', '#e6e4e0', '#000000', '#5fb878', '#6b9ed9']"
        @update:model-value="patchGrid({ color: $event }, 'color')"
      />
      <DuiSlider
        :model-value="grid.alpha"
        :label="t('game.windows.scene.gridAlpha')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="patchGrid({ alpha: $event }, 'alpha')"
      />
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
