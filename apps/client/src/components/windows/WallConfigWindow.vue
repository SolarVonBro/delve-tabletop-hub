<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiNumberField,
  DuiSelect,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import type { WallDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  /** Several walls edited together: the window shows the first of them. */
  objectIds?: readonly string[];
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

const wall = computed<WallDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getWalls().find((w) => w.id === props.objectId) ?? null;
});

const restrictionOptions = computed<SelectOption<WallDocument['move']>[]>(() => [
  { value: 'none', label: t('game.windows.wall.restrictions.none') },
  { value: 'normal', label: t('game.windows.wall.restrictions.normal') },
  { value: 'limited', label: t('game.windows.wall.restrictions.limited') },
  { value: 'proximity', label: t('game.windows.wall.restrictions.proximity') },
]);

const dirOptions = computed<SelectOption<WallDocument['dir']>[]>(() => [
  { value: 'both', label: t('game.params.wallDirs.both') },
  { value: 'left', label: t('game.params.wallDirs.left') },
  { value: 'right', label: t('game.params.wallDirs.right') },
]);

const doorTypeOptions = computed<SelectOption<WallDocument['door']>[]>(() => [
  { value: 'none', label: t('game.windows.wall.doorTypes.none') },
  { value: 'door', label: t('game.windows.wall.doorTypes.door') },
  { value: 'secret', label: t('game.windows.wall.doorTypes.secret') },
]);

const doorStateOptions = computed<SelectOption<WallDocument['ds']>[]>(() => [
  { value: 'closed', label: t('game.windows.wall.doorStates.closed') },
  { value: 'open', label: t('game.windows.wall.doorStates.open') },
  { value: 'locked', label: t('game.windows.wall.doorStates.locked') },
]);

type WallPatch = Partial<WallDocument> | ((wall: WallDocument) => Partial<WallDocument>);

function patchWall(patch: WallPatch, coalesceKey?: string): void {
  const { engine, commitSceneChange } = props.editor;
  const ids = new Set(props.objectIds ?? [props.objectId]);
  for (const target of engine.getWalls().filter(({ id }) => ids.has(id))) {
    engine.updateWall(target.id, typeof patch === 'function' ? patch(target) : patch);
  }
  commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function patchCoord(index: 0 | 1 | 2 | 3, value: number | null): void {
  if (value === null || !wall.value) return;
  const c: [number, number, number, number] = [...wall.value.c];
  c[index] = value;
  patchWall({ c }, `wall:c:${index}`);
}
</script>

<template>
  <div v-if="wall" class="cfg-win">
    <p v-if="objectIds" class="cfg-note">
      {{ t('game.windows.wall.severalHint', { count: objectIds.length }) }}
    </p>
    <div v-else class="cfg-grid-2">
      <DuiNumberField
        :model-value="Math.round(wall.c[0])"
        :label="t('game.windows.wall.x1')"
        :step="10"
        size="sm"
        @update:model-value="patchCoord(0, $event)"
      />
      <DuiNumberField
        :model-value="Math.round(wall.c[1])"
        :label="t('game.windows.wall.y1')"
        :step="10"
        size="sm"
        @update:model-value="patchCoord(1, $event)"
      />
      <DuiNumberField
        :model-value="Math.round(wall.c[2])"
        :label="t('game.windows.wall.x2')"
        :step="10"
        size="sm"
        @update:model-value="patchCoord(2, $event)"
      />
      <DuiNumberField
        :model-value="Math.round(wall.c[3])"
        :label="t('game.windows.wall.y2')"
        :step="10"
        size="sm"
        @update:model-value="patchCoord(3, $event)"
      />
    </div>

    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="wall.move"
        :options="restrictionOptions"
        :label="t('game.windows.wall.move')"
        size="sm"
        @update:model-value="patchWall({ move: $event })"
      />
      <DuiSelect
        :model-value="wall.sight"
        :options="restrictionOptions"
        :label="t('game.windows.wall.sight')"
        size="sm"
        @update:model-value="patchWall({ sight: $event })"
      />
      <DuiSelect
        :model-value="wall.light"
        :options="restrictionOptions"
        :label="t('game.windows.wall.light')"
        size="sm"
        @update:model-value="patchWall({ light: $event })"
      />
      <DuiSelect
        :model-value="wall.sound"
        :options="restrictionOptions"
        :label="t('game.windows.wall.sound')"
        size="sm"
        @update:model-value="patchWall({ sound: $event })"
      />
    </div>

    <div class="cfg-grid-3">
      <DuiSelect
        :model-value="wall.dir"
        :options="dirOptions"
        :label="t('game.windows.wall.dir')"
        size="sm"
        @update:model-value="patchWall({ dir: $event })"
      />
      <DuiSelect
        :model-value="wall.door"
        :options="doorTypeOptions"
        :label="t('game.windows.wall.doorType')"
        size="sm"
        @update:model-value="patchWall({ door: $event })"
      />
      <DuiSelect
        :model-value="wall.ds"
        :options="doorStateOptions"
        :label="t('game.windows.wall.doorState')"
        :disabled="wall.door === 'none'"
        size="sm"
        @update:model-value="patchWall({ ds: $event })"
      />
    </div>

    <div class="cfg-grid-3">
      <DuiNumberField
        :model-value="wall.elevation.bottom"
        :label="t('game.windows.wall.elevBottom')"
        :step="5"
        nullable
        size="sm"
        @update:model-value="
          patchWall(({ elevation }) => ({ elevation: { ...elevation, bottom: $event } }))
        "
      />
      <DuiNumberField
        :model-value="wall.elevation.top"
        :label="t('game.windows.wall.elevTop')"
        :step="5"
        nullable
        size="sm"
        @update:model-value="
          patchWall(({ elevation }) => ({ elevation: { ...elevation, top: $event } }))
        "
      />
      <DuiNumberField
        :model-value="wall.threshold.sight"
        :label="t('game.windows.wall.thresholdDist')"
        :min="0"
        :step="5"
        nullable
        size="sm"
        @update:model-value="
          patchWall(({ threshold }) => ({
            threshold: { ...threshold, sight: $event, light: $event },
          }))
        "
      />
    </div>

    <div class="cfg-footer">
      <DuiButton
        v-if="!objectIds"
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('wall', objectId, windowId)"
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
