<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiCheckbox, DuiSegmented, useI18n } from '@delve/ui';
import type { CharacterAttack, CharacterDerivedData } from '../../actors/index.js';
import { activeExploration } from '../../hud/actions.js';
import { blastsOf, type BlastView } from '../../hud/blasts.js';
import { parseActionGlyph, publicNameOf, sysOf, traitsOf } from '../../hud/shared.js';
import type { RollOptionToggleEntry } from '../../rules/elements/index.js';
import { createPf2eItem } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eActionRow from './Pf2eActionRow.vue';
import Pf2eBlastRow from './Pf2eBlastRow.vue';
import Pf2eRollToggles from './Pf2eRollToggles.vue';
import Pf2eStrikeRow from './Pf2eStrikeRow.vue';

/** Tab of the attacks and actions (`actions.hbs` of the character sheet of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'drag-attack': [ev: DragEvent, attack: CharacterAttack];
  'drag-card': [ev: DragEvent, card: { id: string; name: string; img?: string }];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();
const { t } = useI18n();

const SUB_TABS = ['encounter', 'exploration', 'downtime'] as const;
const subTab = ref<(typeof SUB_TABS)[number]>('encounter');
const subTabOptions = computed(() =>
  SUB_TABS.map((value) => ({ value, label: t(`pf2e.character.subTabs.${value}`) })),
);

const attacks = computed(() => props.derived.attacks.filter((attack) => !attack.hidden));
const blasts = computed(() => blastsOf(props.actor, props.locale));

const flags = computed(() => (props.actor.flags.pf2e ?? {}) as Record<string, unknown>);
const hasStowed = computed(() =>
  props.actor.items.some(
    (it) => (it.type === 'weapon' || it.type === 'shield') && it.system.carryType === 'stowed',
  ),
);
function showStowed(shown: boolean): void {
  const raw = props.ctx.getRawDocument()?.flags ?? {};
  const pf2e = { ...(raw.pf2e as Record<string, unknown> | undefined), hideStowed: !shown };
  props.ctx.updateDocument({ flags: { ...raw, pf2e } });
}

const ENCOUNTER_LISTS = ['action', 'reaction', 'free'] as const;
type ActionList = (typeof ENCOUNTER_LISTS)[number] | 'active' | 'exploration' | 'downtime';

const lists = computed(() => {
  const found: Record<ActionList, ItemDocument[]> = {
    action: [],
    reaction: [],
    free: [],
    active: [],
    exploration: [],
    downtime: [],
  };
  const suppressed = new Set(props.derived.suppressed);
  const active = new Set(activeExploration(props.actor).map((it) => it.id));
  // The action of the blasts is shown as the blasts themselves
  const blastItem = blasts.value[0]?.itemId;
  for (const item of props.actor.items) {
    const glyph = glyphOf(item);
    if (item.type !== 'action' && !(item.type === 'feat' && glyph !== 'P')) continue;
    if (suppressed.has(item.id) || item.id === blastItem) continue;
    const traits = traitsOf(item);
    if (traits.includes('exploration')) {
      found[active.has(item.id) ? 'active' : 'exploration'].push(item);
    } else if (traits.includes('downtime')) found.downtime.push(item);
    else if (glyph === 'R') found.reaction.push(item);
    else if (glyph === 'F' || glyph === 'P') found.free.push(item);
    else found.action.push(item);
  }
  for (const list of Object.values(found)) {
    list.sort((a, b) =>
      publicNameOf(a, props.locale).localeCompare(publicNameOf(b, props.locale), props.locale),
    );
  }
  return found;
});
function glyphOf(item: ItemDocument) {
  const { actionType, actions } = sysOf(item);
  return parseActionGlyph(actionType === 'action' ? (actions ?? 1) : (actionType ?? 'passive'));
}

const COSTS: Readonly<Record<string, readonly string[]>> = {
  action: ['1', '2', '3'],
  reaction: ['reaction'],
  free: ['free'],
};
type EncounterList = (typeof ENCOUNTER_LISTS)[number];
const isEncounterList = (list: ActionList): list is EncounterList => list in COSTS;

function browse(list: ActionList): void {
  props.ctx.openCompendium({
    tab: 'actions',
    filters: isEncounterList(list) ? { actionCosts: COSTS[list]! } : { traits: [list] },
  });
}

function create(list: ActionList): void {
  const actionType = isEncounterList(list) ? list : 'free';
  props.ctx.addEmbeddedItem(
    createPf2eItem('action', t(`pf2e.actionsTab.newItem.${actionType}`), {
      actionType,
      actions: actionType === 'action' ? 1 : null,
      traits: { value: isEncounterList(list) ? [] : [list], rarity: 'common' },
    }),
  );
}

const sections = computed<{ list: ActionList; title: string }[]>(() => {
  if (subTab.value === 'encounter') {
    return ENCOUNTER_LISTS.map((list) => ({ list, title: t(`pf2e.actionsTab.lists.${list}`) }));
  }
  const title = t('pf2e.actionsTab.lists.action');
  if (subTab.value === 'downtime') return [{ list: 'downtime', title }];
  return [
    ...(lists.value.active.length > 0
      ? [{ list: 'active' as const, title: t('pf2e.actionsTab.lists.active') }]
      : []),
    { list: 'exploration', title },
  ];
});

const dragBlast = (ev: DragEvent, blast: BlastView): void =>
  emit('drag-card', ev, { id: `blast-${blast.element}`, name: blast.label, img: blast.img });
const dragToggle = (ev: DragEvent, toggle: RollOptionToggleEntry): void =>
  emit('drag-card', ev, {
    id: `roll-option-${toggle.option}`,
    name: toggle.text[props.locale],
    img: props.actor.items.find((it) => it.id === toggle.itemId)?.img ?? undefined,
  });
</script>

<template>
  <div class="pf2e-scroll">
    <DuiSegmented
      v-model="subTab"
      class="sub-tabs"
      :options="subTabOptions"
      :label="t('pf2e.character.actions')"
      size="sm"
    />

    <template v-if="subTab === 'encounter'">
      <Pf2eRollToggles
        :ctx="ctx"
        :actor="actor"
        :locale="locale"
        placement="actions"
        @drag="dragToggle"
      />
      <section class="pf2e-card">
        <div class="pf2e-card-head head">
          <span>{{ t('pf2e.actionsTab.attacks') }}</span>
          <DuiCheckbox
            v-if="hasStowed"
            :model-value="flags.hideStowed !== true"
            :label="t('pf2e.character.carry.stowed')"
            :disabled="!ctx.editable"
            data-testid="pf2e-show-stowed"
            @update:model-value="showStowed"
          />
        </div>
        <ul v-if="blasts.length > 0" class="list" data-testid="pf2e-blasts">
          <Pf2eBlastRow
            v-for="(blast, index) in blasts"
            :key="blast.element"
            :ctx="ctx"
            :actor="actor"
            :blast="blast"
            :locale="locale"
            :editable="index === 0"
            @drag="dragBlast"
          />
        </ul>
        <ul class="list" data-testid="pf2e-strikes">
          <Pf2eStrikeRow
            v-for="attack in attacks"
            :key="attack.itemId"
            :ctx="ctx"
            :actor="actor"
            :attack="attack"
            :locale="locale"
            @drag="(ev, dragged) => emit('drag-attack', ev, dragged)"
          />
        </ul>
      </section>
    </template>

    <section
      v-for="{ list, title } in sections"
      :key="list"
      class="pf2e-card"
      :data-testid="`pf2e-actions-${list}`"
    >
      <div class="pf2e-card-head head">
        <span>{{ title }}</span>
        <span v-if="ctx.editable" class="controls">
          <DuiButton
            v-if="list === 'active'"
            variant="ghost"
            icon="x"
            size="sm"
            data-testid="pf2e-clear-exploration"
            @click="actOnSheet(ctx, 'clear-exploration')"
          >
            {{ t('pf2e.actionsTab.clear') }}
          </DuiButton>
          <template v-else>
            <DuiButton
              variant="ghost"
              icon="plus"
              size="sm"
              :data-testid="`pf2e-create-${list}`"
              @click="create(list)"
            >
              {{ t('pf2e.actionsTab.create') }}
            </DuiButton>
            <DuiButton
              variant="ghost"
              icon="search"
              size="sm"
              :data-testid="`pf2e-browse-${list}`"
              @click="browse(list)"
            >
              {{ t('pf2e.actionsTab.browse') }}
            </DuiButton>
          </template>
        </span>
      </div>
      <ul v-if="lists[list].length > 0" class="list">
        <Pf2eActionRow
          v-for="item in lists[list]"
          :key="item.id"
          :ctx="ctx"
          :item="item"
          :locale="locale"
          :active="subTab === 'exploration' ? list === 'active' : null"
          @drag="(ev, dragged) => emit('drag-item', ev, dragged, 'action')"
        />
      </ul>
      <p v-else class="pf2e-muted empty">{{ t('pf2e.actionsTab.nothing') }}</p>
    </section>
  </div>
</template>

<style scoped>
.sub-tabs {
  align-self: flex-start;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 34px;
}

.controls {
  display: flex;
  gap: 2px;
}

.list {
  margin: 0;
  padding: 0 10px;
  list-style: none;
}

.empty {
  margin: 0;
  padding: 8px 10px;
}
</style>
