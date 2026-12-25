import { computed, ref, watch, type ComputedRef } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  craftingAbilities,
  documentOf,
  findFormula,
  knownFormulas,
  missingFormulas,
  type CraftingAbility,
  type Formula,
  type FormulaContext,
} from '../../crafting/index.js';
import { pf2eEffectLibrary, sourceIdOf } from '../../effects/index.js';
import { isUnidentifiedItem, text } from '../../hud/shared.js';
import { ownDragged, payloadOf } from '../sheetDrops.js';

/** What the crafting tab, its calculator and the formula window show and do. */

type Ctx = SheetContext<ActorDocument>;

/** Card of a formula dragged within the tab. */
export const FORMULA_DRAG = 'PF2eFormula';

export const craftAction = (
  verb: string,
  params: Readonly<Record<string, string | number>> = {},
): string => {
  const pairs = Object.entries(params).map(([key, value]) => [key, String(value)]);
  return `${verb}?${new URLSearchParams(pairs).toString()}`;
};

export interface CraftingView {
  readonly context: ComputedRef<FormulaContext>;
  readonly formulas: ComputedRef<readonly Formula[]>;
  readonly abilities: ComputedRef<readonly CraftingAbility[]>;
  readonly loading: ComputedRef<boolean>;
  /** Item behind the reference, also when its formula is not known. */
  find(uuid: string): Formula | null;
}

/** Formulas are links: their items come from the compendium after the tab opens. */
export function useCrafting(
  ctx: Ctx,
  actor: () => ActorDocument | null,
  more: () => readonly string[] = () => [],
): CraftingView {
  const loaded = ref(0);
  const asked = new Set<string>();
  const context = computed<FormulaContext>(() => {
    void ctx.revision.value;
    return {
      locale: ctx.locale.value,
      worldItems: ctx.getWorldItems?.() ?? [],
      proficiencyWithoutLevel: ctx.getSystemSetting?.('proficiencyWithoutLevel') === true,
    };
  });
  const missing = computed(() => {
    void loaded.value;
    const doc = actor();
    const { locale, worldItems } = context.value;
    return [
      ...(doc ? missingFormulas(doc, context.value) : []),
      ...more().filter((uuid) => documentOf(uuid, locale, worldItems) === undefined),
    ];
  });
  watch(
    missing,
    async (refs) => {
      // What did not load once is not asked for again and again
      const fresh = refs.filter((uuid) => !asked.has(uuid));
      if (fresh.length === 0) return;
      for (const uuid of fresh) asked.add(uuid);
      await pf2eEffectLibrary.load(fresh);
      loaded.value++;
    },
    { immediate: true },
  );
  const formulas = computed(() => {
    void loaded.value;
    const doc = actor();
    return doc ? knownFormulas(doc, context.value) : [];
  });
  return {
    context,
    formulas,
    abilities: computed(() => {
      const doc = actor();
      return doc ? craftingAbilities(doc, formulas.value, ctx.locale.value) : [];
    }),
    loading: computed(() => missing.value.length > 0),
    find: (uuid) => {
      void loaded.value;
      return findFormula(uuid, context.value) ?? null;
    },
  };
}

/** Reference to the item behind a dragged card; `null` = it cannot be a formula. */
export function formulaRefOf(
  ctx: Ctx,
  actor: ActorDocument,
  data: Readonly<Record<string, unknown>>,
): string | null {
  const id = text(data.id);
  if (data.kind === FORMULA_DRAG) return text(data.uuid) || null;
  if (data.kind === 'CompendiumEntry') {
    return data.documentType === 'Item'
      ? `Compendium.pf2e.equipment-srd.Item.${id.replace(/^fvtt-/, '')}`
      : null;
  }
  if (data.kind === 'Item') return `Item.${id}`;
  const item = ownDragged(ctx, actor, data) ?? ctx.draggedItem?.(payloadOf(data)) ?? null;
  // The link would tell what the thing is
  if (!item || (isUnidentifiedItem(item) && !ctx.isGm)) return null;
  return sourceIdOf(item) || null;
}
