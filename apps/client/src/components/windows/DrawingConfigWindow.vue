<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import type { DrawingDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const drawing = computed<DrawingDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getDrawings().find((d) => d.id === props.objectId) ?? null;
});

const fillTypeOptions = computed<SelectOption<DrawingDocument['fillType']>[]>(() => [
  { value: 'none', label: t('game.windows.drawing.fillTypes.none') },
  { value: 'solid', label: t('game.windows.drawing.fillTypes.solid') },
  { value: 'pattern', label: t('game.windows.drawing.fillTypes.pattern') },
]);

function patchDrawing(patch: Partial<DrawingDocument>, coalesceKey?: string): void {
  props.editor.engine.updateDrawing(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}
</script>

<template>
  <div v-if="drawing" class="cfg-win">
    <div class="cfg-grid-2">
      <DuiNumberField
        :model-value="Math.round(drawing.x)"
        :label="t('game.windows.drawing.x')"
        :step="10"
        size="sm"
        @update:model-value="$event !== null && patchDrawing({ x: $event }, 'drw:x')"
      />
      <DuiNumberField
        :model-value="Math.round(drawing.y)"
        :label="t('game.windows.drawing.y')"
        :step="10"
        size="sm"
        @update:model-value="$event !== null && patchDrawing({ y: $event }, 'drw:y')"
      />
      <DuiNumberField
        :model-value="Math.round(drawing.shape.width)"
        :label="t('game.windows.drawing.width')"
        :min="1"
        :step="10"
        size="sm"
        @update:model-value="
          $event !== null && patchDrawing({ shape: { ...drawing.shape, width: $event } }, 'drw:w')
        "
      />
      <DuiNumberField
        :model-value="Math.round(drawing.shape.height)"
        :label="t('game.windows.drawing.height')"
        :min="1"
        :step="10"
        size="sm"
        @update:model-value="
          $event !== null && patchDrawing({ shape: { ...drawing.shape, height: $event } }, 'drw:h')
        "
      />
    </div>

    <div class="cfg-grid-2">
      <DuiColorPicker
        :model-value="drawing.strokeColor"
        :label="t('game.windows.drawing.strokeColor')"
        @update:model-value="patchDrawing({ strokeColor: $event }, 'drw:sc')"
      />
      <DuiNumberField
        :model-value="drawing.strokeWidth"
        :label="t('game.windows.drawing.strokeWidth')"
        :min="0"
        :max="32"
        :step="1"
        size="sm"
        @update:model-value="$event !== null && patchDrawing({ strokeWidth: $event }, 'drw:sw')"
      />
    </div>

    <DuiSlider
      :model-value="drawing.strokeAlpha"
      :label="t('game.windows.drawing.strokeAlpha')"
      :min="0"
      :max="1"
      :step="0.05"
      @update:model-value="patchDrawing({ strokeAlpha: $event }, 'drw:sa')"
    />

    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="drawing.fillType"
        :options="fillTypeOptions"
        :label="t('game.windows.drawing.fillType')"
        size="sm"
        @update:model-value="patchDrawing({ fillType: $event })"
      />
      <DuiColorPicker
        :model-value="drawing.fillColor"
        :label="t('game.windows.drawing.fillColor')"
        @update:model-value="patchDrawing({ fillColor: $event }, 'drw:fc')"
      />
    </div>

    <DuiSlider
      :model-value="drawing.fillAlpha"
      :label="t('game.windows.drawing.fillAlpha')"
      :min="0"
      :max="1"
      :step="0.05"
      @update:model-value="patchDrawing({ fillAlpha: $event }, 'drw:fa')"
    />

    <DuiTextField
      :model-value="drawing.text"
      :label="t('game.windows.drawing.text')"
      size="sm"
      @update:model-value="patchDrawing({ text: $event }, 'drw:txt')"
    />

    <div class="cfg-grid-3">
      <DuiNumberField
        :model-value="drawing.fontSize"
        :label="t('game.windows.drawing.fontSize')"
        :min="8"
        :max="96"
        :step="2"
        size="sm"
        @update:model-value="$event !== null && patchDrawing({ fontSize: $event }, 'drw:fs')"
      />
      <DuiColorPicker
        :model-value="drawing.textColor"
        :label="t('game.windows.drawing.textColor')"
        @update:model-value="patchDrawing({ textColor: $event }, 'drw:tc')"
      />
      <DuiNumberField
        :model-value="Math.round(drawing.rotation)"
        :label="t('game.windows.drawing.rotation')"
        :min="0"
        :max="360"
        :step="15"
        size="sm"
        @update:model-value="$event !== null && patchDrawing({ rotation: $event }, 'drw:rot')"
      />
    </div>

    <div class="cfg-grid-3">
      <DuiSwitch
        :model-value="drawing.overhead"
        :label="t('game.windows.drawing.overhead')"
        @update:model-value="patchDrawing({ overhead: $event })"
      />
      <DuiSwitch
        :model-value="drawing.hidden"
        :label="t('game.windows.drawing.hidden')"
        @update:model-value="patchDrawing({ hidden: $event })"
      />
      <DuiSwitch
        :model-value="drawing.locked"
        :label="t('game.windows.drawing.locked')"
        @update:model-value="patchDrawing({ locked: $event })"
      />
    </div>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('drawing', objectId, windowId)"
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
