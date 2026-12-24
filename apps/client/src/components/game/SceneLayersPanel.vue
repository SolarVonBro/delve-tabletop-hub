<script setup lang="ts">
import { computed } from 'vue';
import type { CanvasToolMode, SceneLayerId } from '@delve/engine';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import {
  getVisibleSceneLayers,
  getVisibleToolsForLayer,
  type LayerToolAction,
  type SceneLayerToolSpec,
} from '../../state/sceneLayers';

const props = defineProps<{
  isGm: boolean;
  activeLayer: SceneLayerId;
  activeToolMode: CanvasToolMode;
  pathfindingEnabled: boolean;
  unconstrainedMovement?: boolean;
  showMapNotes?: boolean;
  overheadTilesMode?: boolean;
  globalLightEnabled?: boolean;
}>();

const emit = defineEmits<{
  'select-layer': [layerId: SceneLayerId];
  'select-tool': [mode: CanvasToolMode];
  'trigger-action': [action: LayerToolAction];
}>();

const { t } = useI18n();

const visibleLayers = computed(() => getVisibleSceneLayers(props.isGm));
const visibleTools = computed(() => getVisibleToolsForLayer(props.activeLayer, props.isGm));

function isToolActive(tool: SceneLayerToolSpec): boolean {
  if (tool.mode) return tool.mode === props.activeToolMode;
  if (tool.action === 'toggleUnconstrainedMovement') return Boolean(props.unconstrainedMovement);
  if (tool.action === 'togglePathfinding') return props.pathfindingEnabled;
  if (tool.action === 'toggleMapNotes') return Boolean(props.showMapNotes);
  if (tool.action === 'toggleOverheadTiles') return Boolean(props.overheadTilesMode);
  if (tool.action === 'toggleGlobalLight') return Boolean(props.globalLightEnabled);
  return false;
}

function onToolClick(tool: SceneLayerToolSpec): void {
  if (tool.mode) {
    emit('select-tool', tool.mode);
  } else if (tool.action) {
    emit('trigger-action', tool.action);
  }
}

function layerTooltip(labelKey: string, hotkey: string): string {
  return `${t(labelKey)} (${hotkey})`;
}
</script>

<template>
  <aside class="layers-dock" :aria-label="t('game.layers.panelLabel')" data-tour="game-layers">
    <nav class="layer-col" :aria-label="t('game.layers.panelLabel')">
      <button
        v-for="layer in visibleLayers"
        :key="layer.id"
        v-tooltip="layerTooltip(layer.labelKey, layer.hotkey)"
        type="button"
        class="rail-btn"
        :class="{ active: activeLayer === layer.id }"
        :aria-label="t(layer.labelKey)"
        :aria-pressed="activeLayer === layer.id"
        :data-layer-id="layer.id"
        @click="emit('select-layer', layer.id)"
      >
        <DuiIcon :name="layer.icon" :size="16" />
        <span class="rail-label">{{ t(layer.labelKey) }}</span>
      </button>
    </nav>

    <div class="tool-col" role="toolbar" :aria-label="t('game.layers.toolsLabel')">
      <button
        v-for="tool in visibleTools"
        :key="tool.id"
        v-tooltip="t(tool.labelKey)"
        type="button"
        class="rail-btn tool-btn"
        :class="{ active: isToolActive(tool), danger: tool.danger }"
        :aria-label="t(tool.labelKey)"
        :aria-pressed="isToolActive(tool)"
        :data-tool-id="tool.id"
        @click="onToolClick(tool)"
      >
        <DuiIcon :name="tool.icon" :size="14" />
        <span class="tool-label">{{ t(tool.labelKey) }}</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.layers-dock {
  position: absolute;
  top: calc(var(--game-topbar-h, 44px) + var(--game-params-h, 38px) + 10px);
  left: 10px;
  z-index: 22;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  pointer-events: none;
}

.layer-col,
.tool-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  pointer-events: auto;
}

.rail-btn {
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease;
}

.tool-btn {
  height: 27px;
  padding: 0 7px;
}

.rail-label,
.tool-label {
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 116px;
}

@media (max-width: 1180px) {
  .rail-label,
  .tool-label {
    display: none;
  }

  .rail-btn {
    width: 32px;
    padding: 0;
    justify-content: center;
  }
}

.rail-btn:hover {
  background: var(--dui-raised);
  color: var(--dui-text);
}

.rail-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-border-brass-strong);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
}

.rail-btn.danger:hover {
  color: var(--dui-danger);
  border-color: var(--dui-danger);
}
</style>
