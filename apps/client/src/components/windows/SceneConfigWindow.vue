<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTabs,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import type { GridType, SceneDocument, SceneLevel } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('basic');
const dayHour = ref(12);

const scene = computed<SceneDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.getCurrentScene();
});

const tabs = computed<TabItem[]>(() => [
  { id: 'basic', label: t('game.windows.scene.tabs.basic'), icon: 'map' },
  { id: 'grid', label: t('game.windows.scene.tabs.grid'), icon: 'grid-3x3' },
  { id: 'lighting', label: t('game.windows.scene.tabs.lighting'), icon: 'sun' },
  { id: 'fog', label: t('game.windows.scene.tabs.fog'), icon: 'cloud-fog' },
  { id: 'audio', label: t('game.windows.scene.tabs.audio'), icon: 'music' },
  { id: 'levels', label: t('game.windows.scene.tabs.levels'), icon: 'layers' },
]);

const gridTypeOptions = computed<SelectOption<GridType>[]>(() => [
  { value: 'square', label: t('game.windows.scene.gridTypes.square') },
  { value: 'gridless', label: t('game.windows.scene.gridTypes.gridless') },
  { value: 'hex-odd-r', label: t('game.windows.scene.gridTypes.hex-odd-r') },
  { value: 'hex-even-r', label: t('game.windows.scene.gridTypes.hex-even-r') },
  { value: 'hex-odd-q', label: t('game.windows.scene.gridTypes.hex-odd-q') },
  { value: 'hex-even-q', label: t('game.windows.scene.gridTypes.hex-even-q') },
]);

const diagonalOptions = computed<SelectOption<'5-10-5' | '5-5-5' | 'euclidean'>[]>(() => [
  { value: '5-10-5', label: t('game.windows.scene.diagonals.5-10-5') },
  { value: '5-5-5', label: t('game.windows.scene.diagonals.5-5-5') },
  { value: 'euclidean', label: t('game.windows.scene.diagonals.euclidean') },
]);

const weatherOptions = computed<SelectOption<SceneDocument['weather']>[]>(() => [
  { value: 'none', label: t('game.windows.scene.weatherTypes.none') },
  { value: 'rain', label: t('game.windows.scene.weatherTypes.rain') },
  { value: 'snow', label: t('game.windows.scene.weatherTypes.snow') },
  { value: 'fog', label: t('game.windows.scene.weatherTypes.fog') },
  { value: 'leaves', label: t('game.windows.scene.weatherTypes.leaves') },
  { value: 'embers', label: t('game.windows.scene.weatherTypes.embers') },
]);

const playlistOptions = computed<SelectOption<string>[]>(() => {
  void props.editor.revision.value;
  return [
    { value: '', label: t('game.windows.none') },
    ...props.editor.getPlaylists().map((p) => ({ value: p.id, label: p.name })),
  ];
});

function patchScene(
  patch: Parameters<SceneEditorContext['engine']['updateSceneConfig']>[0],
  coalesceKey?: string,
): void {
  props.editor.engine.updateSceneConfig(patch);
  props.editor.commitSceneChange(t('game.history.sceneEdit'), coalesceKey);
}

function pickBackground(): void {
  props.editor.pickAsset?.('image', (ref) => {
    if (!scene.value) return;
    patchScene({
      background: { ...scene.value.background, src: ref, assetHash: ref.slice('asset:'.length) },
    });
    props.editor.refreshSceneBackground?.();
  });
}

function patchGrid(patch: Partial<SceneDocument['grid']>, coalesceKey?: string): void {
  if (!scene.value) return;
  patchScene({ grid: { ...scene.value.grid, ...patch } }, coalesceKey);
}

function setDayHour(hour: number): void {
  dayHour.value = hour;
  props.editor.engine.setWorldTime(Math.round(hour * 3600));
  props.editor.commitSceneChange(t('game.history.sceneEdit'), 'scene:daytime');
}

function addLevel(): void {
  if (!scene.value) return;
  const levels = scene.value.levels;
  const maxTop = levels.reduce((acc, l) => Math.max(acc, l.top), 0);
  const next: SceneLevel = {
    id: `lvl-${Date.now().toString(36)}`,
    name: `${t('game.params.level')} ${levels.length + 1}`,
    bottom: maxTop,
    top: maxTop + 10,
    visibleByDefault: true,
  };
  patchScene({ levels: [...levels, next] });
}

function updateLevel(idx: number, patch: Partial<SceneLevel>): void {
  if (!scene.value) return;
  const next = scene.value.levels.map((lvl, i) => (i === idx ? { ...lvl, ...patch } : lvl));
  patchScene({ levels: next }, `scene:level:${idx}`);
}

function removeLevel(idx: number): void {
  if (!scene.value) return;
  patchScene({ levels: scene.value.levels.filter((_, i) => i !== idx) });
}

function resetFog(): void {
  props.editor.engine.resetFog();
  props.editor.commitSceneChange(t('game.tools.fogReset'));
}

function calibrateGrid(): void {
  props.editor.startGridCalibration();
  void windows.close(props.windowId);
}
</script>

<template>
  <div v-if="scene" class="cfg-win">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.topBar.sceneConfigTitle')">
      <div v-if="activeTab === 'basic'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiTextField
            :model-value="scene.name"
            :label="t('game.windows.scene.name')"
            size="sm"
            @update:model-value="patchScene({ name: $event }, 'scene:name')"
          />
          <DuiTextField
            :model-value="scene.navName"
            :label="t('game.windows.scene.navName')"
            size="sm"
            @update:model-value="patchScene({ navName: $event }, 'scene:navName')"
          />
        </div>
        <DuiSwitch
          :model-value="scene.navigation"
          :label="t('game.windows.scene.showInNav')"
          @update:model-value="patchScene({ navigation: $event })"
        />
        <div class="cfg-pick-row">
          <DuiTextField
            :model-value="scene.background.src"
            :label="t('game.windows.scene.bgSrc')"
            size="sm"
            @update:model-value="
              patchScene({ background: { ...scene.background, src: $event } }, 'scene:bgSrc')
            "
          />
          <DuiButton
            v-if="editor.pickAsset"
            size="sm"
            variant="secondary"
            data-testid="scene-pick-background"
            @click="pickBackground"
          >
            <DuiIcon name="folder-open" :size="14" />
            {{ t('files.pickFromLibrary') }}
          </DuiButton>
        </div>
        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="scene.background.color"
            :label="t('game.windows.scene.bgColor')"
            :presets="['#1c1c1e', '#111216', '#24211c', '#18211b', '#1b2029']"
            @update:model-value="
              patchScene({ background: { ...scene.background, color: $event } }, 'scene:bgColor')
            "
          />
          <DuiTextField
            :model-value="scene.foreground ?? ''"
            :label="t('game.windows.scene.fgSrc')"
            size="sm"
            @update:model-value="patchScene({ foreground: $event || null }, 'scene:fgSrc')"
          />
        </div>
        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="scene.width"
            :label="t('game.windows.scene.width')"
            :min="400"
            :max="16384"
            :step="100"
            size="sm"
            @update:model-value="$event !== null && patchScene({ width: $event }, 'scene:w')"
          />
          <DuiNumberField
            :model-value="scene.height"
            :label="t('game.windows.scene.height')"
            :min="400"
            :max="16384"
            :step="100"
            size="sm"
            @update:model-value="$event !== null && patchScene({ height: $event }, 'scene:h')"
          />
          <DuiNumberField
            :model-value="scene.padding"
            :label="t('game.windows.scene.padding')"
            :min="0"
            :max="0.5"
            :step="0.05"
            size="sm"
            @update:model-value="$event !== null && patchScene({ padding: $event }, 'scene:pad')"
          />
        </div>
      </div>

      <div v-else-if="activeTab === 'grid'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiSelect
            :model-value="scene.grid.type"
            :options="gridTypeOptions"
            :label="t('game.windows.scene.gridType')"
            size="sm"
            @update:model-value="patchGrid({ type: $event })"
          />
          <DuiSelect
            :model-value="scene.grid.diagonals"
            :options="diagonalOptions"
            :label="t('game.windows.scene.gridDiagonals')"
            size="sm"
            @update:model-value="patchGrid({ diagonals: $event })"
          />
        </div>
        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="scene.grid.size"
            :label="t('game.windows.scene.gridSize')"
            :min="20"
            :max="500"
            :step="5"
            size="sm"
            @update:model-value="$event !== null && patchGrid({ size: $event }, 'scene:gsize')"
          />
          <DuiNumberField
            :model-value="scene.grid.distance"
            :label="t('game.windows.scene.gridDistance')"
            :min="1"
            :max="100"
            :step="1"
            size="sm"
            @update:model-value="$event !== null && patchGrid({ distance: $event }, 'scene:gdist')"
          />
          <DuiTextField
            :model-value="scene.grid.units"
            :label="t('game.windows.scene.gridUnits')"
            size="sm"
            @update:model-value="patchGrid({ units: $event }, 'scene:gunits')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="scene.grid.color"
            :label="t('game.windows.scene.gridColor')"
            :presets="['#c9b07a', '#e6e4e0', '#000000', '#5fb878', '#6b9ed9']"
            @update:model-value="patchGrid({ color: $event }, 'scene:gcolor')"
          />
          <DuiSlider
            :model-value="scene.grid.alpha"
            :label="t('game.windows.scene.gridAlpha')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="patchGrid({ alpha: $event }, 'scene:galpha')"
          />
        </div>
        <div>
          <DuiButton variant="secondary" icon="grid-3x3" size="sm" @click="calibrateGrid">
            {{ t('game.windows.scene.calibrateBtn') }}
          </DuiButton>
        </div>
      </div>

      <div v-else-if="activeTab === 'lighting'" class="cfg-stack">
        <DuiSlider
          :model-value="scene.darkness"
          :label="t('game.windows.scene.darkness')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="patchScene({ darkness: $event }, 'scene:darkness')"
        />
        <DuiSwitch
          :model-value="scene.globalLight.enabled"
          :label="t('game.windows.scene.globalLight')"
          @update:model-value="
            patchScene({ globalLight: { ...scene.globalLight, enabled: $event } })
          "
        />
        <DuiSlider
          :model-value="dayHour"
          :label="t('game.windows.scene.dayTime')"
          :min="0"
          :max="23.5"
          :step="0.5"
          @update:model-value="setDayHour"
        />
        <div class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t('game.windows.scene.weatherHeading') }}</span>
          </div>
          <DuiSelect
            :model-value="scene.weather ?? 'none'"
            :options="weatherOptions"
            :label="t('game.windows.scene.weatherPreset')"
            size="sm"
            data-testid="scene-weather-select"
            @update:model-value="patchScene({ weather: $event })"
          />
          <DuiSlider
            v-if="(scene.weather ?? 'none') !== 'none'"
            :model-value="scene.weatherIntensity ?? 0.6"
            :label="t('game.windows.scene.weatherIntensity')"
            :min="0.1"
            :max="1"
            :step="0.05"
            @update:model-value="patchScene({ weatherIntensity: $event }, 'scene:weatherIntensity')"
          />
          <span class="cfg-hint">{{ t('game.windows.scene.weatherEcoHint') }}</span>
        </div>
      </div>

      <div v-else-if="activeTab === 'fog'" class="cfg-stack">
        <DuiSwitch
          :model-value="scene.fogExploration"
          :label="t('game.windows.scene.fogExploration')"
          @update:model-value="patchScene({ fogExploration: $event })"
        />
        <DuiSwitch
          :model-value="scene.sharedFog"
          :label="t('game.windows.scene.sharedFog')"
          @update:model-value="patchScene({ sharedFog: $event })"
        />
        <div>
          <DuiButton variant="secondary" icon="refresh-cw" size="sm" @click="resetFog">
            {{ t('game.windows.scene.resetFog') }}
          </DuiButton>
        </div>
      </div>

      <div v-else-if="activeTab === 'audio'" class="cfg-stack">
        <DuiSelect
          :model-value="scene.playlistId ?? ''"
          :options="playlistOptions"
          :label="t('game.windows.scene.playlist')"
          size="sm"
          @update:model-value="patchScene({ playlistId: $event || null })"
        />
      </div>

      <div v-else-if="activeTab === 'levels'" class="cfg-stack">
        <div class="cfg-section-head">
          <span>{{ t('game.windows.scene.tabs.levels') }}</span>
          <DuiButton variant="secondary" icon="plus" size="sm" @click="addLevel">
            {{ t('game.windows.scene.addLevel') }}
          </DuiButton>
        </div>
        <div v-for="(lvl, idx) in scene.levels" :key="lvl.id" class="cfg-card">
          <div class="cfg-grid-3">
            <DuiTextField
              :model-value="lvl.name"
              :label="t('game.windows.scene.levelName')"
              size="sm"
              @update:model-value="updateLevel(idx, { name: $event })"
            />
            <DuiNumberField
              :model-value="lvl.bottom"
              :label="t('game.windows.scene.levelBottom')"
              :step="5"
              size="sm"
              @update:model-value="$event !== null && updateLevel(idx, { bottom: $event })"
            />
            <DuiNumberField
              :model-value="lvl.top"
              :label="t('game.windows.scene.levelTop')"
              :step="5"
              size="sm"
              @update:model-value="$event !== null && updateLevel(idx, { top: $event })"
            />
          </div>
          <div class="cfg-row">
            <DuiButton variant="ghost" icon="trash-2" size="sm" @click="removeLevel(idx)">
              {{ t('game.windows.remove') }}
            </DuiButton>
          </div>
        </div>
      </div>
    </DuiTabs>

    <div class="cfg-footer">
      <span class="cfg-hint">{{ t('game.windows.liveHint') }}</span>
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
