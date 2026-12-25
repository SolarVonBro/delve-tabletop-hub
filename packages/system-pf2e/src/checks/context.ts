import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CheckPrepareInput, CheckSide } from '@delve/sdk';
import { conditionsOf, feintEffectsAgainst } from '../actions/checkOutcome.js';
import { livePreparation, preparePf2eActor } from '../actors/index.js';
import { computeTokenDistanceFt } from '../combat/flankingAndCover.js';
import { isFlankingAttack, tokenToGeometry } from '../combat/tokenGeometry.js';
import { normalizeConditionSlug } from '../conditions/index.js';
import { slugifyPf2e } from '../constants/index.js';
import { buildEffectItems, parseCompendiumRef, pf2eEffectLibrary } from '../effects/index.js';
import type { EphemeralEffectEntry, RuleElementSynthetics } from '../rules/elements/index.js';
import { buildRollOptions, evaluatePredicate, itemTags } from '../rules/modifiers/index.js';

/**
 * Both creatures of a check, each prepared again with what it is up against, as
 * `getContextualClone` of `foundryvtt/pf2e` does (`actor/roll-context/base.ts`): "+1 against undead"
 * or "-2 to AC against flanking attacks" counts only while such a roll is made.
 */

export interface CheckContext {
  readonly self: ActorDocument;
  readonly opposer: ActorDocument | null;
  /** Options about the other creature and the distance to it, for the predicates of the roll. */
  readonly options: readonly string[];
  readonly distance: number | null;
  readonly flanking: boolean;
}

export interface ContextRequest {
  /** The roller attacks (`origin`) or defends itself (`target`). */
  readonly role: 'origin' | 'target';
  readonly domains: readonly string[];
  readonly options: readonly string[];
  readonly itemOptions: readonly string[];
  readonly traits: readonly string[];
  /** Traits of a melee attack; `null` for any other roll. */
  readonly melee: readonly string[] | null;
}

type Derived = { readonly synthetics?: RuleElementSynthetics; readonly rollOptions?: readonly string[] };

export const derivedOf = (actor: ActorDocument | null): Derived =>
  (actor?.system.derived ?? {}) as Derived;

const optionsOf = (actor: ActorDocument): readonly string[] =>
  derivedOf(actor).rollOptions ?? [...buildRollOptions({ self: actor })];

/** `self:*` options of a creature as the other one sees them (`getSelfRollOptions`). */
const seenAs = (actor: ActorDocument, prefix: 'origin' | 'target'): string[] =>
  optionsOf(actor)
    .filter((option) => option.startsWith('self:'))
    .map((option) => prefix + option.slice('self'.length));

interface Additions {
  readonly conditions: Record<string, true>;
  readonly items: ItemDocument[];
}

function contextualClone(
  side: CheckSide,
  options: readonly string[],
  extra: Additions,
  targetTokenId?: string,
): ActorDocument | null {
  const source = side.source ?? side.actor;
  if (!source) return null;
  const { derived: _derived, ...system } = source.system;
  return preparePf2eActor(
    {
      ...source,
      system: { ...system, conditions: { ...conditionsOf(side.token, source), ...extra.conditions } },
      items: [...source.items, ...extra.items],
    },
    { ...livePreparation(), extraRollOptions: options, targetTokenId, tokenId: side.token?.id },
  );
}

/** Conditions and effects a creature has only while this roll is made (`EphemeralEffect` rules). */
function ephemeralEffects(
  from: ActorDocument,
  to: ActorDocument,
  affects: EphemeralEffectEntry['affects'],
  request: ContextRequest,
  options: readonly string[],
  locale: 'ru' | 'en',
  missing: Set<string>,
): Additions {
  const out: Additions = { conditions: {}, items: [] };
  const domains = new Set(request.domains);
  const test = new Set([...options, ...optionsOf(from), ...seenAs(to, affects)]);
  for (const rule of derivedOf(from).synthetics?.ephemeralEffects ?? []) {
    if (rule.affects !== affects || !rule.selectors.some((s) => domains.has(s))) continue;
    if (rule.predicate.length > 0 && !evaluatePredicate(rule.predicate, test)) continue;
    const named = normalizeConditionSlug(slugifyPf2e(parseCompendiumRef(rule.uuid)?.key ?? ''));
    const entry = named ? null : pf2eEffectLibrary.lookup(rule.uuid);
    if (entry === undefined) missing.add(rule.uuid);
    const condition = named ?? (entry?.category === 'condition' ? normalizeConditionSlug(entry.slug) : null);
    if (condition) out.conditions[condition] = true;
    else if (entry) {
      const built = buildEffectItems({ entry, ref: rule.uuid, actor: to, origin: from, locale, autoChoose: true });
      out.items.push(...(built.items ?? []).map((item) => altered(item, rule)));
    }
  }
  return out;
}

/** The only alteration such rules make are tags that their own notes look for. */
function altered(item: ItemDocument, rule: EphemeralEffectEntry): ItemDocument {
  const tags = rule.alterations.flatMap((a) =>
    a.property === 'other-tags' && a.mode === 'add' && typeof a.value === 'string' ? [a.value] : [],
  );
  return tags.length === 0
    ? item
    : { ...item, system: { ...item.system, otherTags: [...itemTags(item), ...tags] } };
}

export function buildContext(
  input: Pick<CheckPrepareInput, 'self' | 'target' | 'scene' | 'getSetting' | 'locale'>,
  self: ActorDocument,
  opposer: ActorDocument | null,
  request: ContextRequest,
): CheckContext | { readonly missing: readonly string[] } {
  const { role, traits, itemOptions } = request;
  const other = role === 'origin' ? 'target' : 'origin';
  const tokens = [input.self.token, input.target.token] as const;
  const { scene } = input;
  const base = [...request.options, ...traits.map((trait) => `self:action:trait:${trait}`)];
  if (!opposer) {
    const clone = contextualClone(input.self, base, { conditions: {}, items: [] });
    return { self: clone ?? self, opposer: null, options: base, distance: null, flanking: false };
  }

  const placed = tokens[0] && tokens[1] && scene ? { own: tokens[0], theirs: tokens[1], scene } : null;
  const distance = placed
    ? computeTokenDistanceFt(
        tokenToGeometry(placed.own, self),
        tokenToGeometry(placed.theirs, opposer),
        placed.scene.gridSize,
        placed.scene.gridDistance,
      )
    : null;
  const flanking =
    placed !== null &&
    request.melee !== null &&
    isFlankingAttack({
      attacker: { token: placed.own, actor: self },
      target: { token: placed.theirs, actor: opposer },
      tokens: placed.scene.tokens,
      actorOf: placed.scene.actorOf,
      traits: request.melee,
      gridSize: placed.scene.gridSize,
      gridDistance: placed.scene.gridDistance,
      getSetting: input.getSetting,
    });
  const sides = tokens.map((token) => token?.disposition);
  const known = sides.every((side) => side === 'friendly' || side === 'hostile');
  const alliance = known ? (sides[0] === sides[1] ? 'ally' : 'enemy') : null;
  const about = (prefix: 'origin' | 'target'): string[] => [
    prefix,
    ...(alliance ? [`${prefix}:${alliance}`] : []),
    ...(distance === null ? [] : [`${prefix}:distance:${distance}`]),
  ];

  const missing = new Set<string>();
  const forSelf = ephemeralEffects(opposer, self, role, request, [...base, ...itemOptions], input.locale, missing);
  const forOther = ephemeralEffects(self, opposer, other, request, [...base, ...itemOptions], input.locale, missing);
  if (missing.size > 0) return { missing: [...missing] };

  const seen = [...base, ...about(other), ...(flanking ? ['self:flanking'] : [])];
  const clone =
    contextualClone(
      input.self,
      [...seen, ...seenAs(opposer, other)],
      forSelf,
      input.target.token?.id,
    ) ?? self;

  const deceived =
    request.melee !== null && feintEffectsAgainst(opposer, { token: tokens[0], actor: self }).length > 0;
  if (flanking || deceived) forOther.conditions['off-guard'] = true;
  const marks = optionsOf(clone)
    .filter((option) => option.startsWith(`${other}:mark:`))
    .map((option) => `self${option.slice(other.length)}`);
  const against =
    contextualClone(
      input.target,
      [
        ...request.options,
        ...about(role),
        ...marks,
        ...(flanking ? [`${role}:flanking`] : []),
        ...traits.map((trait) => `${role}:action:trait:${trait}`),
        ...itemOptions,
        ...seenAs(clone, role),
      ],
      forOther,
    ) ?? opposer;
  return {
    self: clone,
    opposer: against,
    options: [...seen, ...seenAs(against, other)],
    distance,
    flanking,
  };
}

/**
 * A creature as it takes this very damage: with the effects the damage gives it, and with the options that
 * its weaknesses are tested with (`applyDamageFromMessage`).
 */
export function contextOfDamage(input: {
  readonly target: CheckSide;
  readonly origin: CheckSide | null;
  /** Options the roll was made with: about its item and action. */
  readonly options: readonly string[];
  readonly healing: boolean;
  readonly locale: 'ru' | 'en';
}):
  | { readonly actor: ActorDocument | null; readonly options: Set<string> }
  | { readonly missing: readonly string[] } {
  const { target, healing, locale } = input;
  const origin = input.origin?.actor ?? null;
  const sides = [input.origin?.token?.disposition, target.token?.disposition];
  const known = sides.every((side) => side === 'friendly' || side === 'hostile');
  const about = [
    ...input.options.filter((option) => !/^(?:self|target)(?::|$)/.test(option)),
    ...input.options
      .filter((option) => option.startsWith('self:'))
      .map((option) => `origin${option.slice('self'.length)}`),
    ...(known ? [`origin:${sides[0] === sides[1] ? 'ally' : 'enemy'}`] : []),
    ...(origin ? seenAs(origin, 'origin') : []),
  ];

  const missing = new Set<string>();
  const extra: Additions =
    origin && target.actor && !healing
      ? ephemeralEffects(
          origin,
          target.actor,
          'target',
          {
            role: 'origin',
            domains: ['damage-received'],
            options: input.options,
            itemOptions: [],
            traits: [],
            melee: null,
          },
          input.options,
          locale,
          missing,
        )
      : { conditions: {}, items: [] };
  if (missing.size > 0) return { missing: [...missing] };
  const actor = contextualClone(target, about, extra) ?? target.actor;
  return { actor, options: new Set([...about, ...(actor ? optionsOf(actor) : [])]) };
}

/** Level of a prepared creature. */
export const levelOf = (actor: ActorDocument | null): number => {
  const derived = (actor?.system.derived ?? {}) as { level?: number; effectiveLevel?: number };
  const own = (actor?.system.details as { level?: unknown } | undefined)?.level;
  return derived.level ?? derived.effectiveLevel ?? (typeof own === 'number' ? own : 0);
};
