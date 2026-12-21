<script setup lang="ts">
import { computed } from 'vue';
import type { CanvasToolMode, CanvasToolParams, SceneLayerId, WallPresetType } from '@delve/engine';
import type {
  MeasuredTemplateDocument,
  SceneLevel,
  TileDocument,
  WallDocument,
} from '@delve/shared';
import { DuiIcon, useI18n } from '@delve/ui';

const props = defineProps<{
  isGm: boolean;
  activeLayer: SceneLayerId;
  activeToolMode: CanvasToolMode;
  params: CanvasToolParams;
  globalDarkness: number;
  globalLightEnabled: boolean;
  fogEnabled: boolean;
  dayHour: number;
  tokenSpeed: number;
  levels: readonly SceneLevel[];
  activeLevelId: string | null;
}>();

const emit = defineEmits<{
  'patch-params': [patch: Partial<CanvasToolParams>];
  'set-darkness': [value: number];
  'set-global-light': [enabled: boolean];
  'set-fog-enabled': [enabled: boolean];
  'set-day-hour': [hour: number];
  'set-token-speed': [speed: number];
  'select-level': [levelId: string | null];
}>();

const { t } = useI18n();

const wallPresets: readonly WallPresetType[] = [
  'normal',
  'terrain',
  'invisible',
  'ethereal',
  'window',
  'door',
  'secretDoor',
  'lockedDoor',
];

const wallDirs: readonly WallDocument['dir'][] = ['both', 'left', 'right'];
const templateTypes: readonly MeasuredTemplateDocument['t'][] = ['circle', 'cone', 'ray', 'rect'];
const occlusionModes: readonly TileDocument['occlusion']['mode'][] = [
  'none',
  'fade',
  'roof',
  'radial',
  'vision',
];

const showPolygonHint = computed(
  () => props.activeToolMode === 'drawPolygon' || props.activeToolMode === 'regionPolygon',
);

const snapLabel = computed(() => t('game.params.snap'));
</script>

<template>
  <div class="params-bar" role="toolbar" :aria-label="t('game.params.barLabel')">
    <label class="param-toggle">
      <input
        type="checkbox"
        :checked="params.snapToGrid"
        @change="emit('patch-params', { snapToGrid: ($event.target as HTMLInputElement).checked })"
      />
      <DuiIcon name="magnet" :size="13" />
      <span>{{ snapLabel }}</span>
    </label>

    <span class="sep" aria-hidden="true" />

    <!-- Floor / Level switcher when scene defines levels -->
    <template v-if="levels.length > 0">
      <label class="param-group">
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
      <span class="sep" aria-hidden="true" />
    </template>

    <!-- Measure layer parameters -->
    <template v-if="activeLayer === 'measure'">
      <label class="param-group">
        <span class="param-label">{{ t('game.params.templateType') }}</span>
        <select
          class="param-select"
          :value="params.templateType"
          @change="
            emit('patch-params', {
              templateType: ($event.target as HTMLSelectElement)
                .value as MeasuredTemplateDocument['t'],
            })
          "
        >
          <option v-for="tpl in templateTypes" :key="tpl" :value="tpl">
            {{ t(`game.params.templates.${tpl}`) }}
          </option>
        </select>
      </label>
      <label class="param-group">
        <span class="param-label">{{ t('game.params.speed') }}</span>
        <input
          class="param-num"
          type="number"
          min="5"
          max="120"
          step="5"
          :value="tokenSpeed"
          @input="emit('set-token-speed', Number(($event.target as HTMLInputElement).value) || 25)"
        />
      </label>
    </template>

    <!-- Walls layer parameters -->
    <template v-else-if="activeLayer === 'walls' && isGm">
      <label class="param-group">
        <span class="param-label">{{ t('game.params.wallPreset') }}</span>
        <select
          class="param-select"
          :value="params.wallPreset"
          @change="
            emit('patch-params', {
              wallPreset: ($event.target as HTMLSelectElement).value as WallPresetType,
            })
          "
        >
          <option v-for="preset in wallPresets" :key="preset" :value="preset">
            {{ t(`game.params.wallPresets.${preset}`) }}
          </option>
        </select>
      </label>
      <label class="param-group">
        <span class="param-label">{{ t('game.params.wallDir') }}</span>
        <select
          class="param-select"
          :value="params.wallDir"
          @change="
            emit('patch-params', {
              wallDir: ($event.target as HTMLSelectElement).value as WallDocument['dir'],
            })
          "
        >
          <option v-for="dir in wallDirs" :key="dir" :value="dir">
            {{ t(`game.params.wallDirs.${dir}`) }}
          </option>
        </select>
      </label>
    </template>

    <!-- Lighting & Fog layer parameters -->
    <template v-else-if="activeLayer === 'lighting' && isGm">
      <template v-if="activeToolMode === 'fogReveal' || activeToolMode === 'fogHide'">
        <label class="param-group">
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
      </template>
      <template v-else>
        <label class="param-group">
          <span class="param-label">{{ t('game.params.lightBright') }}</span>
          <input
            class="param-num"
            type="number"
            min="0"
            max="200"
            step="5"
            :value="params.lightBright"
            @input="
              emit('patch-params', {
                lightBright: Number(($event.target as HTMLInputElement).value) || 0,
              })
            "
          />
        </label>
        <label class="param-group">
          <span class="param-label">{{ t('game.params.lightDim') }}</span>
          <input
            class="param-num"
            type="number"
            min="0"
            max="300"
            step="5"
            :value="params.lightDim"
            @input="
              emit('patch-params', {
                lightDim: Number(($event.target as HTMLInputElement).value) || 0,
              })
            "
          />
        </label>
        <label class="param-group">
          <span class="param-label">{{ t('game.params.lightColor') }}</span>
          <input
            class="param-color"
            type="color"
            :value="params.lightColor"
            @input="emit('patch-params', { lightColor: ($event.target as HTMLInputElement).value })"
          />
        </label>
        <label v-if="activeToolMode === 'darknessPlace'" class="param-group">
          <span class="param-label">{{ t('game.params.darknessRank') }}</span>
          <input
            class="param-num"
            type="number"
            min="0"
            max="10"
            step="1"
            :value="params.lightDarknessRank"
            @input="
              emit('patch-params', {
                lightDarknessRank: Number(($event.target as HTMLInputElement).value) || 0,
              })
            "
          />
        </label>
      </template>

      <span class="sep" aria-hidden="true" />

      <label class="param-group">
        <span class="param-label">{{ t('game.params.globalDarkness') }}</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          :value="globalDarkness"
          @input="emit('set-darkness', Number(($event.target as HTMLInputElement).value))"
        />
        <span class="param-val">{{ `${Math.round(globalDarkness * 100)}%` }}</span>
      </label>

      <label class="param-group">
        <span class="param-label">{{ t('game.windows.scene.dayTime') }}</span>
        <input
          type="range"
          min="0"
          max="23.5"
          step="0.5"
          :value="dayHour"
          @input="emit('set-day-hour', Number(($event.target as HTMLInputElement).value))"
        />
        <span class="param-val">{{ `${Math.floor(dayHour)}:${dayHour % 1 ? '30' : '00'}` }}</span>
      </label>

      <label class="param-toggle">
        <input
          type="checkbox"
          :checked="globalLightEnabled"
          @change="emit('set-global-light', ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('game.params.globalLight') }}</span>
      </label>

      <label class="param-toggle">
        <input
          type="checkbox"
          :checked="fogEnabled"
          @change="emit('set-fog-enabled', ($event.target as HTMLInputElement).checked)"
        />
        <span>{{ t('game.params.fogEnabled') }}</span>
      </label>
    </template>

    <!-- Sounds layer parameters -->
    <template v-else-if="activeLayer === 'sounds' && isGm">
      <label class="param-group">
        <span class="param-label">{{ t('game.params.soundRadius') }}</span>
        <input
          class="param-num"
          type="number"
          min="5"
          max="200"
          step="5"
          :value="params.soundRadius"
          @input="
            emit('patch-params', {
              soundRadius: Number(($event.target as HTMLInputElement).value) || 20,
            })
          "
        />
      </label>
      <label class="param-group">
        <span class="param-label">{{ t('game.params.soundVolume') }}</span>
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          :value="params.soundVolume"
          @input="
            emit('patch-params', {
              soundVolume: Number(($event.target as HTMLInputElement).value),
            })
          "
        />
        <span class="param-val">{{ `${Math.round(params.soundVolume * 100)}%` }}</span>
      </label>
    </template>

    <!-- Tiles layer parameters -->
    <template v-else-if="activeLayer === 'tiles' && isGm">
      <label class="param-toggle">
        <input
          type="checkbox"
          :checked="params.tileOverhead"
          @change="
            emit('patch-params', { tileOverhead: ($event.target as HTMLInputElement).checked })
          "
        />
        <span>{{ t('game.params.tileRoof') }}</span>
      </label>
      <label v-if="params.tileOverhead" class="param-group">
        <span class="param-label">{{ t('game.params.tileOcclusion') }}</span>
        <select
          class="param-select"
          :value="params.tileOcclusionMode"
          @change="
            emit('patch-params', {
              tileOcclusionMode: ($event.target as HTMLSelectElement)
                .value as TileDocument['occlusion']['mode'],
            })
          "
        >
          <option v-for="m in occlusionModes" :key="m" :value="m">
            {{ t(`game.windows.tile.occlusionModes.${m}`) }}
          </option>
        </select>
      </label>
    </template>

    <!-- Drawings layer parameters -->
    <template v-else-if="activeLayer === 'drawings'">
      <label class="param-group">
        <span class="param-label">{{ t('game.params.strokeColor') }}</span>
        <input
          class="param-color"
          type="color"
          :value="params.drawStrokeColor"
          @input="
            emit('patch-params', { drawStrokeColor: ($event.target as HTMLInputElement).value })
          "
        />
      </label>
      <label class="param-group">
        <span class="param-label">{{ t('game.params.fillColor') }}</span>
        <input
          class="param-color"
          type="color"
          :value="params.drawFillColor"
          @input="
            emit('patch-params', { drawFillColor: ($event.target as HTMLInputElement).value })
          "
        />
      </label>
      <label class="param-group">
        <span class="param-label">{{ t('game.params.strokeWidth') }}</span>
        <input
          class="param-num"
          type="number"
          min="1"
          max="24"
          step="1"
          :value="params.drawStrokeWidth"
          @input="
            emit('patch-params', {
              drawStrokeWidth: Number(($event.target as HTMLInputElement).value) || 4,
            })
          "
        />
      </label>
      <label v-if="activeToolMode === 'drawText'" class="param-group">
        <span class="param-label">{{ t('game.params.textLabel') }}</span>
        <input
          class="param-text"
          type="text"
          :value="params.drawText"
          @input="emit('patch-params', { drawText: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <label class="param-toggle">
        <input
          type="checkbox"
          :checked="params.drawOverhead"
          @change="
            emit('patch-params', { drawOverhead: ($event.target as HTMLInputElement).checked })
          "
        />
        <span>{{ t('game.params.overhead') }}</span>
      </label>
    </template>

    <!-- Regions layer parameters -->
    <template v-else-if="activeLayer === 'regions' && isGm">
      <label class="param-group">
        <span class="param-label">{{ t('game.params.regionColor') }}</span>
        <input
          class="param-color"
          type="color"
          :value="params.regionColor"
          @input="emit('patch-params', { regionColor: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <label class="param-toggle">
        <input
          type="checkbox"
          :checked="params.regionHole"
          @change="
            emit('patch-params', { regionHole: ($event.target as HTMLInputElement).checked })
          "
        />
        <span>{{ t('game.params.regionHole') }}</span>
      </label>
    </template>

    <span v-if="showPolygonHint" class="param-hint">{{ t('game.params.polygonHint') }}</span>
  </div>
</template>

<style scoped>
.params-bar {
  position: absolute;
  top: var(--game-topbar-h, 44px);
  left: 0;
  right: 0;
  height: var(--game-params-h, 38px);
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  background: var(--dui-header-grad);
  border-bottom: 1px solid var(--dui-border-brass);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
  font-size: var(--dui-text-xs);
  color: var(--dui-text);
  overflow-x: auto;
  scrollbar-width: thin;
}

.param-group,
.param-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.param-toggle {
  cursor: pointer;
}

.param-label {
  color: var(--dui-text-muted);
}

.param-val {
  min-width: 32px;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.param-select,
.param-num,
.param-text {
  height: 26px;
  padding: 0 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}

.param-num {
  width: 58px;
}

.param-text {
  width: 140px;
}

.param-color {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: transparent;
  cursor: pointer;
}

.sep {
  width: 1px;
  height: 18px;
  background: var(--dui-border);
  flex: none;
}

.param-hint {
  margin-left: auto;
  color: var(--dui-text-muted);
  white-space: nowrap;
}
</style>
