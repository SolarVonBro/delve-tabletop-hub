<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIcon,
  DuiNumberField,
  DuiSwitch,
  DuiTabs,
  DuiTextField,
  useI18n,
  useWindows,
  type TabItem,
} from '@delve/ui';
import type { SceneDocument, SceneLevel } from '@delve/shared';
import { withValue } from '../../state/regionBehaviors';
import type { SceneEditorContext, ScenePatch } from './editorContext';
import SceneAmbienceTab from './SceneAmbienceTab.vue';
import SceneBasicTab from './SceneBasicTab.vue';
import SceneGridTab from './SceneGridTab.vue';
import SceneLightTab from './SceneLightTab.vue';
import SystemFields from './SystemFields.vue';

const props = defineProps<{
  editor: SceneEditorContext;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('basic');

const scene = computed<SceneDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.getCurrentScene();
});

/** The fields that the game system keeps about a scene, as region behaviors keep theirs. */
const system = computed(() => props.editor.getSceneFields?.() ?? null);
const systemValues = computed(() => (system.value && scene.value?.flags[system.value.scope]) || {});

const tabs = computed<TabItem[]>(() => [
  { id: 'basic', label: t('game.windows.scene.tabs.basic'), icon: 'map' },
  { id: 'grid', label: t('game.windows.scene.tabs.grid'), icon: 'grid-3x3' },
  { id: 'lighting', label: t('game.windows.scene.tabs.lighting'), icon: 'sun' },
  { id: 'fog', label: t('game.windows.scene.tabs.fog'), icon: 'cloud-fog' },
  { id: 'ambience', label: t('game.windows.scene.tabs.ambience'), icon: 'music' },
  { id: 'levels', label: t('game.windows.scene.tabs.levels'), icon: 'layers' },
  ...(system.value?.fields.length
    ? [{ id: 'system', label: t('game.windows.scene.tabs.system'), icon: 'dices' as const }]
    : []),
]);

function setSystemField(key: string, value: unknown): void {
  if (!scene.value || !system.value) return;
  const values = withValue(systemValues.value, key, value);
  patchScene({ flags: { ...scene.value.flags, [system.value.scope]: values } }, `scene:${key}`);
}

function patchScene(patch: ScenePatch, coalesceKey?: string): void {
  props.editor.engine.updateSceneConfig(patch);
  props.editor.commitSceneChange(t('game.history.sceneEdit'), coalesceKey);
}

/** Colours of the fog while the scene has none of its own. */
const FOG_COLORS = [
  { key: 'unexplored', initial: '#08080b' },
  { key: 'explored', initial: '#101016' },
] as const;

function pickFogOverlay(): void {
  props.editor.pickAsset?.('image', (ref) => patchScene({ fogOverlay: ref }));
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

function calibrateGrid(): void {
  props.editor.startGridCalibration();
  void windows.close(props.windowId);
}
</script>

<template>
  <div v-if="scene" class="cfg-win">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.topBar.sceneConfigTitle')">
      <div v-if="activeTab === 'basic'" class="cfg-stack">
        <SceneBasicTab :scene="scene" :editor="editor" @patch="patchScene" />
      </div>

      <div v-else-if="activeTab === 'grid'" class="cfg-stack">
        <SceneGridTab :scene="scene" @patch="patchScene" @calibrate="calibrateGrid" />
      </div>

      <div v-else-if="activeTab === 'lighting'" class="cfg-stack">
        <SceneLightTab :scene="scene" :editor="editor" @patch="patchScene" />
      </div>

      <div v-else-if="activeTab === 'fog'" class="cfg-stack">
        <DuiSwitch
          :model-value="scene.tokenVision"
          :label="t('game.windows.scene.tokenVision')"
          :description="t('game.windows.scene.tokenVisionHint')"
          data-testid="scene-token-vision"
          @update:model-value="patchScene({ tokenVision: $event })"
        />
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
        <div class="cfg-pick-row">
          <DuiTextField
            :model-value="scene.fogOverlay ?? ''"
            :label="t('game.windows.scene.fogOverlay')"
            size="sm"
            data-testid="scene-fog-overlay"
            @update:model-value="patchScene({ fogOverlay: $event || null }, 'scene:fogOverlay')"
          />
          <DuiButton v-if="editor.pickAsset" size="sm" variant="secondary" @click="pickFogOverlay">
            <DuiIcon name="folder-open" :size="14" />
            {{ t('files.pickFromLibrary') }}
          </DuiButton>
        </div>
        <span class="cfg-hint">{{ t('game.windows.scene.fogOverlayHint') }}</span>
        <div class="cfg-grid-2">
          <DuiColorPicker
            v-for="{ key, initial } in FOG_COLORS"
            :key="key"
            :model-value="scene.fogColors[key] ?? initial"
            :label="t(`game.windows.scene.fogColors.${key}`)"
            :presets="[initial, '#1b2029', '#24211c', '#2a1f33', '#e6e4e0']"
            @update:model-value="
              patchScene(
                { fogColors: { ...scene.fogColors, [key]: $event === initial ? null : $event } },
                `scene:fog:${key}`,
              )
            "
          />
        </div>
        <div>
          <DuiButton variant="secondary" icon="refresh-cw" size="sm" @click="editor.resetFog()">
            {{ t('game.windows.scene.resetFog') }}
          </DuiButton>
        </div>
      </div>

      <div v-else-if="activeTab === 'ambience'" class="cfg-stack">
        <SceneAmbienceTab :scene="scene" :editor="editor" @patch="patchScene" />
      </div>

      <div v-else-if="activeTab === 'system' && system" class="cfg-stack">
        <SystemFields
          :fields="system.fields"
          :values="systemValues"
          @change="setSystemField"
          @open-settings="editor.openSystemSettings?.()"
        />
        <span class="cfg-hint">{{ t('game.windows.scene.systemDarknessHint') }}</span>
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
