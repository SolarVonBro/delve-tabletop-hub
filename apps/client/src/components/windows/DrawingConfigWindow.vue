<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiNumberField, DuiSwitch, DuiTextArea, useI18n, useWindows } from '@delve/ui';
import { boxPatch, objectBox } from '@delve/engine';
import type { DrawingDocument } from '@delve/shared';
import DrawingStyleFields from './DrawingStyleFields.vue';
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

function patchDrawing(patch: Partial<DrawingDocument>, coalesceKey?: string): void {
  props.editor.engine.updateDrawing(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

/** The points of a line are stretched with its box. */
function resize(size: { width?: number; height?: number }, coalesceKey: string): void {
  const doc = drawing.value;
  if (!doc) return;
  patchDrawing(boxPatch('drawing', doc, { ...objectBox('drawing', doc)!, ...size }), coalesceKey);
}
</script>

<template>
  <div v-if="drawing" class="cfg-win" data-testid="drawing-config">
    <DrawingStyleFields
      :look="drawing"
      :label="t('game.windows.drawing.title')"
      :own-tabs="[{ id: 'position', label: t('game.windows.drawing.tabs.position'), icon: 'move' }]"
      :pick-asset="editor.pickAsset"
      @patch="(patch, key) => patchDrawing(patch, `drw:${key}`)"
    >
      <template #position>
        <div class="cfg-stack">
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
              @update:model-value="$event !== null && resize({ width: $event }, 'drw:w')"
            />
            <DuiNumberField
              :model-value="Math.round(drawing.shape.height)"
              :label="t('game.windows.drawing.height')"
              :min="1"
              :step="10"
              size="sm"
              @update:model-value="$event !== null && resize({ height: $event }, 'drw:h')"
            />
          </div>
          <div class="cfg-grid-3">
            <DuiNumberField
              :model-value="Math.round(drawing.rotation)"
              :label="t('game.windows.drawing.rotation')"
              :min="0"
              :max="360"
              :step="15"
              size="sm"
              @update:model-value="$event !== null && patchDrawing({ rotation: $event }, 'drw:rot')"
            />
            <DuiNumberField
              :model-value="drawing.elevation"
              :label="t('game.windows.drawing.elevation')"
              :step="5"
              size="sm"
              @update:model-value="$event !== null && patchDrawing({ elevation: $event }, 'drw:el')"
            />
            <DuiNumberField
              :model-value="drawing.sort"
              :label="t('game.windows.drawing.sort')"
              :step="1"
              size="sm"
              @update:model-value="$event !== null && patchDrawing({ sort: $event }, 'drw:sort')"
            />
          </div>
          <p class="cfg-note">{{ t('game.windows.drawing.elevationHint') }}</p>
          <DuiSwitch
            :model-value="drawing.interface"
            :label="t('game.windows.drawing.interface')"
            @update:model-value="patchDrawing({ interface: $event })"
          />
          <div class="cfg-grid-2">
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
        </div>
      </template>
      <template #text>
        <DuiTextArea
          :model-value="drawing.text"
          :label="t('game.windows.drawing.text')"
          @update:model-value="patchDrawing({ text: $event }, 'drw:txt')"
        />
      </template>
    </DrawingStyleFields>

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
