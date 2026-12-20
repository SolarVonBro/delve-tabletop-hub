<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import type { TileDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const tile = computed<TileDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getTiles().find((item) => item.id === props.objectId) ?? null;
});

const occlusionOptions = computed<SelectOption<TileDocument['occlusion']['mode']>[]>(() => [
  { value: 'none', label: t('game.windows.tile.occlusionModes.none') },
  { value: 'fade', label: t('game.windows.tile.occlusionModes.fade') },
  { value: 'roof', label: t('game.windows.tile.occlusionModes.roof') },
  { value: 'radial', label: t('game.windows.tile.occlusionModes.radial') },
  { value: 'vision', label: t('game.windows.tile.occlusionModes.vision') },
]);

function patchTile(patch: Partial<TileDocument>, coalesceKey?: string): void {
  props.editor.engine.updateTile(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}
</script>

<template>
  <div v-if="tile" class="cfg-win">
    <div class="cfg-grid-2">
      <div class="cfg-pick-row">
        <DuiTextField
          :model-value="tile.texture.src"
          :label="t('game.windows.tile.src')"
          size="sm"
          @update:model-value="patchTile({ texture: { ...tile.texture, src: $event } }, 'tile:src')"
        />
        <DuiIconButton
          v-if="editor.pickAsset"
          icon="folder-open"
          size="sm"
          :label="t('files.pickFromLibrary')"
          @click="
            editor.pickAsset('image', (ref) =>
              patchTile({ texture: { ...tile!.texture, src: ref } }, 'tile:src'),
            )
          "
        />
      </div>
      <DuiColorPicker
        :model-value="tile.texture.tint ?? '#382c26'"
        :label="t('game.windows.tile.tint')"
        :presets="['#382c26', '#2a2a2e', '#453b2e', '#263830', '#ffffff']"
        @update:model-value="patchTile({ texture: { ...tile.texture, tint: $event } }, 'tile:tint')"
      />
    </div>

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
        :min="20"
        :step="20"
        size="sm"
        @update:model-value="$event !== null && patchTile({ width: $event }, 'tile:w')"
      />
      <DuiNumberField
        :model-value="Math.round(tile.height)"
        :label="t('game.windows.tile.height')"
        :min="20"
        :step="20"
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
      <DuiSlider
        :model-value="tile.alpha"
        :label="t('game.windows.tile.alpha')"
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="patchTile({ alpha: $event }, 'tile:alpha')"
      />
    </div>

    <DuiSwitch
      :model-value="tile.overhead"
      :label="t('game.windows.tile.overhead')"
      @update:model-value="patchTile({ overhead: $event })"
    />

    <div v-if="tile.overhead" class="cfg-grid-2">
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
        :min="0"
        :max="1"
        :step="0.05"
        @update:model-value="
          patchTile({ occlusion: { ...tile.occlusion, alpha: $event } }, 'tile:oa')
        "
      />
    </div>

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
