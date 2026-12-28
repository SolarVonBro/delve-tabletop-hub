import { generateId, type ActorDocument, type ItemDocument } from '@delve/shared';
import {
  cloneActorSystem,
  rec,
  sysOf,
  text,
  traitsOf,
  withItemSystem,
  type HudLocale,
} from '../hud/shared.js';
import { carryPatch, findStack, itemQuantity, storedItem } from '../inventory/index.js';
import { ownBatch, withPrepared, type CraftingAbility, type PreparedFormula } from './abilities.js';
import type { Formula } from './formulas.js';
import { temporaryItems, withResource, withoutThings, type SpecialResource } from './resources.js';

/** Making of things without a check: quick and prepared crafting, daily preparations. */

const INFUSABLE: ReadonlySet<string> = new Set(['consumable', 'equipment', 'weapon']);

/** Things are made for the size of their maker; only Tiny creatures need others. */
const sizeFor = (prepared: ActorDocument): string => {
  const derived = rec(prepared.system.derived);
  return text(derived.effectiveSize) === 'tiny' ? 'tiny' : 'med';
};

export interface MakeOptions {
  /** It lasts until the next preparations and is infused when alchemical. */
  readonly temporary?: boolean;
  readonly held?: boolean;
}

/** A new thing by the formula, for the actor. */
export function makeItem(
  prepared: ActorDocument,
  formula: Pick<Formula, 'item'>,
  quantity: number,
  { temporary = false, held = false }: MakeOptions = {},
): ItemDocument {
  const item = storedItem(formula.item);
  const now = Date.now();
  const copy = { ...structuredClone(item), id: generateId(), createdAt: now, updatedAt: now };
  const traits = traitsOf(item);
  const infused = temporary && traits.includes('alchemical') && INFUSABLE.has(item.type);
  return withItemSystem(copy, {
    quantity,
    size: sizeFor(prepared),
    invested: false,
    ...carryPatch(item, held ? 'held' : 'worn', { hands: 1 }),
    ...(temporary ? { temporary: true } : {}),
    ...(infused
      ? {
          traits: {
            ...rec(sysOf(item).traits),
            // Sorted, so that equal things lie in one stack
            value: [...new Set([...traits, 'infused'])].sort(),
          },
        }
      : {}),
  });
}

/** The actor with the thing in an equal stack, or on its own; `item` = where it lies now. */
export function withThing(
  actor: ActorDocument,
  thing: ItemDocument,
): { readonly actor: ActorDocument; readonly item: ItemDocument } {
  const stack = findStack(actor.items, thing, { anywhere: sysOf(thing).carryType !== 'held' });
  if (!stack) return { actor: { ...actor, items: [...actor.items, thing] }, item: thing };
  const item = withItemSystem(stack, { quantity: itemQuantity(stack) + itemQuantity(thing) });
  return {
    actor: { ...actor, items: actor.items.map((it) => (it.id === stack.id ? item : it)) },
    item,
  };
}

export type CraftFailure = 'expended' | 'resource' | 'slots' | 'nothing';

export type CraftResult =
  | { readonly failure: CraftFailure }
  | {
      readonly actor: ActorDocument;
      /** `null`: snares are set up in the field and are no things to carry. */
      readonly item: ItemDocument | null;
      readonly quantity: number;
    };

/** `CraftingAbility#craft`. `consume: false` = the character has run out and makes it all the same. */
export function craftWithAbility(
  actor: ActorDocument,
  prepared: ActorDocument,
  ability: CraftingAbility,
  formula: Formula | PreparedFormula,
  locale: HudLocale,
  { consume = true, held = false }: { readonly consume?: boolean; readonly held?: boolean } = {},
): CraftResult {
  let next = actor;
  if (ability.isPrepared && consume) {
    const slot = 'index' in formula ? ability.prepared[formula.index] : undefined;
    if (!slot || slot.expended) return { failure: 'expended' };
    next = withPrepared(
      next,
      ability.slug,
      ability.prepared.map((it) => (it === slot ? { ...it, expended: true } : it)),
    );
  }
  if (ability.resourceSlug && consume) {
    const { resource } = ability;
    if (!resource || resource.value < 1) return { failure: 'resource' };
    next = withResource(next, resource, resource.value - 1, locale);
  }
  // The bigger batches of signature items are for daily preparations only
  const quantity = ownBatch(ability, formula.item);
  if (traitsOf(formula.item).includes('snare')) return { actor: next, item: null, quantity };
  const thing = makeItem(prepared, formula, quantity, { temporary: true, held });
  return { ...withThing(next, thing), quantity };
}

const withDaily = (actor: ActorDocument, dailyComplete: boolean): ActorDocument => {
  const system = cloneActorSystem(actor);
  system.crafting = { ...rec(system.crafting), dailyComplete };
  return { ...actor, system };
};

/** Makes everything prepared for the day and pays with the resources (`performDailyCrafting`). */
export function performDailyCrafting(
  actor: ActorDocument,
  prepared: ActorDocument,
  abilities: readonly CraftingAbility[],
  locale: HudLocale,
): { readonly failure: CraftFailure } | { readonly actor: ActorDocument; readonly made: number } {
  const daily = abilities.filter((it) => it.isDailyPrep);
  const formulas = daily.flatMap((it) => it.formulas.filter(({ expended }) => !expended));
  if (formulas.length === 0) return { failure: 'nothing' };
  if (daily.some((it) => it.insufficient)) return { failure: 'slots' };

  const costs = new Map<string, { resource: SpecialResource | null; cost: number }>();
  for (const { resourceSlug, resource, resourceCost } of daily) {
    if (!resourceSlug) continue;
    const { cost } = costs.get(resourceSlug) ?? { cost: 0 };
    costs.set(resourceSlug, { resource, cost: cost + resourceCost });
  }
  let next = actor;
  for (const { resource, cost } of costs.values()) {
    if (cost === 0) continue;
    if (!resource || cost > resource.value) return { failure: 'resource' };
    next = withResource(next, resource, resource.value - cost, locale);
  }
  for (const { slug, prepared: list } of daily) {
    next = withPrepared(
      next,
      slug,
      list.map((it) => ({ ...it, expended: true })),
    );
  }
  for (const formula of formulas) {
    const thing = makeItem(prepared, formula, formula.quantity, { temporary: true });
    next = withThing(next, thing).actor;
  }
  return { actor: withDaily(next, true), made: formulas.length };
}

/** Slots of the abilities prepared for the day are free again. */
export const restoreSlots = (
  actor: ActorDocument,
  abilities: readonly Pick<CraftingAbility, 'slug' | 'isDailyPrep' | 'prepared'>[],
): ActorDocument =>
  abilities
    .filter((it) => it.isDailyPrep && it.prepared.some(({ expended }) => expended))
    .reduce(
      (next, { slug, prepared }) =>
        withPrepared(
          next,
          slug,
          prepared.map((it) => ({ ...it, expended: false })),
        ),
      actor,
    );

/** Takes back what the day has made, with its slots and resources (`resetDailyCrafting`). */
export function resetDailyCrafting(
  actor: ActorDocument,
  abilities: readonly CraftingAbility[],
  resources: readonly SpecialResource[],
  locale: HudLocale,
): ActorDocument {
  const used = abilities.filter(
    (it) => it.isDailyPrep && it.prepared.some(({ expended }) => expended),
  );
  let next = restoreSlots(actor, used);
  next = { ...next, items: withoutThings(next.items, temporaryItems(next.items, resources)) };
  for (const slug of new Set(used.map((it) => it.resourceSlug))) {
    const resource = resources.find((it) => it.slug === slug);
    if (resource) next = withResource(next, resource, resource.max, locale);
  }
  return withDaily(next, false);
}
