<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiEnrichedText, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { descriptionOf, isUnidentifiedItem, rec, sysOf, traitsOf } from '../../hud/shared.js';
import {
  coinsToCopper,
  formatCoins,
  itemQuantity,
  normalizeCoins,
  type Coins,
} from '../../inventory/index.js';
import { isSpellConsumable } from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import { isKnown, runeMarks } from './inventorySheet.js';

/** The text of an item under its name (`item-summary.hbs`), and what is done with it less often. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  item: ItemDocument;
  locale: Pf2eLocale;
  /** It is attached to another item and has no buttons of its own. */
  attached?: boolean;
}>();
const { t } = useI18n();

const known = computed(() => isKnown(props.item, props.ctx.isGm));
const traits = computed(() => (known.value ? traitsOf(props.item) : []));
const marks = computed(() => (known.value ? runeMarks(props.item, props.locale) : []));
const facts = computed(() => {
  if (!known.value) return [];
  const { price, level, hp, hardness } = sysOf(props.item);
  const { value, per } = rec(price);
  const coins = normalizeCoins(rec(value) as Partial<Coins>);
  const { value: left, max } = rec(hp);
  const pieces = Number(per) > 1 ? ` / ${Number(per)}` : '';
  return [
    [t('pf2e.gear.level'), Number(level) > 0 ? String(Number(level)) : ''],
    [
      t('pf2e.gear.price'),
      coinsToCopper(coins) > 0 ? `${formatCoins(coins, props.locale)}${pieces}` : '',
    ],
    [t('pf2e.gear.hardness'), Number(hardness) > 0 ? String(Number(hardness)) : ''],
    [t('pf2e.gear.hitPoints'), Number(max) > 0 ? `${Number(left)} / ${Number(max)}` : ''],
  ].filter(([, text]) => text);
});
/** What such a consumable is stays a secret until it is identified. */
const usable = computed(
  () => props.item.type === 'consumable' && sysOf(props.item).category !== 'ammo' && known.value,
);
const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);
const use = (ev: MouseEvent): void =>
  act(`${isSpellConsumable(props.item) ? 'cast-item' : 'use-consumable'}:${props.item.id}`, ev);
</script>

<template>
  <div class="summary" data-testid="pf2e-item-text">
    <div v-if="traits.length + marks.length > 0" class="pf2e-traits">
      <span v-for="mark in marks" :key="`mark-${mark}`" class="pf2e-trait mark">{{ mark }}</span>
      <span v-for="slug in traits" :key="slug" class="pf2e-trait">
        {{ formatTraitLabel(slug, locale) }}
      </span>
    </div>
    <p v-if="facts.length > 0" class="facts">
      <span v-for="[name, value] in facts" :key="name">
        <strong>{{ name }}</strong>
        {{ value }}
      </span>
    </p>
    <DuiEnrichedText
      v-if="known && descriptionOf(item)"
      :content="descriptionOf(item)"
      :is-gm="ctx.isGm"
      :origin="{ itemId: item.id }"
    />
    <p v-if="!known" class="pf2e-muted">{{ t('pf2e.gear.unknown') }}</p>
    <div v-if="ctx.editable && !attached" class="pf2e-row buttons">
      <DuiButton
        v-if="usable"
        variant="primary"
        size="sm"
        :disabled="itemQuantity(item) < 1"
        data-testid="pf2e-use-consumable-btn"
        @click="use"
      >
        {{ t('pf2e.character.useItem') }}
      </DuiButton>
      <DuiButton
        v-if="itemQuantity(item) > 1"
        variant="secondary"
        size="sm"
        data-testid="pf2e-split-item"
        @click="act(`split-item:${item.id}`)"
      >
        {{ t('pf2e.gear.split') }}
      </DuiButton>
      <DuiButton
        v-if="ctx.isGm || !isUnidentifiedItem(item)"
        variant="secondary"
        size="sm"
        icon="copy"
        data-testid="pf2e-duplicate-item"
        @click="act(`duplicate-item:${item.id}`)"
      >
        {{ t('pf2e.character.duplicate') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped>
.summary {
  margin-bottom: 8px;
  padding: 6px 10px 8px;
  border-left: 2px solid var(--dui-border-brass);
  font-family: var(--dui-font-text);
  font-size: 0.86rem;
}

.mark {
  border-color: var(--dui-accent);
  background: var(--dui-sunken);
  color: var(--dui-accent);
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 14px;
  margin: 6px 0;
  color: var(--dui-text-secondary);
}

.buttons {
  margin-top: 8px;
  font-family: var(--dui-font-ui);
}
</style>
