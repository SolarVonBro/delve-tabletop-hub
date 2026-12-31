<script setup lang="ts">
import { computed } from 'vue';
import type { CanvasToolMode, CanvasToolParams } from '@delve/engine';
import type { SceneLevel } from '@delve/shared';
import { useI18n } from '@delve/ui';

/** What Foundry has no place for: the floors of the scene and the fog brush. */
const props = defineProps<{
  activeToolMode: CanvasToolMode;
  params: CanvasToolParams;
  levels: readonly SceneLevel[];
  activeLevelId: string | null;
}>();

const emit = defineEmits<{
  'patch-params': [patch: Partial<CanvasToolParams>];
  'select-level': [levelId: string | null];
}>();

const { t } = useI18n();

const hasBrush = computed(
  () => props.activeToolMode === 'fogReveal' || props.activeToolMode === 'fogHide',
);
</script>

<template>
  <div
    v-if="levels.length > 0 || hasBrush"
    class="params-bar"
    role="toolbar"
    :aria-label="t('game.params.barLabel')"
    data-testid="tool-params"
  >
    <label v-if="levels.length > 0" class="param-group">
      <span class="param-label">{{ t('game.params.level') }}</span>
      <select
        class="param-select"
        :value="activeLevelId ?? ''"
        @change="emit('select-level', ($event.target as HTMLSelectElement).value || null)"
      >
        <option value="">{{ t('game.params.allLevels') }}</option>
        <option v-for="lvl in levels" :key="lvl.id" :value="lvl.id">
          {{ `${lvl.name} (${lvl.bottom}–${lvl.top})` }}
        </option>
      </select>
    </label>
    <label v-if="hasBrush" class="param-group">
      <span class="param-label">{{ t('game.params.fogRadius') }}</span>
      <input
        type="range"
        min="32"
        max="500"
        step="16"
        :value="params.fogBrushRadiusPx"
        @input="
          emit('patch-params', {
            fogBrushRadiusPx: Number(($event.target as HTMLInputElement).value),
          })
        "
      />
      <span class="param-val">{{ params.fogBrushRadiusPx }}</span>
    </label>
  </div>
</template>

<style scoped>
.params-bar {
  position: absolute;
  top: calc(var(--game-topbar-h, 44px) + 10px);
  right: 12px;
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 16px;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}

.param-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.param-label {
  color: var(--dui-text-muted);
}

.param-val {
  min-width: 32px;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.param-select {
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}
</style>
