<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import {
  GRID_TYPES,
  PERFORMANCE_PROFILES,
  defaultI18n,
  type GridType,
  type PerformanceProfile,
} from '@delve/shared';
import {
  VttCanvasEngine,
  createBenchmark8kScene,
  type CalibrationResult,
  type CanvasToolMode,
  type RenderDiagnostics,
  type StatusIconLayout,
  type WallPresetType,
} from '@delve/engine';

const canvasHost = ref<HTMLElement | null>(null);
const engineRef = shallowRef<VttCanvasEngine | null>(null);
const diagnostics = shallowRef<RenderDiagnostics | null>(null);

const profile = ref<PerformanceProfile>('balanced');
const gridType = ref<GridType>('square');
const toolMode = ref<CanvasToolMode>('select');
const wallPreset = ref<WallPresetType>('normal');
const darknessPct = ref(45);
const fogEnabled = ref(true);
const sharedFog = ref(true);
const statusLayout = ref<StatusIconLayout>('grid');
const isGm = ref(true);
const theme = ref<'dark' | 'light'>('dark');
const showDiagnostics = ref(true);
const lastCalibrationText = ref('');

const GRID_LABELS: Record<GridType, string> = {
  square: 'Квадратная',
  'hex-odd-r': 'Гексы (гориз., нечёт)',
  'hex-even-r': 'Гексы (гориз., чёт)',
  'hex-odd-q': 'Гексы (верт., нечёт)',
  'hex-even-q': 'Гексы (верт., чёт)',
  gridless: 'Без сетки',
};

const TOOL_LABELS: Array<{ id: CanvasToolMode; label: string }> = [
  { id: 'select', label: 'Токены' },
  { id: 'walls', label: 'Стены' },
  { id: 'fogReveal', label: 'Туман +' },
  { id: 'fogHide', label: 'Туман −' },
  { id: 'calibrate', label: 'Калибратор 2т' },
];

const WALL_PRESETS: Array<{ id: WallPresetType; label: string }> = [
  { id: 'normal', label: 'Обычная' },
  { id: 'door', label: 'Дверь' },
  { id: 'secretDoor', label: 'Секретная' },
  { id: 'lockedDoor', label: 'Запертая' },
  { id: 'window', label: 'Окно' },
  { id: 'terrain', label: 'Ландшафт' },
  { id: 'invisible', label: 'Невидимая' },
  { id: 'ethereal', label: 'Эфирная' },
];

const vramMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBytes / (1024 * 1024)).toFixed(1) : '0.0',
);
const vramBudgetMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBudgetBytes / (1024 * 1024)).toFixed(0) : '64',
);

function onProfileChange(next: PerformanceProfile): void {
  profile.value = next;
  engineRef.value?.setProfile(next);
}

function onGridChange(next: GridType): void {
  gridType.value = next;
  engineRef.value?.setGridType(next);
}

function onToolChange(next: CanvasToolMode): void {
  toolMode.value = next;
  engineRef.value?.setToolMode(next);
}

function onWallPresetChange(next: WallPresetType): void {
  wallPreset.value = next;
  engineRef.value?.setWallPreset(next);
}

function onDarknessChange(val: number): void {
  darknessPct.value = val;
  engineRef.value?.setGlobalDarkness(val / 100);
}

function toggleFog(): void {
  fogEnabled.value = !fogEnabled.value;
  engineRef.value?.setFogEnabled(fogEnabled.value);
}

function toggleSharedFog(): void {
  sharedFog.value = !sharedFog.value;
  engineRef.value?.setSharedFog(sharedFog.value);
}

function resetFog(): void {
  engineRef.value?.resetFog();
}

function toggleRole(): void {
  isGm.value = !isGm.value;
  engineRef.value?.setViewerIsGm(isGm.value);
}

function toggleStatusLayout(): void {
  statusLayout.value = statusLayout.value === 'grid' ? 'radial' : 'grid';
  engineRef.value?.setStatusIconLayout(statusLayout.value);
}

function toggleTheme(): void {
  theme.value = theme.value === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme.value);
}

function fitScene(): void {
  engineRef.value?.fitToScene();
}

function flyToHero(): void {
  engineRef.value?.flyToToken('bench-token-01', 1.15);
}

function targetSelected(): void {
  engineRef.value?.toggleTargetSelected();
}

onMounted(async () => {
  document.documentElement.setAttribute('data-theme', theme.value);
  if (!canvasHost.value) return;

  const engine = markRaw(
    new VttCanvasEngine({
      container: canvasHost.value,
      initialProfile: profile.value,
      isGm: isGm.value,
      onDiagnostics: (stats) => {
        diagnostics.value = stats;
      },
      onGridCalibrated: (res: CalibrationResult) => {
        toolMode.value = 'select';
        lastCalibrationText.value = `${res.size}px (${res.offsetX}, ${res.offsetY})`;
      },
    }),
  );
  engineRef.value = engine;

  await engine.init();
  const demo = createBenchmark8kScene(50);
  engine.loadScene(demo.scene, { resourcesByTokenId: demo.resourcesByTokenId });
  diagnostics.value = engine.getDiagnostics();
});

onUnmounted(() => {
  engineRef.value?.destroy();
  engineRef.value = null;
});
</script>

<template>
  <div class="vtt-shell">
    <header class="vtt-toolbar">
      <div class="brand">
        <span class="brand-dot" />
        <strong>Delve Tabletop Hub</strong>
        <span class="badge">8K · BVH Свет/Туман</span>
      </div>

      <div class="controls">
        <div class="tool-group">
          <button
            v-for="tool in TOOL_LABELS"
            :key="tool.id"
            class="btn"
            :class="{ active: toolMode === tool.id }"
            @click="onToolChange(tool.id)"
          >
            {{ tool.label }}
          </button>
        </div>

        <label v-if="toolMode === 'walls'" class="control">
          <span>Тип:</span>
          <select
            :value="wallPreset"
            @change="
              onWallPresetChange(($event.target as HTMLSelectElement).value as WallPresetType)
            "
          >
            <option v-for="wp in WALL_PRESETS" :key="wp.id" :value="wp.id">
              {{ wp.label }}
            </option>
          </select>
        </label>

        <label class="control">
          <span>Профиль:</span>
          <select
            :value="profile"
            @change="
              onProfileChange(($event.target as HTMLSelectElement).value as PerformanceProfile)
            "
          >
            <option v-for="p in PERFORMANCE_PROFILES" :key="p" :value="p">
              {{ defaultI18n.t(`performance.${p}`) }}
            </option>
          </select>
        </label>

        <label class="control">
          <span>Сетка:</span>
          <select
            :value="gridType"
            @change="onGridChange(($event.target as HTMLSelectElement).value as GridType)"
          >
            <option v-for="g in GRID_TYPES" :key="g" :value="g">
              {{ GRID_LABELS[g] }}
            </option>
          </select>
        </label>

        <label class="control">
          <span>Тьма {{ darknessPct }}%:</span>
          <input
            type="range"
            min="0"
            max="100"
            :value="darknessPct"
            class="slider"
            @input="onDarknessChange(Number(($event.target as HTMLInputElement).value))"
          />
        </label>

        <button class="btn" :class="{ active: fogEnabled }" @click="toggleFog">Туман</button>
        <button class="btn" :class="{ active: sharedFog }" @click="toggleSharedFog">Общий</button>
        <button class="btn" @click="resetFog">Сброс тумана</button>
        <button class="btn" @click="fitScene">Вся карта</button>
        <button class="btn" @click="flyToHero">К герою</button>
        <button class="btn" @click="targetSelected">Цель (T)</button>
        <button class="btn" @click="toggleStatusLayout">
          Статусы: {{ statusLayout === 'grid' ? 'Сетка' : 'Радиус' }}
        </button>
        <button class="btn" @click="toggleRole">Вид: {{ isGm ? 'Мастер' : 'Игрок' }}</button>
        <button class="btn" @click="toggleTheme">
          {{ theme === 'dark' ? 'Светлая' : 'Тёмная' }}
        </button>
        <button
          class="btn"
          :class="{ active: showDiagnostics }"
          @click="showDiagnostics = !showDiagnostics"
        >
          Метрики
        </button>
      </div>
    </header>

    <div ref="canvasHost" class="canvas-stage" />

    <aside v-if="showDiagnostics && diagnostics" class="diag-panel">
      <div class="diag-header">
        <span>Диагностика Canvas</span>
        <span class="status-pill" :class="{ idle: diagnostics.isIdle }">
          {{ diagnostics.isIdle ? 'ПРОСТОЙ (0% GPU)' : 'АКТИВЕН' }}
        </span>
      </div>
      <div class="diag-grid">
        <span>Рендерер</span>
        <strong>
          {{ diagnostics.rendererType.toUpperCase() }} (DPR {{ diagnostics.resolution.toFixed(2) }})
        </strong>
        <span>Кадры / сек</span>
        <strong>{{ diagnostics.fps }} FPS (всего: {{ diagnostics.totalRenders }})</strong>
        <span>Время кадра</span>
        <strong>{{ diagnostics.lastFrameDurationMs.toFixed(2) }} мс</strong>
        <span>BVH Worker</span>
        <strong>{{ diagnostics.visibilityComputeMs.toFixed(2) }} мс</strong>
        <span>VRAM тайлов</span>
        <strong>{{ vramMb }} / {{ vramBudgetMb }} МБ</strong>
        <span>Тайлы (вид / кэш)</span>
        <strong>{{ diagnostics.visibleTiles }} / {{ diagnostics.cachedTiles }}</strong>
        <span>Стены / Свет</span>
        <strong>{{ diagnostics.wallCount }} / {{ diagnostics.lightCount }}</strong>
        <span>Туман открыто</span>
        <strong>{{ diagnostics.fogExploredPct }}%</strong>
        <span>Draw calls (оценка)</span>
        <strong>{{ diagnostics.drawCalls }}</strong>
        <span>Токены / выбр / цели</span>
        <strong>
          {{ diagnostics.tokenCount }} / {{ diagnostics.selectedTokenCount }} /
          {{ diagnostics.targetedTokenCount }}
        </strong>
      </div>
      <p v-if="lastCalibrationText" class="diag-hint">Калибровка: {{ lastCalibrationText }}</p>
      <p class="diag-hint">
        Клик по двери — открыть · ПКМ по двери (ГМ) — замок · ПКМ/Space — панорама · Shift — сквозь
        стены/без сетки · Esc — отмена
      </p>
    </aside>
  </div>
</template>

<style scoped>
.vtt-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--delve-bg);
}

.vtt-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  padding: 0.45rem 0.85rem;
  background: var(--delve-surface);
  border-bottom: 1px solid var(--delve-border);
  z-index: 10;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--delve-text);
  font-size: 0.88rem;
}

.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--delve-accent);
}

.badge {
  padding: 0.12rem 0.45rem;
  border-radius: 999px;
  border: 1px solid var(--delve-border);
  color: var(--delve-accent);
  font-size: 0.72rem;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem;
}

.tool-group {
  display: inline-flex;
  gap: 0.25rem;
  padding-right: 0.25rem;
  border-right: 1px solid var(--delve-border);
}

.control {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.76rem;
  color: var(--delve-text-muted);
}

.slider {
  width: 68px;
  accent-color: var(--delve-accent);
}

select,
.btn {
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  border: 1px solid var(--delve-border);
  border-radius: 6px;
  padding: 0.26rem 0.5rem;
  font-size: 0.76rem;
  cursor: pointer;
}

.btn:hover,
select:hover {
  border-color: var(--delve-accent);
}

.btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.canvas-stage {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
}

.diag-panel {
  position: absolute;
  right: 14px;
  bottom: 14px;
  width: 295px;
  padding: 0.7rem 0.85rem;
  background: color-mix(in srgb, var(--delve-surface) 92%, transparent);
  border: 1px solid var(--delve-border);
  border-radius: 10px;
  backdrop-filter: blur(8px);
  font-size: 0.75rem;
  color: var(--delve-text);
  z-index: 20;
}

.diag-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  font-weight: 600;
  color: var(--delve-accent);
}

.status-pill {
  padding: 0.1rem 0.42rem;
  border-radius: 999px;
  font-size: 0.66rem;
  background: rgba(201, 176, 122, 0.2);
  color: var(--delve-accent);
}

.status-pill.idle {
  background: rgba(121, 184, 130, 0.2);
  color: var(--delve-success);
}

.diag-grid {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.22rem 0.5rem;
}

.diag-grid span {
  color: var(--delve-text-muted);
}

.diag-hint {
  margin: 0.5rem 0 0;
  color: var(--delve-text-muted);
  font-size: 0.68rem;
  line-height: 1.35;
}
</style>
