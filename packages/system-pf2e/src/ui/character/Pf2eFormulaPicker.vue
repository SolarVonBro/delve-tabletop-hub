<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIcon, DuiTextField, pushToast, searchKey, useI18n } from '@delve/ui';
import {
  abilityOfAction,
  byLevel,
  preparedQuantity,
  validFormulas,
  type Formula,
} from '../../crafting/index.js';
import { ANY_ITEM, CRAFT_ANY_PANEL, FORMULA_PICKER_PANEL } from '../../hud/crafting.js';
import { readDrag } from '../sheetDrops.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eFormulaRow from './Pf2eFormulaRow.vue';
import Pf2eQuantityStepper from './Pf2eQuantityStepper.vue';
import { craftAction, formulaRefOf, useCrafting } from './craftingSheet.js';

/**
 * Window where a formula is picked (`FormulaPicker` of `foundryvtt/pf2e`): to prepare it in an ability,
 * or to craft it at once with an action. The action Craft takes any item that is dropped here
 * (`SelectItemDialog`).
 */
const props = defineProps<{ ctx: SheetContext<ActorDocument>; arg: string }>();
const { t } = useI18n();

const locale = computed(() => props.ctx.locale.value);
const actor = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});
const picked = ref('');
const { formulas, abilities, loading, find } = useCrafting(
  props.ctx,
  () => actor.value,
  () => (picked.value ? [picked.value] : []),
);

const isAny = computed(() => props.arg.startsWith(ANY_ITEM));
const isCraft = computed(() => isAny.value || props.arg.startsWith('craft:'));
const key = computed(() => props.arg.slice(props.arg.indexOf(':') + 1));
const ability = computed(() => {
  if (!isCraft.value) return abilities.value.find((it) => it.slug === key.value) ?? null;
  const item = actor.value?.items.find((it) => it.id === key.value);
  return item ? abilityOfAction(item, abilities.value) : null;
});

const query = ref('');
const usable = computed(() => {
  if (isAny.value) return formulas.value;
  return ability.value ? validFormulas(ability.value, formulas.value) : [];
});
const found = computed(() => {
  const needle = searchKey(query.value);
  return needle
    ? usable.value.filter(({ item }) => searchKey(item.name).includes(needle))
    : usable.value;
});
const sections = computed(() => byLevel(found.value));

const hint = computed(() => {
  if (isAny.value) return t('pf2e.crafting.pick');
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
  const action = isAny.value
    ? craftAction('craft-any', {
        uuid,
        ...Object.fromEntries(new URLSearchParams(props.arg.slice(ANY_ITEM.length))),
      })
    : craftAction('craft-with', { item: key.value, uuid });
  actOnSheet(props.ctx, action, ev);
  props.ctx.toggleActorPanel?.(isAny.value ? CRAFT_ANY_PANEL : FORMULA_PICKER_PANEL, props.arg);
}

// Any item can be crafted, with or without its formula
const thing = computed(() => (picked.value ? find(picked.value) : null));
const isOver = ref(false);
function drop(ev: DragEvent): void {
  isOver.value = false;
  const data = props.ctx.editable ? readDrag(ev) : null;
  const uuid = data && actor.value && formulaRefOf(props.ctx, actor.value, data);
  if (uuid) picked.value = uuid;
  else if (data) pushToast({ tone: 'warning', title: t('pf2e.crafting.notAnItem') });
}
const browse = (): void =>
  props.ctx.openCompendium({
    tab: 'equipment',
    filters: {
      categories: ['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'backpack'],
    },
  });
</script>

<template>
  <div v-if="ability || isAny" class="window" data-testid="pf2e-formula-picker">
    <header>
      <p>{{ hint }}</p>
      <template v-if="isAny">
        <ul v-if="thing" class="thing">
          <Pf2eFormulaRow
            :ctx="ctx"
            :formula="thing"
            :locale="locale"
            data-testid="pf2e-picked-thing"
          >
            <DuiButton
              variant="primary"
              icon="hammer"
              size="sm"
              :disabled="!ctx.editable"
              data-testid="pf2e-craft-thing"
              @click="craft(thing, $event)"
            >
              {{ t('pf2e.crafting.craft') }}
            </DuiButton>
          </Pf2eFormulaRow>
        </ul>
        <div
          class="drop"
          :class="{ over: isOver }"
          data-testid="pf2e-craft-drop"
          @dragover.prevent="isOver = true"
          @dragleave="isOver = false"
          @drop.prevent.stop="drop"
        >
          <DuiIcon name="download" :size="16" />
          <span>{{ t('pf2e.crafting.dropThing') }}</span>
          <DuiButton variant="ghost" size="sm" data-testid="pf2e-craft-browse" @click="browse">
            {{ t('pf2e.gear.browse') }}
          </DuiButton>
        </div>
      </template>
      <div v-if="!isAny || usable.length > 0" class="search">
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
              {{
                isAny
                  ? t('pf2e.crafting.craft')
                  : t('pf2e.crafting.craftBatch', { n: formula.batchSize })
              }}
            </DuiButton>
            <Pf2eQuantityStepper
              v-else-if="ability"
              :value="preparedQuantity(ability, formula.uuid)"
              :name="formula.item.name"
              :disabled="!ctx.editable"
              @step="prepare(formula, $event)"
              @set="prepare(formula, $event)"
            />
          </Pf2eFormulaRow>
        </ul>
      </section>
      <p v-if="isAny && usable.length === 0" class="pf2e-muted">
        {{ actor?.type === 'character' ? t('pf2e.crafting.noKnown') : '' }}
      </p>
      <p v-else-if="found.length === 0" class="pf2e-muted">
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

.thing {
  margin-bottom: 8px;
}

.drop {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  padding: 10px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: 6px;
  color: var(--dui-text-secondary);
  font-size: 0.86rem;
}

.drop > span {
  flex: 1;
}

.drop.over {
  border-color: var(--dui-accent);
  color: var(--dui-text);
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
