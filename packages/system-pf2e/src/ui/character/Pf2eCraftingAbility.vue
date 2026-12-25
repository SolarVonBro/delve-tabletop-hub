<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, confirmDialog, vTooltip, useI18n } from '@delve/ui';
import type { CraftingAbility, PreparedFormula } from '../../crafting/index.js';
import { FORMULA_PICKER_PANEL } from '../../hud/crafting.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eCraftingResource from './Pf2eCraftingResource.vue';
import Pf2eFormulaRow from './Pf2eFormulaRow.vue';
import Pf2eQuantityStepper from './Pf2eQuantityStepper.vue';
import { craftAction } from './craftingSheet.js';

/** An ability with its prepared formulas (`crafting.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  ability: CraftingAbility;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'drop-formula': [ev: DragEvent, target: PreparedFormula | null] }>();
const { t } = useI18n();

/** Old alchemists share the reagents: their number is shown once above all abilities. */
const ownResource = computed(() => (props.ability.isAlchemical ? null : props.ability.resource));
const countable = computed(() => Boolean(props.ability.resourceSlug) || props.ability.isDailyPrep);

const act = (verb: string, params: Record<string, string | number>): void =>
  actOnSheet(props.ctx, craftAction(verb, { ability: props.ability.slug, ...params }));
const setQuantity = ({ uuid, index }: PreparedFormula, quantity: string | number): void =>
  act('craft-prepare', { uuid, index, quantity });
const pick = (): void =>
  props.ctx.toggleActorPanel?.(FORMULA_PICKER_PANEL, `prepare:${props.ability.slug}`);

/** Shift does it without the question. */
async function unprepare(ev: MouseEvent, { index, item }: PreparedFormula): Promise<void> {
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.crafting.unprepareTitle'),
      message: t('pf2e.crafting.unprepareText', { name: item.name }),
      confirmLabel: t('pf2e.crafting.unprepare'),
      danger: true,
    }));
  if (sure) act('craft-unprepare', { index });
}
</script>

<template>
  <section
    class="pf2e-card ability"
    :data-ability="ability.slug"
    data-testid="pf2e-crafting-ability"
    @dragover.prevent
    @drop.prevent.stop="emit('drop-formula', $event, null)"
  >
    <header>
      <h3>{{ ability.label }}</h3>
      <span
        v-if="ability.insufficient"
        v-tooltip="t('pf2e.crafting.missingResource')"
        class="warning"
        tabindex="0"
        role="img"
        :aria-label="t('pf2e.crafting.missingResource')"
        data-testid="pf2e-crafting-insufficient"
      >
        <DuiIcon name="triangle-alert" :size="15" />
      </span>
      <span class="level">{{ t('pf2e.crafting.level', { n: ability.maxItemLevel }) }}</span>
    </header>
    <p v-if="ability.isAlchemical" class="reagents">
      {{ `${t('pf2e.crafting.reagentCost')}: ${ability.resourceCost}` }}
    </p>
    <Pf2eCraftingResource
      v-if="ownResource"
      :ctx="ctx"
      :resource="ownResource"
      :cost="ability.resourceCost"
    />
    <ul>
      <Pf2eFormulaRow
        v-for="formula in ability.formulas"
        :key="`${formula.index}-${formula.uuid}`"
        :ctx="ctx"
        :formula="formula"
        :locale="locale"
        :expended="formula.expended"
        :place="{ ability: ability.slug, index: formula.index }"
        :draggable="ctx.editable"
        data-testid="pf2e-prepared-formula"
        :data-index="formula.index"
        @drop.prevent.stop="emit('drop-formula', $event, formula)"
      >
        <Pf2eQuantityStepper
          v-if="countable"
          :value="formula.quantity"
          :name="formula.item.name"
          :disabled="!ctx.editable"
          @step="setQuantity(formula, $event)"
          @set="setQuantity(formula, $event)"
        />
        <span v-else class="pieces">{{ `x${formula.quantity}` }}</span>
        <span class="controls">
          <template v-if="ctx.editable">
            <DuiIconButton
              v-if="ability.isAlchemical"
              icon="star"
              size="sm"
              :class="{ signature: formula.isSignatureItem }"
              :aria-pressed="formula.isSignatureItem"
              :label="t('pf2e.crafting.signature')"
              data-testid="pf2e-signature-item"
              @click="act('craft-signature', { index: formula.index })"
            />
            <template v-else-if="ability.isPrepared">
              <DuiIconButton
                v-if="!formula.expended"
                icon="hammer"
                size="sm"
                :label="t('pf2e.crafting.craft')"
                data-testid="pf2e-craft-prepared"
                @click="act('craft-prepared', { index: formula.index })"
              />
              <DuiIconButton
                :icon="formula.expended ? 'undo-2' : 'circle-minus'"
                size="sm"
                :label="t(formula.expended ? 'pf2e.crafting.restore' : 'pf2e.crafting.expend')"
                data-testid="pf2e-expend-formula"
                @click="act('craft-expend', { index: formula.index })"
              />
            </template>
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.crafting.unprepare')"
              data-testid="pf2e-unprepare-formula"
              @click="unprepare($event, formula)"
            />
          </template>
        </span>
      </Pf2eFormulaRow>
      <li v-if="ability.formulas.length === 0 && ability.remainingSlots === 0" class="empty">
        {{ t('pf2e.crafting.empty') }}
      </li>
      <li v-if="ctx.editable && (ability.remainingSlots > 0 || ability.resource)" class="slot">
        <button type="button" data-testid="pf2e-prepare-formula" @click="pick">
          <DuiIcon name="plus" :size="14" />
          {{
            ability.remainingSlots > 0
              ? t('pf2e.crafting.emptySlot', { n: ability.remainingSlots })
              : t('pf2e.crafting.prepare')
          }}
        </button>
      </li>
      <li v-else-if="ability.remainingSlots > 0" class="empty">
        {{ t('pf2e.crafting.emptySlot', { n: ability.remainingSlots }) }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.ability {
  --pf2e-formula-columns: minmax(0, 1fr) 104px 88px;

  gap: 0;
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
}

h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
}

.warning {
  color: var(--dui-warning);
  line-height: 0;
}

.level {
  margin-left: auto;
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
}

.reagents {
  margin: 0 0 4px;
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.pieces {
  color: var(--dui-text-secondary);
  text-align: center;
}

.controls {
  display: flex;
  justify-content: flex-end;
}

.signature {
  color: var(--dui-accent);
}

.signature :deep(svg) {
  fill: currentcolor;
}

.empty,
.slot {
  border-top: 1px solid var(--dui-divider);
  color: var(--dui-text-muted);
  font-size: 0.82rem;
}

.empty {
  padding: 8px 4px;
}

.slot button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 34px;
  padding: 0 4px;
  border: 0;
  background: none;
  color: var(--dui-text-secondary);
  font: inherit;
  cursor: pointer;
}

.slot button:hover {
  color: var(--dui-accent);
}
</style>
