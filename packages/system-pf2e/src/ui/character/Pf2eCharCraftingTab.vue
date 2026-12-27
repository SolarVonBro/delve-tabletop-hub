<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCheckbox,
  DuiIcon,
  DuiIconButton,
  confirmDialog,
  pushToast,
  useI18n,
} from '@delve/ui';
import {
  byLevel,
  priceOf,
  specialResources,
  type CraftingAbility,
  type Formula,
  type PreparedFormula,
} from '../../crafting/index.js';
import { itemSlugOf } from '../../effects/index.js';
import { copperToCoins, formatCoins } from '../../inventory/index.js';
import { INFUSED_REAGENTS } from '../../rules/elements/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { readDrag } from '../sheetDrops.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eCraftCalculator from './Pf2eCraftCalculator.vue';
import Pf2eCraftingAbility from './Pf2eCraftingAbility.vue';
import Pf2eCraftingResource from './Pf2eCraftingResource.vue';
import Pf2eFormulaRow from './Pf2eFormulaRow.vue';
import Pf2eQuantityStepper from './Pf2eQuantityStepper.vue';
import { FORMULA_DRAG, craftAction, formulaRefOf, useCrafting } from './craftingSheet.js';

/** `character/tabs/crafting.hbs` of `foundryvtt/pf2e`, and the calculator of Delve. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  locale: Pf2eLocale;
}>();
const { t } = useI18n();

const counted = ref('');
const { formulas, abilities, loading, find } = useCrafting(
  props.ctx,
  () => props.actor,
  () => (counted.value ? [counted.value] : []),
);

const crafting = computed(() => props.rawSys.crafting);
const free = computed(() => crafting.value?.freeCrafting === true);
const quick = computed(() => crafting.value?.quickAlchemy === true);
const daily = computed(() => crafting.value?.dailyComplete === true);

const alchemical = computed(() => abilities.value.filter((it) => it.isAlchemical));
const prepared = computed(() => abilities.value.filter((it) => it.isPrepared && !it.isAlchemical));
const reagents = computed(
  () =>
    specialResources(props.actor, props.locale).find((it) => it.slug === INFUSED_REAGENTS) ?? null,
);
const reagentCost = computed(() =>
  alchemical.value.reduce((sum, { resourceCost }) => sum + resourceCost, 0),
);
const hasQuickAlchemy = computed(
  () =>
    alchemical.value.length > 0 &&
    props.actor.items.some((it) => itemSlugOf(it) === 'quick-alchemy'),
);
const hasDaily = computed(() => abilities.value.some((it) => it.isDailyPrep));
const sections = computed(() => byLevel(formulas.value));

const act = (verb: string, params: Record<string, string | number> = {}, ev?: MouseEvent): void =>
  actOnSheet(props.ctx, craftAction(verb, params), ev);

/** Typed by the player for one time only, as in Foundry. */
const typed = ref<Readonly<Record<string, number>>>({});
const quantityOf = ({ uuid, per, batchSize }: Formula): number =>
  typed.value[uuid] ?? (free.value || quick.value ? per : batchSize);
const setQuantity = ({ uuid, per }: Formula, quantity: number): void => {
  typed.value = { ...typed.value, [uuid]: Math.max(per, quantity) };
};
const cost = (formula: Formula): string =>
  formatCoins(copperToCoins(priceOf(formula, quantityOf(formula))), props.locale);

/** Shift does it without the question. */
async function remove(ev: MouseEvent, { uuid, item }: Formula): Promise<void> {
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.crafting.deleteTitle'),
      message: t('pf2e.crafting.deleteText', { name: item.name }),
      confirmLabel: t('pf2e.common.delete'),
      danger: true,
    }));
  if (sure) act('formula-delete', { uuid });
}

const browse = (level?: number): void =>
  props.ctx.openCompendium({
    tab: 'equipment',
    filters: {
      categories: ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'backpack'],
      ...(level === undefined ? {} : { minLevel: level, maxLevel: level }),
    },
  });

/** Reference to what is dropped, if a formula can be made of it. */
function dropped(ev: DragEvent): { uuid: string; own: Record<string, unknown> | null } | null {
  const data = props.ctx.editable ? readDrag(ev) : null;
  if (!data) return null;
  const uuid = formulaRefOf(props.ctx, props.actor, data);
  if (!uuid) {
    pushToast({ tone: 'warning', title: t('pf2e.crafting.notAFormula') });
    return null;
  }
  return { uuid, own: data.kind === FORMULA_DRAG ? data : null };
}

/** Over the known formulas: sorts them or learns a new one. */
function dropOnBook(ev: DragEvent, target: Formula | null = null): void {
  const drop = dropped(ev);
  if (!drop) return;
  if (!drop.own) act('formula-add', { uuid: drop.uuid });
  else if (target && drop.own.ability === undefined) {
    act('formula-sort', { uuid: drop.uuid, target: target.uuid });
  }
}

/** Over an ability: sorts its formulas or prepares one more; what is new is learnt first. */
function dropOnAbility(
  ev: DragEvent,
  { slug }: CraftingAbility,
  target: PreparedFormula | null,
): void {
  const drop = dropped(ev);
  if (!drop) return;
  if (drop.own?.ability === slug) {
    if (target)
      act('craft-sort', { ability: slug, index: Number(drop.own.index), target: target.index });
    return;
  }
  if (!drop.own && !formulas.value.some((it) => it.uuid === drop.uuid)) {
    act('formula-add', { uuid: drop.uuid });
    return;
  }
  act('craft-prepare', { ability: slug, uuid: drop.uuid, quantity: 'increase' });
}

function dropOnCalculator(ev: DragEvent): void {
  const drop = dropped(ev);
  if (drop) counted.value = drop.uuid;
}
</script>

<template>
  <div class="pf2e-scroll" @dragover.prevent @drop.prevent.stop="dropOnBook($event)">
    <DuiCheckbox
      v-if="hasQuickAlchemy"
      :model-value="quick"
      :disabled="!ctx.editable"
      :label="t('pf2e.crafting.quickAlchemy')"
      data-testid="pf2e-quick-alchemy"
      @update:model-value="act('craft-toggle', { key: 'quickAlchemy' })"
    />

    <div v-if="alchemical.length > 0" class="group" data-testid="pf2e-advanced-alchemy">
      <h3>{{ t('pf2e.crafting.advancedAlchemy') }}</h3>
      <Pf2eCraftingResource v-if="reagents" :ctx="ctx" :resource="reagents" :cost="reagentCost" />
    </div>
    <Pf2eCraftingAbility
      v-for="ability in [...alchemical, ...prepared]"
      :key="ability.slug"
      :ctx="ctx"
      :ability="ability"
      :locale="locale"
      @drop-formula="(ev, target) => dropOnAbility(ev, ability, target)"
    />
    <div v-if="hasDaily && ctx.editable" class="daily">
      <DuiButton
        variant="primary"
        icon="hammer"
        size="sm"
        :disabled="daily"
        data-testid="pf2e-daily-crafting"
        @click="act('craft-daily')"
      >
        {{ t('pf2e.crafting.daily') }}
      </DuiButton>
      <DuiButton
        variant="secondary"
        icon="rotate-cw"
        size="sm"
        :disabled="!daily"
        data-testid="pf2e-daily-reset"
        @click="act('craft-daily-reset')"
      >
        {{ t('pf2e.crafting.reset') }}
      </DuiButton>
    </div>

    <section class="pf2e-card book" data-testid="pf2e-formula-book">
      <header>
        <h3>{{ t('pf2e.crafting.known') }}</h3>
        <DuiCheckbox
          v-if="ctx.isGm || free"
          :model-value="free"
          :disabled="!ctx.isGm"
          :label="t('pf2e.crafting.free')"
          :title="t('pf2e.crafting.freeHint')"
          data-testid="pf2e-free-crafting"
          @update:model-value="act('craft-toggle', { key: 'freeCrafting' })"
        />
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="search"
          size="sm"
          data-testid="pf2e-browse-formulas"
          @click="browse()"
        >
          {{ t('pf2e.gear.browse') }}
        </DuiButton>
      </header>
      <p v-if="loading && sections.length === 0" class="pf2e-muted">
        {{ t('pf2e.crafting.loading') }}
      </p>
      <p v-else-if="sections.length === 0" class="pf2e-muted" data-testid="pf2e-no-formulas">
        {{ t(ctx.editable ? 'pf2e.crafting.emptyDrop' : 'pf2e.crafting.empty') }}
      </p>
      <template v-for="section in sections" :key="section.level">
        <div class="columns" :data-level="section.level">
          <h4>{{ t('pf2e.crafting.level', { n: section.level }) }}</h4>
          <span>{{ t('pf2e.common.dc') }}</span>
          <span>{{ t('pf2e.crafting.cost') }}</span>
          <span>{{ t('pf2e.crafting.quantity') }}</span>
          <span />
          <span class="controls">
            <DuiIconButton
              v-if="ctx.editable"
              icon="search"
              size="sm"
              :label="t('pf2e.crafting.browseLevel', { n: section.level })"
              @click="browse(section.level)"
            />
          </span>
        </div>
        <ul>
          <Pf2eFormulaRow
            v-for="formula in section.formulas"
            :key="formula.uuid"
            :ctx="ctx"
            :formula="formula"
            :locale="locale"
            :draggable="ctx.editable"
            data-testid="pf2e-formula-row"
            :data-uuid="formula.uuid"
            @drop.prevent.stop="dropOnBook($event, formula)"
          >
            <span class="cell">{{ formula.dc }}</span>
            <span class="cell" data-testid="pf2e-formula-cost">{{ cost(formula) }}</span>
            <Pf2eQuantityStepper
              :value="quantityOf(formula)"
              :min="formula.per"
              :name="formula.item.name"
              :disabled="!ctx.editable"
              @step="
                setQuantity(
                  formula,
                  quantityOf(formula) + ($event === 'increase' ? formula.per : -formula.per),
                )
              "
              @set="setQuantity(formula, $event)"
            />
            <DuiButton
              variant="secondary"
              :icon="free ? 'plus' : 'hammer'"
              size="sm"
              :disabled="!ctx.editable"
              :title="t(free ? 'pf2e.crafting.create' : 'pf2e.crafting.craft')"
              :aria-label="`${t(free ? 'pf2e.crafting.create' : 'pf2e.crafting.craft')}: ${formula.item.name}`"
              class="make"
              data-testid="pf2e-craft-formula"
              @click="
                act('craft-item', { uuid: formula.uuid, quantity: quantityOf(formula) }, $event)
              "
            >
              <span class="word">
                {{ t(free ? 'pf2e.crafting.create' : 'pf2e.crafting.craft') }}
              </span>
            </DuiButton>
            <span class="controls">
              <DuiIconButton
                icon="calculator"
                size="sm"
                :label="t('pf2e.crafting.count')"
                data-testid="pf2e-count-formula"
                @click="counted = formula.uuid"
              />
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                data-testid="pf2e-delete-formula"
                @click="remove($event, formula)"
              />
            </span>
          </Pf2eFormulaRow>
        </ul>
      </template>
    </section>

    <Pf2eCraftCalculator
      :ctx="ctx"
      :actor="actor"
      :formulas="formulas"
      :formula="counted ? find(counted) : null"
      :locale="locale"
      @pick="counted = $event"
      @dragover.prevent
      @drop.prevent.stop="dropOnCalculator"
    />
    <p class="hint">
      <DuiIcon name="info" :size="13" />
      {{ t('pf2e.crafting.dropHint') }}
    </p>
  </div>
</template>

<style scoped>
h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
}

.group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.daily {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 8px;
}

.book {
  gap: 0;
  container-type: inline-size;
}

.columns,
.book ul {
  --pf2e-formula-columns: minmax(0, 1fr) 24px 62px 88px 30px 54px;
}

.word {
  display: none;
}

.make {
  gap: 0;
  justify-content: center;
  padding-inline: 0;
}

/* The word on the button has room only on a wide sheet */
@container (min-width: 600px) {
  .columns,
  .book ul {
    --pf2e-formula-columns: minmax(0, 1fr) 34px 88px 104px 100px 60px;
  }

  .word {
    display: inline;
  }

  .make {
    gap: var(--dui-space-2);
  }
}

.book > header {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 34px;
}

.book > header h3 {
  margin-right: auto;
}

.columns {
  display: grid;
  grid-template-columns: var(--pf2e-formula-columns);
  align-items: center;
  gap: 6px;
  min-height: 30px;
  margin-top: 6px;
  color: var(--dui-text-muted);
  font-size: 0.72rem;
  text-align: center;
}

.columns h4 {
  margin: 0;
  color: var(--dui-text);
  font-size: 0.86rem;
  text-align: left;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.cell {
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
  text-align: center;
}

.controls {
  display: flex;
  justify-content: flex-end;
}

.hint {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--dui-text-muted);
  font-size: 0.76rem;
}
</style>
