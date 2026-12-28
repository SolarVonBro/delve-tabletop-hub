<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, confirmDialog, openMenuAt, vTooltip, useI18n } from '@delve/ui';
import { attacksMadeFrom } from '../../actors/npcAttacks.js';
import { carryOptions } from '../../hud/carry.js';
import { assetCopper, inGold, isSellable } from '../../hud/coins.js';
import { isUnidentifiedItem, publicImgOf, rec, sysOf } from '../../hud/shared.js';
import {
  canBeInvested,
  directContents,
  formatCoins,
  formatLightUnitsAsBulk,
  handsHeld,
  isDamaged,
  isEquipped,
  isInvested,
  itemQuantity,
  parseBulkToLightUnits,
  priceInCopper,
  subitemsOf,
} from '../../inventory/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import {
  isKnown,
  nameOf,
  otherSize,
  rarityOf,
  usesText,
  type InventoryView,
} from './inventorySheet.js';
import { isLowerHalf } from './spellSheet.js';
import Pf2eItemSummary from './Pf2eItemSummary.vue';

/** A line of the inventory with what lies in it (`item-line.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  view: InventoryView;
  item: ItemDocument;
  locale: Pf2eLocale;
  /** Shows what it is worth: treasure that lies loose, and everything an NPC has. */
  priced?: boolean;
  /** Item this one is attached to. */
  parent?: ItemDocument;
}>();
const emit = defineEmits<{
  drag: [ev: DragEvent, item: ItemDocument];
  'drop-on': [ev: DragEvent, beside: ItemDocument, after: boolean];
}>();
const { t } = useI18n();

const open = ref(false);
/** Where a dragged item would go. */
const over = ref<'before' | 'after' | 'inside' | null>(null);

const system = computed(() => sysOf(props.item));
const isContainer = computed(() => props.item.type === 'backpack');
/** Those who cannot change the container open and close it for themselves. */
const closedHere = ref<boolean | null>(null);
const collapsed = computed(
  () => (closedHere.value ?? system.value.collapsed === true) && props.view.shown === null,
);
const contents = computed(() => (isContainer.value ? props.view.contents(props.item.id) : []));
const capacity = computed(() =>
  props.view.derived.bulk.containers.find((it) => it.id === props.item.id),
);
const name = computed(() => nameOf(props.item, props.locale));
const known = computed(() => isKnown(props.item, props.ctx.isGm));
const mystified = computed(() => isUnidentifiedItem(props.item));
const img = computed(() => {
  const src = publicImgOf(props.item);
  return props.ctx.imageUrl?.(src) ?? src;
});
const size = computed(() => otherSize(props.item, props.view.derived.effectiveSize, props.locale));
const unitUnits = computed(() => parseBulkToLightUnits(system.value.bulk as string | number));
const bulk = computed(() =>
  formatLightUnitsAsBulk(
    props.view.markup !== null
      ? unitUnits.value
      : (props.view.derived.bulk.itemLightUnits[props.item.id] ??
          unitUnits.value * itemQuantity(props.item)),
    props.locale,
  ),
);
/** A merchant names the price of what is sold together: "1 / 10" for arrows. */
const price = computed(() => {
  if (!known.value) return '';
  const { markup } = props.view;
  if (markup === null) return formatCoins(inGold(assetCopper(props.item)), props.locale);
  const per = Math.max(1, Number(rec(system.value.price).per) || 1);
  const coins = formatCoins(inGold(priceInCopper(props.item, per * markup)), props.locale);
  return per > 1 ? `${coins} / ${per}` : coins;
});
/** The contents of a container would multiply with it. */
const canCount = computed(
  () =>
    props.ctx.editable &&
    !props.parent &&
    !(isContainer.value && directContents(props.view.actor.items, props.item.id).length > 0),
);
const carry = computed(() => carryOptions(props.view.actor.items, props.item, props.locale));
const place = computed(() => carry.value.find((it) => it.selected));
const placeIcon = computed(() => (props.parent ? 'paperclip' : (place.value?.icon ?? 'shirt')));
const hands = computed(() => (system.value.carryType === 'held' ? handsHeld(props.item) : 0));
const invested = computed(() => isInvested(props.item) === true);

const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);

function toggleContainer(): void {
  if (props.ctx.editable) act(`toggle-container:${props.item.id}`);
  else closedHere.value = !collapsed.value;
}

function step(ev: MouseEvent, sign: 1 | -1): void {
  const amount = ev.ctrlKey || ev.metaKey ? 10 : ev.shiftKey ? 5 : 1;
  act(`adjust-quantity:${props.item.id}:${sign * amount}`);
}
const stepHint = (key: 'decrease' | 'increase'): string =>
  [1, 5, 10]
    .map((n, i) => t(`pf2e.gear.${key}By`, { n, key: ['', 'Shift + ', 'Ctrl + '][i]! }))
    .join('\n');

function openCarryMenu(ev: MouseEvent): void {
  openMenuAt(
    ev.currentTarget as HTMLElement,
    carry.value.map(({ value, label, icon, selected }) => ({
      id: value,
      label,
      icon,
      checked: selected,
      onSelect: () => act(`set-carry:${props.item.id}:${value}`),
    })),
    'bottom-end',
  );
}

/** Shift does it without the question. */
async function ask(ev: MouseEvent, key: string, confirm: string, danger = false): Promise<boolean> {
  if (ev.shiftKey) return true;
  return confirmDialog({
    title: t(`pf2e.gear.${key}Title`),
    message: t(`pf2e.gear.${key}Text`, { name: name.value }),
    confirmLabel: confirm,
    danger,
  });
}
async function detach(ev: MouseEvent): Promise<void> {
  if (await ask(ev, 'detach', t('pf2e.gear.detach'))) {
    act(`detach-item:${props.parent!.id}:${props.item.id}`);
  }
}
async function sell(ev: MouseEvent): Promise<void> {
  if (await ask(ev, 'sell', t('pf2e.gear.sell'))) act(`sell-item:${props.item.id}`);
}
/** Attacks of an NPC with this weapon; those it already has are replaced. */
const makesAttacks = computed(
  () => props.view.actor.type === 'npc' && props.item.type === 'weapon' && !props.parent,
);
async function generateAttack(): Promise<void> {
  const again = attacksMadeFrom(props.view.actor, props.item.id).length > 0;
  const sure =
    !again ||
    (await confirmDialog({
      title: t('pf2e.gear.attackTitle'),
      message: t('pf2e.gear.attackText'),
      confirmLabel: t('pf2e.gear.attackReplace'),
    }));
  if (sure) act(`generate-attack:${props.item.id}`);
}
async function remove(ev: MouseEvent): Promise<void> {
  if (await ask(ev, 'delete', t('pf2e.common.delete'), true)) {
    if (props.parent) act(`delete-item:${props.item.id}`);
    else props.ctx.deleteEmbeddedItem(props.item.id);
  }
}

function onOver(ev: DragEvent): void {
  if (!(props.ctx.editable || props.ctx.isLootable) || props.parent) return;
  over.value = isContainer.value ? 'inside' : isLowerHalf(ev) ? 'after' : 'before';
}
function onDrop(ev: DragEvent): void {
  over.value = null;
  emit('drop-on', ev, props.parent ?? props.item, isLowerHalf(ev));
}
</script>

<template>
  <li class="item" data-testid="pf2e-inv-item" :data-item-id="item.id">
    <div
      class="line"
      :class="[
        over && `over-${over}`,
        { empty: itemQuantity(item) < 1, temporary: system.temporary },
      ]"
      :draggable="!parent"
      @dragstart.stop="parent ? undefined : emit('drag', $event, item)"
      @dragover.prevent="onOver"
      @dragleave="over = null"
      @drop.prevent.stop="onDrop"
    >
      <span class="title">
        <button
          type="button"
          class="icon"
          :aria-label="`${t('pf2e.common.toChat')}: ${name}`"
          :title="t('pf2e.common.toChat')"
          data-testid="pf2e-item-chat"
          @click="act(`item-to-chat:${item.id}`)"
        >
          <img :src="img" alt="" loading="lazy" />
        </button>
        <button
          v-if="isContainer"
          type="button"
          class="mark"
          :aria-expanded="!collapsed"
          :aria-label="`${t(collapsed ? 'pf2e.gear.open' : 'pf2e.gear.close')}: ${name}`"
          data-testid="pf2e-toggle-container"
          @click="toggleContainer"
        >
          <DuiIcon :name="collapsed ? 'package' : 'package-open'" :size="16" />
        </button>
        <span class="names">
          <button
            type="button"
            class="pf2e-link-btn name"
            :data-rarity="known ? rarityOf(item) : undefined"
            :aria-expanded="open"
            data-testid="pf2e-item-name"
            @click="open = !open"
          >
            {{ name }}
          </button>
          <span v-if="mystified && ctx.isGm" class="note">({{ item.name }})</span>
          <span v-if="size" class="note">({{ size }})</span>
          <span v-if="usesText(item)" class="note" data-testid="pf2e-item-uses">
            {{ usesText(item) }}
          </span>
          <DuiIcon
            v-if="system.temporary"
            v-tooltip="t('pf2e.gear.temporary')"
            name="timer"
            :size="13"
            :label="t('pf2e.gear.temporary')"
          />
        </span>
      </span>

      <span v-if="priced" class="cell" data-testid="pf2e-item-price">
        {{ price }}
      </span>
      <span class="cell quantity">
        <button
          v-if="canCount"
          type="button"
          class="step"
          :title="stepHint('decrease')"
          :aria-label="`${t('pf2e.gear.fewer')}: ${name}`"
          :disabled="itemQuantity(item) < 1"
          data-testid="pf2e-quantity-less"
          @click="step($event, -1)"
        >
          <DuiIcon name="minus" :size="11" />
        </button>
        <span data-testid="pf2e-item-quantity">{{ itemQuantity(item) }}</span>
        <button
          v-if="canCount"
          type="button"
          class="step"
          :title="stepHint('increase')"
          :aria-label="`${t('pf2e.gear.more')}: ${name}`"
          data-testid="pf2e-quantity-more"
          @click="step($event, 1)"
        >
          <DuiIcon name="plus" :size="11" />
        </button>
      </span>
      <span class="cell" data-testid="pf2e-item-bulk">{{ bulk }}</span>

      <span class="controls">
        <button
          v-if="canBeInvested(item) && !parent && !view.isStore"
          v-tooltip="t(invested ? 'pf2e.gear.isInvested' : 'pf2e.gear.invest')"
          type="button"
          class="mark"
          :class="{ on: invested }"
          :aria-pressed="invested"
          :aria-label="`${t('pf2e.gear.invest')}: ${name}`"
          :disabled="!ctx.editable"
          data-testid="pf2e-invest"
          @click="act(`toggle-invested:${item.id}`)"
        >
          <DuiIcon name="gem" :size="15" :class="{ full: invested }" />
        </button>
        <button
          v-if="parent && ctx.editable && known"
          v-tooltip="t('pf2e.gear.detach')"
          type="button"
          class="mark on"
          :aria-label="`${t('pf2e.gear.detach')}: ${name}`"
          data-testid="pf2e-detach"
          @click="detach"
        >
          <DuiIcon name="unlink" :size="15" />
        </button>
        <button
          v-else-if="parent || !view.isStore"
          v-tooltip="parent ? t('pf2e.gear.attached') : place?.label"
          type="button"
          class="mark"
          :class="{ on: parent || isEquipped(item) }"
          :aria-label="`${t('pf2e.gear.carry')}: ${name}. ${place?.label ?? ''}`"
          :disabled="!ctx.editable || parent !== undefined"
          data-testid="pf2e-carry"
          @click="openCarryMenu"
        >
          <DuiIcon :name="placeIcon" :size="15" />
          <sub v-if="hands > 0" class="hands">{{ hands }}</sub>
        </button>
        <DuiIconButton
          v-if="ctx.isLootable && ctx.takeItem && !parent && itemQuantity(item) > 0"
          :icon="view.markup === null ? 'hand' : 'coins'"
          size="sm"
          :label="`${t(view.markup === null ? 'pf2e.gear.take' : 'pf2e.gear.buy')}: ${name}`"
          data-testid="pf2e-item-take"
          @click="ctx.takeItem(item.id)"
        />
        <template v-if="ctx.editable">
          <DuiIconButton
            v-if="makesAttacks"
            icon="swords"
            size="sm"
            :label="t('pf2e.gear.generateAttack')"
            data-testid="pf2e-generate-attack"
            @click="generateAttack"
          />
          <DuiIconButton
            v-if="isDamaged(item)"
            icon="wrench"
            size="sm"
            :label="t('pf2e.gear.repair')"
            data-testid="pf2e-repair"
            @click="act(`repair-item:${item.id}`, $event)"
          />
          <DuiIconButton
            v-if="ctx.isGm"
            :icon="mystified ? 'eye-off' : 'circle-help'"
            size="sm"
            :label="t(mystified ? 'pf2e.gear.identify' : 'pf2e.gear.mystify')"
            data-testid="pf2e-identify"
            @click="act(`toggle-identified:${item.id}`)"
          />
          <DuiIconButton
            v-if="isSellable(item) && !parent && !view.isStore"
            icon="coins"
            size="sm"
            :label="t('pf2e.gear.sell')"
            data-testid="pf2e-sell"
            @click="sell"
          />
          <DuiIconButton
            v-if="known"
            icon="pencil"
            size="sm"
            :label="t('pf2e.character.editItem')"
            data-testid="pf2e-item-edit"
            @click="ctx.openItemSheet(item)"
          />
          <DuiIconButton
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            data-testid="pf2e-item-delete"
            @click="remove"
          />
        </template>
        <DuiIconButton
          v-if="(ctx.isCompendiumPreview || (ctx.isLootable && !ctx.editable)) && known"
          icon="book-open"
          size="sm"
          :label="t('pf2e.common.openSheet')"
          data-testid="pf2e-item-open-sheet"
          @click="ctx.openItemSheet(item)"
        />
      </span>
    </div>

    <Pf2eItemSummary
      v-if="open"
      :ctx="ctx"
      :item="item"
      :locale="locale"
      :attached="parent !== undefined"
    />

    <div
      v-if="capacity && capacity.capacityBulk > 0"
      class="capacity"
      :class="{ over: capacity.isOverCapacity }"
      data-testid="pf2e-capacity"
    >
      <span class="fill" :style="{ width: `${Math.min(100, capacity.percentFull)}%` }" />
      <span class="label">
        {{
          `${t('pf2e.gear.capacity')}: ${formatLightUnitsAsBulk(capacity.contentsLightUnits, locale)} / ${capacity.capacityBulk}`
        }}
      </span>
    </div>

    <ul v-if="subitemsOf(item).length > 0" class="nested">
      <Pf2eItemRow
        v-for="sub in subitemsOf(item)"
        :key="sub.id"
        :ctx="ctx"
        :view="view"
        :item="sub"
        :locale="locale"
        :priced="view.priced"
        :parent="item"
        @drop-on="(ev, beside, after) => emit('drop-on', ev, beside, after)"
      />
    </ul>
    <ul v-if="isContainer && !collapsed && contents.length > 0" class="nested">
      <Pf2eItemRow
        v-for="it in contents"
        :key="it.id"
        :ctx="ctx"
        :view="view"
        :item="it"
        :locale="locale"
        :priced="view.priced"
        @drag="(ev, dragged) => emit('drag', ev, dragged)"
        @drop-on="(ev, beside, after) => emit('drop-on', ev, beside, after)"
      />
    </ul>
  </li>
</template>

<style scoped>
.item {
  border-top: 1px solid var(--dui-divider);
}

.line {
  position: relative;
  display: grid;
  grid-template-columns: var(--pf2e-item-columns);
  align-items: center;
  gap: 6px;
  min-height: 36px;
}

.over-inside {
  background: var(--dui-hover);
  outline: 1px solid var(--dui-accent);
}

.over-before {
  box-shadow: inset 0 2px 0 var(--dui-accent);
}

.over-after {
  box-shadow: inset 0 -2px 0 var(--dui-accent);
}

.title {
  display: flex;
  align-items: center;
  gap: 6px;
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

.icon:hover {
  border-color: var(--dui-accent);
}

.icon img {
  width: 26px;
  height: 26px;
  object-fit: contain;
}

.names {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 6px;
  min-width: 0;
}

.name {
  min-width: 0;
  text-align: left;
  hyphens: auto;
  overflow-wrap: anywhere;
}

.name[data-rarity='uncommon'] {
  color: var(--pf2e-rarity-uncommon);
}

.name[data-rarity='rare'] {
  color: var(--pf2e-rarity-rare);
}

.name[data-rarity='unique'] {
  color: var(--pf2e-rarity-unique);
}

.temporary .name {
  font-style: italic;
}

.empty .title {
  opacity: 0.55;
}

.note {
  color: var(--dui-text-muted);
  font-size: 0.76rem;
}

.cell {
  min-width: 0;
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
  text-align: center;
}

.quantity {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.step {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.step:hover:not(:disabled) {
  background: var(--dui-hover);
  color: var(--dui-text);
}

.step:disabled {
  opacity: 0.35;
  cursor: default;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 1px;
}

.mark {
  position: relative;
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.mark:hover:not(:disabled) {
  background: var(--dui-hover);
}

.mark:disabled {
  cursor: default;
}

.mark.on {
  color: var(--dui-accent);
}

.hands {
  position: absolute;
  right: 1px;
  bottom: 2px;
  font-size: 0.6rem;
  font-weight: 700;
  line-height: 1;
}

.full {
  fill: currentColor;
  fill-opacity: 0.45;
}

.capacity {
  position: relative;
  height: 16px;
  margin: 0 0 4px 34px;
  overflow: hidden;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dui-accent);
  opacity: 0.35;
}

.capacity.over .fill {
  background: var(--dui-danger);
}

.label {
  position: relative;
  display: block;
  color: var(--dui-text-secondary);
  font-size: 0.68rem;
  line-height: 14px;
  text-align: center;
}

.nested {
  margin: 0 0 4px 14px;
  padding: 0 0 0 10px;
  border-left: 2px solid var(--dui-border-brass);
  list-style: none;
}
</style>
