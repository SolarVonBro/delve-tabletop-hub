<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  DuiButton,
  DuiIcon,
  DuiNumberField,
  DuiSegmented,
  DuiTextField,
  useI18n,
  useWindows,
} from '@delve/ui';
import {
  calibrateGrid,
  gridSizeFromSpan,
  type GridCalibration,
  type LibraryFile,
} from '../../state/assetLibrary';

export interface SceneFromImageRequest {
  name: string;
  file: LibraryFile;
  width: number;
  height: number;
  grid: GridCalibration;
  distance: number;
}

export interface SceneFromImageHostApi {
  objectUrl: (hash: string) => Promise<string | null>;
  createScene: (req: SceneFromImageRequest) => void;
}

const props = defineProps<{
  host: SceneFromImageHostApi;
  file: LibraryFile;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const url = ref<string | null>(null);
const width = ref(props.file.width ?? 0);
const height = ref(props.file.height ?? 0);
const name = ref(props.file.name.replace(/\.[a-z0-9]+$/i, ''));
const mode = ref<'columns' | 'size'>('columns');
const columns = ref<number | null>(null);
const squareSize = ref<number | null>(100);
const offsetX = ref<number | null>(0);
const offsetY = ref<number | null>(0);
const distance = ref<number | null>(5);
const measuring = ref(false);
const spanSquares = ref<number | null>(3);
const measurePoints = ref<Array<{ x: number; y: number }>>([]);
const svgEl = ref<SVGSVGElement | null>(null);

onMounted(async () => {
  url.value = await props.host.objectUrl(props.file.hash);
  if ((!width.value || !height.value) && url.value) {
    const img = new Image();
    img.src = url.value;
    try {
      await img.decode();
      width.value = img.naturalWidth;
      height.value = img.naturalHeight;
    } catch {
      /* the preview stays empty; the inputs still work */
    }
  }
  if (width.value && columns.value === null)
    columns.value = Math.max(1, Math.round(width.value / 100));
});

const grid = computed<GridCalibration | null>(() => {
  if (!width.value || !height.value) return null;
  return calibrateGrid(width.value, height.value, {
    columns: mode.value === 'columns' ? (columns.value ?? undefined) : undefined,
    size: mode.value === 'size' ? (squareSize.value ?? undefined) : undefined,
    offsetX: offsetX.value ?? 0,
    offsetY: offsetY.value ?? 0,
  });
});

const modeOptions = computed(() => [
  { value: 'columns' as const, label: t('files.scene.byColumns') },
  { value: 'size' as const, label: t('files.scene.bySize') },
]);

function toImagePoint(ev: MouseEvent): { x: number; y: number } | null {
  const svg = svgEl.value;
  if (!svg || !width.value) return null;
  const rect = svg.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * width.value,
    y: ((ev.clientY - rect.top) / rect.height) * height.value,
  };
}

function onPreviewClick(ev: MouseEvent): void {
  if (!measuring.value) return;
  const p = toImagePoint(ev);
  if (!p) return;
  const pts = [...measurePoints.value, p].slice(-2);
  measurePoints.value = pts;
  if (pts.length === 2) {
    const size = gridSizeFromSpan(pts[0]!.x, pts[1]!.x, spanSquares.value ?? 1);
    if (size) {
      mode.value = 'size';
      squareSize.value = Math.round(size * 100) / 100;
      offsetX.value = Math.round(Math.min(pts[0]!.x, pts[1]!.x));
      offsetY.value = Math.round(pts[0]!.y);
    }
    measuring.value = false;
  }
}

function startMeasure(): void {
  measurePoints.value = [];
  measuring.value = true;
}

function create(): void {
  if (!grid.value) return;
  props.host.createScene({
    name: name.value.trim() || props.file.name,
    file: props.file,
    width: width.value,
    height: height.value,
    grid: grid.value,
    distance: distance.value && distance.value > 0 ? distance.value : 5,
  });
  void windows.close(props.windowId);
}
</script>

<template>
  <div class="sfi" data-testid="scene-from-image">
    <div class="sfi-preview" :class="{ 'is-measuring': measuring }">
      <svg
        v-if="url && width && height"
        ref="svgEl"
        :viewBox="`0 0 ${width} ${height}`"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        :aria-label="t('files.scene.previewLabel')"
        @click="onPreviewClick"
      >
        <defs v-if="grid">
          <pattern
            id="sfi-grid"
            patternUnits="userSpaceOnUse"
            :x="grid.offsetX"
            :y="grid.offsetY"
            :width="grid.size"
            :height="grid.size"
          >
            <path
              :d="`M ${grid.size} 0 L 0 0 0 ${grid.size}`"
              fill="none"
              stroke="#c9b07a"
              :stroke-width="Math.max(1, width / 700)"
              stroke-opacity="0.85"
            />
          </pattern>
        </defs>
        <image :href="url" x="0" y="0" :width="width" :height="height" />
        <rect v-if="grid" x="0" y="0" :width="width" :height="height" fill="url(#sfi-grid)" />
        <circle
          v-for="(p, i) in measurePoints"
          :key="i"
          :cx="p.x"
          :cy="p.y"
          :r="Math.max(4, width / 160)"
          fill="#e06f6f"
        />
      </svg>
      <DuiIcon v-else name="image" :size="42" />
    </div>

    <div class="sfi-form">
      <DuiTextField v-model="name" size="sm" :label="t('files.scene.name')" />
      <p class="sfi-dims">
        {{ t('files.scene.imageSize', { w: width || '—', h: height || '—' }) }}
      </p>
      <DuiSegmented
        v-model="mode"
        :options="modeOptions"
        :label="t('files.scene.gridMode')"
        size="sm"
        block
      />
      <DuiNumberField
        v-if="mode === 'columns'"
        v-model="columns"
        size="sm"
        :min="1"
        :max="400"
        :step="1"
        :label="t('files.scene.columns')"
        data-testid="scene-from-image-columns"
      />
      <DuiNumberField
        v-else
        v-model="squareSize"
        size="sm"
        :min="20"
        :max="400"
        :step="0.5"
        :label="t('files.scene.squareSize')"
        data-testid="scene-from-image-size"
      />
      <div class="sfi-row">
        <DuiNumberField v-model="offsetX" size="sm" :step="1" :label="t('files.scene.offsetX')" />
        <DuiNumberField v-model="offsetY" size="sm" :step="1" :label="t('files.scene.offsetY')" />
      </div>
      <div class="sfi-row">
        <DuiNumberField
          v-model="spanSquares"
          size="sm"
          :min="1"
          :max="50"
          :step="1"
          :label="t('files.scene.spanSquares')"
        />
        <DuiButton size="sm" variant="secondary" :disabled="!url" @click="startMeasure">
          <DuiIcon name="ruler" :size="14" />
          {{ t('files.scene.measure') }}
        </DuiButton>
      </div>
      <p class="sfi-hint">
        {{ measuring ? t('files.scene.measureHint') : t('files.scene.calibrationHint') }}
      </p>
      <DuiNumberField
        v-model="distance"
        size="sm"
        :min="0.5"
        :step="0.5"
        :label="t('files.scene.distance')"
      />
      <p v-if="grid" class="sfi-dims">
        {{ t('files.scene.result', { size: grid.size, cols: grid.columns, rows: grid.rows }) }}
      </p>
      <DuiButton
        variant="primary"
        size="sm"
        :disabled="!grid"
        data-testid="scene-from-image-create"
        @click="create"
      >
        {{ t('files.scene.create') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped>
.sfi {
  display: grid;
  grid-template-columns: 1fr 260px;
  gap: 12px;
  height: 100%;
  padding: 10px;
  box-sizing: border-box;
  min-height: 0;
}
.sfi-preview {
  display: grid;
  place-items: center;
  min-height: 0;
  border-radius: 8px;
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  overflow: hidden;
}
.sfi-preview svg {
  width: 100%;
  height: 100%;
}
.sfi-preview.is-measuring svg {
  cursor: crosshair;
}
.sfi-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: auto;
}
.sfi-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  align-items: end;
}
.sfi-dims,
.sfi-hint {
  margin: 0;
  font-size: 12px;
  color: var(--dui-text-muted);
}
</style>
