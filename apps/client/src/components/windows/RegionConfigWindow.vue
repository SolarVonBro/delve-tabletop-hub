<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiBadge,
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import type { RegionBehaviorDocument, RegionDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

type BuiltinBehaviorKind =
  | 'teleport'
  | 'elevation'
  | 'movementCost'
  | 'darkness'
  | 'suppressWeather'
  | 'pauseGame'
  | 'notify'
  | 'applyEffect'
  | 'executeMacro';

const props = defineProps<{
  editor: SceneEditorContext;
  objectId: string;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();
const nextBehaviorType = ref<BuiltinBehaviorKind>('notify');

const region = computed<RegionDocument | null>(() => {
  void props.editor.revision.value;
  return props.editor.engine.getRegions().find((r) => r.id === props.objectId) ?? null;
});

const visibilityOptions = computed<SelectOption<RegionDocument['visibility']>[]>(() => [
  { value: 'gm', label: t('game.windows.region.visibilities.gm') },
  { value: 'layer', label: t('game.windows.region.visibilities.layer') },
  { value: 'always', label: t('game.windows.region.visibilities.always') },
]);

const behaviorTypeOptions = computed<SelectOption<BuiltinBehaviorKind>[]>(() => [
  { value: 'teleport', label: t('game.windows.region.behaviorTypes.teleport') },
  { value: 'elevation', label: t('game.windows.region.behaviorTypes.elevation') },
  { value: 'movementCost', label: t('game.windows.region.behaviorTypes.terrainDifficulty') },
  { value: 'darkness', label: t('game.windows.region.behaviorTypes.darkness') },
  { value: 'suppressWeather', label: t('game.windows.region.behaviorTypes.suppressWeather') },
  { value: 'pauseGame', label: t('game.windows.region.behaviorTypes.pauseGame') },
  { value: 'notify', label: t('game.windows.region.behaviorTypes.notify') },
  { value: 'applyEffect', label: t('game.windows.region.behaviorTypes.applyEffect') },
  { value: 'executeMacro', label: t('game.windows.region.behaviorTypes.executeMacro') },
]);

function patchRegion(patch: Partial<RegionDocument>, coalesceKey?: string): void {
  props.editor.engine.updateRegion(props.objectId, patch);
  props.editor.commitSceneChange(t('game.history.objectEdit'), coalesceKey);
}

function toggleShapeHole(idx: number): void {
  if (!region.value) return;
  const shapes = region.value.shapes.map((s, i) => (i === idx ? { ...s, hole: !s.hole } : s));
  patchRegion({ shapes });
}

function removeShape(idx: number): void {
  if (!region.value) return;
  patchRegion({ shapes: region.value.shapes.filter((_, i) => i !== idx) });
}

function createBehavior(kind: BuiltinBehaviorKind): RegionBehaviorDocument {
  const base = {
    id: `beh-${Date.now().toString(36)}`,
    schemaVersion: 1,
    name: behaviorTypeOptions.value.find((o) => o.value === kind)?.label ?? kind,
    disabled: false,
    events: ['tokenEnter' as const],
    flags: {},
  };
  switch (kind) {
    case 'teleport':
      return {
        ...base,
        type: 'teleport',
        destinationRegionUuid: null,
        destinationSceneId: null,
        destinationX: 300,
        destinationY: 300,
        destinationElevation: 0,
        confirm: false,
      };
    case 'elevation':
      return { ...base, type: 'elevation', targetElevation: 10, mode: 'set' };
    case 'movementCost':
      return { ...base, type: 'movementCost', multiplier: 2, terrainTag: 'difficult' };
    case 'darkness':
      return { ...base, type: 'darkness', darknessLevel: 1, darknessRank: 2 };
    case 'suppressWeather':
      return { ...base, type: 'suppressWeather' };
    case 'pauseGame':
      return { ...base, type: 'pauseGame', once: true };
    case 'notify':
      return {
        ...base,
        type: 'notify',
        message: region.value?.name ?? '',
        journalEntryId: null,
        journalPageId: null,
        gmOnly: false,
      };
    case 'applyEffect':
      return { ...base, type: 'applyEffect', effectUuid: '', removeOnExit: true };
    case 'executeMacro':
      return { ...base, type: 'executeMacro', macroId: null, script: '' };
  }
}

function addBehavior(): void {
  if (!region.value) return;
  const created = createBehavior(nextBehaviorType.value);
  patchRegion({ behaviors: [...region.value.behaviors, created] });
}

function toggleBehaviorEnabled(idx: number, enabled: boolean): void {
  if (!region.value) return;
  const next = region.value.behaviors.map((b, i) => (i === idx ? { ...b, disabled: !enabled } : b));
  patchRegion({ behaviors: next });
}

function removeBehavior(idx: number): void {
  if (!region.value) return;
  patchRegion({ behaviors: region.value.behaviors.filter((_, i) => i !== idx) });
}
</script>

<template>
  <div v-if="region" class="cfg-win">
    <div class="cfg-grid-2">
      <DuiTextField
        :model-value="region.name"
        :label="t('game.windows.region.name')"
        size="sm"
        @update:model-value="patchRegion({ name: $event }, 'reg:name')"
      />
      <DuiSelect
        :model-value="region.visibility"
        :options="visibilityOptions"
        :label="t('game.windows.region.visibility')"
        size="sm"
        @update:model-value="patchRegion({ visibility: $event })"
      />
    </div>

    <div class="cfg-grid-3">
      <DuiColorPicker
        :model-value="region.color"
        :label="t('game.windows.region.color')"
        @update:model-value="patchRegion({ color: $event }, 'reg:col')"
      />
      <DuiNumberField
        :model-value="region.elevation.bottom"
        :label="t('game.windows.region.elevBottom')"
        :step="5"
        nullable
        size="sm"
        @update:model-value="patchRegion({ elevation: { ...region.elevation, bottom: $event } })"
      />
      <DuiNumberField
        :model-value="region.elevation.top"
        :label="t('game.windows.region.elevTop')"
        :step="5"
        nullable
        size="sm"
        @update:model-value="patchRegion({ elevation: { ...region.elevation, top: $event } })"
      />
    </div>

    <div class="cfg-card">
      <div class="cfg-section-head">
        <span>{{ t('game.windows.region.shapesHeading') }}</span>
        <DuiBadge>{{ region.shapes.length }}</DuiBadge>
      </div>
      <div v-for="(shape, idx) in region.shapes" :key="idx" class="cfg-list-item">
        <span>{{ shape.type }}</span>
        <div class="cfg-row">
          <DuiButton variant="secondary" size="sm" @click="toggleShapeHole(idx)">
            {{
              shape.hole ? t('game.windows.region.shapeHole') : t('game.windows.region.shapeSolid')
            }}
          </DuiButton>
          <DuiButton variant="ghost" icon="trash-2" size="sm" @click="removeShape(idx)">
            {{ t('game.windows.remove') }}
          </DuiButton>
        </div>
      </div>
    </div>

    <div class="cfg-card">
      <div class="cfg-section-head">
        <span>{{ t('game.windows.region.behaviorsHeading') }}</span>
        <div class="cfg-row">
          <DuiSelect v-model="nextBehaviorType" :options="behaviorTypeOptions" size="sm" />
          <DuiButton variant="secondary" icon="plus" size="sm" @click="addBehavior">
            {{ t('game.windows.region.addBehavior') }}
          </DuiButton>
        </div>
      </div>
      <div v-for="(beh, idx) in region.behaviors" :key="beh.id" class="cfg-list-item">
        <span>{{ beh.name }}</span>
        <div class="cfg-row">
          <DuiSwitch
            :model-value="!beh.disabled"
            :label="t('game.windows.region.behaviorEnabled')"
            @update:model-value="toggleBehaviorEnabled(idx, $event)"
          />
          <DuiButton variant="ghost" icon="trash-2" size="sm" @click="removeBehavior(idx)">
            {{ t('game.windows.remove') }}
          </DuiButton>
        </div>
      </div>
    </div>

    <div class="cfg-footer">
      <DuiButton
        variant="danger"
        icon="trash-2"
        size="sm"
        @click="editor.deleteAndClose('region', objectId, windowId)"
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
