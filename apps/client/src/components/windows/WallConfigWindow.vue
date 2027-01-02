<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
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
import {
  DOOR_ANIMATIONS,
  WALL_MOVE_RESTRICTIONS,
  WALL_RESTRICTIONS,
  type WallDocument,
} from '@delve/shared';
import {
  DOOR_PICTURES,
  DOOR_SOUND_IDS,
  doorPicture,
  type DoorSoundId,
} from '../../state/doorSounds';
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

type Channel = 'light' | 'sight' | 'sound';
type Animation = WallDocument['animation'];

const CHANNELS: readonly Channel[] = ['light', 'sight', 'sound'];
const PREVIEWS = ['open', 'close', 'lock', 'unlock', 'test'] as const;

const optionsOf = <T extends string>(values: readonly T[], key: string): SelectOption<T>[] =>
  values.map((value) => ({ value, label: t(`game.windows.wall.${key}.${value}`) }));

const moveOptions = computed(() => optionsOf(WALL_MOVE_RESTRICTIONS, 'restrictions'));
const restrictionOptions = computed(() => optionsOf(WALL_RESTRICTIONS, 'restrictions'));
const animationOptions = computed(() => optionsOf(DOOR_ANIMATIONS, 'animations'));
const soundOptions = computed<SelectOption<DoorSoundId | ''>[]>(() => [
  { value: '', label: t('game.windows.wall.sounds.none') },
  ...optionsOf(DOOR_SOUND_IDS, 'sounds'),
]);
const pictureOptions = computed<SelectOption[]>(() => [
  { value: '', label: t('game.windows.wall.pictures.none') },
  ...DOOR_PICTURES.map((name) => ({
    value: doorPicture(name),
    label: t(`game.windows.wall.pictures.${name}`),
  })),
]);
const directionOptions = computed<SelectOption<string>[]>(() => [
  { value: '1', label: t('game.windows.wall.directions.forward') },
  { value: '-1', label: t('game.windows.wall.directions.back') },
]);

const units = computed(() => props.editor.getCurrentScene()?.grid.units);
/** Going up and down has neither a side nor a strength. */
const isVertical = computed(() => ['ascend', 'descend'].includes(wall.value?.animation.type ?? ''));

const byDistance = (channel: Channel): boolean =>
  wall.value?.[channel] === 'proximity' || wall.value?.[channel] === 'distance';

const dirOptions = computed<SelectOption<WallDocument['dir']>[]>(() => [
  { value: 'both', label: t('game.params.wallDirs.both') },
  { value: 'left', label: t('game.params.wallDirs.left') },
  { value: 'right', label: t('game.params.wallDirs.right') },
]);

const doorTypeOptions = computed(() => optionsOf(['none', 'door', 'secret'] as const, 'doorTypes'));
const doorStateOptions = computed(() =>
  optionsOf(['closed', 'open', 'locked'] as const, 'doorStates'),
);

type WallPatch = Partial<WallDocument> | ((wall: WallDocument) => Partial<WallDocument>);

function patchWall(patch: WallPatch, coalesceKey?: string): void {
  const { engine, commitSceneChange } = props.editor;
  const ids = new Set(props.objectIds ?? [props.objectId]);
  for (const target of engine.getWalls().filter(({ id }) => ids.has(id))) {
    engine.updateWall(target.id, typeof patch === 'function' ? patch(target) : patch);
  }
  commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

const patchAnimation = (patch: Partial<Animation>, coalesceKey?: string): void =>
  patchWall(({ animation }) => ({ animation: { ...animation, ...patch } }), coalesceKey);

const patchThreshold = (patch: Partial<WallDocument['threshold']>, coalesceKey?: string): void =>
  patchWall(({ threshold }) => ({ threshold: { ...threshold, ...patch } }), coalesceKey);

/** Each press plays the next thing that happens to a door. */
let previewed = 0;
/** The empty choice stands for a silent door. */
const chosenSound = computed(() => (wall.value?.doorSound ?? '') as DoorSoundId | '');

function previewSound(): void {
  const kind = PREVIEWS[previewed++ % PREVIEWS.length]!;
  props.editor.playDoorSound?.(wall.value?.doorSound ?? null, kind);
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
        :options="moveOptions"
        :label="t('game.windows.wall.move')"
        size="sm"
        data-testid="wall-move"
        @update:model-value="patchWall({ move: $event })"
      />
      <DuiSelect
        :model-value="wall.dir"
        :options="dirOptions"
        :label="t('game.windows.wall.dir')"
        size="sm"
        data-testid="wall-dir"
        @update:model-value="patchWall({ dir: $event })"
      />
      <template v-for="channel in CHANNELS" :key="channel">
        <DuiSelect
          :model-value="wall[channel]"
          :options="restrictionOptions"
          :label="t(`game.windows.wall.${channel}`)"
          size="sm"
          :data-testid="`wall-${channel}`"
          @update:model-value="patchWall({ [channel]: $event })"
        />
        <DuiNumberField
          :model-value="wall.threshold[channel]"
          :label="t('game.windows.wall.threshold')"
          :min="0"
          :step="5"
          :suffix="units"
          :disabled="!byDistance(channel)"
          nullable
          size="sm"
          :data-testid="`wall-threshold-${channel}`"
          @update:model-value="patchThreshold({ [channel]: $event }, `wall:threshold:${channel}`)"
        />
      </template>
    </div>
    <DuiSwitch
      v-if="CHANNELS.some(byDistance)"
      :model-value="wall.threshold.attenuation"
      :label="t('game.windows.wall.attenuation')"
      :hint="t('game.windows.wall.attenuationHint')"
      data-testid="wall-attenuation"
      @update:model-value="patchThreshold({ attenuation: $event })"
    />

    <div class="cfg-grid-2">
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
    </div>

    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="wall.door"
        :options="doorTypeOptions"
        :label="t('game.windows.wall.doorType')"
        size="sm"
        data-testid="wall-door"
        @update:model-value="patchWall({ door: $event })"
      />
      <DuiSelect
        v-if="wall.door !== 'none'"
        :model-value="wall.ds"
        :options="doorStateOptions"
        :label="t('game.windows.wall.doorState')"
        size="sm"
        data-testid="wall-door-state"
        @update:model-value="patchWall({ ds: $event })"
      />
    </div>

    <template v-if="wall.door !== 'none'">
      <div class="cfg-pick-row">
        <DuiSelect
          :model-value="chosenSound"
          :options="soundOptions"
          :label="t('game.windows.wall.doorSound')"
          size="sm"
          data-testid="wall-door-sound"
          @update:model-value="patchWall({ doorSound: $event || null })"
        />
        <DuiIconButton
          icon="play"
          size="sm"
          :label="t('game.windows.wall.playSound')"
          data-testid="wall-play-sound"
          @click="previewSound"
        />
      </div>

      <div class="cfg-grid-2">
        <DuiSelect
          :model-value="wall.animation.type"
          :options="animationOptions"
          :label="t('game.windows.wall.animation')"
          size="sm"
          data-testid="wall-animation"
          @update:model-value="patchAnimation({ type: $event })"
        />
        <DuiSelect
          v-if="wall.animation.type !== 'none'"
          :model-value="wall.animation.texture ?? ''"
          :options="pictureOptions"
          :label="t('game.windows.wall.picture')"
          :placeholder="t('game.windows.wall.pictures.own')"
          size="sm"
          data-testid="wall-picture"
          @update:model-value="patchAnimation({ texture: $event || null })"
        />
      </div>

      <template v-if="wall.animation.type !== 'none'">
        <div class="cfg-pick-row">
          <DuiTextField
            :model-value="wall.animation.texture ?? ''"
            :label="t('game.windows.wall.pictureFile')"
            size="sm"
            data-testid="wall-picture-file"
            @update:model-value="patchAnimation({ texture: $event || null }, 'wall:texture')"
          />
          <DuiIconButton
            v-if="editor.pickAsset"
            icon="folder-open"
            size="sm"
            :label="t('files.pickFromLibrary')"
            @click="editor.pickAsset('image', (ref) => patchAnimation({ texture: ref }))"
          />
        </div>
        <div class="cfg-grid-2">
          <DuiSwitch
            :model-value="wall.animation.double"
            :label="t('game.windows.wall.double')"
            data-testid="wall-double"
            @update:model-value="patchAnimation({ double: $event })"
          />
          <DuiSwitch
            :model-value="wall.animation.flip"
            :label="t('game.windows.wall.flip')"
            data-testid="wall-flip"
            @update:model-value="patchAnimation({ flip: $event })"
          />
          <DuiSelect
            :model-value="String(wall.animation.direction)"
            :options="directionOptions"
            :label="t('game.windows.wall.direction')"
            :disabled="isVertical"
            size="sm"
            data-testid="wall-direction"
            @update:model-value="patchAnimation({ direction: $event === '-1' ? -1 : 1 })"
          />
          <DuiNumberField
            :model-value="wall.animation.durationMs"
            :label="t('game.windows.wall.duration')"
            :min="0"
            :max="60000"
            :step="50"
            :suffix="t('game.windows.wall.milliseconds')"
            size="sm"
            data-testid="wall-duration"
            @update:model-value="
              $event !== null && patchAnimation({ durationMs: $event }, 'wall:duration')
            "
          />
        </div>
        <DuiSlider
          :model-value="wall.animation.strength"
          :min="0"
          :max="2"
          :step="0.05"
          :label="t('game.windows.wall.strength')"
          :format="(value) => value.toFixed(2)"
          :disabled="isVertical"
          data-testid="wall-strength"
          @update:model-value="patchAnimation({ strength: $event }, 'wall:strength')"
        />
      </template>
    </template>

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
