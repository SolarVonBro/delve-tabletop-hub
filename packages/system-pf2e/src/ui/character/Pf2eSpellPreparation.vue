<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiActionGlyph,
  DuiCheckbox,
  DuiIcon,
  DuiIconButton,
  DuiTextField,
  openMenuAt,
  searchKey,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { loadSpell, spellTraits } from '../../magic/index.js';
import {
  autoRankOf,
  castRankIn,
  levelOf,
  preparationOf,
  spellCollectionsOf,
  type PreparationRow,
} from '../../spells/index.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eSpellSummary from './Pf2eSpellSummary.vue';
import {
  browseSpells,
  createSpell,
  dropOnEntry,
  isLowerHalf,
  spellDefense,
  spellRange,
} from './spellSheet.js';

/** Window where a prepared caster picks spells for the day (`SpellPreparationApp` of `foundryvtt/pf2e`). */
const props = defineProps<{ ctx: SheetContext<ActorDocument>; arg: string }>();
const { t } = useI18n();

const locale = computed(() => props.ctx.locale.value);
const actor = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});
const entry = computed(
  () =>
    (actor.value &&
      spellCollectionsOf(actor.value, locale.value).find((it) => it.id === props.arg)) ??
    null,
);

const query = ref('');
type Column = 'name' | 'prepared' | 'defense' | 'range';
const sort = ref<{ column: Column; down: boolean } | null>(null);
const opened = ref<ReadonlySet<string>>(new Set());

const autoRank = computed(() =>
  actor.value ? autoRankOf(entry.value?.item ?? null, levelOf(actor.value)) : 1,
);
const described = (row: PreparationRow) => {
  const loaded = loadSpell(row.spell, { rank: castRankIn(row.spell, 0, autoRank.value) });
  const src = resolvePf2eIcon(row.spell.img, 'spell');
  return {
    ...row,
    loaded,
    img: props.ctx.imageUrl?.(src) ?? src,
    defense: spellDefense(loaded, locale.value),
    range: spellRange(loaded.range, locale.value),
  };
};
type Row = ReturnType<typeof described>;

const groups = computed(() =>
  entry.value
    ? preparationOf(entry.value).map(({ rows, ...group }) => ({
        ...group,
        rows: rows.map(described),
      }))
    : [],
);

const matches = ({ spell }: Row, needle: string): boolean =>
  searchKey(spell.name).includes(needle) ||
  spellTraits(spell).some(
    (it) => it.includes(needle) || searchKey(formatTraitLabel(it, locale.value)).includes(needle),
  );

const feet = (range: string): number => Number(/\d+/.exec(range)?.[0] ?? -1);
function compare(a: Row, b: Row, column: Column): number {
  if (column === 'prepared') return a.prepared + Number(a.picked) - (b.prepared + Number(b.picked));
  if (column === 'range') return feet(a.range) - feet(b.range) || a.range.localeCompare(b.range);
  if (column === 'defense') return a.defense.localeCompare(b.defense, locale.value);
  return a.spell.name.localeCompare(b.spell.name, locale.value);
}

const shown = computed(() => {
  const needle = searchKey(query.value);
  const order = sort.value;
  return groups.value
    .map((group) => {
      const rows = needle ? group.rows.filter((row) => matches(row, needle)) : [...group.rows];
      if (order) rows.sort((a, b) => compare(a, b, order.column) * (order.down ? -1 : 1));
      return { ...group, rows };
    })
    .filter(({ rows }) => !needle || rows.length > 0);
});
const found = computed(() => shown.value.reduce((n, { rows }) => n + rows.length, 0));

/** First click sorts up, the second down, the third gives the order of the player back. */
function sortBy(column: Column): void {
  const { column: now, down } = sort.value ?? {};
  sort.value = now !== column ? { column, down: false } : down ? null : { column, down: true };
}
const sortIcon = (column: Column): string =>
  sort.value?.column === column ? (sort.value.down ? 'arrow-down' : 'arrow-up') : 'arrow-up-down';

const COLUMNS = ['prepared', 'defense', 'range'] as const;
const columnName = (column: Column): string =>
  ({
    name: t('pf2e.spellbook.spell'),
    prepared: t('pf2e.spellbook.prepared'),
    defense: t('pf2e.browser.defense'),
    range: t('pf2e.browser.range'),
  })[column];
const rankName = (rank: number): string =>
  rank === 0 ? t('pf2e.spellbook.cantrips') : t('pf2e.spellbook.rank', { n: rank });

const act = (action: string): void => actOnSheet(props.ctx, action);

/** With a choice of ranks a menu asks which. */
function step(ev: MouseEvent, row: Row, kind: 'prepare' | 'unprepare'): void {
  const ranks = kind === 'prepare' ? row.canPrepare : row.canUnprepare.map(({ rank }) => rank);
  const run = (rank: number): void => act(`${kind}-spell:${props.arg}:${rank}::${row.spell.id}`);
  if (ranks.length === 1) run(ranks[0]!);
  else {
    openMenuAt(
      ev.currentTarget as HTMLElement,
      ranks.map((rank) => ({ id: String(rank), label: rankName(rank), onSelect: () => run(rank) })),
    );
  }
}

function toggleText(id: string): void {
  const next = new Set(opened.value);
  if (!next.delete(id)) next.add(id);
  opened.value = next;
}

function drag(ev: DragEvent, { spell, img }: Row): void {
  const json = JSON.stringify({
    kind: 'SystemAction',
    id: `pf2e-spell-${spell.id}`,
    name: spell.name,
    img,
    actorId: actor.value?.id,
    itemId: spell.id,
    actionKind: 'spell',
  });
  ev.dataTransfer?.setData('application/x-delve-drag', json);
  ev.dataTransfer?.setData('text/plain', json);
}

/** In a sorted or a filtered list a place between two rows means nothing. */
const reorderable = computed(() => !sort.value && !query.value.trim());

function drop(ev: DragEvent, row: Row | null): void {
  if (!actor.value || !entry.value) return;
  const neighbour = row && reorderable.value ? { id: row.spell.id, after: isLowerHalf(ev) } : null;
  dropOnEntry(props.ctx, actor.value, ev, { entry: entry.value, rank: null, neighbour });
}
</script>

<template>
  <div
    v-if="entry"
    class="window"
    data-testid="pf2e-spell-preparation"
    @dragover.prevent
    @drop.prevent.stop="drop($event, null)"
  >
    <header>
      <h3>
        {{ entry.name }}
        <span v-if="entry.flexibleAvailable" class="available" data-testid="pf2e-flexible-count">
          {{ `${entry.flexibleAvailable.value} / ${entry.flexibleAvailable.max}` }}
        </span>
      </h3>
      <p>{{ t(entry.flexible ? 'pf2e.spellbook.hintFlexible' : 'pf2e.spellbook.hint') }}</p>
      <div class="search">
        <DuiTextField
          v-model="query"
          icon="search"
          size="sm"
          :placeholder="t('pf2e.spellbook.search')"
          data-testid="pf2e-preparation-search"
        />
        <span v-if="query.trim()" class="pf2e-muted">{{
          t('pf2e.spellbook.found', { n: found })
        }}</span>
      </div>
    </header>
    <div class="scroll">
      <section
        v-for="group in shown"
        :key="group.rank"
        :data-testid="`pf2e-preparation-${group.rank}`"
      >
        <div class="row head">
          <button type="button" class="sort title" @click="sortBy('name')">
            <strong>{{ rankName(group.rank) }}</strong>
            <span v-if="group.usage" class="usage">{{
              `${group.usage.value} / ${group.usage.max}`
            }}</span>
            <DuiIcon :name="sortIcon('name')" :size="11" />
          </button>
          <button
            v-for="column in COLUMNS"
            :key="column"
            type="button"
            class="sort"
            @click="sortBy(column)"
          >
            {{ columnName(column) }}
            <DuiIcon :name="sortIcon(column)" :size="11" />
          </button>
          <span class="controls">
            <template v-if="ctx.editable">
              <DuiIconButton
                icon="plus"
                size="sm"
                :label="t('pf2e.spellbook.createSpell')"
                @click="createSpell(ctx, entry, group.rank, t('pf2e.spellbook.newSpell'))"
              />
              <DuiIconButton
                icon="search"
                size="sm"
                :label="t('pf2e.spellbook.browseSpells')"
                @click="browseSpells(ctx, entry, group.rank)"
              />
            </template>
          </span>
        </div>
        <ul>
          <li v-if="group.rows.length === 0" class="empty">{{ t('pf2e.spellbook.noneKnown') }}</li>
          <li
            v-for="row in group.rows"
            :key="row.spell.id"
            :draggable="ctx.editable"
            data-testid="pf2e-preparation-row"
            :data-item-id="row.spell.id"
            @dragstart.stop="drag($event, row)"
            @drop.prevent.stop="drop($event, row)"
          >
            <div class="row">
              <span class="title">
                <button
                  type="button"
                  class="icon"
                  :aria-label="`${t('pf2e.common.toChat')}: ${row.spell.name}`"
                  :title="t('pf2e.common.toChat')"
                  @click="act(`item-to-chat:${row.spell.id}`)"
                >
                  <img :src="row.img" alt="" loading="lazy" />
                </button>
                <button
                  type="button"
                  class="pf2e-link-btn name"
                  :aria-expanded="opened.has(row.spell.id)"
                  @click="toggleText(row.spell.id)"
                >
                  {{ row.spell.name }}
                </button>
                <DuiActionGlyph :cost="row.loaded.time" />
              </span>
              <span class="count">
                <DuiCheckbox
                  v-if="row.picked !== null"
                  :model-value="row.picked"
                  :disabled="!ctx.editable || row.pickDisabled"
                  :label="t('pf2e.spellbook.pick')"
                  hide-label
                  data-testid="pf2e-pick-spell"
                  @update:model-value="act(`toggle-signature:${row.spell.id}`)"
                />
                <template v-else>
                  <DuiIconButton
                    v-if="ctx.editable"
                    icon="minus"
                    size="sm"
                    :label="t('pf2e.spellbook.unprepare')"
                    :disabled="row.prepared === 0"
                    data-testid="pf2e-unprepare-spell"
                    @click="step($event, row, 'unprepare')"
                  />
                  <DuiIcon
                    v-if="group.rank === 0 && row.prepared > 0"
                    name="check"
                    :size="15"
                    class="done"
                  />
                  <strong v-else :class="{ done: row.prepared > 0 }">{{ row.prepared }}</strong>
                  <DuiIconButton
                    v-if="ctx.editable"
                    icon="plus"
                    size="sm"
                    :label="
                      row.canPrepare.length > 0
                        ? t('pf2e.spellbook.prepareSpell')
                        : t(
                            group.rank === 0 && row.prepared > 0
                              ? 'pf2e.spellbook.cantripPrepared'
                              : 'pf2e.spellbook.noFreeSlots',
                          )
                    "
                    :disabled="row.canPrepare.length === 0"
                    data-testid="pf2e-prepare-spell"
                    @click="step($event, row, 'prepare')"
                  />
                </template>
              </span>
              <span class="cell">{{ row.defense }}</span>
              <span class="cell">{{ row.range }}</span>
              <span class="controls">
                <template v-if="ctx.editable">
                  <DuiIconButton
                    icon="pencil"
                    size="sm"
                    :label="t('pf2e.character.editItem')"
                    @click="ctx.openItemSheet(row.spell)"
                  />
                  <DuiIconButton
                    icon="trash-2"
                    size="sm"
                    :label="t('pf2e.common.delete')"
                    data-testid="pf2e-preparation-delete"
                    @click="ctx.deleteEmbeddedItem(row.spell.id)"
                  />
                </template>
              </span>
            </div>
            <Pf2eSpellSummary
              v-if="opened.has(row.spell.id)"
              :ctx="ctx"
              :spell="row.spell"
              :loaded="row.loaded"
              :locale="locale"
            />
          </li>
        </ul>
      </section>
      <p v-if="query.trim() && found === 0" class="empty">{{ t('pf2e.spellbook.nothingFound') }}</p>
    </div>
  </div>
  <p v-else class="gone">{{ t('pf2e.spellbook.entryGone') }}</p>
</template>

<style scoped>
.window {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 10px 12px;
}

h3 {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
}

.available {
  white-space: nowrap;
}

header p {
  margin: 2px 0 8px;
  color: var(--dui-text-muted);
  font-size: 0.8rem;
}

.search {
  display: flex;
  align-items: center;
  gap: 8px;
}

.search > :first-child {
  flex: 1;
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

section + section {
  margin-top: 8px;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

li {
  border-top: 1px solid var(--dui-divider);
}

.row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 84px 72px 66px 56px;
  align-items: center;
  gap: 6px;
  min-height: 36px;
}

.head {
  position: sticky;
  top: 0;
  z-index: 1;
  min-height: 30px;
  padding-left: 6px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
}

.sort {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 2px 0;
  border: 0;
  background: none;
  color: var(--dui-text-muted);
  font: inherit;
  font-size: 0.7rem;
  cursor: pointer;
}

.sort:hover {
  color: var(--dui-accent);
}

.sort.title {
  justify-content: flex-start;
  color: var(--dui-text);
  font-size: 0.86rem;
}

.usage {
  color: var(--dui-text-secondary);
}

.title {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.icon {
  flex: none;
  padding: 0;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  line-height: 0;
  cursor: pointer;
}

.icon img {
  width: 26px;
  height: 26px;
  object-fit: contain;
}

.name {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.count {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--dui-text-muted);
}

.done {
  color: var(--dui-accent);
}

.cell {
  color: var(--dui-text-secondary);
  font-size: 0.76rem;
  text-align: center;
  overflow-wrap: anywhere;
}

.controls {
  display: flex;
  justify-content: flex-end;
}

.empty,
.gone {
  margin: 0;
  padding: 8px 10px;
  color: var(--dui-text-muted);
  font-size: 0.8rem;
}
</style>
