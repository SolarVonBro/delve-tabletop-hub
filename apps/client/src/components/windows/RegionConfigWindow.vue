<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTabs,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
  type TabItem,
} from '@delve/ui';
import {
  REGION_RESTRICTION_TYPES,
  REGION_VISIBILITIES,
  type RegionBehaviorDocument,
  type RegionDocument,
  type RegionShape,
} from '@delve/shared';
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

const isGm = computed(() => props.editor.isGm());
const activeTab = ref('appearance');
const tabs = computed<TabItem[]>(() => [
  { id: 'appearance', label: t('game.windows.region.tabs.appearance') },
  {
    id: 'shapes',
    label: t('game.windows.region.tabs.shapes'),
    badge: region.value?.shapes.length ?? 0,
  },
  { id: 'placement', label: t('game.windows.region.tabs.placement') },
  // What a region does is up to the GM
  ...(isGm.value
    ? [
        {
          id: 'behaviors',
          label: t('game.windows.region.tabs.behaviors'),
          badge: region.value?.behaviors.length || undefined,
        },
      ]
    : []),
]);

const visibilityOptions = computed<SelectOption<RegionDocument['visibility']>[]>(() =>
  REGION_VISIBILITIES.filter((value) => isGm.value || value !== 'gm').map((value) => ({
    value,
    label: t(`game.windows.region.visibilities.${value}`),
  })),
);
const highlightOptions = computed<SelectOption<RegionDocument['highlightMode']>[]>(() => [
  { value: 'shapes', label: t('game.windows.region.highlightModes.shapes') },
  { value: 'coverage', label: t('game.windows.region.highlightModes.coverage') },
]);
const restrictionOptions = computed<SelectOption<RegionDocument['restriction']['type']>[]>(() =>
  REGION_RESTRICTION_TYPES.map((value) => ({
    value,
    label: t(`game.windows.region.restrictionTypes.${value}`),
  })),
);
/** Tokens the person may attach the region to. */
const tokenOptions = computed<SelectOption<string>[]>(() => {
  void props.editor.revision.value;
  const { tokens } = props.editor.engine;
  return [
    { value: '', label: t('game.windows.none') },
    ...tokens
      .getAllTokens()
      .filter(({ id }) => isGm.value || tokens.canControlToken(id))
      .map(({ id, name }) => ({ value: id, label: name })),
  ];
});

// Sizes of the shapes are given in units of the scene, places and turns as they are stored
const grid = computed(() => {
  void props.editor.revision.value;
  return props.editor.getCurrentScene()?.grid ?? { size: 100, distance: 5, units: '' };
});
type ShapeField =
  'radius' | 'radiusX' | 'radiusY' | 'length' | 'width' | 'height' | 'angle' | 'rotation';
const SHAPE_FIELDS: Record<RegionShape['type'], readonly ShapeField[]> = {
  rectangle: ['width', 'height', 'rotation'],
  ellipse: ['radiusX', 'radiusY', 'rotation'],
  circle: ['radius'],
  cone: ['radius', 'angle', 'rotation'],
  line: ['length', 'width', 'rotation'],
  ring: ['radius'],
  emanation: ['radius'],
  polygon: [],
};
const isTurn = (field: ShapeField): boolean => field === 'angle' || field === 'rotation';
const pixelsPerUnit = computed(() => grid.value.size / Math.max(0.1, grid.value.distance));

function shapeValue(shape: RegionShape, field: ShapeField): number {
  const value = Number((shape as unknown as Record<string, number>)[field]);
  return Math.round((isTurn(field) ? value : value / pixelsPerUnit.value) * 10) / 10;
}

function setShapeValue(index: number, field: ShapeField, value: number | null): void {
  if (value === null || !region.value) return;
  const stored = isTurn(field) ? value : Math.max(1, value * pixelsPerUnit.value);
  const shapes = region.value.shapes.map((shape, i) =>
    i === index ? ({ ...shape, [field]: stored } as RegionShape) : shape,
  );
  patchRegion({ shapes }, `reg:shape:${index}:${field}`);
}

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
    <DuiTabs
      v-model="activeTab"
      :tabs="tabs"
      :label="t('game.windows.region.title', { name: region.name })"
    >
      <div v-if="activeTab === 'appearance'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiTextField
            :model-value="region.name"
            :label="t('game.windows.region.name')"
            size="sm"
            @update:model-value="patchRegion({ name: $event }, 'reg:name')"
          />
          <DuiColorPicker
            :model-value="region.color"
            :label="t('game.windows.region.color')"
            @update:model-value="patchRegion({ color: $event }, 'reg:col')"
          />
        </div>
        <DuiSelect
          :model-value="region.visibility"
          :options="visibilityOptions"
          :label="t('game.windows.region.visibility')"
          size="sm"
          data-testid="region-visibility"
          @update:model-value="patchRegion({ visibility: $event })"
        />
        <DuiSelect
          :model-value="region.highlightMode"
          :options="highlightOptions"
          :label="t('game.windows.region.highlightMode')"
          size="sm"
          data-testid="region-highlight"
          @update:model-value="patchRegion({ highlightMode: $event })"
        />
        <DuiSwitch
          :model-value="region.displayMeasurements"
          :label="t('game.windows.region.displayMeasurements')"
          @update:model-value="patchRegion({ displayMeasurements: $event })"
        />
        <DuiButton
          v-if="isGm && editor.configureOwnership"
          variant="secondary"
          icon="key-round"
          size="sm"
          @click="editor.configureOwnership(objectId)"
        >
          {{ t('game.windows.region.ownership') }}
        </DuiButton>
      </div>

      <div v-else-if="activeTab === 'shapes'" class="cfg-stack">
        <div v-for="(shape, idx) in region.shapes" :key="idx" class="cfg-card">
          <div class="cfg-section-head">
            <span>{{ t(`game.windows.region.shapes.${shape.type}`) }}</span>
            <div class="cfg-row">
              <DuiButton variant="secondary" size="sm" @click="toggleShapeHole(idx)">
                {{
                  shape.hole
                    ? t('game.windows.region.shapeHole')
                    : t('game.windows.region.shapeSolid')
                }}
              </DuiButton>
              <DuiButton
                variant="ghost"
                icon="trash-2"
                size="sm"
                :disabled="region.shapes.length === 1"
                @click="removeShape(idx)"
              >
                {{ t('game.windows.remove') }}
              </DuiButton>
            </div>
          </div>
          <div v-if="SHAPE_FIELDS[shape.type].length > 0" class="cfg-grid-3">
            <DuiNumberField
              v-for="field in SHAPE_FIELDS[shape.type]"
              :key="field"
              :model-value="shapeValue(shape, field)"
              :label="
                isTurn(field)
                  ? t(`game.windows.region.fields.${field}`)
                  : `${t(`game.windows.region.fields.${field}`)}, ${grid.units}`
              "
              :min="field === 'rotation' ? undefined : 1"
              :max="field === 'angle' ? 360 : undefined"
              :step="isTurn(field) ? 5 : grid.distance"
              size="sm"
              @update:model-value="setShapeValue(idx, field, $event)"
            />
          </div>
        </div>
      </div>

      <div v-else-if="activeTab === 'placement'" class="cfg-stack">
        <div class="cfg-grid-2">
          <DuiNumberField
            :model-value="region.elevation.bottom"
            :label="t('game.windows.region.elevBottom')"
            :step="5"
            nullable
            placeholder="∞"
            size="sm"
            @update:model-value="
              patchRegion({ elevation: { ...region.elevation, bottom: $event } })
            "
          />
          <DuiNumberField
            :model-value="region.elevation.top"
            :label="t('game.windows.region.elevTop')"
            :step="5"
            nullable
            placeholder="∞"
            size="sm"
            @update:model-value="patchRegion({ elevation: { ...region.elevation, top: $event } })"
          />
        </div>
        <DuiSelect
          :model-value="region.attachment.token ?? ''"
          :options="tokenOptions"
          :label="t('game.windows.region.attachment')"
          :hint="t('game.windows.region.attachmentHint')"
          size="sm"
          data-testid="region-attachment"
          @update:model-value="patchRegion({ attachment: { token: $event || null } })"
        />
        <DuiSwitch
          :model-value="region.restriction.enabled"
          :label="t('game.windows.region.restricted')"
          :description="t('game.windows.region.restrictedHint')"
          @update:model-value="
            patchRegion({ restriction: { ...region.restriction, enabled: $event } })
          "
        />
        <DuiSelect
          v-if="region.restriction.enabled"
          :model-value="region.restriction.type"
          :options="restrictionOptions"
          :label="t('game.windows.region.restrictionType')"
          size="sm"
          @update:model-value="
            patchRegion({ restriction: { ...region.restriction, type: $event } })
          "
        />
      </div>

      <div v-else class="cfg-stack">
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
    </DuiTabs>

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
