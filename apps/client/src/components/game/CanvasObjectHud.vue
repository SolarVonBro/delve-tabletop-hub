<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';

/** Foundry `TileHUD` and `DrawingHUD`: buttons around a tile or a drawing. */
const props = defineProps<{
  bounds: { x: number; y: number; width: number; height: number };
  elevation: number;
  hidden: boolean;
  locked: boolean;
  /** Whether the video of the tile runs; `null` if it has none. */
  playing: boolean | null;
  viewportWidth: number;
  viewportHeight: number;
}>();

const emit = defineEmits<{
  'commit-elevation': [elevation: number];
  sort: [toFront: boolean];
  toggle: [field: 'hidden' | 'locked'];
  play: [on: boolean];
}>();

const { t } = useI18n();

const draft = ref('');
watch(
  () => props.elevation,
  (elevation) => {
    draft.value = String(elevation);
  },
  { immediate: true },
);

/** `+5` and `-5` change the elevation, a bare number sets it. */
function commitElevation(): void {
  const text = draft.value.trim();
  const typed = Number(text);
  const relative = text.startsWith('+');
  if (text !== '' && Number.isFinite(typed)) {
    emit('commit-elevation', relative ? props.elevation + typed : typed);
  }
  draft.value = String(props.elevation);
}

/** Room for the buttons beside a tile that is larger than the screen. */
const SIDE = 84;
const TOP = 60;
const BOTTOM = 130;

const place = computed(() => {
  const { x, y, width, height } = props.bounds;
  const keep = (value: number, from: number, to: number): number =>
    Math.min(Math.max(value, from), Math.max(from, to));
  const left = keep(x, SIDE, props.viewportWidth - SIDE);
  const right = keep(x + width, left, props.viewportWidth - SIDE);
  const top = keep(y, TOP, props.viewportHeight - BOTTOM);
  const bottom = keep(y + height, top, props.viewportHeight - BOTTOM);
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${right - left}px`,
    height: `${bottom - top}px`,
  };
});
</script>

<template>
  <div class="object-hud" :style="place" data-testid="object-hud">
    <div class="hud-col hud-col-left">
      <label v-tooltip="t('game.hud.elevation')" class="elev-box">
        <DuiIcon name="arrow-up" :size="11" />
        <input
          v-model="draft"
          type="text"
          inputmode="numeric"
          :aria-label="t('game.hud.elevation')"
          data-testid="object-hud-elevation"
          @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          @change="commitElevation"
        />
      </label>
      <button
        v-tooltip="t('game.hud.bringToFront')"
        type="button"
        class="hud-btn"
        :aria-label="t('game.hud.bringToFront')"
        data-testid="object-hud-front"
        @click="emit('sort', true)"
      >
        <DuiIcon name="chevrons-up" :size="16" />
      </button>
      <button
        v-tooltip="t('game.hud.sendToBack')"
        type="button"
        class="hud-btn"
        :aria-label="t('game.hud.sendToBack')"
        data-testid="object-hud-back"
        @click="emit('sort', false)"
      >
        <DuiIcon name="chevrons-down" :size="16" />
      </button>
    </div>
    <div class="hud-col hud-col-right">
      <button
        v-tooltip="t('game.context.toggleHidden')"
        type="button"
        class="hud-btn"
        :class="{ active: hidden }"
        :aria-pressed="hidden"
        :aria-label="t('game.context.toggleHidden')"
        data-testid="object-hud-hidden"
        @click="emit('toggle', 'hidden')"
      >
        <DuiIcon :name="hidden ? 'eye-off' : 'eye'" :size="16" />
      </button>
      <button
        v-tooltip="t(locked ? 'game.objectHud.unlock' : 'game.objectHud.lock')"
        type="button"
        class="hud-btn"
        :class="{ active: locked }"
        :aria-pressed="locked"
        :aria-label="t(locked ? 'game.objectHud.unlock' : 'game.objectHud.lock')"
        data-testid="object-hud-locked"
        @click="emit('toggle', 'locked')"
      >
        <DuiIcon :name="locked ? 'lock' : 'lock-open'" :size="16" />
      </button>
      <button
        v-if="playing !== null"
        v-tooltip="t(playing ? 'game.objectHud.pause' : 'game.objectHud.play')"
        type="button"
        class="hud-btn"
        :class="{ active: playing }"
        :aria-pressed="playing"
        :aria-label="t(playing ? 'game.objectHud.pause' : 'game.objectHud.play')"
        data-testid="object-hud-play"
        @click="emit('play', !playing)"
      >
        <DuiIcon :name="playing ? 'pause' : 'play'" :size="16" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.object-hud {
  position: absolute;
  z-index: 24;
  pointer-events: none;
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}

.hud-col {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 4px;
  pointer-events: auto;
}

.hud-col-left {
  right: calc(100% + 12px);
  align-items: flex-end;
}

.hud-col-right {
  left: calc(100% + 12px);
}

.elev-box,
.hud-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-surface-grad);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
}

.elev-box {
  gap: 3px;
  height: 30px;
  padding: 0 5px;
  color: var(--dui-accent);
}

.elev-box input {
  width: 34px;
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--dui-text);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}

.elev-box input:focus {
  outline: none;
}

.elev-box:focus-within,
.hud-btn:hover {
  border-color: var(--dui-border-brass-strong);
}

.hud-btn {
  width: 34px;
  height: 34px;
  color: var(--dui-text-secondary);
  cursor: pointer;
}

.hud-btn:hover {
  color: var(--dui-text);
}

.hud-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft-strong);
  color: var(--dui-accent);
}
</style>
