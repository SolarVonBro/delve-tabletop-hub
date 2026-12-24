<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiSegmented,
  DuiSelect,
  DuiTabs,
  DuiTextField,
  useI18n,
  useWindows,
  type SelectOption,
} from '@delve/ui';
import {
  PROTOTYPE_OVERRIDES_BASE,
  TOKEN_DISPLAY_MODES,
  TOKEN_DISPOSITIONS,
  TOKEN_TURN_MARKER_MODES,
  TURN_MARKER_ANIMATIONS,
  parsePrototypeTokenOverrides,
  type PrototypeTokenOverride,
  type PrototypeTokenOverrides,
} from '@delve/shared';
import type { SceneEditorContext } from './editorContext';

/**
 * World overrides of prototype tokens: the core Foundry v13 window `PrototypeOverridesConfig` (a tab per
 * actor type with the parts "Basics" and "Turn Marker").
 */
const props = defineProps<{
  windowId: string;
  data: PrototypeTokenOverrides;
  actorTypes: ReadonlyArray<{ type: string; label: string }>;
  pickAsset?: SceneEditorContext['pickAsset'];
  onSave: (next: PrototypeTokenOverrides) => void;
}>();

const { t } = useI18n();
const windows = useWindows();

const draft = ref<PrototypeTokenOverrides>(parsePrototypeTokenOverrides(props.data));
const type = ref<string>(PROTOTYPE_OVERRIDES_BASE);
const part = ref<'basics' | 'marker'>('basics');

const typeTabs = computed(() => [
  { id: PROTOTYPE_OVERRIDES_BASE, label: t('game.protoOverrides.allTypes') },
  ...props.actorTypes.map((a) => ({ id: a.type, label: a.label })),
]);
const partOptions = computed(() => [
  { value: 'basics' as const, label: t('game.protoOverrides.basics') },
  { value: 'marker' as const, label: t('game.protoOverrides.marker') },
]);

const current = computed<PrototypeTokenOverride>(() => draft.value[type.value] ?? {});
function patch(next: Partial<PrototypeTokenOverride>): void {
  draft.value = { ...draft.value, [type.value]: { ...current.value, ...next } };
}

/** The empty value means "not set": the prototype of the actor decides. */
function options<T extends string>(values: readonly T[], key: string): SelectOption<string>[] {
  return [
    { value: '', label: t('game.protoOverrides.notSet') },
    ...values.map((v) => ({ value: v as string, label: t(`game.windows.token.${key}.${v}`) })),
  ];
}
const displayOptions = computed(() => options(TOKEN_DISPLAY_MODES, 'visibilityModes'));
const dispositionOptions = computed(() => options(TOKEN_DISPOSITIONS, 'dispositions'));
const markerModeOptions = computed(() => options(TOKEN_TURN_MARKER_MODES, 'turnMarkerModes'));
const markerAnimOptions = computed(() => options(TURN_MARKER_ANIMATIONS, 'turnMarkerAnims'));
const flagOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('game.protoOverrides.notSet') },
  { value: 'yes', label: t('game.protoOverrides.yes') },
  { value: 'no', label: t('game.protoOverrides.no') },
]);

const pick = <T extends string>(value: string): T | undefined => (value ? (value as T) : undefined);
const toFlag = (value: string): boolean | undefined => (value ? value === 'yes' : undefined);
const fromFlag = (value: boolean | undefined): string =>
  value === undefined ? '' : value ? 'yes' : 'no';

function patchMarker(next: NonNullable<PrototypeTokenOverride['turnMarker']>): void {
  patch({ turnMarker: { ...current.value.turnMarker, ...next } });
}

function save(): void {
  props.onSave(parsePrototypeTokenOverrides(draft.value));
  void windows.close(props.windowId);
}
</script>

<template>
  <div class="cfg-win" data-testid="prototype-overrides-window">
    <p class="cfg-hint po-hint">{{ t('game.protoOverrides.hint') }}</p>
    <DuiTabs
      v-model="type"
      class="po-types"
      :tabs="typeTabs"
      orientation="vertical"
      :label="t('game.protoOverrides.typesLabel')"
    >
      <div class="cfg-stack po-body">
        <DuiSegmented
          v-model="part"
          :options="partOptions"
          :label="t('game.protoOverrides.partsLabel')"
          size="sm"
          block
        />
        <template v-if="part === 'basics'">
          <DuiSelect
            :model-value="current.displayName ?? ''"
            :options="displayOptions"
            :label="t('game.windows.token.displayName')"
            size="sm"
            data-testid="override-display-name"
            @update:model-value="patch({ displayName: pick($event) })"
          />
          <DuiSelect
            :model-value="current.displayBars ?? ''"
            :options="displayOptions"
            :label="t('game.windows.token.displayBars')"
            size="sm"
            data-testid="override-display-bars"
            @update:model-value="patch({ displayBars: pick($event) })"
          />
          <DuiSelect
            :model-value="current.disposition ?? ''"
            :options="dispositionOptions"
            :label="t('game.windows.token.disposition')"
            size="sm"
            @update:model-value="patch({ disposition: pick($event) })"
          />
          <DuiSelect
            :model-value="fromFlag(current.lockRotation)"
            :options="flagOptions"
            :label="t('game.windows.token.lockRotation')"
            size="sm"
            @update:model-value="patch({ lockRotation: toFlag($event) })"
          />
          <DuiSelect
            :model-value="fromFlag(current.sight?.enabled)"
            :options="flagOptions"
            :label="t('game.protoOverrides.sight')"
            size="sm"
            @update:model-value="patch({ sight: { enabled: toFlag($event) } })"
          />
          <DuiSelect
            :model-value="fromFlag(current.ring?.enabled)"
            :options="flagOptions"
            :label="t('game.windows.token.ringEnabled')"
            size="sm"
            @update:model-value="patch({ ring: { enabled: toFlag($event) } })"
          />
        </template>
        <template v-else>
          <DuiSelect
            :model-value="current.turnMarker?.mode ?? ''"
            :options="markerModeOptions"
            :label="t('game.windows.token.turnMarkerMode')"
            size="sm"
            @update:model-value="patchMarker({ mode: pick($event) })"
          />
          <DuiSelect
            :model-value="current.turnMarker?.animation ?? ''"
            :options="markerAnimOptions"
            :label="t('game.windows.token.turnMarkerAnim')"
            size="sm"
            @update:model-value="patchMarker({ animation: pick($event) })"
          />
          <div class="cfg-pick-row">
            <DuiTextField
              :model-value="current.turnMarker?.src ?? ''"
              :label="t('game.windows.token.turnMarkerSrc')"
              size="sm"
              @update:model-value="patchMarker({ src: $event || undefined })"
            />
            <DuiButton
              v-if="pickAsset"
              size="sm"
              variant="secondary"
              icon="image"
              @click="pickAsset('image', (ref) => patchMarker({ src: ref }))"
            >
              {{ t('game.protoOverrides.browse') }}
            </DuiButton>
          </div>
          <DuiSelect
            :model-value="fromFlag(current.turnMarker?.disposition)"
            :options="flagOptions"
            :label="t('game.windows.token.turnMarkerDisposition')"
            size="sm"
            @update:model-value="patchMarker({ disposition: toFlag($event) })"
          />
        </template>
      </div>
    </DuiTabs>

    <div class="cfg-footer">
      <DuiButton
        variant="secondary"
        icon="undo-2"
        size="sm"
        data-testid="overrides-reset"
        @click="draft = {}"
      >
        {{ t('game.protoOverrides.reset') }}
      </DuiButton>
      <DuiButton variant="primary" icon="check" size="sm" data-testid="overrides-save" @click="save">
        {{ t('game.protoOverrides.save') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.po-hint {
  margin: 0;
}

.po-types {
  flex: 1 1 auto;
  min-height: 0;
}

.po-body {
  padding-top: 0;
}
</style>
