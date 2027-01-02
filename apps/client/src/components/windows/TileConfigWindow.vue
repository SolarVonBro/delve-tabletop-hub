<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIconButton,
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
import { pictureKind } from '@delve/engine';
import { TILE_OCCLUSION_MODES, type TileDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();
const activeTab = ref('appearance');

const tile = computed<TileDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getTiles().find((item) => item.id === props.objectId) ?? null;
});

const tabs = computed<TabItem[]>(() => [
  { id: 'appearance', label: t('game.windows.tile.tabs.appearance'), icon: 'image' },
  { id: 'position', label: t('game.windows.tile.tabs.position'), icon: 'move' },
  { id: 'above', label: t('game.windows.tile.tabs.above'), icon: 'layers' },
]);

const occlusionOptions = computed<SelectOption<TileDocument['occlusion']['mode']>[]>(() =>
  TILE_OCCLUSION_MODES.map((value) => ({
    value,
    label: t(`game.windows.tile.occlusionModes.${value}`),
  })),
);

const isVideo = ref(false);
watch(
  () => tile.value?.texture.src ?? '',
  async (src) => {
    const kind = src ? await pictureKind(src).catch(() => 'image') : 'image';
    if (src === (tile.value?.texture.src ?? '')) isVideo.value = kind === 'video';
  },
  { immediate: true },
);

function patchTile(patch: Partial<TileDocument>, coalesceKey?: string): void {
  props.editor.engine.updateTile(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function patchTexture(patch: Partial<TileDocument['texture']>, coalesceKey?: string): void {
  if (tile.value) patchTile({ texture: { ...tile.value.texture, ...patch } }, coalesceKey);
}

function patchVideo(patch: Partial<TileDocument['video']>, coalesceKey?: string): void {
  if (tile.value) patchTile({ video: { ...tile.value.video, ...patch } }, coalesceKey);
}

const isMirrored = (axis: 'scaleX' | 'scaleY'): boolean => (tile.value?.texture[axis] ?? 1) < 0;
const mirror = (axis: 'scaleX' | 'scaleY'): void =>
  patchTexture({ [axis]: -(tile.value?.texture[axis] ?? 1) });
</script>

<template>
  <div v-if="tile" class="cfg-win" data-testid="tile-config">
    <DuiTabs v-model="activeTab" :tabs="tabs" :label="t('game.windows.tile.title')">
      <div v-if="activeTab === 'appearance'" class="cfg-stack">
        <div class="cfg-pick-row">
          <DuiTextField
            :model-value="tile.texture.src"
            :label="t('game.windows.tile.src')"
            size="sm"
            @update:model-value="patchTexture({ src: $event }, 'tile:src')"
          />
          <DuiIconButton
            v-if="editor.pickAsset"
            icon="folder-open"
            size="sm"
            :label="t('files.pickFromLibrary')"
            @click="editor.pickAsset('picture', (src) => patchTexture({ src }))"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiColorPicker
            :model-value="tile.texture.tint ?? '#ffffff'"
            :label="t('game.windows.tile.tint')"
            :presets="['#ffffff', '#382c26', '#2a2a2e', '#453b2e', '#263830']"
            @update:model-value="patchTexture({ tint: $event }, 'tile:tint')"
          />
          <DuiSlider
            :model-value="tile.alpha"
            :label="t('game.windows.tile.alpha')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="patchTile({ alpha: $event }, 'tile:alpha')"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="isMirrored('scaleX')"
            :label="t('game.windows.tile.mirrorX')"
            @update:model-value="mirror('scaleX')"
          />
          <DuiSwitch
            :model-value="isMirrored('scaleY')"
            :label="t('game.windows.tile.mirrorY')"
            @update:model-value="mirror('scaleY')"
          />
        </div>
        <div v-if="isVideo" class="cfg-card" data-testid="tile-video">
          <div class="cfg-section-head">{{ t('game.windows.tile.video') }}</div>
          <div class="cfg-grid-2">
            <DuiSwitch
              :model-value="tile.video.autoplay"
              :label="t('game.windows.tile.autoplay')"
              @update:model-value="patchVideo({ autoplay: $event, playback: null })"
            />
            <DuiSwitch
              :model-value="tile.video.loop"
              :label="t('game.windows.tile.loop')"
              @update:model-value="patchVideo({ loop: $event })"
            />
          </div>
          <DuiSlider
            :model-value="tile.video.volume"
            :label="t('game.windows.tile.volume')"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="patchVideo({ volume: $event }, 'tile:vol')"
          />
        </div>
      </div>

      <div v-else-if="activeTab === 'position'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="Math.round(tile.x)"
            :label="t('game.windows.tile.x')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchTile({ x: $event }, 'tile:x')"
          />
          <DuiNumberField
            :model-value="Math.round(tile.y)"
            :label="t('game.windows.tile.y')"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchTile({ y: $event }, 'tile:y')"
          />
          <DuiNumberField
            :model-value="Math.round(tile.width)"
            :label="t('game.windows.tile.width')"
            :min="1"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchTile({ width: $event }, 'tile:w')"
          />
          <DuiNumberField
            :model-value="Math.round(tile.height)"
            :label="t('game.windows.tile.height')"
            :min="1"
            :step="10"
            size="sm"
            @update:model-value="$event !== null && patchTile({ height: $event }, 'tile:h')"
          />
        </div>
        <div class="cfg-grid-3">
          <DuiNumberField
            :model-value="Math.round(tile.rotation)"
            :label="t('game.windows.tile.rotation')"
            :min="0"
            :max="360"
            :step="15"
            size="sm"
            @update:model-value="$event !== null && patchTile({ rotation: $event }, 'tile:rot')"
          />
          <DuiNumberField
            :model-value="tile.elevation"
            :label="t('game.windows.tile.elevation')"
            :step="5"
            size="sm"
            @update:model-value="$event !== null && patchTile({ elevation: $event }, 'tile:el')"
          />
          <DuiNumberField
            :model-value="tile.sort"
            :label="t('game.windows.tile.sort')"
            :step="1"
            size="sm"
            @update:model-value="$event !== null && patchTile({ sort: $event }, 'tile:sort')"
          />
        </div>
        <p class="cfg-note">{{ t('game.windows.tile.elevationHint') }}</p>
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="tile.hidden"
            :label="t('game.windows.tile.hidden')"
            @update:model-value="patchTile({ hidden: $event })"
          />
          <DuiSwitch
            :model-value="tile.locked"
            :label="t('game.windows.tile.locked')"
            @update:model-value="patchTile({ locked: $event })"
          />
        </div>
      </div>

      <div v-else class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="tile.restrictions.light"
            :label="t('game.windows.tile.restrictLight')"
            @update:model-value="
              patchTile({ restrictions: { ...tile.restrictions, light: $event } })
            "
          />
          <DuiSwitch
            :model-value="tile.restrictions.weather"
            :label="t('game.windows.tile.restrictWeather')"
            @update:model-value="
              patchTile({ restrictions: { ...tile.restrictions, weather: $event } })
            "
          />
        </div>
        <p class="cfg-note">{{ t('game.windows.tile.restrictHint') }}</p>
        <div class="cfg-grid-2">
          <DuiSelect
            :model-value="tile.occlusion.mode"
            :options="occlusionOptions"
            :label="t('game.windows.tile.occlusionMode')"
            size="sm"
            @update:model-value="patchTile({ occlusion: { ...tile.occlusion, mode: $event } })"
          />
          <DuiSlider
            :model-value="tile.occlusion.alpha"
            :label="t('game.windows.tile.occlusionAlpha')"
            :disabled="tile.occlusion.mode === 'none'"
            :min="0"
            :max="1"
            :step="0.05"
            @update:model-value="
              patchTile({ occlusion: { ...tile.occlusion, alpha: $event } }, 'tile:oa')
            "
          />
        </div>
        <p class="cfg-note">{{ t(`game.windows.tile.occlusionHints.${tile.occlusion.mode}`) }}</p>
        <DuiSlider
          :model-value="tile.texture.alphaThreshold"
          :label="t('game.windows.tile.alphaThreshold')"
          :min="0"
          :max="1"
          :step="0.05"
          @update:model-value="patchTexture({ alphaThreshold: $event }, 'tile:at')"
        />
        <p class="cfg-note">{{ t('game.windows.tile.alphaThresholdHint') }}</p>
      </div>
    </DuiTabs>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('tile', objectId, windowId)"
      >
        {{ t('game.windows.deleteObject') }}
      </DuiButton>
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
