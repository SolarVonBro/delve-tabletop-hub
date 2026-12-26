<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiTextField, confirmDialog, vTooltip, useI18n } from '@delve/ui';
import { coinsOf, inGold, isSellable, totalWealth } from '../../hud/coins.js';
import {
  coinsToCopper,
  containerOf,
  formatCoins,
  isInsideOf,
  isPhysicalItem,
  isStackableWith,
} from '../../inventory/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { createPf2eItem } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { ownDragged, readDrag } from '../sheetDrops.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eCoinsDialog from './Pf2eCoinsDialog.vue';
import Pf2eItemRow from './Pf2eItemRow.vue';
import {
  browseSection,
  createInSection,
  inventoryView,
  sectionsOf,
  type GearDerived,
  type InventorySection,
} from './inventorySheet.js';

/** Inventory of characters, creatures, chests and shops (`actors/partials/inventory.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: GearDerived;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'item'];
  /** Something from outside the sheet, over a container or over the loose things. */
  'drop-gear': [ev: DragEvent, containerId: string | null];
}>();
const { t } = useI18n();

const isCharacter = computed(() => props.actor.type === 'character');
const query = ref('');
const coinsMode = ref<'add' | 'remove' | null>(null);

const view = computed(() =>
  inventoryView(props.actor, props.derived, query.value, props.ctx, props.locale),
);
const isShop = computed(() => view.value.markup !== null);
/** How much a merchant has is known to its owner alone. */
const showsMoney = computed(() => props.ctx.editable || !isShop.value);
const sellsTreasure = computed(
  () =>
    isCharacter.value ||
    (props.actor.type === 'loot' && !isShop.value) ||
    props.actor.type === 'party' ||
    props.actor.type === 'vehicle',
);
/** Empty sections have nothing to show while searching, and to those who only look into a chest. */
const sections = computed(() =>
  sectionsOf(view.value).filter(
    (it) =>
      it.items.length > 0 ||
      (view.value.shown === null && (props.ctx.editable || !view.value.isStore)),
  ),
);
const isPriced = ({ config }: InventorySection): boolean =>
  view.value.priced || config.id === 'treasure';
const coins = computed(() => coinsOf(props.actor));
const UNITS = [
  { id: 'pp', icon: 'platinum' },
  { id: 'gp', icon: 'gold' },
  { id: 'sp', icon: 'silver' },
  { id: 'cp', icon: 'copper' },
] as const;
const coinImg = (metal: string): string => {
  const src = resolvePf2eIcon(
    `systems/pf2e/icons/equipment/treasure/currency/${metal}-pieces.webp`,
    'treasure',
  );
  return props.ctx.imageUrl?.(src) ?? src;
};
/** Coins are dragged like the things around them. */
function dragCoins(ev: DragEvent, unit: (typeof UNITS)[number]): void {
  const name = t(`pf2e.gear.coins.${unit.id}`);
  const img = `systems/pf2e/icons/equipment/treasure/currency/${unit.icon}-pieces.webp`;
  const stack = createPf2eItem('treasure', name, {}, { id: `coins:${unit.id}`, img });
  emit('drag-item', ev, stack as ItemDocument, 'item');
}
const treasure = computed(() => props.actor.items.filter(isSellable));

const act = (action: string): void => actOnSheet(props.ctx, action);

const limitText = (base: number, addend: number): string => {
  const { strengthMod } = props.derived.bulk;
  const signed = (n: number): string => `${n < 0 ? '-' : '+'} ${Math.abs(n)}`;
  return [
    String(base),
    `${signed(strengthMod)} (${t('pf2e.gear.strength')})`,
    ...(addend ? [`${signed(addend)} (${t('pf2e.gear.bonus')})`] : []),
  ].join(' ');
};

function create({ config }: InventorySection): void {
  createInSection(props.ctx, config, t(`pf2e.gear.newItem.${config.id}`));
}

async function sellAll(ev: MouseEvent): Promise<void> {
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.gear.sellAllTitle'),
      message: t('pf2e.gear.sellAllText'),
      confirmLabel: t('pf2e.gear.sell'),
    }));
  if (sure) act('sell-treasure');
}

function applyCoins(action: string): void {
  coinsMode.value = null;
  act(action);
}

/** The gear of the character is put in order; everything else comes from outside. */
function onDrop(ev: DragEvent, beside: ItemDocument | null = null, after = false): void {
  if (!props.ctx.editable && !props.ctx.isLootable) return;
  const { items } = props.actor;
  const target = beside?.type === 'backpack' ? beside : beside && containerOf(items, beside);
  const data = readDrag(ev);
  const own = data && ownDragged(props.ctx, props.actor, data);
  if (!own) {
    emit('drop-gear', ev, target?.id ?? null);
    return;
  }
  if (!props.ctx.editable || !isPhysicalItem(own) || own.id === beside?.id) return;
  if (!beside) {
    if (containerOf(items, own)) act(`set-carry:${own.id}:worn`);
  } else if (beside.type === 'backpack') {
    // A container dropped on what is inside it stays where it is
    if (!isInsideOf(items, beside.id, own.id)) act(`set-carry:${own.id}:in=${beside.id}`);
  } else {
    const how = isStackableWith(beside, own) ? 'stack' : after ? 'after' : 'before';
    act(`place-item:${own.id}:${beside.id}:${how}`);
  }
}
</script>

<template>
  <div class="inventory" @dragover.prevent @drop.prevent.stop="onDrop($event)">
    <div class="pf2e-scroll">
      <div v-if="showsMoney" class="pf2e-card purse">
        <ul class="currency" :aria-label="t('pf2e.gear.currency')">
          <li
            v-for="unit in UNITS"
            :key="unit.id"
            v-tooltip="t(`pf2e.gear.coins.${unit.id}`)"
            class="coin"
            :draggable="coins[unit.id] > 0"
            :data-testid="`pf2e-purse-${unit.id}`"
            @dragstart.stop="dragCoins($event, unit)"
          >
            <img :src="coinImg(unit.icon)" :alt="t(`pf2e.gear.coins.${unit.id}`)" />
            <span>{{ coins[unit.id] }}</span>
            <DuiIconButton
              v-if="ctx.isLootable && ctx.takeItem && coins[unit.id] > 0"
              icon="hand"
              size="sm"
              :label="`${t('pf2e.gear.take')}: ${t(`pf2e.gear.coins.${unit.id}`)}`"
              :data-testid="`pf2e-take-${unit.id}`"
              @click="ctx.takeItem(`coins:${unit.id}`)"
            />
          </li>
          <li v-if="ctx.editable" class="purse-buttons">
            <DuiIconButton
              icon="plus"
              size="sm"
              :label="t('pf2e.gear.addCoins')"
              data-testid="pf2e-coins-add-btn"
              @click="coinsMode = 'add'"
            />
            <DuiIconButton
              icon="minus"
              size="sm"
              :label="t('pf2e.gear.removeCoins')"
              data-testid="pf2e-coins-spend-btn"
              @click="coinsMode = 'remove'"
            />
            <DuiIconButton
              icon="refresh-cw"
              size="sm"
              :label="t('pf2e.character.exchangeCoins')"
              data-testid="pf2e-coins-exchange-btn"
              @click="act('coins-exchange')"
            />
            <DuiIconButton
              v-if="sellsTreasure"
              icon="coins"
              size="sm"
              :label="t('pf2e.gear.sellAll')"
              :disabled="treasure.length === 0"
              data-testid="pf2e-sell-all"
              @click="sellAll"
            />
          </li>
        </ul>
        <dl class="wealth">
          <div>
            <dt>{{ t('pf2e.gear.totalCurrency') }}</dt>
            <dd data-testid="pf2e-total-currency">
              {{ formatCoins(inGold(coinsToCopper(coins)), locale) }}
            </dd>
          </div>
          <div>
            <dt>{{ t('pf2e.gear.totalWealth') }}</dt>
            <dd data-testid="pf2e-total-wealth">
              {{ formatCoins(inGold(totalWealth(actor, ctx.isGm)), locale) }}
            </dd>
          </div>
        </dl>
      </div>

      <slot />

      <DuiTextField
        v-model="query"
        type="search"
        size="sm"
        icon="search"
        :placeholder="t('pf2e.gear.search')"
        :aria-label="t('pf2e.gear.search')"
        data-testid="pf2e-inventory-search"
      />
      <p v-if="sections.length === 0" class="pf2e-muted">
        {{ t(view.shown === null ? 'pf2e.gear.nothingHere' : 'pf2e.gear.nothingFound') }}
      </p>

      <section
        v-for="section in sections"
        :key="section.config.id"
        class="pf2e-card section"
        :class="{ priced: isPriced(section) }"
        :data-section="section.config.id"
      >
        <header class="head">
          <h3>{{ t(`pf2e.gear.sections.${section.config.id}`) }}</h3>
          <span
            v-if="isPriced(section)"
            v-tooltip="isShop ? t('pf2e.gear.unitPrice') : undefined"
            data-testid="pf2e-price-head"
          >
            {{ t('pf2e.gear.price') }}
          </span>
          <span>{{ t('pf2e.gear.quantityShort') }}</span>
          <span v-tooltip="isShop ? t('pf2e.gear.unitBulk') : undefined">
            {{ t('pf2e.gear.bulk') }}
          </span>
          <span class="head-buttons">
            <template v-if="ctx.editable">
              <button type="button" data-testid="pf2e-section-create" @click="create(section)">
                <DuiIcon name="plus" :size="12" />
                {{ t('pf2e.gear.create') }}
              </button>
              <button
                type="button"
                data-testid="pf2e-section-browse"
                @click="browseSection(ctx, section.config)"
              >
                <DuiIcon name="search" :size="12" />
                {{ t('pf2e.gear.browse') }}
              </button>
            </template>
          </span>
        </header>
        <ul v-if="section.items.length > 0" class="list">
          <Pf2eItemRow
            v-for="item in section.items"
            :key="item.id"
            :ctx="ctx"
            :view="view"
            :item="item"
            :locale="locale"
            :priced="isPriced(section)"
            @drag="(ev, dragged) => emit('drag-item', ev, dragged, 'item')"
            @drop-on="onDrop"
          />
        </ul>
      </section>
    </div>

    <footer v-if="view.isStore" class="load">
      <template v-if="showsMoney">
        <DuiIcon name="backpack" :size="18" />
        <span data-testid="pf2e-total-bulk">
          {{ `${t('pf2e.gear.totalBulk')}: ${derived.bulk.carriedBulk}` }}
        </span>
      </template>
    </footer>
    <footer v-else class="load">
      <DuiIcon name="backpack" :size="18" />
      <div
        class="bar"
        :class="{ encumbered: derived.bulk.isEncumbered, over: derived.bulk.isOverLimit }"
        role="meter"
        :aria-label="t('pf2e.gear.bulk')"
        :aria-valuenow="derived.bulk.carriedBulk"
        aria-valuemin="0"
        :aria-valuemax="derived.bulk.maxBulk"
        data-testid="pf2e-load"
      >
        <span
          class="fill"
          :style="{ width: `${derived.bulk.maxPercentage}%` }"
          data-testid="pf2e-load-fill"
        />
        <span class="bar-text">
          <span>
            {{ `${t('pf2e.gear.bulk')}: ${derived.bulk.carriedBulk} /` }}
            <span v-tooltip="limitText(5, derived.bulk.encumberedAddend)" tabindex="0">
              {{ `${t('pf2e.gear.encumbered')}: ${derived.bulk.encumberedAfter}` }}
            </span>
          </span>
          <span v-tooltip="limitText(10, derived.bulk.maxAddend)" tabindex="0">
            {{ `${t('pf2e.gear.max')}: ${derived.bulk.maxBulk}` }}
          </span>
        </span>
      </div>
      <span
        v-if="isCharacter"
        class="invested"
        :class="{ over: derived.bulk.isOverInvested }"
        data-testid="pf2e-invested-total"
      >
        <DuiIcon name="gem" :size="14" />
        {{
          `${t('pf2e.character.invested')} ${derived.bulk.investedCount} / ${derived.bulk.investedMax}`
        }}
      </span>
    </footer>

    <Pf2eCoinsDialog :mode="coinsMode" @close="coinsMode = null" @apply="applyCoins" />
  </div>
</template>

<style scoped>
.inventory {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.inventory > .pf2e-scroll {
  flex: 1;
  min-height: 0;
}

.purse {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 20px;
}

.currency {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.coin {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
}

.coin img {
  width: 22px;
  height: 22px;
  object-fit: contain;
}

.coin[draggable='true'] {
  cursor: grab;
}

.purse-buttons {
  display: inline-flex;
  gap: 2px;
}

.wealth {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 18px;
  margin: 0;
  font-size: 0.8rem;
}

.wealth > div {
  display: flex;
  gap: 6px;
}

.wealth dt {
  color: var(--dui-text-muted);
}

.wealth dd {
  margin: 0;
  font-weight: 600;
}

.section {
  --pf2e-item-columns: minmax(0, 1fr) 60px 52px 150px;

  gap: 0;
}

.section.priced {
  --pf2e-item-columns: minmax(0, 1fr) 66px 60px 52px 150px;
}

.head {
  display: grid;
  grid-template-columns: var(--pf2e-item-columns);
  align-items: center;
  gap: 6px;
  min-height: 30px;
  color: var(--dui-text-muted);
  font-size: 0.72rem;
  text-align: center;
}

.head h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
  text-align: left;
}

.head-buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.head-buttons button {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--dui-text-secondary);
  font: inherit;
  cursor: pointer;
}

.head-buttons button:hover {
  color: var(--dui-accent);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.load {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-top: 1px solid var(--dui-divider);
  background: var(--dui-panel);
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
}

.bar {
  position: relative;
  flex: 1;
  height: 24px;
  overflow: hidden;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dui-accent);
  opacity: 0.35;
}

.bar.encumbered .fill {
  background: var(--dui-warning);
  opacity: 0.45;
}

.bar.over .fill {
  background: var(--dui-danger);
}

.bar-text {
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 0 8px;
  color: var(--dui-text);
  line-height: 22px;
}

.invested {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.invested.over {
  color: var(--dui-danger);
}
</style>
