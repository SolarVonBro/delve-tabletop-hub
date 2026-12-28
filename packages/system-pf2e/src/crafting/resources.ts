import { generateId, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/index.js';
import { itemSlugOf, parseCompendiumRef, pf2eEffectLibrary, sourceIdOf } from '../effects/index.js';
import { slugifyPf2e } from '../constants/index.js';
import {
  cloneActorSystem,
  num,
  rec,
  sysOf,
  text,
  withItemSystem,
  type HudLocale,
} from '../hud/shared.js';
import { ejectContents, itemQuantity, storedItem } from '../inventory/index.js';
import { INFUSED_REAGENTS } from '../rules/elements/index.js';
import { documentOf } from './documents.js';

/**
 * Special resources (`SpecialResource` of `foundryvtt/pf2e`): a number in the rule of their item, the
 * quantity of an item in the inventory, or the infused reagents of old alchemists.
 */

export interface SpecialResource {
  readonly slug: string;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly level: number | null;
  readonly itemUUID: string | null;
  readonly renews: boolean;
  /** Item whose rule gives it. */
  readonly source: string;
}

const DOCUMENT_ID = /^[A-Za-z0-9]{16}$/;

/** The item was made from the document of the reference, which may name it instead of its id. */
export function isItemOf(item: ItemDocument, uuid: string): boolean {
  const key = parseCompendiumRef(uuid)?.key ?? '';
  const own = parseCompendiumRef(sourceIdOf(item))?.key ?? '';
  if (key && own && (DOCUMENT_ID.test(key) || !DOCUMENT_ID.test(own))) return key === own;
  return key !== '' && itemSlugOf(item) === slugifyPf2e(key);
}

const itemOfResource = (
  items: readonly ItemDocument[],
  { itemUUID }: Pick<SpecialResource, 'itemUUID'>,
): ItemDocument | undefined => (itemUUID ? items.find((it) => isItemOf(it, itemUUID)) : undefined);

export const carriedQuantity = (items: readonly ItemDocument[], itemUUID: string): number => {
  const item = itemOfResource(items, { itemUUID });
  return item ? itemQuantity(item) : 0;
};

export function specialResources(prepared: ActorDocument, locale: HudLocale): SpecialResource[] {
  const derived = rec(prepared.system.derived) as Partial<CharacterDerivedData>;
  const { value } = rec(rec(prepared.system.crafting).infusedReagents);
  const max = derived.infusedReagentsMax ?? 0;
  const reagents: SpecialResource = {
    slug: INFUSED_REAGENTS,
    label: locale === 'ru' ? 'Настоянные реагенты' : 'Infused Reagents',
    value: Math.min(num(value), max),
    max,
    level: null,
    itemUUID: null,
    renews: true,
    source: '',
  };
  return [
    ...(reagents.max > 0 ? [reagents] : []),
    ...(derived.synthetics?.specialResources ?? []).map(({ labelRu, labelEn, ...it }) => ({
      ...it,
      label: locale === 'ru' ? labelRu : labelEn,
    })),
  ];
}

const isResourceRule = (raw: unknown, slug: string, item: ItemDocument): boolean => {
  const rule = rec(raw);
  return rule.key === 'SpecialResource' && (text(rule.slug) || itemSlugOf(item)) === slug;
};

/** The value is stored in the rules of the items that give the resource, as in Foundry. */
function withRuleValue(item: ItemDocument, slug: string, value: number): ItemDocument {
  const { rules } = sysOf(item);
  return Array.isArray(rules) && rules.some((it) => isResourceRule(it, slug, item))
    ? withItemSystem(item, {
        rules: rules.map((it: unknown) =>
          isResourceRule(it, slug, item) ? { ...rec(it), value } : it,
        ),
      })
    : item;
}

/** Documents of the resources whose items the creature does not have, as long as they are not loaded. */
export const missingResourceItems = (
  resources: readonly SpecialResource[],
  items: readonly ItemDocument[],
): string[] =>
  resources.flatMap((it) =>
    it.itemUUID && !itemOfResource(items, it) && pf2eEffectLibrary.lookup(it.itemUUID) === undefined
      ? [it.itemUUID]
      : [],
  );

/** The item a resource is counted in, for an actor that has none; its document must be loaded. */
export function newResourceItem(
  { itemUUID, level }: Pick<SpecialResource, 'itemUUID' | 'level'>,
  quantity: number,
  locale: HudLocale,
): ItemDocument | null {
  const source = itemUUID ? documentOf(itemUUID, locale) : null;
  if (!source) return null;
  const item = { ...structuredClone(storedItem(source)), id: generateId() };
  return withItemSystem(item, { quantity, ...(level === null ? {} : { level }) });
}

/** The actor with another value of the resource. `renew` also brings the level of its item up to date. */
export function withResource(
  actor: ActorDocument,
  resource: SpecialResource,
  value: number,
  locale: HudLocale,
  { renew = false }: { readonly renew?: boolean } = {},
): ActorDocument {
  const next = Math.max(0, Math.min(resource.max, Math.floor(value)));
  if (resource.slug === INFUSED_REAGENTS) {
    const system = cloneActorSystem(actor);
    const crafting = rec(system.crafting);
    system.crafting = {
      ...crafting,
      infusedReagents: { ...rec(crafting.infusedReagents), value: next },
    };
    return { ...actor, system };
  }
  if (!resource.itemUUID) {
    return { ...actor, items: actor.items.map((it) => withRuleValue(it, resource.slug, next)) };
  }
  const own = itemOfResource(actor.items, resource);
  if (!own) {
    const made = next > 0 ? newResourceItem(resource, next, locale) : null;
    return made ? { ...actor, items: [...actor.items, made] } : actor;
  }
  const level = renew && resource.level !== null ? { level: resource.level } : {};
  return {
    ...actor,
    items: actor.items.map((it) =>
      it.id === own.id ? withItemSystem(it, { quantity: next, ...level }) : it,
    ),
  };
}

/** Things that last until the next preparations; those a resource is counted in stay. */
export const temporaryItems = (
  items: readonly ItemDocument[],
  resources: readonly SpecialResource[],
): Set<string> => {
  const kept = new Set(resources.map((it) => itemOfResource(items, it)?.id));
  return new Set(
    items.filter((it) => sysOf(it).temporary === true && !kept.has(it.id)).map((it) => it.id),
  );
};

/** Takes the things away; what lay in them is left behind. */
export function withoutThings(
  items: readonly ItemDocument[],
  gone: ReadonlySet<string>,
): ItemDocument[] {
  if (gone.size === 0) return [...items];
  const freed = new Map(ejectContents(items, gone).map((it) => [it.id, it]));
  return items.filter((it) => !gone.has(it.id)).map((it) => freed.get(it.id) ?? it);
}
