import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { itemSlugOf } from './choices.js';
import { isMadeFrom } from './effectInstance.js';
import { pf2eEffectLibrary, slugRef } from './effectLibrary.js';

/**
 * Effects that actions and feats put on their user: `system.selfEffect` of `foundryvtt/pf2e`
 * (`chat-message/helpers.ts`), with the stance exceptions of `reonZ/pf2e-hud` (`shared/stances.ts`).
 */

const FEAT_EFFECTS = 'Compendium.pf2e.feat-effects.Item.';

/** Feats whose stance effect differs from the one of the stance they build on. */
const STANCE_REPLACERS: Readonly<
  Record<string, { readonly replaces: string; readonly effect: string }>
> = {
  'gorilla-pound': { replaces: 'gorilla-stance', effect: `${FEAT_EFFECTS}UZKIKLuwpQu47feK` },
};
/** Stances whose data names no effect. */
const STANCE_EXTRAS: Readonly<Record<string, string>> = {
  'dread-marshal-stance': `${FEAT_EFFECTS}qX62wJzDYtNxDbFv`,
  'inspiring-marshal-stance': `${FEAT_EFFECTS}er5tvDNvpbcnlbHQ`,
};

const isAbility = (item: ItemDocument): boolean => item.type === 'feat' || item.type === 'action';

const hasStanceTrait = (item: ItemDocument): boolean => {
  const raw = (item.system as { traits?: unknown }).traits;
  const list = Array.isArray(raw) ? raw : (raw as { value?: unknown } | undefined)?.value;
  return Array.isArray(list) && list.includes('stance');
};

export const isStanceItem = (item: ItemDocument): boolean =>
  isAbility(item) && (hasStanceTrait(item) || itemSlugOf(item) in STANCE_REPLACERS);

/** Stances of the actor, without those another feat replaces. */
export function stanceItemsOf(actor: ActorDocument): ItemDocument[] {
  const stances = actor.items.filter(isStanceItem);
  const replaced = new Set(
    stances.flatMap((it) => STANCE_REPLACERS[itemSlugOf(it)]?.replaces ?? []),
  );
  return stances.filter((it) => !replaced.has(itemSlugOf(it)));
}

/** Reference to the effect that an item names; passive ones have no user to give it to. */
export const selfEffectUuid = (system: unknown): string | null => {
  const { selfEffect, actionType } = (system ?? {}) as {
    selfEffect?: { uuid?: unknown } | null;
    actionType?: unknown;
  };
  const uuid = actionType === 'passive' ? null : selfEffect?.uuid;
  return typeof uuid === 'string' && uuid ? uuid : null;
};

export type SelfEffect =
  | { readonly state: 'ready'; readonly ref: string; readonly entry: Pf2eCompendiumEntry }
  /**
   * `linked`: the item names an effect that the compendium of this installation does not have,
   * or the compendium does not know the item at all.
   */
  | { readonly state: 'none'; readonly linked: boolean }
  | { readonly state: 'loading'; readonly refs: readonly string[] };

const NONE: SelfEffect = { state: 'none', linked: false };

function byRef(ref: string): SelfEffect {
  // Effects of the world are not in the compendium: whoever makes the effect has them at hand
  if (ref.startsWith('Item.')) return { state: 'none', linked: true };
  const entry = pf2eEffectLibrary.lookup(ref);
  if (entry === undefined) return { state: 'loading', refs: [ref] };
  return entry ? { state: 'ready', ref, entry } : { state: 'none', linked: true };
}

/** The effect an action, feat or stance gives to its user. */
export function resolveSelfEffect(item: ItemDocument): SelfEffect {
  if (!isAbility(item)) return NONE;
  const slug = itemSlugOf(item);
  const direct =
    STANCE_REPLACERS[slug]?.effect ?? STANCE_EXTRAS[slug] ?? selfEffectUuid(item.system);
  if (direct) return byRef(direct);

  // Items made before the compendium carried `selfEffect`: ask their compendium entry
  const originalRef = slugRef(item.type === 'feat' ? 'feat' : 'action', slug);
  const original = pf2eEffectLibrary.lookup(originalRef);
  if (original === undefined) return { state: 'loading', refs: [originalRef] };
  const linked = item.system.actionType === 'passive' ? null : selfEffectUuid(original?.system);
  if (linked) return byRef(linked);
  if (!hasStanceTrait(item)) return NONE;

  // Class versions of a stance share one effect: "Point Blank Stance (Fighter)"
  const base = slug.replace(/-(?:fighter|ranger|rogue|swashbuckler|monk|gunslinger)$/, '');
  const names = [`stance-${slug}`, `stance-${base}`];
  if (base.endsWith('stance')) names.push(`effect-${base}`);
  const refs = names.map((name) => slugRef('effect', name));
  const missing = refs.filter((ref) => pf2eEffectLibrary.lookup(ref) === undefined);
  if (missing.length > 0) return { state: 'loading', refs: missing };
  for (const ref of refs) {
    const found = byRef(ref);
    if (found.state === 'ready') return found;
  }
  return { state: 'none', linked: original === null };
}

/** `false` for the few stances that have no effect in the rules data: there is nothing to turn on. */
export function hasStanceEffect(item: ItemDocument): boolean {
  const found = resolveSelfEffect(item);
  return found.state !== 'none' || found.linked;
}

/** Loads the effects of these items ahead of the first click. */
export async function preloadSelfEffects(items: readonly ItemDocument[]): Promise<void> {
  // An item can need its own entry first and the effect named there second
  for (let step = 0; step < 3; step++) {
    const refs = items.flatMap((item) => {
      const found = resolveSelfEffect(item);
      return found.state === 'loading' ? found.refs : [];
    });
    if (refs.length === 0) return;
    await pf2eEffectLibrary.load(refs);
  }
}

const markerKey = (slug: string): string =>
  slug.replace(/^(?:effect-|stance-)+/, '').replace(/-stance$/, '');

/** Effects on the actor that come from this action, feat or stance. */
export function selfEffectItemsOf(actor: ActorDocument, item: ItemDocument): ItemDocument[] {
  const found = resolveSelfEffect(item);
  const key = markerKey(itemSlugOf(item));
  return actor.items.filter((it) => {
    if (it.type !== 'effect') return false;
    if ((it.flags as { pf2e?: { selfEffectOf?: unknown } }).pf2e?.selfEffectOf === item.id)
      return true;
    if (found.state === 'ready' && isMadeFrom(it, found.entry)) return true;
    const slug = itemSlugOf(it);
    return isStanceItem(item) && /^(?:effect-)?stance-/.test(slug) && markerKey(slug) === key;
  });
}
