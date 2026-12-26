import type { ActorDocument, TokenDocument } from '@delve/shared';
import { conditionsOf } from '../actions/checkOutcome.js';
import {
  livePreparation,
  preparePf2eActor,
  type CharacterDerivedData,
  type NpcDerivedData,
} from '../actors/index.js';
import type { RuleElementSynthetics } from '../rules/elements/index.js';
import { dyingLimitsOf, type VitalsState } from './dying.js';
import { evaluateFlanking, type MapTokenGeometry } from './flankingAndCover.js';

/** What a token on the scene can do in melee: its size, reach and the rules about flanking. */

export function readActorVitals(
  token: TokenDocument | null,
  actor: ActorDocument | null,
): VitalsState {
  const prepared = actor
    ? actor.system.derived !== undefined
      ? actor
      : preparePf2eActor(actor, livePreparation())
    : null;
  const sys = (prepared?.system as Record<string, unknown> | undefined) ?? {};
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const attrHp = (attrs.hp as Record<string, unknown> | undefined) ?? {};
  const topHp = (sys.hp as Record<string, unknown> | undefined) ?? {};
  const derived = (sys.derived as Record<string, unknown> | undefined) ?? {};
  const deltaSys = (token?.delta?.system as Record<string, unknown> | undefined) ?? {};
  const deltaAttrs = (deltaSys.attributes as Record<string, unknown> | undefined) ?? {};
  const deltaHp =
    (deltaAttrs.hp as Record<string, unknown> | undefined) ??
    (deltaSys.hp as Record<string, unknown> | undefined) ??
    {};

  const actorMax =
    typeof derived.maxHp === 'number'
      ? derived.maxHp
      : typeof attrHp.max === 'number'
        ? attrHp.max
        : typeof topHp.max === 'number'
          ? topHp.max
          : 20;

  const isLinked = Boolean(token?.actorLink && actor);
  const maxHp = Math.max(
    1,
    isLinked ? actorMax : typeof deltaHp.max === 'number' ? deltaHp.max : actorMax,
  );
  const hp = Math.max(
    0,
    Math.min(
      maxHp,
      isLinked
        ? typeof attrHp.value === 'number'
          ? attrHp.value
          : typeof topHp.value === 'number'
            ? topHp.value
            : maxHp
        : typeof deltaHp.value === 'number'
          ? deltaHp.value
          : typeof attrHp.value === 'number'
            ? attrHp.value
            : maxHp,
    ),
  );
  const tempHp = Math.max(
    0,
    isLinked
      ? typeof attrHp.temp === 'number'
        ? attrHp.temp
        : 0
      : typeof deltaHp.temp === 'number'
        ? deltaHp.temp
        : 0,
  );
  const conds = conditionsOf(token, actor);
  const dying = typeof conds.dying === 'number' ? conds.dying : 0;
  const wounded = typeof conds.wounded === 'number' ? conds.wounded : 0;
  const doomed = typeof conds.doomed === 'number' ? conds.doomed : 0;
  const heroObj = attrs.heroPoints as { value?: number } | undefined;
  const heroPoints = typeof heroObj?.value === 'number' ? heroObj.value : 0;
  const unconscious = Boolean(conds.unconscious) || dying > 0 || hp === 0;

  const dyingMax = dyingLimitsOf(prepared).max;
  return { hp, maxHp, tempHp, dying, wounded, doomed, heroPoints, unconscious, dyingMax };
}

/** Conditions that do not let a creature flank: it cannot act, or its rules say so. */
const CANNOT_FLANK = new Set([
  'confused',
  'dead',
  'dying',
  'paralyzed',
  'petrified',
  'restrained',
  'stunned',
  'unconscious',
]);

const synthetics = (actor: ActorDocument | null | undefined): RuleElementSynthetics | undefined =>
  (actor?.system.derived as { synthetics?: RuleElementSynthetics } | undefined)?.synthetics;

/** Values the rules of the items give to a field of `system.attributes`. */
const ruleChanges = (actor: ActorDocument | null | undefined, path: string) =>
  (synthetics(actor)?.activeEffectLikes ?? []).filter(
    (change) => change.path === `system.attributes.${path}`,
  );

/** The last value a rule has set. */
const ruleValue = (actor: ActorDocument | null | undefined, path: string): unknown =>
  ruleChanges(actor, path).at(-1)?.value;

export function reachOf(base: number, traits: readonly string[]): number {
  const slugs = traits.map((trait) => trait.toLowerCase());
  if (slugs.includes('reach')) return base + 5;
  const fixed = slugs.map((slug) => /^reach-(\d{1,3})$/.exec(slug)?.[1]).find(Boolean);
  return Number(fixed) || base;
}

/** Reach without a weapon, or for handing things over: by size, and what the rules add to it. */
export function baseReachFt(
  t: TokenDocument,
  actor: ActorDocument | null | undefined,
  purpose: 'base' | 'manipulate' = 'base',
): number {
  const size = t.width >= 4 ? 20 : t.width >= 3 ? 15 : t.width >= 2 ? 10 : t.width < 1 ? 0 : 5;
  return ruleChanges(actor, `reach.${purpose}`).reduce((reach, { mode, value }) => {
    const amount = Number(value) || 0;
    if (mode === 'add') return reach + amount;
    if (mode === 'subtract') return reach - amount;
    if (mode === 'upgrade') return Math.max(reach, amount);
    if (mode === 'downgrade') return Math.min(reach, amount);
    return mode === 'override' ? amount : reach;
  }, size);
}

/** Longest melee reach (`CreaturePF2e#getReach`): `reach` adds 5 feet to the base once, `reach-N` sets N. */
export function deriveActorReachFt(t: TokenDocument, actor?: ActorDocument | null): number {
  const prepared =
    !actor || actor.system.derived !== undefined
      ? actor
      : preparePf2eActor(actor, livePreparation());
  const base = baseReachFt(t, prepared);
  const melee: Array<readonly string[]> = [];
  if (prepared?.type === 'character') {
    for (const st of (prepared.system.derived as CharacterDerivedData).strikes ?? []) {
      if (!st.isRanged) melee.push(st.traits);
    }
  } else if (prepared?.type === 'npc') {
    for (const st of (prepared.system.derived as NpcDerivedData).strikes ?? []) {
      if (st.weaponType !== 'ranged') melee.push(st.traits);
    }
  }
  return melee.length > 0 ? Math.max(...melee.map((traits) => reachOf(base, traits))) : base;
}

const detectsFlanking = (getSetting?: (key: string) => unknown): boolean =>
  getSetting?.('flankingDetection') !== false;

/** Reach a token flanks with on the canvas (`TokenPF2e#canFlank`); `null` when it cannot flank at all. */
export function resolveTokenFlankingReach(
  token: TokenDocument,
  actor: ActorDocument | null,
  getSetting?: (key: string) => unknown,
): number | null {
  if (!detectsFlanking(getSetting)) return null;
  const geometry = tokenToGeometry(token, actor);
  return geometry.canThreaten === false ? null : (geometry.reachFt ?? 5);
}

export function tokenToGeometry(t: TokenDocument, actor?: ActorDocument | null): MapTokenGeometry {
  const conds = conditionsOf(t, actor ?? null);
  const canAct = !Object.entries(conds).some(
    ([slug, val]) => Boolean(val) && CANNOT_FLANK.has(slug.toLowerCase()),
  );
  const isAlive = actor ? readActorVitals(t, actor).hp > 0 : true;
  const isCreature = !actor || actor.type === 'character' || actor.type === 'npc';
  // Neutral creatures belong to no alliance, and flanking takes allies
  const hasSide = t.disposition === 'friendly' || t.disposition === 'hostile';
  const derived = actor?.system.derived as
    { level?: number; iwr?: { immunities?: Array<{ type: string }> } } | undefined;
  const traits = ((actor?.system.traits as { value?: string[] } | undefined)?.value ?? []).map(
    (v) => v.toLowerCase(),
  );
  const immune = (derived?.iwr?.immunities ?? []).some((im) => im.type === 'off-guard');
  const offGuardable = ruleValue(actor, 'flanking.offGuardable');
  return {
    id: t.id,
    x: t.x,
    y: t.y,
    widthSquares: t.width,
    heightSquares: t.height,
    elevation: t.elevation,
    depthSquares: t.depth,
    disposition: hasSide ? t.disposition : 'neutral',
    reachFt: deriveActorReachFt(t, actor),
    canThreaten:
      !t.hidden &&
      isCreature &&
      isAlive &&
      canAct &&
      hasSide &&
      ruleValue(actor, 'flanking.canFlank') !== false,
    flankable:
      !t.hidden &&
      !(actor?.type === 'npc' && traits.includes('troop')) &&
      ruleValue(actor, 'flanking.flankable') !== false,
    offGuardable: immune
      ? false
      : typeof offGuardable === 'number' || typeof offGuardable === 'boolean'
        ? offGuardable
        : true,
    level: derived?.level ?? 0,
    gangUp: ruleChanges(actor, 'flanking.canGangUp').map(
      (c) => c.value as boolean | number | string,
    ),
    companion: traits.includes('eidolon')
      ? 'eidolon'
      : traits.includes('minion') && !traits.includes('construct')
        ? 'animal-companion'
        : null,
  };
}

export interface FlankingAttack {
  readonly attacker: { readonly token: TokenDocument; readonly actor: ActorDocument | null };
  readonly target: { readonly token: TokenDocument; readonly actor: ActorDocument | null };
  readonly tokens: readonly TokenDocument[];
  readonly actorOf: (token: TokenDocument) => ActorDocument | null;
  /** Traits of the attack: its own reach counts, not the longest one. */
  readonly traits?: readonly string[];
  readonly gridSize?: number;
  readonly gridDistance?: number;
  readonly getSetting?: (key: string) => unknown;
}

/** Whether a melee attack finds its target off-guard because of flanking. */
export function isFlankingAttack(input: FlankingAttack): boolean {
  if (!detectsFlanking(input.getSetting)) return false;
  const { attacker, target, traits } = input;
  const actorOf = (tok: TokenDocument): ActorDocument | null =>
    tok.id === attacker.token.id
      ? attacker.actor
      : tok.id === target.token.id
        ? target.actor
        : input.actorOf(tok);
  const geometry = tokenToGeometry(attacker.token, attacker.actor);
  return evaluateFlanking(
    traits
      ? { ...geometry, reachFt: reachOf(baseReachFt(attacker.token, attacker.actor), traits) }
      : geometry,
    tokenToGeometry(target.token, target.actor),
    input.tokens.map((tok) => tokenToGeometry(tok, actorOf(tok))),
    { gridSize: input.gridSize, gridDistance: input.gridDistance },
  ).offGuard;
}
