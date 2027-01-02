<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DuiButton,
  DuiColorPicker,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import {
  DARKNESS_MODES,
  REGION_EVENTS,
  REGION_TEXT_AUDIENCES,
  TELEPORT_PLACEMENTS,
  TOKEN_MOVEMENT_ACTIONS,
  type BehaviorOf,
  type RegionBehaviorDocument,
  type RegionBehaviorType,
  type RegionDocument,
  type TokenMovementAction,
} from '@delve/shared';
import { behaviorKinds, kindOf, withValue, type RegionTools } from '../../state/regionBehaviors';
import PickList from './PickList.vue';
import SystemFields from './SystemFields.vue';

/** The parameters of one behavior of a region. */
const props = defineProps<{
  behavior: RegionBehaviorDocument;
  region: RegionDocument;
  /** The scene the region is in. */
  sceneId: string;
  regions: readonly RegionDocument[];
  tools: RegionTools;
}>();
const emit = defineEmits<{
  patch: [patch: Partial<RegionBehaviorDocument>, coalesceKey?: string];
}>();
const { t, locale } = useI18n();
const field = (key: string): string => t(`game.regions.fields.${key}`);

/** The behavior when it is of this type: a template does not narrow unions by itself. */
function as<T extends RegionBehaviorType>(type: T): BehaviorOf<T> | null {
  return props.behavior.type === type ? (props.behavior as BehaviorOf<T>) : null;
}
function patch<T extends RegionBehaviorType>(
  _type: T,
  change: Partial<BehaviorOf<T>>,
  coalesce?: string,
): void {
  emit('patch', change as Partial<RegionBehaviorDocument>, coalesce);
}

const events = computed(() => ('events' in props.behavior ? props.behavior.events : null));
const eventOptions = computed(() =>
  REGION_EVENTS.map((value) => ({ value, label: t(`game.regions.events.${value}`) })),
);
const movementOptions = computed(() =>
  TOKEN_MOVEMENT_ACTIONS.filter((action) => action !== 'displace').map((value) => ({
    value,
    label: t(`game.regions.movement.${value}`),
  })),
);
const optionsOf = <T extends string>(values: readonly T[], key: string): SelectOption<T>[] =>
  values.map((value) => ({ value, label: field(`${key}.${value}`) }));

// --- Teleport
const destinationOptions = computed(() =>
  props.tools.scenes().flatMap((scene) =>
    (scene.id === props.sceneId ? props.regions : scene.regions)
      .filter(({ id }) => scene.id !== props.sceneId || id !== props.region.id)
      .map((region) => ({
        value: `${scene.id}.${region.id}`,
        label: scene.id === props.sceneId ? region.name : `${scene.name}: ${region.name}`,
      })),
  ),
);
const destinations = computed(
  () => as('teleport')?.destinations.map((to) => `${to.sceneId}.${to.regionId}`) ?? [],
);
function setDestinations(values: readonly string[]): void {
  patch('teleport', {
    destinations: values.map((value) => {
      const [sceneId = '', regionId = ''] = value.split('.');
      return { sceneId, regionId };
    }),
  });
}

// --- What a step costs
const CLOSED = 'closed';
const COST_NAMES: Record<number, string> = { 1: 'normal', 2: 'difficult', 3: 'greater' };
const costLabel = (cost: number): string => {
  const name = COST_NAMES[cost];
  return name ? field(`costs.${name}`) : t('game.regions.fields.costs.times', { n: cost });
};
function costOptions(action: TokenMovementAction): SelectOption<string>[] {
  const own = as('movementCost')?.difficulties[action];
  const costs = [0.5, 1, 1.5, 2, 3, 4, 5];
  if (typeof own === 'number' && !costs.includes(own)) costs.push(own);
  return [
    ...costs.sort((a, b) => a - b).map((cost) => ({ value: String(cost), label: costLabel(cost) })),
    { value: CLOSED, label: field('costs.closed') },
  ];
}
const costOf = (action: TokenMovementAction): string => {
  const cost = as('movementCost')?.difficulties[action];
  return cost === null ? CLOSED : String(cost ?? 1);
};
const GROUND = movementOptions.value
  .map(({ value }) => value)
  .filter((action) => action !== 'fly' && action !== 'blink' && action !== 'jump');
function setCost(actions: readonly TokenMovementAction[], value: string): void {
  const cost = value === CLOSED ? null : Number(value);
  const difficulties = { ...as('movementCost')?.difficulties };
  for (const action of actions) {
    if (cost === 1) delete difficulties[action];
    else difficulties[action] = cost;
  }
  patch('movementCost', { difficulties });
}
const groundCost = computed(() => {
  const costs = new Set(GROUND.map(costOf));
  return costs.size === 1 ? [...costs][0]! : null;
});

// --- Journal
const entryOptions = computed(() => [
  { value: '', label: t('game.windows.none') },
  ...props.tools.journals().map(({ id, name }) => ({ value: id, label: name })),
]);
const pageOptions = computed(() => {
  const entry = props.tools.journals().find(({ id }) => id === as('notify')?.journalEntryId);
  return [
    { value: '', label: field('firstPage') },
    ...(entry?.pages ?? []).map(({ id, name }) => ({ value: id, label: name })),
  ];
});

// --- Effects
const effectNames = ref<Readonly<Record<string, { name: string; img: string | null }>>>({});
watch(
  () => as('applyEffect')?.effects ?? [],
  async (references) => {
    for (const reference of references) {
      if (effectNames.value[reference]) continue;
      const item = await props.tools.item(reference);
      effectNames.value = {
        ...effectNames.value,
        [reference]: item ?? { name: field('missing'), img: null },
      };
    }
  },
  { immediate: true },
);
const dropping = ref(false);
function dropEffect(event: DragEvent): void {
  dropping.value = false;
  const reference = props.tools.dropped(event);
  const effects = as('applyEffect')?.effects ?? [];
  if (reference && !effects.includes(reference)) {
    patch('applyEffect', { effects: [...effects, reference] });
  }
}

// --- Switches
const behaviorOptions = computed(() => {
  const kinds = behaviorKinds(props.tools.handlers(), t, locale.value);
  return props.regions.flatMap((region) =>
    region.behaviors.map((behavior) => ({
      value: behavior.id,
      label: `${region.name}: ${
        behavior.name || (kinds.find(({ kind }) => kind === kindOf(behavior))?.label ?? '')
      }`,
    })),
  );
});

// --- Scripts
const mayAllow = computed(() => props.tools.mayAllowScripts());
const macro = computed(() =>
  props.tools.macros().find(({ id }) => id === as('executeMacro')?.macroId),
);
const macroOptions = computed(() => [
  { value: '', label: t('game.windows.none') },
  ...props.tools.macros().map(({ id, name }) => ({ value: id, label: name })),
]);
/** What the GM has to read before it runs; `null` when there is nothing to allow. */
const waiting = computed(() => {
  const script = as('executeScript');
  if (script) return script.trusted || !script.source.trim() ? null : 'needed';
  const call = as('executeMacro');
  if (!call || !macro.value || call.approved === macro.value.command) return null;
  return call.approved === null ? 'needed' : 'changed';
});
const isAllowed = computed(() =>
  Boolean(as('executeScript')?.source.trim() || (as('executeMacro') && macro.value)),
);
function setMacro(id: string): void {
  const chosen = props.tools.macros().find((it) => it.id === id);
  patch('executeMacro', {
    macroId: chosen?.id ?? null,
    approved: chosen && mayAllow.value ? chosen.command : null,
  });
}
/** Allowed means it works: an imported script comes switched off. */
function allow(): void {
  if (as('executeScript')) patch('executeScript', { trusted: true, disabled: false });
  else patch('executeMacro', { approved: macro.value?.command ?? null, disabled: false });
}

// --- Behaviors of a system
const handler = computed(() =>
  props.tools.handlers().find(({ type }) => type === as('custom')?.handlerId),
);
</script>

<template>
  <div class="beh-fields">
    <template v-if="as('teleport')">
      <PickList
        :label="field('destinations')"
        :hint="field('destinationsHint')"
        :empty-text="field('noDestinations')"
        :options="destinationOptions"
        :model-value="destinations"
        data-testid="teleport-destinations"
        @update:model-value="setDestinations"
      />
      <DuiSwitch
        :model-value="as('teleport')!.choice"
        :label="field('choice')"
        @update:model-value="patch('teleport', { choice: $event })"
      />
      <DuiSwitch
        :model-value="as('teleport')!.revealed"
        :label="field('revealed')"
        @update:model-value="patch('teleport', { revealed: $event })"
      />
      <DuiSelect
        :model-value="as('teleport')!.placement"
        :options="optionsOf(TELEPORT_PLACEMENTS, 'placements')"
        :label="field('placement')"
        size="sm"
        @update:model-value="patch('teleport', { placement: $event })"
      />
      <DuiSwitch
        :model-value="as('teleport')!.snap"
        :label="field('snap')"
        @update:model-value="patch('teleport', { snap: $event })"
      />
    </template>

    <PickList
      v-else-if="as('changeLevel')"
      :label="field('movementActions')"
      :hint="field('movementActionsHint')"
      :options="movementOptions"
      :model-value="as('changeLevel')!.movementActions"
      @update:model-value="
        patch('changeLevel', { movementActions: $event as TokenMovementAction[] })
      "
    />

    <div v-else-if="as('elevation')" class="cfg-grid-2">
      <DuiSelect
        :model-value="as('elevation')!.mode"
        :options="optionsOf(['set', 'add'] as const, 'elevationModes')"
        :label="field('elevationMode')"
        size="sm"
        @update:model-value="patch('elevation', { mode: $event })"
      />
      <DuiNumberField
        :model-value="as('elevation')!.targetElevation"
        :label="field('elevation')"
        :step="5"
        size="sm"
        @update:model-value="patch('elevation', { targetElevation: $event ?? 0 }, 'elevation')"
      />
    </div>

    <template v-else-if="as('movementCost')">
      <DuiSelect
        :model-value="groundCost"
        :options="costOptions('walk')"
        :label="field('groundCost')"
        :placeholder="t('game.regions.palette.mixed')"
        size="sm"
        data-testid="ground-cost"
        @update:model-value="setCost(GROUND, $event)"
      />
      <div class="cfg-grid-2">
        <DuiSelect
          v-for="action in movementOptions"
          :key="action.value"
          :model-value="costOf(action.value)"
          :options="costOptions(action.value)"
          :label="action.label"
          size="sm"
          :data-testid="`cost-${action.value}`"
          @update:model-value="setCost([action.value], $event)"
        />
      </div>
    </template>

    <template v-else-if="as('darkness')">
      <DuiSelect
        :model-value="as('darkness')!.mode"
        :options="optionsOf(DARKNESS_MODES, 'darknessModes')"
        :label="field('darknessMode')"
        size="sm"
        data-testid="darkness-mode"
        @update:model-value="patch('darkness', { mode: $event })"
      />
      <DuiSlider
        :model-value="Math.round(as('darkness')!.modifier * 100)"
        :label="as('darkness')!.mode === 'override' ? field('darkness') : field('modifier')"
        :format="(value: number) => `${value}%`"
        :step="5"
        data-testid="darkness-modifier"
        @update:model-value="patch('darkness', { modifier: $event / 100 }, 'darkness')"
      />
    </template>

    <template v-else-if="as('scrollingText')">
      <div class="cfg-grid-2">
        <DuiTextField
          :model-value="as('scrollingText')!.text"
          :label="field('text')"
          size="sm"
          data-testid="scrolling-text"
          @update:model-value="patch('scrollingText', { text: $event }, 'text')"
        />
        <DuiColorPicker
          :model-value="as('scrollingText')!.color"
          :label="field('color')"
          @update:model-value="patch('scrollingText', { color: $event }, 'color')"
        />
      </div>
      <DuiSelect
        :model-value="as('scrollingText')!.visibility"
        :options="optionsOf(REGION_TEXT_AUDIENCES, 'audiences')"
        :label="field('visibility')"
        size="sm"
        @update:model-value="patch('scrollingText', { visibility: $event })"
      />
    </template>

    <template v-else-if="as('notify')">
      <DuiTextArea
        :model-value="as('notify')!.message"
        :label="field('message')"
        :rows="2"
        data-testid="notify-message"
        @update:model-value="patch('notify', { message: $event }, 'message')"
      />
      <div class="cfg-grid-2">
        <DuiSelect
          :model-value="as('notify')!.journalEntryId ?? ''"
          :options="entryOptions"
          :label="field('journal')"
          size="sm"
          @update:model-value="
            patch('notify', { journalEntryId: $event || null, journalPageId: null })
          "
        />
        <DuiSelect
          v-if="as('notify')!.journalEntryId"
          :model-value="as('notify')!.journalPageId ?? ''"
          :options="pageOptions"
          :label="field('page')"
          size="sm"
          @update:model-value="patch('notify', { journalPageId: $event || null })"
        />
      </div>
      <DuiSwitch
        :model-value="as('notify')!.gmOnly"
        :label="field('gmOnly')"
        @update:model-value="patch('notify', { gmOnly: $event })"
      />
    </template>

    <template v-else-if="as('applyEffect')">
      <div
        class="beh-drop"
        :class="{ over: dropping }"
        data-testid="effect-drop"
        @dragover.prevent="dropping = true"
        @dragleave="dropping = false"
        @drop.prevent.stop="dropEffect"
      >
        <span class="beh-drop__label">{{ field('effects') }}</span>
        <ul v-if="as('applyEffect')!.effects.length > 0">
          <li v-for="reference in as('applyEffect')!.effects" :key="reference">
            <img v-if="effectNames[reference]?.img" :src="effectNames[reference]!.img!" alt="" />
            <DuiIcon v-else name="sparkles" :size="16" />
            <span>{{ effectNames[reference]?.name ?? '…' }}</span>
            <DuiIconButton
              icon="x"
              size="sm"
              :label="t('game.regions.fields.remove', { name: effectNames[reference]?.name ?? '' })"
              @click="
                patch('applyEffect', {
                  effects: as('applyEffect')!.effects.filter((it) => it !== reference),
                })
              "
            />
          </li>
        </ul>
        <p>{{ field('effectsDrop') }}</p>
      </div>
      <DuiSwitch
        :model-value="as('applyEffect')!.removeOnExit"
        :label="field('removeOnExit')"
        @update:model-value="patch('applyEffect', { removeOnExit: $event })"
      />
    </template>

    <template v-else-if="as('toggleBehavior')">
      <PickList
        :label="field('enable')"
        :options="behaviorOptions"
        :model-value="as('toggleBehavior')!.enable"
        data-testid="toggle-enable"
        @update:model-value="patch('toggleBehavior', { enable: $event })"
      />
      <PickList
        :label="field('disable')"
        :options="behaviorOptions"
        :model-value="as('toggleBehavior')!.disable"
        data-testid="toggle-disable"
        @update:model-value="patch('toggleBehavior', { disable: $event })"
      />
    </template>

    <DuiSelect
      v-else-if="as('executeMacro')"
      :model-value="as('executeMacro')!.macroId ?? ''"
      :options="macroOptions"
      :label="field('macro')"
      :disabled="!mayAllow"
      size="sm"
      data-testid="region-macro"
      @update:model-value="setMacro"
    />

    <DuiTextArea
      v-else-if="as('executeScript')"
      class="beh-code"
      :model-value="as('executeScript')!.source"
      :label="field('script')"
      :hint="field('scriptHint')"
      :rows="5"
      :disabled="!mayAllow"
      data-testid="region-script"
      @update:model-value="patch('executeScript', { source: $event }, 'source')"
    />

    <template v-else-if="as('custom')">
      <SystemFields
        v-if="handler"
        :fields="handler.fields ?? []"
        :values="as('custom')!.config"
        @change="
          (key, value) => patch('custom', { config: withValue(as('custom')!.config, key, value) })
        "
      />
      <p v-else class="cfg-hint">
        {{ t('game.regions.behaviors.unknown', { type: as('custom')!.handlerId }) }}
      </p>
    </template>

    <template v-if="as('pauseGame') || as('scrollingText')">
      <DuiSwitch
        :model-value="(as('pauseGame') ?? as('scrollingText'))!.once"
        :label="field('once')"
        :description="field('onceHint')"
        @update:model-value="
          patch(as('pauseGame') ? 'pauseGame' : 'scrollingText', { once: $event })
        "
      />
    </template>

    <div v-if="waiting" class="beh-approval" data-testid="script-approval">
      <p>
        <DuiIcon name="triangle-alert" :size="16" />
        {{ t(`game.regions.approval.${waiting}`) }}
      </p>
      <pre v-if="macro && as('executeMacro')">{{ macro.command }}</pre>
      <DuiButton v-if="mayAllow" variant="primary" size="sm" icon="check" @click="allow">
        {{ t('game.regions.approval.allow') }}
      </DuiButton>
    </div>
    <p v-else-if="isAllowed" class="cfg-hint beh-allowed">
      <DuiIcon name="shield-check" :size="14" /> {{ t('game.regions.approval.allowed') }}
    </p>
    <p v-if="(as('executeMacro') || as('executeScript')) && !mayAllow" class="cfg-hint">
      {{ t('game.regions.approval.noRight') }}
    </p>

    <PickList
      v-if="events"
      :label="field('events')"
      :options="eventOptions"
      :model-value="events"
      data-testid="behavior-events"
      @update:model-value="emit('patch', { events: $event } as Partial<RegionBehaviorDocument>)"
    />
    <p v-if="events?.length === 0" class="cfg-hint">{{ field('noEvents') }}</p>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.beh-fields {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}
.beh-drop {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
  padding: var(--dui-space-2);
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
}
.beh-drop.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}
.beh-drop__label {
  color: var(--dui-text-secondary);
  font-weight: var(--dui-weight-medium);
}
.beh-drop ul {
  display: grid;
  gap: var(--dui-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.beh-drop li {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}
.beh-drop li > span {
  flex: 1;
}
.beh-drop img {
  width: 24px;
  height: 24px;
  border-radius: var(--dui-radius-sm);
}
.beh-drop p {
  margin: 0;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
.beh-code :deep(textarea) {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
}
.beh-approval {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--dui-space-2);
  padding: var(--dui-space-2);
  border: 1px solid var(--dui-warning);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-warning-soft);
}
.beh-approval p,
.beh-allowed {
  display: flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  margin: 0;
}
.beh-approval pre {
  align-self: stretch;
  max-height: 160px;
  margin: 0;
  padding: var(--dui-space-2);
  overflow: auto;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
  white-space: pre-wrap;
}
</style>
