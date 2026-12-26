<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, vTooltip, useI18n } from '@delve/ui';
import {
  knownRankOf,
  type ActiveSpell,
  type SpellCollection,
  type SpellGroup,
} from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eSpellRow from './Pf2eSpellRow.vue';
import {
  browseSpells,
  createSpell,
  dropOnEntry,
  isLowerHalf,
  slotTag,
  typedNumber,
  type SpellDropSpot,
} from './spellSheet.js';

/** Spells of an entry at one rank with the slots of that rank. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  entry: SpellCollection;
  group: SpellGroup;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  drag: [ev: DragEvent, spell: ItemDocument, extra?: Record<string, unknown>];
}>();
const { t } = useI18n();

const act = (action: string): void => actOnSheet(props.ctx, action);
const isRitual = computed(() => props.entry.kind === 'ritual');
/** Spells of a prepared caster come from the preparation window. */
const isPrepared = computed(() => props.entry.kind === 'prepared');
const bySlot = computed(() => isPrepared.value && props.group.uses?.value === null);
const rank = computed(() => (props.group.id === 'focus' ? null : props.group.rank));
const title = computed(() => {
  if (props.group.id === 'cantrips') return t('pf2e.spellbook.cantrips');
  if (props.group.id === 'focus') {
    return t(
      props.actor.type === 'character' ? 'pf2e.spellbook.focusSpells' : 'pf2e.spellbook.focusPool',
    );
  }
  return t('pf2e.spellbook.rank', { n: props.group.rank });
});
const isPool = computed(() => props.group.id === 'focus');
/** Focus Points of a character are counted at the head of the entry. */
const uses = computed(() =>
  isPool.value && props.actor.type === 'character' ? null : props.group.uses,
);
const slotsLabel = computed(() =>
  t(isPool.value ? 'pf2e.spellbook.focusPoints' : 'pf2e.spellbook.slotsLeft'),
);
const slotsMaxLabel = computed(() =>
  t(isPool.value ? 'pf2e.spellbook.focusMax' : 'pf2e.spellbook.slotsMax'),
);
const resetLabel = computed(() =>
  t(isPool.value ? 'pf2e.spellbook.resetFocus' : 'pf2e.spellbook.resetSlots'),
);

const castAction = (it: ActiveSpell, index: number): string => {
  const { entry, group } = props;
  const inSlot = bySlot.value && group.rank > 0;
  return `cast:${entry.id}:${it.spell.id}:${inSlot ? `${group.rank}:${index}` : it.castRank}`;
};
const slotAction = (index: number): string | null =>
  bySlot.value ? slotTag(props.entry.id, props.group.rank, index) : null;

function setSlots(field: 'value' | 'max', ev: Event): void {
  const next = typedNumber(ev, props.group.uses?.[field] ?? 0);
  if (next === null) return;
  if (isPool.value) act(field === 'max' ? `set-focus-max:${next}` : `set-focus:${next}`);
  else act(`set-slot:${props.entry.id}:${props.group.rank}:${field}:${next}`);
}
const reset = (): void =>
  act(
    isPool.value
      ? `set-focus:${props.group.uses?.max ?? 0}`
      : `reset-slots:${props.entry.id}:${props.group.rank}`,
  );

const drop = (ev: DragEvent, spot: Partial<SpellDropSpot> = {}): void =>
  dropOnEntry(props.ctx, props.actor, ev, { entry: props.entry, rank: rank.value, ...spot });

function dropOnRow(ev: DragEvent, it: ActiveSpell, index: number): void {
  if (bySlot.value) drop(ev, { slot: index });
  else if (it.virtual) drop(ev);
  else drop(ev, { neighbour: { id: it.spell.id, after: isLowerHalf(ev) } });
}

const dragOf = (index: number): Record<string, unknown> | undefined =>
  bySlot.value ? { slot: slotTag(props.entry.id, props.group.rank, index) } : undefined;
/** The same spell may lie in several slots. */
const keyOf = (it: ActiveSpell | null, index: number): string =>
  bySlot.value || !it ? String(index) : `${it.spell.id}:${knownRankOf(it.spell, 0)}`;
</script>

<template>
  <div
    class="group"
    :data-testid="`pf2e-spell-group-${group.id}`"
    @drop.prevent.stop="drop($event)"
  >
    <div class="head">
      <span class="label">
        <strong>{{ title }}</strong>
        <span v-if="uses" class="slots" data-testid="pf2e-spell-slots">
          <template v-if="uses.value !== null">
            <input
              class="pf2e-mini-num"
              type="text"
              inputmode="numeric"
              :value="uses.value"
              :disabled="!ctx.editable"
              :aria-label="slotsLabel"
              data-testid="pf2e-slots-value"
              @change="setSlots('value', $event)"
            />
            <span>/</span>
          </template>
          <input
            v-tooltip="slotsMaxLabel"
            class="pf2e-mini-num"
            type="text"
            inputmode="numeric"
            :value="uses.max"
            :disabled="!ctx.editable"
            :aria-label="slotsMaxLabel"
            data-testid="pf2e-slots-max"
            @change="setSlots('max', $event)"
          />
          <button
            v-if="ctx.editable && uses.value !== null"
            v-tooltip="resetLabel"
            type="button"
            class="reset"
            :aria-label="resetLabel"
            data-testid="pf2e-reset-slots"
            @click="reset"
          >
            <DuiIcon name="rotate-cw" :size="13" />
          </button>
        </span>
        <span v-else-if="group.id === 'cantrips'" class="slots">∞</span>
      </span>
      <span class="column">{{ t('pf2e.browser.defense') }}</span>
      <span class="column">
        {{ t(entry.kind === 'innate' ? 'pf2e.spellbook.uses' : 'pf2e.browser.range') }}
      </span>
      <span class="controls">
        <template v-if="ctx.editable && !isPrepared && entry.item">
          <DuiIconButton
            icon="plus"
            size="sm"
            :label="t('pf2e.spellbook.createSpell')"
            data-testid="pf2e-create-spell"
            @click="createSpell(ctx, entry, group.rank, t('pf2e.spellbook.newSpell'))"
          />
          <DuiIconButton
            icon="search"
            size="sm"
            :label="t('pf2e.spellbook.browseSpells')"
            data-testid="pf2e-browse-spells"
            @click="browseSpells(ctx, entry, group.rank)"
          />
        </template>
        <DuiIconButton
          v-else-if="ctx.editable && isRitual"
          icon="plus"
          size="sm"
          :label="t('pf2e.spellbook.createRitual')"
          @click="createSpell(ctx, entry, group.rank, t('pf2e.spellbook.newRitual'))"
        />
      </span>
    </div>
    <ul class="list">
      <template v-for="(it, index) in group.active" :key="keyOf(it, index)">
        <Pf2eSpellRow
          v-if="it"
          :ctx="ctx"
          :active="it"
          :kind="entry.kind"
          :locale="locale"
          :cast-action="castAction(it, index)"
          :slot-action="slotAction(index)"
          @drag="(ev, spell) => emit('drag', ev, spell, dragOf(index))"
          @drop.prevent.stop="dropOnRow($event, it, index)"
        />
        <li
          v-else
          class="empty"
          data-testid="pf2e-empty-slot"
          @drop.prevent.stop="drop($event, { slot: index })"
        >
          {{ t('pf2e.spellbook.emptySlot') }}
        </li>
      </template>
    </ul>
  </div>
</template>

<style scoped>
.group + .group {
  margin-top: 6px;
}

.head {
  display: grid;
  grid-template-columns: var(--pf2e-spell-head-columns);
  align-items: center;
  gap: 8px;
  min-height: 30px;
  padding-left: 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.label,
.slots {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.label {
  gap: 10px;
  min-width: 0;
  font-size: 0.86rem;
}

.slots {
  color: var(--dui-text-secondary);
}

.slots .pf2e-mini-num {
  width: 28px;
}

.reset {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.reset:hover {
  background: var(--dui-hover);
  color: var(--dui-accent);
}

.column {
  color: var(--dui-text-muted);
  font-size: 0.7rem;
}

.controls {
  display: flex;
  justify-content: flex-end;
}

.list {
  margin: 0;
  padding: 0 0 0 4px;
  list-style: none;
}

.empty {
  display: flex;
  align-items: center;
  min-height: 34px;
  padding-left: 34px;
  border-top: 1px solid var(--dui-divider);
  color: var(--dui-text-muted);
  font-size: 0.78rem;
  font-style: italic;
}
</style>
