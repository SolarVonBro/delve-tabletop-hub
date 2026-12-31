<script setup lang="ts">
import { DuiIcon, useI18n } from '@delve/ui';

/** PF2e `SceneDarknessAdjuster`: shows the darkness while the thumb moves, keeps it when it is let go. */
defineProps<{ level: number }>();
const emit = defineEmits<{ preview: [level: number]; change: [level: number] }>();

const { t } = useI18n();
const levelOf = (event: Event): number => Number((event.target as HTMLInputElement).value);
</script>

<template>
  <label class="adjuster" data-testid="darkness-adjuster">
    <DuiIcon name="sun" :size="14" />
    <span class="track">
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        :value="level"
        :aria-label="t('game.tools.darknessAdjuster')"
        @input="emit('preview', levelOf($event))"
        @change="emit('change', levelOf($event))"
      />
      <!-- Bright light up to a quarter, darkness from three quarters on -->
      <span class="mark" style="left: 25%" />
      <span class="mark" style="left: 75%" />
    </span>
    <DuiIcon name="moon" :size="14" />
    <span class="value">{{ `${Math.round(level * 100)}%` }}</span>
  </label>
</template>

<style scoped>
.adjuster {
  /* Beside its button and clear of the bar at the top */
  top: 40px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  color: var(--dui-accent);
}

.track {
  position: relative;
  display: flex;
}

.track input {
  width: 200px;
  margin: 0;
  accent-color: var(--dui-accent);
}

.mark {
  position: absolute;
  top: 100%;
  width: 1px;
  height: 5px;
  background: var(--dui-text-muted);
  pointer-events: none;
}

.value {
  min-width: 34px;
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
</style>
