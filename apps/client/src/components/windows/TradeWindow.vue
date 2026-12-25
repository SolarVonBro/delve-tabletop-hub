<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { TradeGood } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiTextField, searchKey, useI18n } from '@delve/ui';
import { portraitFor } from '../../state/portraits';
import type { Trading } from '../../state/trading';

/** Both sides mark what they give and agree to the whole (`TradeDialog` of `foundryvtt/pf2e`). */
export interface TradeWindowHost {
  readonly trading: Trading;
  /** Creature of this user, and what it can give away now. */
  readonly self: () => { readonly id: string; readonly name: string; readonly img: string | null };
  readonly goods: () => readonly TradeGood[];
  readonly locale: () => 'ru' | 'en';
}

const props = defineProps<{ windowId: string; host: TradeWindowHost }>();
const { t } = useI18n();

interface Row {
  readonly id: string;
  readonly name: string;
  readonly img: string;
  readonly quantity: number;
  readonly marked: number;
}

const trade = computed(() => props.host.trading.trade.value);
const self = computed(() => props.host.self());
const locale = computed(() => props.host.locale());

const byName = (a: Row, b: Row): number => a.name.localeCompare(b.name, locale.value);
const rowOf = (good: Omit<TradeGood, 'stowed'>, marked: number): Row => ({
  id: good.id,
  name: good.name[locale.value],
  img: good.img,
  quantity: good.quantity,
  marked: Math.min(marked, good.quantity),
});
const listOf = (rows: readonly Row[]): string =>
  new Intl.ListFormat(locale.value, { style: 'narrow', type: 'conjunction' }).format(
    rows
      .filter((row) => row.marked > 0)
      .map((row) => (row.quantity > 1 ? `${row.marked}× ${row.name}` : row.name)),
  );

const search = ref('');
const own = computed(() => {
  const marked = trade.value?.marked ?? {};
  return props.host
    .goods()
    .map((good) => rowOf(good, marked[good.id] ?? 0))
    .sort(byName);
});
const found = computed(() => {
  const words = searchKey(search.value).split(/\s+/).filter(Boolean);
  return own.value.filter((row) => words.every((word) => searchKey(row.name).includes(word)));
});
const sending = computed(() => listOf(own.value));

const offered = computed(() => {
  const trader = trade.value?.trader;
  return (trader?.goods ?? []).map((good) => ({
    ...rowOf(good, trader?.marked[good.id] ?? 0),
    shown: good.shown,
  }));
});
const theirs = computed(() =>
  offered.value
    .filter((row) => row.shown)
    .sort((a, b) => Number(b.marked > 0) - Number(a.marked > 0) || byName(a, b)),
);
const receiving = computed(() => listOf(offered.value));

const isLocked = computed(() => trade.value?.trader.accepted === true);
const acceptLabel = computed(() =>
  t(trade.value?.accepted ? 'game.trade.rescind' : 'game.trade.accept'),
);
const theirAnswer = computed(() =>
  t(isLocked.value ? 'game.trade.accepted' : 'game.trade.notAccepted', {
    user: trade.value?.trader.user ?? '',
  }),
);

const setMarked = (row: Row, count: number): void =>
  props.host.trading.mark(row.id, Math.max(0, Math.min(row.quantity, Math.trunc(count) || 0)));

function step(row: Row, by: 1 | -1, ev: MouseEvent): void {
  const isCtrl = ev.ctrlKey || ev.metaKey;
  const times = isCtrl && ev.shiftKey ? 50 : isCtrl ? 10 : ev.shiftKey ? 5 : 1;
  setMarked(row, row.marked + by * times);
}

const editing = ref<string | null>(null);
async function edit(row: Row, ev: Event): Promise<void> {
  if (isLocked.value) return;
  const cell = (ev.currentTarget as HTMLElement).parentElement;
  editing.value = row.id;
  await nextTick();
  cell?.querySelector('input')?.select();
}
const typed = (row: Row, ev: Event): void =>
  setMarked(row, Number((ev.target as HTMLInputElement).value));
</script>

<template>
  <div v-if="trade" class="trade" data-testid="trade-window">
    <section data-testid="trade-self">
      <header>
        <img :src="portraitFor(self.id, self.name, self.img)" alt="" />
        <div class="names">
          <strong>{{ self.name }}</strong>
          <span>({{ t('game.trade.you') }})</span>
        </div>
        <DuiIconButton
          class="agree"
          :class="{ accepted: trade.accepted }"
          :icon="trade.accepted ? 'check' : 'x'"
          :label="acceptLabel"
          :pressed="trade.accepted"
          variant="secondary"
          size="lg"
          data-testid="trade-accept"
          @click="host.trading.toggleAccepted()"
        />
      </header>
      <DuiTextField
        v-model="search"
        type="search"
        icon="search"
        size="sm"
        clearable
        :placeholder="t('game.trade.search')"
        data-testid="trade-search"
      />
      <p v-if="search" class="found" role="status">
        {{ t('game.trade.found', { count: found.length }) }}
      </p>
      <ul>
        <li v-for="row in found" :key="row.id" :class="{ marked: row.marked > 0 }">
          <img :src="row.img" alt="" loading="lazy" />
          <span class="name" :title="row.name">{{ row.name }}</span>
          <div
            class="quantity"
            role="group"
            :aria-label="t('game.trade.quantity', { item: row.name })"
          >
            <button
              type="button"
              class="step"
              :disabled="row.marked === 0 || isLocked"
              :aria-label="t('game.trade.less', { item: row.name })"
              :title="t('game.trade.steps')"
              @click="step(row, -1, $event)"
            >
              <DuiIcon name="arrow-left" :size="14" />
            </button>
            <input
              v-if="editing === row.id"
              type="number"
              min="0"
              :max="row.quantity"
              :value="row.marked"
              :disabled="isLocked"
              :aria-label="t('game.trade.quantity', { item: row.name })"
              @input="typed(row, $event)"
              @blur="editing = null"
              @keydown.enter="editing = null"
            />
            <button
              v-else
              type="button"
              class="ratio"
              :disabled="isLocked"
              :aria-label="t('game.trade.quantity', { item: row.name })"
              @click="edit(row, $event)"
            >
              {{ row.marked }} / {{ row.quantity }}
            </button>
            <button
              type="button"
              class="step"
              :disabled="row.marked === row.quantity || isLocked"
              :aria-label="t('game.trade.more', { item: row.name })"
              :title="t('game.trade.steps')"
              @click="step(row, 1, $event)"
            >
              <DuiIcon name="arrow-right" :size="14" />
            </button>
          </div>
        </li>
        <li v-if="own.length === 0" class="empty">{{ t('game.trade.nothing') }}</li>
      </ul>
      <footer data-testid="trade-sending">
        <span v-if="isLocked" class="locked">
          <DuiIcon name="lock" :size="12" />
          {{ t('game.trade.locked', { user: trade.trader.user }) }}
        </span>
        <span v-if="sending">{{ t('game.trade.sending', { list: sending }) }}</span>
      </footer>
    </section>

    <section data-testid="trade-other">
      <header>
        <span
          class="agree"
          :class="{ accepted: isLocked }"
          role="img"
          :aria-label="theirAnswer"
          :title="theirAnswer"
        >
          <DuiIcon :name="isLocked ? 'check' : 'x'" :size="20" />
        </span>
        <div class="names">
          <strong>{{ trade.trader.name }}</strong>
          <span>({{ trade.trader.user }})</span>
        </div>
        <img :src="portraitFor(trade.trader.actorId, trade.trader.name, trade.trader.img)" alt="" />
      </header>
      <ul>
        <li v-for="row in theirs" :key="row.id" :class="{ marked: row.marked > 0 }">
          <img :src="row.img" alt="" loading="lazy" />
          <span class="name" :title="row.name">{{ row.name }}</span>
          <span class="quantity end">
            <template v-if="row.marked > 0">
              <DuiIcon name="arrow-left" :size="14" />
              {{ row.marked }} / {{ row.quantity }}
            </template>
            <template v-else>{{ row.quantity }}</template>
          </span>
        </li>
        <li v-if="theirs.length === 0" class="empty">{{ t('game.trade.nothingShown') }}</li>
      </ul>
      <footer data-testid="trade-receiving">
        <span v-if="receiving">{{ t('game.trade.receiving', { list: receiving }) }}</span>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.trade {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--dui-space-4);
  height: 100%;
  padding: var(--dui-space-3);
}

section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  min-width: 0;
  min-height: 0;
}

header {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
  padding-bottom: var(--dui-space-2);
  border-bottom: 1px solid var(--dui-border);
}

header img {
  flex: none;
  width: 56px;
  height: 56px;
  border-radius: var(--dui-radius-md);
  object-fit: contain;
}

.names {
  flex: 1;
  min-width: 0;
  text-align: center;
}

.names > * {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.names strong {
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-xl);
  font-weight: var(--dui-weight-semibold);
}

.names span,
.found {
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}

.found {
  margin: 0;
}

.agree {
  flex: none;
  color: var(--dui-text-muted);
}

span.agree {
  display: grid;
  place-items: center;
  width: var(--dui-control-lg);
  height: var(--dui-control-lg);
}

.agree.accepted {
  color: var(--dui-success);
}

ul {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  list-style: none;
}

li {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  height: 40px;
  padding: 0 var(--dui-space-2);
  border: 1px solid transparent;
  content-visibility: auto;
  contain-intrinsic-height: 40px;
}

li:nth-child(odd) {
  background: var(--dui-hover);
}

li.marked {
  border-color: var(--dui-border-brass-strong);
}

li.empty {
  height: auto;
  padding: var(--dui-space-3);
  background: none;
  color: var(--dui-text-muted);
}

li img {
  flex: none;
  width: 32px;
  height: 32px;
  object-fit: contain;
}

.name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--dui-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.marked .name,
.marked .quantity {
  color: var(--dui-text);
}

.quantity {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  width: 124px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  white-space: nowrap;
}

.quantity.end {
  justify-content: flex-end;
  gap: var(--dui-space-2);
  width: 84px;
}

.quantity button {
  height: 26px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.quantity button:hover:not(:disabled) {
  border-color: var(--dui-border-strong);
  color: var(--dui-text);
}

.quantity button:focus-visible,
.quantity input:focus-visible {
  outline: 2px solid var(--dui-focus-ring);
}

.quantity button:disabled {
  cursor: default;
}

.step {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
}

.step:disabled {
  opacity: 0.35;
}

.quantity .ratio {
  flex: 1;
  cursor: text;
}

.quantity input {
  flex: 1;
  min-width: 0;
  height: 26px;
  border: 1px solid var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font: inherit;
  text-align: center;
}

footer {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
  min-height: 28px;
  max-height: 72px;
  padding-top: var(--dui-space-1-5);
  overflow-y: auto;
  border-top: 1px solid var(--dui-border);
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-xs);
  font-style: italic;
}

.locked {
  color: var(--dui-success);
}
</style>
