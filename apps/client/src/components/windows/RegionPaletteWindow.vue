<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  useI18n,
} from '@delve/ui';
import type { RegionStyle } from '@delve/engine';
import { REGION_RESTRICTION_TYPES, REGION_VISIBILITIES, type RegionDocument } from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

/**
 * "Palette" of Foundry: with a drawing tool it sets how the next regions look, with the Select tool it
 * changes all selected regions at once.
 */
export interface RegionPaletteHost {
  readonly isDrawing: boolean;
  readonly style: Partial<RegionStyle>;
  change(style: Partial<RegionStyle>): void;
}

const props = defineProps<{
  editor: SceneEditorContext;
  host: RegionPaletteHost;
  windowId: string;
}>();
const { t } = useI18n();
const engine = props.editor.engine;

const selected = computed<RegionDocument[]>(() => {
  void props.editor.revision.value;
  if (props.host.isDrawing) return [];
  const ids = new Set(
    engine.getSelectedObjects().flatMap((ref) => (ref.kind === 'region' ? [ref.id] : [])),
  );
  return engine
    .getRegions()
    .filter(({ id }) => ids.has(id) && engine.canEditObject({ kind: 'region', id }));
});
/** Changes of the selected regions that have not been applied yet. */
const draft = shallowRef<Partial<RegionStyle>>({});
const style = computed(() => (selected.value.length > 0 ? draft.value : props.host.style));

function set(change: Partial<RegionStyle>): void {
  const next = { ...style.value, ...change };
  for (const key of Object.keys(next) as (keyof RegionStyle)[]) {
    if (next[key] === undefined) delete next[key];
  }
  if (selected.value.length > 0) draft.value = next;
  else props.host.change(next);
}
/** What the field shows: what was set here, or what all selected regions have in common. */
function valueOf<K extends keyof RegionStyle>(key: K): RegionStyle[K] | null {
  const own = style.value[key];
  if (own !== undefined) return own as RegionStyle[K];
  const [first, ...rest] = selected.value;
  const same = (region: RegionDocument): boolean =>
    JSON.stringify(region[key]) === JSON.stringify(first?.[key]);
  return first && rest.every(same) ? (first[key] as RegionStyle[K]) : null;
}

const unset = computed(() =>
  t(selected.value.length > 0 ? 'game.regions.palette.mixed' : 'game.regions.palette.asUsual'),
);
const isGm = computed(() => props.editor.isGm());
const visibilityOptions = computed(() =>
  REGION_VISIBILITIES.filter((value) => isGm.value || value !== 'gm').map((value) => ({
    value,
    label: t(`game.windows.region.visibilities.${value}`),
  })),
);
const highlightOptions = computed(() =>
  (['shapes', 'coverage'] as const).map((value) => ({
    value,
    label: t(`game.windows.region.highlightModes.${value}`),
  })),
);
const yesNo = computed(() => [
  { value: 'yes', label: t('game.regions.palette.yes') },
  { value: 'no', label: t('game.regions.palette.no') },
]);
const WALLS_OFF = 'off';
const restrictionOptions = computed(() => [
  { value: WALLS_OFF, label: t('game.regions.palette.no') },
  ...REGION_RESTRICTION_TYPES.map((value) => ({
    value,
    label: t(`game.windows.region.restrictionTypes.${value}`),
  })),
]);
const restriction = computed(() => {
  const value = valueOf('restriction');
  return value && (value.enabled ? value.type : WALLS_OFF);
});
function setRestriction(value: string): void {
  const before = valueOf('restriction');
  const type = REGION_RESTRICTION_TYPES.find((it) => it === value);
  set({
    restriction: {
      enabled: type !== undefined,
      type: type ?? before?.type ?? 'move',
      priority: before?.priority ?? 0,
    },
  });
}

function apply(): void {
  for (const { id } of selected.value) engine.updateRegion(id, draft.value);
  draft.value = {};
  props.editor.commitSceneChange(t('game.regions.palette.history'));
}
function clone(): void {
  const source = selected.value.at(-1);
  if (!source) return;
  const { color, visibility, highlightMode, displayMeasurements, elevation } = source;
  const taken = { color, visibility, highlightMode, displayMeasurements, elevation };
  const copy = structuredClone({ ...taken, restriction: source.restriction });
  draft.value = copy;
  // The next regions are like it too
  props.host.change(copy);
}
function reset(): void {
  if (selected.value.length > 0) draft.value = {};
  else props.host.change({});
}
</script>

<template>
  <div class="cfg-win" data-testid="region-palette">
    <p class="cfg-note">
      {{
        selected.length > 0
          ? t('game.regions.palette.selected', { count: selected.length })
          : t('game.regions.palette.next')
      }}
    </p>
    <DuiSwitch
      :model-value="style.color !== undefined"
      :label="t('game.regions.palette.color')"
      data-testid="palette-color"
      @update:model-value="set({ color: $event ? (valueOf('color') ?? '#c9b07a') : undefined })"
    />
    <DuiColorPicker
      v-if="style.color !== undefined"
      :model-value="style.color"
      :label="t('game.windows.region.color')"
      @update:model-value="set({ color: $event })"
    />
    <DuiSelect
      :model-value="valueOf('visibility')"
      :options="visibilityOptions"
      :label="t('game.windows.region.visibility')"
      :placeholder="unset"
      size="sm"
      data-testid="palette-visibility"
      @update:model-value="set({ visibility: $event })"
    />
    <div class="cfg-grid-2">
      <DuiSelect
        :model-value="valueOf('highlightMode')"
        :options="highlightOptions"
        :label="t('game.windows.region.highlightMode')"
        :placeholder="unset"
        size="sm"
        @update:model-value="set({ highlightMode: $event })"
      />
      <DuiSelect
        :model-value="
          valueOf('displayMeasurements') === null
            ? null
            : valueOf('displayMeasurements')
              ? 'yes'
              : 'no'
        "
        :options="yesNo"
        :label="t('game.windows.region.displayMeasurements')"
        :placeholder="unset"
        size="sm"
        @update:model-value="set({ displayMeasurements: $event === 'yes' })"
      />
    </div>
    <DuiSelect
      :model-value="restriction"
      :options="restrictionOptions"
      :label="t('game.windows.region.restricted')"
      :placeholder="unset"
      size="sm"
      @update:model-value="setRestriction"
    />
    <DuiSwitch
      :model-value="style.elevation !== undefined"
      :label="t('game.regions.palette.elevation')"
      @update:model-value="
        set({
          elevation: $event ? (valueOf('elevation') ?? { bottom: null, top: null }) : undefined,
        })
      "
    />
    <div v-if="style.elevation" class="cfg-grid-2">
      <DuiNumberField
        :model-value="style.elevation.bottom"
        :label="t('game.windows.region.elevBottom')"
        :step="5"
        nullable
        placeholder="−∞"
        size="sm"
        @update:model-value="set({ elevation: { ...style.elevation!, bottom: $event } })"
      />
      <DuiNumberField
        :model-value="style.elevation.top"
        :label="t('game.windows.region.elevTop')"
        :step="5"
        nullable
        placeholder="∞"
        size="sm"
        @update:model-value="set({ elevation: { ...style.elevation!, top: $event } })"
      />
    </div>

    <div class="cfg-footer">
      <DuiButton variant="ghost" size="sm" icon="undo-2" @click="reset">
        {{ t('game.regions.palette.reset') }}
      </DuiButton>
      <div v-if="selected.length > 0" class="cfg-row">
        <DuiButton
          variant="secondary"
          size="sm"
          icon="copy"
          data-testid="palette-clone"
          @click="clone"
        >
          {{ t('game.regions.palette.clone') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          size="sm"
          icon="check"
          :disabled="Object.keys(draft).length === 0"
          data-testid="palette-apply"
          @click="apply"
        >
          {{ t('game.regions.palette.apply') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
