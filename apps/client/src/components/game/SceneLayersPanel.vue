<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { CanvasToolMode, CanvasToolParams, SceneLayerId } from '@delve/engine';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import {
  isToolInUse,
  type LayerToolAction,
  type SceneLayerSpec,
  type SceneLayerToolSpec,
} from '../../state/sceneLayers';
import DarknessAdjuster from './DarknessAdjuster.vue';

const props = withDefaults(
  defineProps<{
    /** The layers this person may use. */
    layers: readonly SceneLayerSpec[];
    activeLayer: SceneLayerId;
    activeToolMode: CanvasToolMode;
    params: CanvasToolParams;
    /** Switches that are on. */
    toggles?: ReadonlySet<LayerToolAction>;
    darkness?: number;
    /** Hint cards with what a tool does; without them only its name is shown. */
    showClips?: boolean;
    /** The scene has map pins for this person: the button of their layer says so. */
    hasPins?: boolean;
  }>(),
  {
    toggles: () => new Set<LayerToolAction>(),
    darkness: 0,
    showClips: true,
    hasPins: false,
  },
);

const emit = defineEmits<{
  'select-layer': [layerId: SceneLayerId];
  'select-tool': [tool: SceneLayerToolSpec];
  'trigger-action': [action: LayerToolAction];
  'preview-darkness': [level: number];
  'set-darkness': [level: number];
}>();

const { t } = useI18n();

const visibleTools = computed(
  () => props.layers.find((layer) => layer.id === props.activeLayer)?.tools ?? [],
);
/** More rows would reach the list of players below the panel. */
const MAX_ROWS = 10;
const toolColumns = computed((): (readonly SceneLayerToolSpec[])[] => {
  const tools = visibleTools.value;
  if (tools.length <= MAX_ROWS) return [tools];
  const own = tools.filter((tool) => tool.own);
  const foundry = tools.filter((tool) => !tool.own);
  return foundry.length <= MAX_ROWS
    ? [foundry, own]
    : [foundry.slice(0, MAX_ROWS), [...foundry.slice(MAX_ROWS), ...own]];
});
/** Tools of Delve stand under a line, unless they have a column to themselves. */
const isFirstOwn = (column: readonly SceneLayerToolSpec[], index: number): boolean =>
  index > 0 && column[index]?.own === true && !column[index - 1]?.own;

const isToolActive = (tool: SceneLayerToolSpec): boolean =>
  tool.action
    ? props.toggles.has(tool.action)
    : isToolInUse(tool, { mode: props.activeToolMode, params: props.params });

function onToolClick(tool: SceneLayerToolSpec): void {
  hideClip();
  if (tool.action) emit('trigger-action', tool.action);
  else emit('select-tool', tool);
}

const isHinted = (layer: SceneLayerSpec): boolean => layer.id === 'notes' && props.hasPins;
const layerTooltip = (layer: SceneLayerSpec): string =>
  `${t(layer.labelKey)} (${layer.hotkey})${isHinted(layer) ? `. ${t('game.layers.hasPins')}` : ''}`;

// The hint card of the tool under the pointer
const CLIP_DELAY_MS = 450;
const clip = ref<{ tool: SceneLayerToolSpec; top: number } | null>(null);
let clipTimer: ReturnType<typeof setTimeout> | undefined;

const hasClip = (tool: SceneLayerToolSpec): boolean =>
  props.showClips && (tool.clip?.length ?? 0) > 0;

function showClip(tool: SceneLayerToolSpec, event: Event): void {
  clearTimeout(clipTimer);
  if (!hasClip(tool)) {
    clip.value = null;
    return;
  }
  const { offsetTop } = event.currentTarget as HTMLElement;
  clipTimer = setTimeout(
    () => {
      clip.value = { tool, top: offsetTop };
    },
    // Along the panel the cards follow at once
    clip.value ? 0 : CLIP_DELAY_MS,
  );
}

function hideClip(): void {
  clearTimeout(clipTimer);
  clip.value = null;
}

watch(() => props.activeLayer, hideClip);
onBeforeUnmount(() => clearTimeout(clipTimer));
</script>

<template>
  <aside class="layers-dock" :aria-label="t('game.layers.panelLabel')" data-tour="game-layers">
    <nav class="layer-col" :aria-label="t('game.layers.panelLabel')">
      <button
        v-for="layer in layers"
        :key="layer.id"
        v-tooltip="layerTooltip(layer)"
        type="button"
        class="rail-btn"
        :class="{ active: activeLayer === layer.id, hinted: isHinted(layer) }"
        :aria-label="t(layer.labelKey)"
        :aria-pressed="activeLayer === layer.id"
        :data-layer-id="layer.id"
        @click="emit('select-layer', layer.id)"
      >
        <DuiIcon :name="layer.icon" :size="16" />
        <span class="rail-label">{{ t(layer.labelKey) }}</span>
      </button>
    </nav>

    <div
      class="tool-col"
      role="toolbar"
      :aria-label="t('game.layers.toolsLabel')"
      @mouseleave="hideClip"
      @focusout="hideClip"
    >
      <div v-for="(column, at) in toolColumns" :key="at" class="tool-list">
        <template v-for="(tool, index) in column" :key="tool.id">
          <hr v-if="isFirstOwn(column, index)" class="own-line" />
          <button
            v-tooltip="hasClip(tool) ? '' : t(tool.labelKey)"
            type="button"
            class="rail-btn tool-btn"
            :class="{ active: isToolActive(tool), danger: tool.danger }"
            :aria-label="t(tool.labelKey)"
            :aria-pressed="isToolActive(tool)"
            :data-tool-id="tool.id"
            @click="onToolClick(tool)"
            @mouseenter="showClip(tool, $event)"
            @focus="showClip(tool, $event)"
          >
            <DuiIcon :name="tool.icon" :size="14" />
            <span class="tool-label">{{ t(tool.labelKey) }}</span>
          </button>
        </template>
      </div>

      <DarknessAdjuster
        v-if="activeLayer === 'lighting' && toggles.has('darknessAdjuster')"
        class="flyout"
        :level="darkness"
        @preview="emit('preview-darkness', $event)"
        @change="emit('set-darkness', $event)"
      />
      <div
        v-else-if="clip"
        class="flyout clip"
        :style="{ top: `${clip.top}px` }"
        role="tooltip"
        data-testid="tool-clip"
      >
        <strong>{{ t(clip.tool.labelKey) }}</strong>
        <dl>
          <div v-for="item in clip.tool.clip" :key="item">
            <dt>{{ t(`game.clips.${item}.name`) }}</dt>
            <dd>{{ t(`game.clips.${item}.how`) }}</dd>
          </div>
        </dl>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.rail-btn.hinted::after {
  content: '';
  position: absolute;
  top: 3px;
  right: 3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dui-accent);
  box-shadow: 0 0 0 2px var(--dui-panel);
}

.layers-dock {
  position: absolute;
  top: calc(var(--game-topbar-h, 44px) + 10px);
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

.tool-col {
  position: relative;
  flex-direction: row;
}

.tool-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tool-list + .tool-list {
  padding-left: 5px;
  border-left: 1px solid var(--dui-border-brass);
}

.own-line {
  width: 100%;
  margin: 2px 0;
  border: none;
  border-top: 1px solid var(--dui-border-brass);
}

.flyout {
  position: absolute;
  left: calc(100% + 8px);
}

.clip {
  width: 290px;
  padding: 10px 12px;
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  pointer-events: none;
}

.clip strong {
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
}

.clip dl {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 8px 0 0;
}

.clip dl > div {
  display: grid;
  grid-template-columns: 116px 1fr;
  gap: 8px;
}

.clip dt {
  color: var(--dui-text-muted);
}

.clip dd {
  margin: 0;
}

.rail-btn {
  position: relative;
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
