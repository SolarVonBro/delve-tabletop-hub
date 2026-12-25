import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/index.js';
import { slugifyPf2e } from '../constants/index.js';
import type { Pf2eAuraDefinition } from '../rules/elements/index.js';
import {
  buildRollOptions,
  evaluatePredicate,
  type RawPredicate,
} from '../rules/modifiers/index.js';
import { itemSlugOf } from './choices.js';
import { buildEffectItems, isMadeFrom } from './effectInstance.js';
import { removeWithGrants } from './grants.js';
import { packCategories, parseCompendiumRef, pf2eEffectLibrary } from './effectLibrary.js';
import { foldPredicate, injectReferences } from './ruleInjection.js';

/**
 * Compendium effects of auras, after `applyAreaEffects` / `checkAreaEffects` of `foundryvtt/pf2e`
 * (`actor/base.ts`, `actor/helpers.ts`). What an actor should have is derived from where the tokens
 * stand now, so a repeated check changes nothing and effects are never doubled.
 */

type Raw = Record<string, unknown>;
type AuraEvent = 'enter' | 'turn-start' | 'turn-end';

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'object' && v !== null).map(rec) : [];

export interface AuraItemEffect {
  readonly aura: Pf2eAuraDefinition;
  readonly uuid: string;
  readonly affects: 'allies' | 'enemies' | 'all';
  readonly includesSelf: boolean;
  readonly removeOnExit: boolean;
  readonly events: readonly AuraEvent[];
  readonly predicate: RawPredicate;
  readonly parentOptions: readonly string[];
  readonly otherTags: readonly string[];
  readonly choices: Raw;
  /** The effect is applied by the result of a saving throw, not by standing in the aura. */
  readonly save: boolean;
  /** Every compendium item this effect may give. */
  readonly refs: readonly string[];
}

export interface AuraActorGroup {
  /** `actor:<id>` for linked tokens, `token:<id>` for unlinked ones. */
  readonly key: string;
  readonly actor: ActorDocument;
  readonly tokens: readonly TokenDocument[];
  readonly effects: readonly AuraItemEffect[];
}

export interface AuraItemAction {
  readonly kind: 'apply' | 'remove';
  readonly sourceTokenId: string;
  readonly targetTokenId: string;
  readonly auraSlug: string;
  readonly effectSlug: string;
  readonly addItems?: readonly ItemDocument[];
  readonly removeItemIds?: readonly string[];
}

type AuraShape = { radius: number; wallsBlock: boolean; traits: readonly string[] };

export interface AuraItemInput {
  readonly groups: readonly AuraActorGroup[];
  readonly isInside: (source: string, target: string, aura: AuraShape) => boolean;
  readonly event?: { readonly type: 'turn-start' | 'turn-end'; readonly tokenId: string };
  readonly locale: 'ru' | 'en';
}

/** Compendium items other than conditions; conditions are applied through the condition list. */
export const isItemEffectRef = (slug: string): boolean => {
  const ref = parseCompendiumRef(slug);
  return ref !== null && !packCategories(ref.pack).includes('condition');
};

const derivedAuras = (actor: ActorDocument): readonly Pf2eAuraDefinition[] =>
  (actor.system.derived as Partial<CharacterDerivedData> | undefined)?.auras ?? [];

function parentOptionsOf(item: ItemDocument | null): string[] {
  if (!item) return [];
  const raw = rec(item.system).traits;
  const traits = Array.isArray(raw) ? raw : rec(raw).value;
  return [
    `parent:type:${item.type}`,
    `parent:slug:${itemSlugOf(item)}`,
    `parent:${item.type}:${itemSlugOf(item)}`,
    ...(Array.isArray(traits) ? traits.map((t) => `parent:trait:${String(t)}`) : []),
  ];
}

/** Effects the auras of an actor give out, read from the rules themselves. */
export function collectAuraItemEffects(actor: ActorDocument): AuraItemEffect[] {
  const auras = derivedAuras(actor);
  if (auras.length === 0) return [];
  const out: AuraItemEffect[] = [];
  const sources: Array<{ item: ItemDocument | null; rules: Raw[]; source: RegExp }> = [
    { item: null, rules: list(actor.system.rules), source: /^(?:actor|npc|character):/ },
    ...actor.items.map((item) => ({
      item,
      rules: list(rec(item.system).rules),
      source: new RegExp(`^item:${item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    })),
  ];
  for (const { item, rules, source } of sources) {
    for (const rule of rules) {
      if (rule.key !== 'Aura') continue;
      const own = auras.filter((a) => source.test(a.source));
      const slug =
        str(rule.slug) || (item ? itemSlugOf(item) : slugifyPf2e(str(rule.label) || 'aura'));
      // Rules that are off (predicate, unequipped or expired item) have no derived aura
      const aura = own.find((a) => a.slug === slug) ?? (own.length === 1 ? own[0] : undefined);
      if (!aura) continue;
      const effects = list(rule.effects);
      const helpful = effects.every((e) => e.affects !== 'enemies');
      for (const raw of effects) {
        const effect = item
          ? rec(
              injectReferences(raw, {
                actor,
                item: {
                  id: item.id,
                  name: item.name,
                  slug: itemSlugOf(item),
                  level: aura.level ?? 1,
                },
                selections: rec(rec(rec(item.flags).pf2e).rulesSelections),
              }),
            )
          : raw;
        const uuid = str(effect.uuid) || str(effect.slug);
        if (!isItemEffectRef(uuid)) continue;
        const events = (Array.isArray(effect.events) ? effect.events : []) as AuraEvent[];
        const itemLevel = item?.type === 'effect' ? Number(rec(item.system).level) || null : null;
        out.push({
          aura: { ...aura, level: aura.level ?? itemLevel },
          uuid,
          affects:
            effect.affects === 'allies' || effect.affects === 'enemies' ? effect.affects : 'all',
          includesSelf: typeof effect.includesSelf === 'boolean' ? effect.includesSelf : helpful,
          removeOnExit: effect.removeOnExit !== false,
          events: events.length > 0 ? events : ['enter'],
          predicate: (Array.isArray(effect.predicate) ? effect.predicate : []) as RawPredicate,
          parentOptions: parentOptionsOf(item),
          otherTags: list(effect.alterations).flatMap((a) =>
            a.mode === 'add' && a.property === 'other-tags' ? [String(a.value)] : [],
          ),
          choices: rec(effect.preselectChoices),
          save: Boolean(effect.save),
          refs: [
            uuid,
            str(rec(rec(effect.save).onFailure).slug),
            str(rec(rec(effect.save).onCriticalFailure).slug),
          ].filter(isItemEffectRef),
        });
      }
    }
  }
  return out;
}

/** Tokens grouped by the actor they show: linked tokens share one. */
export function groupAuraTokens(
  tokens: readonly TokenDocument[],
  getActor: (token: TokenDocument) => ActorDocument | null,
): AuraActorGroup[] {
  const groups = new Map<string, { actor: ActorDocument; tokens: TokenDocument[] }>();
  for (const token of tokens) {
    const key = auraGroupKey(token);
    const known = groups.get(key);
    if (known) {
      known.tokens.push(token);
      continue;
    }
    const actor = getActor(token);
    if (actor && actor.type !== 'party') groups.set(key, { actor, tokens: [token] });
  }
  return [...groups].map(([key, g]) => ({ key, ...g, effects: collectAuraItemEffects(g.actor) }));
}

export const auraGroupKey = (token: TokenDocument): string =>
  token.actorLink && token.actorId ? `actor:${token.actorId}` : `token:${token.id}`;

/** `isAllyOf` / `isEnemyOf`: neutral creatures belong to no alliance. */
function auraAffects(
  effect: AuraItemEffect,
  source: AuraActorGroup,
  target: AuraActorGroup,
): boolean {
  if (source.key === target.key) return effect.includesSelf;
  if (effect.affects === 'all') return true;
  const side = (group: AuraActorGroup): string | null => {
    const disposition = group.tokens[0]?.disposition;
    return disposition === 'friendly' || disposition === 'hostile' ? disposition : null;
  };
  const from = side(source);
  const to = side(target);
  if (!from || !to) return false;
  return effect.affects === 'allies' ? from === to : from !== to;
}

const auraFlagOf = (item: ItemDocument): Raw => rec(rec(rec(item.flags).pf2e).aura);

export function buildAuraItems(
  source: AuraActorGroup,
  sourceToken: TokenDocument,
  target: AuraActorGroup,
  effect: AuraItemEffect,
  ref: string,
  locale: 'ru' | 'en',
  byTurn: boolean,
): readonly ItemDocument[] {
  const entry = pf2eEffectLibrary.lookup(ref);
  if (!entry || (entry.category !== 'effect' && entry.category !== 'affliction')) return [];
  if (target.actor.items.some((it) => isMadeFrom(it, entry))) return [];
  const built = buildEffectItems({
    entry,
    ref,
    actor: target.actor,
    origin: source.actor,
    originTokenId: sourceToken.id,
    locale,
    choices: effect.choices,
    autoChoose: true,
    aura: {
      slug: effect.aura.slug,
      origin: source.key,
      removeOnExit: effect.removeOnExit,
      level: effect.aura.level,
      traits: effect.aura.traits,
      parentOptions: effect.parentOptions,
      otherTags: effect.otherTags,
      // An effect given by a turn that stays after leaving has to end by its own duration
      unlimited: !byTurn || effect.removeOnExit,
    },
  });
  return built.items ?? [];
}

/** References to compendium effects these auras use that are not loaded yet. */
export function missingAuraRefs(groups: readonly AuraActorGroup[]): string[] {
  const refs = new Set(groups.flatMap((g) => g.effects.flatMap((e) => e.refs)));
  return [...refs].filter((ref) => pf2eEffectLibrary.lookup(ref) === undefined);
}

export function evaluateAuraItems(input: AuraItemInput): AuraItemAction[] {
  const { groups, event, locale } = input;
  const byKey = new Map(groups.map((g) => [g.key, g]));
  const actions: AuraItemAction[] = [];

  /** Token of `source` whose aura covers a token of `target`. */
  const covering = (
    source: AuraActorGroup,
    target: AuraActorGroup,
    aura: Pf2eAuraDefinition,
    onlyTarget?: string,
  ): TokenDocument | null => {
    const inside = target.tokens.filter((t) => !onlyTarget || t.id === onlyTarget);
    return (
      source.tokens.find(
        (from) =>
          !from.hidden &&
          inside.some((to) => to.id === from.id || input.isInside(from.id, to.id, aura)),
      ) ?? null
    );
  };

  for (const target of groups) {
    // 1. Effects whose aura no longer reaches the actor
    const gone = target.actor.items.filter((item) => {
      const flag = auraFlagOf(item);
      if (item.type !== 'effect' && item.type !== 'affliction') return false;
      if (flag.removeOnExit !== true) return false;
      const source = byKey.get(str(flag.origin));
      return !source?.effects.some((effect) => {
        if (effect.aura.slug !== flag.slug || !auraAffects(effect, source, target)) return false;
        const entry = pf2eEffectLibrary.lookup(effect.uuid);
        // Not loaded yet: keep the effect until we know. A saving throw may give another effect.
        const matches = !entry || effect.save || isMadeFrom(item, entry);
        return matches && covering(source, target, effect.aura) !== null;
      });
    });
    let items: readonly ItemDocument[] = target.actor.items;
    for (const item of gone) {
      const rest = removeWithGrants(items, [item.id]);
      const kept = new Set(rest.map((it) => it.id));
      const removeItemIds = items.filter((it) => !kept.has(it.id)).map((it) => it.id);
      if (removeItemIds.length === 0) continue;
      items = rest;
      const flag = auraFlagOf(item);
      actions.push({
        kind: 'remove',
        sourceTokenId: byKey.get(str(flag.origin))?.tokens[0]?.id ?? '',
        targetTokenId: target.tokens[0]!.id,
        auraSlug: str(flag.slug),
        effectSlug: itemSlugOf(item),
        removeItemIds,
      });
    }

    // 2. Effects of the auras the actor stands in
    const turnToken =
      event && target.tokens.some((t) => t.id === event.tokenId) ? event.tokenId : undefined;
    for (const source of groups) {
      for (const effect of source.effects) {
        if (effect.save || !auraAffects(effect, source, target)) continue;
        const entered = effect.events.includes('enter');
        const byTurn = !entered && turnToken !== undefined && effect.events.includes(event!.type);
        if (!entered && !byTurn) continue;
        const from = covering(source, target, effect.aura, byTurn ? turnToken : undefined);
        if (!from || !passesPredicate(effect, source, target)) continue;
        const current: AuraActorGroup = {
          ...target,
          actor: { ...target.actor, items: [...items] },
        };
        const addItems = buildAuraItems(source, from, current, effect, effect.uuid, locale, byTurn);
        if (addItems.length === 0) continue;
        items = [...items, ...addItems];
        actions.push({
          kind: 'apply',
          sourceTokenId: from.id,
          targetTokenId: turnToken ?? target.tokens[0]!.id,
          auraSlug: effect.aura.slug,
          effectSlug: itemSlugOf(addItems[0]!),
          addItems,
        });
      }
    }
  }
  return actions;
}

/** Tested on the origin, with the target as `target:*` and the item of the aura as `parent:*`. */
function passesPredicate(
  effect: AuraItemEffect,
  source: AuraActorGroup,
  target: AuraActorGroup,
): boolean {
  if (effect.predicate.length === 0) return true;
  const options = new Set([
    ...((source.actor.system.derived as Partial<CharacterDerivedData> | undefined)?.rollOptions ??
      []),
    ...buildRollOptions({ self: source.actor, target: target.actor }),
    ...effect.parentOptions,
  ]);
  const signature = (option: string): boolean | null => {
    const match = /^(self|target):signature:(.+)$/.exec(option);
    if (!match) return null;
    return match[2] === (match[1] === 'self' ? source : target).actor.id;
  };
  return evaluatePredicate(foldPredicate(effect.predicate, signature) as RawPredicate, options);
}
