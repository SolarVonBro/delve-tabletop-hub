<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiTextField, searchKey, useI18n } from '@delve/ui';
import {
  abilityOfAction,
  byLevel,
  preparedQuantity,
  validFormulas,
  type Formula,
} from '../../crafting/index.js';
import { FORMULA_PICKER_PANEL } from '../../hud/crafting.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eFormulaRow from './Pf2eFormulaRow.vue';
import Pf2eQuantityStepper from './Pf2eQuantityStepper.vue';
import { craftAction, useCrafting } from './craftingSheet.js';

/**
 * Window where a formula is picked (`FormulaPicker` of `foundryvtt/pf2e`): to prepare it in an ability,
 * or to craft it at once with an action.
 */
const props = defineProps<{ ctx: SheetContext<ActorDocument>; arg: string }>();
const { t } = useI18n();

const locale = computed(() => props.ctx.locale.value);
const actor = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});
const { formulas, abilities, loading } = useCrafting(props.ctx, () => actor.value);

const isCraft = computed(() => props.arg.startsWith('craft:'));
const key = computed(() => props.arg.slice(props.arg.indexOf(':') + 1));
const ability = computed(() => {
  if (!isCraft.value) return abilities.value.find((it) => it.slug === key.value) ?? null;
  const item = actor.value?.items.find((it) => it.id === key.value);
  return item ? abilityOfAction(item, abilities.value) : null;
});

const query = ref('');
const usable = computed(() => (ability.value ? validFormulas(ability.value, formulas.value) : []));
const found = computed(() => {
  const needle = searchKey(query.value);
  return needle
    ? usable.value.filter(({ item }) => searchKey(item.name).includes(needle))
    : usable.value;
});
const sections = computed(() => byLevel(found.value));

const hint = computed(() => {
  if (!ability.value) return '';
  if (!isCraft.value) return t('pf2e.crafting.pickToPrepare', { n: ability.value.remainingSlots });
  const { resource } = ability.value;
  return resource
    ? t('pf2e.crafting.pickWithResource', {
        resource: resource.label,
        value: resource.value,
        max: resource.max,
      })
    : t('pf2e.crafting.pick');
});

const prepare = ({ uuid }: Formula, quantity: string | number): void =>
  actOnSheet(props.ctx, craftAction('craft-prepare', { ability: key.value, uuid, quantity }));

function craft({ uuid }: Formula, ev: MouseEvent): void {
  actOnSheet(props.ctx, craftAction('craft-with', { item: key.value, uuid }), ev);
  props.ctx.toggleActorPanel?.(FORMULA_PICKER_PANEL, props.arg);
}
</script>

<template>
  <div v-if="ability" class="window" data-testid="pf2e-formula-picker">
    <header>
      <p>{{ hint }}</p>
      <div class="search">
        <DuiTextField
          v-model="query"
          icon="search"
          size="sm"
          :placeholder="t('pf2e.crafting.search')"
          :aria-label="t('pf2e.crafting.search')"
          data-testid="pf2e-formula-search"
        />
        <span v-if="query.trim()" class="pf2e-muted">
          {{ t('pf2e.crafting.matching', { n: found.length }) }}
        </span>
      </div>
    </header>
    <div class="scroll">
      <section v-for="section in sections" :key="section.level">
        <h4>{{ t('pf2e.crafting.level', { n: section.level }) }}</h4>
        <ul>
          <Pf2eFormulaRow
            v-for="formula in section.formulas"
            :key="formula.uuid"
            :ctx="ctx"
            :formula="formula"
            :locale="locale"
            data-testid="pf2e-picker-row"
          >
            <DuiButton
              v-if="isCraft"
              variant="secondary"
              icon="hammer"
              size="sm"
              :disabled="!ctx.editable"
              data-testid="pf2e-picker-craft"
              @click="craft(formula, $event)"
            >
              {{ t('pf2e.crafting.craftBatch', { n: formula.batchSize }) }}
            </DuiButton>
            <Pf2eQuantityStepper
              v-else
              :value="preparedQuantity(ability, formula.uuid)"
              :name="formula.item.name"
              :disabled="!ctx.editable"
              @step="prepare(formula, $event)"
              @set="prepare(formula, $event)"
            />
          </Pf2eFormulaRow>
        </ul>
      </section>
      <p v-if="found.length === 0" class="pf2e-muted">
        {{
          t(
            loading
              ? 'pf2e.crafting.loading'
              : query.trim()
                ? 'pf2e.gear.nothingFound'
                : 'pf2e.crafting.nothingFits',
          )
        }}
      </p>
    </div>
  </div>
  <p v-else class="gone pf2e-muted">
    {{ t(loading ? 'pf2e.crafting.loading' : 'pf2e.crafting.abilityGone') }}
  </p>
</template>

<style scoped>
.window {
  --pf2e-formula-columns: minmax(0, 1fr) auto;

  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 10px 12px;
}

header p {
  margin: 0 0 8px;
  color: var(--dui-text-secondary);
  font-size: 0.86rem;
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
  margin-top: 10px;
}

h4 {
  margin: 0;
  padding: 4px 0;
  color: var(--dui-accent);
  font-size: 0.86rem;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.gone {
  padding: 12px;
}
</style>
