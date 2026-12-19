<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { PerformanceProfile } from '@delve/shared';
import {
  Dice3dTrayController,
  renderDiceTrayFrame,
  type Dice3dThemeId,
  type DiceRollSpec,
} from '@delve/engine';

const props = defineProps<{
  profile: PerformanceProfile;
  theme: Dice3dThemeId;
}>();

const emit = defineEmits<{
  (e: 'sleepChange', sleeping: boolean): void;
  (e: 'settled', totalCount: number): void;
}>();

const canvasEl = ref<HTMLCanvasElement | null>(null);
const sleeping = ref(true);

const tray = new Dice3dTrayController({
  profile: props.profile,
  defaultTheme: props.theme,
  onSettle: (results) => emit('settled', results.length),
  onSleepChange: (isSleeping) => {
    sleeping.value = isSleeping;
    emit('sleepChange', isSleeping);
    if (isSleeping) {
      stopLoop();
      clearCanvas();
    }
  },
});

let rafId: number | null = null;
let lastTs = 0;

function syncSize(): void {
  const c = canvasEl.value;
  if (!c) return;
  const w = c.clientWidth || window.innerWidth;
  const h = c.clientHeight || window.innerHeight;
  const dpr = props.profile === 'eco' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
  c.width = Math.max(1, Math.floor(w * dpr));
  c.height = Math.max(1, Math.floor(h * dpr));
  const ctx = c.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  tray.resize(w, h);
}

function clearCanvas(): void {
  const c = canvasEl.value;
  const ctx = c?.getContext('2d');
  if (c && ctx) {
    ctx.clearRect(0, 0, c.clientWidth || c.width, c.clientHeight || c.height);
  }
}

function stopLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function tick(now: number): void {
  const dt = lastTs > 0 ? (now - lastTs) / 1000 : 1 / 60;
  lastTs = now;

  const awake = tray.step(dt, now);
  const c = canvasEl.value;
  const ctx = c?.getContext('2d');
  if (c && ctx) {
    renderDiceTrayFrame(
      ctx,
      c.clientWidth || c.width,
      c.clientHeight || c.height,
      tray.getDice(),
      props.profile,
    );
  }

  if (awake) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = null;
  }
}

function rollDice(specs: readonly DiceRollSpec[]): void {
  if (specs.length === 0) return;
  syncSize();
  tray.setProfile(props.profile);
  tray.setDefaultTheme(props.theme);
  tray.roll(specs);
  if (rafId === null) {
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

watch(
  () => props.profile,
  (next) => {
    tray.setProfile(next);
    if (!tray.isSleeping()) syncSize();
  },
);

watch(
  () => props.theme,
  (next) => {
    tray.setDefaultTheme(next);
  },
);

onMounted(() => {
  window.addEventListener('resize', syncSize);
});

onUnmounted(() => {
  window.removeEventListener('resize', syncSize);
  stopLoop();
  tray.sleep();
});

defineExpose({ rollDice });
</script>

<template>
  <canvas v-show="!sleeping" ref="canvasEl" class="dice3d-overlay" />
</template>

<style scoped>
.dice3d-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 28;
}
</style>
