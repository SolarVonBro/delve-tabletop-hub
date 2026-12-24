import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  CombatAttackContextInput,
  CombatAttackContextResult,
  AuraAutomationAction,
  AuraAutomationInput,
  CombatAutomationProvider,
  CombatDamageApplyInput,
  CombatDamageApplyResult,
  CombatTurnTickInput,
  CombatTurnTickMessage,
  CombatTurnTickResult,
  SheetModifierEntry,
} from '@delve/sdk';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  type NpcDerivedData,
  bestTempHp,
  tempHpMessage,
} from '../actors/index.js';
import { slugifyPf2e, type DamageType } from '../constants/index.js';
import { normalizeConditionSlug, type ConditionMap } from '../conditions/index.js';
import { collectRequiredFlatChecks, rollRequiredFlatChecks } from './attacksAndDamage.js';
import {
  applyDamageToVitals,
  applyHealingToVitals,
  runCombatTurnEnd,
  runCombatTurnStart,
  type VitalsState,
} from './dyingAndAfflictions.js';
import {
  auraGroupKey,
  buildAuraItems,
  evaluateAuraItems,
  groupAuraTokens,
  isItemEffectRef,
  missingAuraRefs,
  parseCompendiumRef,
  pf2eEffectLibrary,
  type AuraActorGroup,
} from '../effects/index.js';
import type { Pf2eAuraDefinition, RuleElementSynthetics } from '../rules/elements/index.js';
import { Pf2eAuraAutomationEngine, type AuraEffectAction } from './auras.js';
import { evaluateFlanking, type MapTokenGeometry } from './flankingAndCover.js';
import { ROUND_SECONDS, trackEffects } from '../effects/effectClock.js';
import { evaluateIwrDamage, type IwrProfile } from './iwr.js';
import type { PersistentDamageEntry } from './persistentDamage.js';
import { resolveShieldBlock } from './shieldBlock.js';
import {
  concernsTarget,
  conditionsOf as statusEffectsToConditionMap,
  feintEffectsAgainst,
  resolveCheck,
  resolveCheckOutcome,
} from '../actions/checkOutcome.js';

function conditionMapToStatusEffects(map: Readonly<ConditionMap>): string[] {
  const out: string[] = [];
  for (const [slug, val] of Object.entries(map)) {
    if (typeof val === 'number' && val > 0) out.push(`${slug}:${val}`);
    else if (val === true) out.push(slug);
  }
  return out;
}

function readIwrProfile(actor: ActorDocument | null): IwrProfile {
  if (!actor) return { immunities: [], weaknesses: [], resistances: [] };
  const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
  const derived = prepared.system.derived as Record<string, unknown> | undefined;
  const sys = prepared.system as Record<string, unknown>;
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const attrIwr = (attrs.iwr as Partial<IwrProfile> | undefined) ?? {};
  const derivedIwr = derived?.iwr as Partial<IwrProfile> | undefined;
  return {
    immunities:
      derivedIwr?.immunities ??
      attrIwr.immunities ??
      (Array.isArray(attrs.immunities) ? (attrs.immunities as IwrProfile['immunities']) : []),
    weaknesses:
      derivedIwr?.weaknesses ??
      attrIwr.weaknesses ??
      (Array.isArray(attrs.weaknesses) ? (attrs.weaknesses as IwrProfile['weaknesses']) : []),
    resistances:
      derivedIwr?.resistances ??
      attrIwr.resistances ??
      (Array.isArray(attrs.resistances) ? (attrs.resistances as IwrProfile['resistances']) : []),
  };
}

function readActorVitals(token: TokenDocument | null, actor: ActorDocument | null): VitalsState {
  const prepared = actor
    ? actor.system.derived !== undefined
      ? actor
      : preparePf2eActor(actor)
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
  const conds = statusEffectsToConditionMap(token, actor);
  const dying = typeof conds.dying === 'number' ? conds.dying : 0;
  const wounded = typeof conds.wounded === 'number' ? conds.wounded : 0;
  const doomed = typeof conds.doomed === 'number' ? conds.doomed : 0;
  const heroObj = attrs.heroPoints as { value?: number } | undefined;
  const heroPoints = typeof heroObj?.value === 'number' ? heroObj.value : 0;
  const unconscious = Boolean(conds.unconscious) || dying > 0 || hp === 0;

  return { hp, maxHp, tempHp, dying, wounded, doomed, heroPoints, unconscious };
}

function readTargetAc(targetActor: ActorDocument | null): number | null {
  if (!targetActor) return null;
  const prepared =
    targetActor.system.derived !== undefined ? targetActor : preparePf2eActor(targetActor);
  if (prepared.type === 'character') {
    const d = prepared.system.derived as CharacterDerivedData;
    return d.ac.totalModifier;
  }
  if (prepared.type === 'npc') {
    const d = prepared.system.derived as NpcDerivedData;
    return d.ac.totalModifier;
  }
  const attrs = prepared.system.attributes as Record<string, unknown> | undefined;
  return typeof attrs?.ac === 'number' ? attrs.ac : null;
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

function reachOf(base: number, traits: readonly string[]): number {
  const slugs = traits.map((trait) => trait.toLowerCase());
  if (slugs.includes('reach')) return base + 5;
  const fixed = slugs.map((slug) => /^reach-(\d{1,3})$/.exec(slug)?.[1]).find(Boolean);
  return Number(fixed) || base;
}

/** Reach without a weapon: by size, and what the rules add to it. */
function baseReachFt(t: TokenDocument, actor: ActorDocument | null | undefined): number {
  const size = t.width >= 4 ? 20 : t.width >= 3 ? 15 : t.width >= 2 ? 10 : t.width < 1 ? 0 : 5;
  return ruleChanges(actor, 'reach.base').reduce((reach, { mode, value }) => {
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
    !actor || actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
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

function tokenToGeometry(t: TokenDocument, actor?: ActorDocument | null): MapTokenGeometry {
  const conds = statusEffectsToConditionMap(t, actor ?? null);
  const canAct = !Object.entries(conds).some(
    ([slug, val]) => Boolean(val) && CANNOT_FLANK.has(slug.toLowerCase()),
  );
  const isAlive = actor ? readActorVitals(t, actor).hp > 0 : true;
  const isCreature = !actor || actor.type === 'character' || actor.type === 'npc';
  // Neutral creatures belong to no alliance, and flanking takes allies
  const hasSide = t.disposition === 'friendly' || t.disposition === 'hostile';
  const derived = actor?.system.derived as
    { level?: number; iwr?: { immunities?: Array<{ type: string }> } } | undefined;
  const traits = ((actor?.system.traits as { value?: string[] } | undefined)?.value ?? []).map((v) =>
    v.toLowerCase(),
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
    gangUp: ruleChanges(actor, 'flanking.canGangUp').map((c) => c.value as boolean | number | string),
    companion: traits.includes('eidolon')
      ? 'eidolon'
      : traits.includes('minion') && !traits.includes('construct')
        ? 'animal-companion'
        : null,
  };
}

function readPersistentDamage(actor: ActorDocument | null): PersistentDamageEntry[] {
  if (!actor) return [];
  const raw = actor.system['persistentDamage'];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
    .map((e, i) => ({
      id: String(e['id'] ?? `pd-${i}`),
      formula: String(e['formula'] ?? '1d6'),
      damageType: String(e['damageType'] ?? 'bleed') as DamageType,
      dc: typeof e['dc'] === 'number' ? e['dc'] : 15,
    }));
}

const auraEngine = new Pf2eAuraAutomationEngine();
let auraSceneId: string | null = null;

function readSaves(actor: ActorDocument | null): Record<'fortitude' | 'reflex' | 'will', number> {
  const saves = (actor?.system.derived as Partial<CharacterDerivedData> | undefined)?.saves;
  return {
    fortitude: saves?.fortitude?.totalModifier ?? 0,
    reflex: saves?.reflex?.totalModifier ?? 0,
    will: saves?.will?.totalModifier ?? 0,
  };
}

/**
 * What the engine handles itself: conditions, and compendium effects that depend on a saving throw.
 * Other compendium effects follow from the position of the tokens (`evaluateAuraItems`).
 */
function engineAuras(auras: readonly Pf2eAuraDefinition[]): Pf2eAuraDefinition[] {
  return auras.map((aura) => ({
    ...aura,
    effects: aura.effects
      .filter((effect) => effect.save || !isItemEffectRef(effect.slug))
      .map((effect) => {
        const ref = isItemEffectRef(effect.slug) ? null : parseCompendiumRef(effect.slug);
        const slug = ref ? (normalizeConditionSlug(slugifyPf2e(ref.key)) ?? effect.slug) : effect.slug;
        return { ...effect, slug };
      }),
  }));
}

/** A failed save against a compendium effect gives the item; leaving is handled by position. */
function saveActionToItems(
  action: AuraEffectAction,
  groups: readonly AuraActorGroup[],
  tokens: readonly TokenDocument[],
  locale: 'ru' | 'en',
): AuraAutomationAction[] {
  if (!isItemEffectRef(action.effectSlug)) return [action];
  if (action.kind === 'remove') return [];
  if (action.kind !== 'apply') return [action];
  const groupOf = (tokenId: string): AuraActorGroup | undefined => {
    const token = tokens.find((t) => t.id === tokenId);
    return token && groups.find((g) => g.key === auraGroupKey(token));
  };
  const source = groupOf(action.sourceTokenId);
  const target = groupOf(action.targetTokenId);
  const from = tokens.find((t) => t.id === action.sourceTokenId);
  const effect = source?.effects.find((e) => e.save && e.aura.slug === action.auraSlug);
  if (!source || !target || !from || !effect) return [];
  const addItems = buildAuraItems(
    source,
    from,
    target,
    effect,
    action.effectSlug,
    locale,
    !effect.events.includes('enter'),
  );
  return addItems.length > 0 ? [{ ...action, addItems }] : [];
}

function evaluateAuras(input: AuraAutomationInput): readonly AuraAutomationAction[] {
  const actors = new Map<string, ActorDocument | null>();
  const actorOf = (token: TokenDocument): ActorDocument | null => {
    const known = actors.get(token.id);
    if (known !== undefined) return known;
    const raw = input.getActor(token);
    const actor = raw && raw.system.derived === undefined ? preparePf2eActor(raw) : raw;
    actors.set(token.id, actor);
    return actor;
  };
  const locale = input.locale ?? 'ru';
  const groups = groupAuraTokens(input.tokens, actorOf);
  const missing = missingAuraRefs(groups);
  if (missing.length > 0) {
    const loaded = pf2eEffectLibrary.load(missing);
    if (input.onReady) {
      // The whole check waits: nothing may be recorded or rolled twice
      void loaded.then(input.onReady);
      return [];
    }
  }

  const primeOnly = auraSceneId !== input.sceneId;
  if (primeOnly) {
    auraEngine.resetMembership();
    auraSceneId = input.sceneId;
  }
  const participants = input.tokens.map((token) => {
    const actor = actorOf(token);
    return {
      ...tokenToGeometry(token, actor),
      name: token.name,
      hidden: token.hidden,
      saves: readSaves(actor),
      auras: engineAuras(
        (actor?.system.derived as Partial<CharacterDerivedData> | undefined)?.auras ?? [],
      ),
    };
  });

  const itemActions = evaluateAuraItems({
    groups,
    isInside: input.isInside,
    event: input.event,
    locale,
  });
  const engineActions = auraEngine.evaluate(participants, {
    gridSize: input.gridSize,
    gridDistance: input.gridDistance,
    worldTimeSeconds: input.worldTimeSeconds,
    isInside: input.isInside,
    primeOnly,
    turnEvent: input.event,
  }).actions;
  return [
    ...engineActions.flatMap((a) => saveActionToItems(a, groups, input.tokens, locale)),
    ...itemActions,
  ];
}

/**
 * Live PF2e Remaster Combat Automation Provider registered strictly via `@delve/sdk`:
 * - Map Flanking & Cover + Stealth/Concealed/Hidden/Dazzled/Stupefied Flat Checks
 * - Full IWR (`Immunities -> Weaknesses -> Resistances`) + Shield Block + Dying/Wounded vitals
 * - Turn-Start (Dying Recovery Check, Slowed/Stunned/Quickened budget, Fast Healing) &
 *   Turn-End (Persistent Damage + DC 15 flat checks, Frightened -1 decay)
 * - Hero Point reroll deduction
 */
export const PF2E_COMBAT_AUTOMATION: CombatAutomationProvider = {
  evaluateAuras,
  getFlankingReach: resolveTokenFlankingReach,
  roundSeconds: ROUND_SECONDS,
  trackEffects,

  concernsTarget,
  resolveCheck,
  resolveCheckOutcome,

  evaluateAttackContext(input: CombatAttackContextInput): CombatAttackContextResult {
    const notes: string[] = [];
    const extraModifiers: SheetModifierEntry[] = [];
    let targetAc = readTargetAc(input.targetActor);
    let flanking = false;
    let coverBonus = 0;

    // Check whether target's prepared AC already includes an off-guard circumstance penalty
    const preparedTarget = input.targetActor
      ? input.targetActor.system.derived !== undefined
        ? input.targetActor
        : preparePf2eActor(input.targetActor)
      : null;
    const acReport = (
      preparedTarget?.system.derived as
        | { ac?: { appliedModifiers?: Array<{ slug?: string; enabled?: boolean; type?: string; modifier?: number }> } }
        | undefined
    )?.ac;
    const acAlreadyOffGuard = Boolean(
      acReport?.appliedModifiers?.some(
        (m) =>
          m.enabled !== false &&
          (m.slug === 'condition-off-guard' ||
            m.slug === 'off-guard' ||
            (m.type === 'circumstance' && (m.modifier ?? 0) <= -2)),
      ),
    );

    // 1. Map Flanking (auto-detects allied flanking tokens around target for melee attacks)
    const traits = (input.attackTraits ?? []).map((t) => t.toLowerCase());
    const isMelee =
      input.isMelee ??
      (!input.isSpell && !traits.includes('ranged') && !traits.some((t) => t.startsWith('range')));

    if (isMelee && input.attackerToken && input.targetToken && detectsFlanking(input.getSetting)) {
      const resolvedActors = input.actorsById;
      const getActorForTok = (tok: TokenDocument): ActorDocument | null => {
        if (tok.id === input.attackerToken?.id) return input.attackerActor;
        if (tok.id === input.targetToken?.id) return input.targetActor;
        if (!resolvedActors) return null;
        return (
          resolvedActors.get(tok.id) ??
          (tok.actorId ? (resolvedActors.get(tok.actorId) ?? null) : null)
        );
      };
      const others = input.allTokens.map((tok) => tokenToGeometry(tok, getActorForTok(tok)));
      const attacker = tokenToGeometry(input.attackerToken, input.attackerActor);
      const flank = evaluateFlanking(
        // The reach of the attack itself, not the longest one
        input.attackTraits
          ? { ...attacker, reachFt: reachOf(baseReachFt(input.attackerToken, input.attackerActor), traits) }
          : attacker,
        tokenToGeometry(input.targetToken, input.targetActor),
        others,
        { gridSize: input.gridSize, gridDistance: input.gridDistance },
      );
      if (flank.offGuard) {
        flanking = true;
        if (targetAc !== null && !acAlreadyOffGuard) targetAc -= 2;
        notes.push('Фланкирование: цель застанута врасплох (−2 к КБ)');
      }
    }

    // Check if target already has off-guard/prone/blinded/paralyzed on token statusEffects
    const targetConds = statusEffectsToConditionMap(input.targetToken, input.targetActor);
    if (
      !flanking &&
      (targetConds['off-guard'] ||
        targetConds['prone'] ||
        targetConds['grabbed'] ||
        targetConds['restrained'] ||
        targetConds['blinded'] ||
        targetConds['paralyzed'] ||
        targetConds['unconscious'])
    ) {
      if (targetAc !== null && !acAlreadyOffGuard) targetAc -= 2;
      notes.push('Цель застанута врасплох (−2 к КБ)');
    } else if (
      !flanking &&
      isMelee &&
      feintEffectsAgainst(input.targetActor, {
        token: input.attackerToken,
        actor: input.attackerActor,
      }).length > 0
    ) {
      if (targetAc !== null && !acAlreadyOffGuard) targetAc -= 2;
      notes.push('Цель обманута Финтом (−2 к КБ)');
    }

    // 2. Cover bonus to target AC
    if (input.coverLevel && input.coverLevel !== 'none') {
      coverBonus = input.coverLevel === 'greater' ? 4 : input.coverLevel === 'standard' ? 2 : 1;
      if (targetAc !== null) targetAc += coverBonus;
      notes.push(`Укрытие цели (+${coverBonus} к КБ)`);
    }

    // 3. Automatic flat checks (Concealed DC 5, Hidden/Undetected/Blinded DC 11, Dazzled DC 5, Stupefied DC 5+N, Deafened DC 5 auditory)
    const attackerConds = statusEffectsToConditionMap(input.attackerToken, input.attackerActor);
    const reqChecks = collectRequiredFlatChecks({
      attackerConditions: attackerConds,
      targetConditions: targetConds,
      isSpell: input.isSpell,
      isManipulate: traits.includes('manipulate'),
      isAuditory: input.isAuditory ?? traits.includes('auditory'),
    });
    const outcomes = rollRequiredFlatChecks(reqChecks);
    const flatChecks = outcomes.results.map((o) => ({
      reasonRu: o.reasonRu,
      reasonEn: o.reason,
      dc: o.dc,
      rolled: o.rolled,
      passed: o.passed,
    }));

    return {
      targetAc,
      flanking,
      coverBonus,
      flatChecks,
      allFlatChecksPassed: outcomes.allPassed,
      extraModifiers,
      notes,
    };
  },

  applyDamage(input: CombatDamageApplyInput): CombatDamageApplyResult {
    const isRu = (input.locale ?? 'ru') === 'ru';
    const vitals = readActorVitals(input.token, input.actor);
    const scaled = Math.max(0, Math.floor(Math.max(0, input.rawAmount) * (input.multiplier ?? 1)));

    if (input.isHealing) {
      const healed = applyHealingToVitals(vitals, scaled);
      const applied = healed.vitals.hp - vitals.hp;
      const nextConds = syncVitalsToConditions(
        statusEffectsToConditionMap(input.token, input.actor),
        healed.vitals,
      );
      const patches = buildPersistencePatches(
        input.token,
        input.actor,
        healed.vitals,
        null,
        nextConds,
      );
      return {
        appliedAmount: applied,
        hpBefore: vitals.hp,
        hpAfter: healed.vitals.hp,
        hpMax: vitals.maxHp,
        tempBefore: vitals.tempHp,
        tempAfter: healed.vitals.tempHp,
        shieldBefore: null,
        shieldAfter: null,
        shieldBlocked: 0,
        shieldBroken: false,
        iwrSummary: '',
        summaryLine: isRu
          ? `${input.token.name}: лечение +${applied} ОЗ`
          : `${input.token.name}: healed +${applied} HP`,
        ...patches,
      };
    }

    // 1. Evaluate PF2e IWR pipeline (Immunities -> Weaknesses -> Resistances), skipped for direct HUD deltas (`skipIwr: true`)
    const damageType = (input.damageType || 'untyped').toLowerCase();
    const iwrProfile = readIwrProfile(input.actor);
    const iwrRes = input.skipIwr
      ? { totalFinal: scaled, components: [] }
      : evaluateIwrDamage([{ amount: scaled, damageType }], iwrProfile, 'full');
    const afterIwr = iwrRes.totalFinal;
    const comp = iwrRes.components[0];
    const iwrParts: string[] = [];
    if (comp?.immune) iwrParts.push(isRu ? `иммунитет (${damageType})` : `immune (${damageType})`);
    if (comp && comp.weaknessApplied > 0) {
      iwrParts.push(
        isRu ? `слабость +${comp.weaknessApplied}` : `weakness +${comp.weaknessApplied}`,
      );
    }
    if (comp && comp.resistanceApplied > 0) {
      iwrParts.push(
        isRu ? `сопротивление −${comp.resistanceApplied}` : `resistance −${comp.resistanceApplied}`,
      );
    }
    const iwrSummary = iwrParts.join(', ');

    // 2. Optional Shield Block reaction
    let shieldBefore: number | null = null;
    let shieldAfter: number | null = null;
    let shieldBlocked = 0;
    let shieldBroken = false;
    let updatedItems: ItemDocument[] | undefined;
    let nextVitals: VitalsState;

    if (input.useShieldBlock && input.actor) {
      const shield = input.actor.items.find((it) => {
        if (it.type !== 'shield') return false;
        const s = it.system as Record<string, unknown>;
        return s.equipped === true || s.carryType === 'held' || s.carryType === 'worn';
      });
      if (shield) {
        const s = shield.system as Record<string, unknown>;
        const shHp = (s.hp as Record<string, unknown> | undefined) ?? {};
        const maxSh =
          typeof shHp.max === 'number' ? shHp.max : typeof s.maxHp === 'number' ? s.maxHp : 20;
        const curSh = typeof shHp.value === 'number' ? shHp.value : maxSh;
        const bt =
          typeof shHp.brokenThreshold === 'number' ? shHp.brokenThreshold : Math.floor(maxSh / 2);
        const hardness = typeof s.hardness === 'number' ? s.hardness : 5;
        shieldBefore = curSh;

        const blockRes = resolveShieldBlock({
          incomingDamage: afterIwr,
          actorHp: vitals.hp,
          actorTempHp: vitals.tempHp,
          shield: {
            hardness,
            hp: curSh,
            maxHp: maxSh,
            brokenThreshold: bt,
            raised: true, // Explicit click on "Shield Block" assumes reaction with equipped shield
          },
        });

        if (blockRes.blocked) {
          shieldBlocked = blockRes.preventedDamage;
          shieldAfter = blockRes.newShieldHp;
          shieldBroken = blockRes.shieldBroken;
          nextVitals = {
            ...vitals,
            hp: blockRes.newActorHp,
            tempHp: blockRes.newActorTempHp,
          };
          updatedItems = input.actor.items.map((it) =>
            it.id === shield.id
              ? {
                  ...it,
                  system: {
                    ...s,
                    hp: { ...shHp, value: blockRes.newShieldHp, max: maxSh, brokenThreshold: bt },
                    broken: blockRes.shieldBroken,
                  },
                }
              : it,
          );
        } else {
          nextVitals = applyDamageToVitals(vitals, afterIwr).vitals;
        }
      } else {
        nextVitals = applyDamageToVitals(vitals, afterIwr).vitals;
      }
    } else {
      nextVitals = applyDamageToVitals(vitals, afterIwr).vitals;
    }

    // As in the system, damage past 0 HP counts: it decides about massive damage
    const totalApplied = Math.max(0, afterIwr - shieldBlocked);
    const nextConds = syncVitalsToConditions(
      statusEffectsToConditionMap(input.token, input.actor),
      nextVitals,
    );
    const patches = buildPersistencePatches(
      input.token,
      input.actor,
      nextVitals,
      updatedItems ?? null,
      nextConds,
    );

    const details: string[] = [];
    if (shieldBlocked > 0) {
      details.push(
        isRu
          ? `Блок щитом −${shieldBlocked} (щит −${(shieldBefore ?? 0) - (shieldAfter ?? 0)}${shieldBroken ? ', сломан!' : ''})`
          : `Shield Block −${shieldBlocked} (shield −${(shieldBefore ?? 0) - (shieldAfter ?? 0)}${shieldBroken ? ', broken!' : ''})`,
      );
    }

    // As in the system: a death effect the target is not immune to, or twice the maximum at once
    const instantDeath =
      totalApplied > 0 &&
      nextVitals.hp === 0 &&
      ((input.traits?.includes('death') === true &&
        !iwrProfile.immunities.some((i) => (i.type as string) === 'death-effects')) ||
        totalApplied >= vitals.maxHp * 2);

    // Totals, weaknesses and resistances stay out of the text: everyone reads the chat
    const summaryLine = isRu
      ? `${input.token.name}: −${totalApplied} ОЗ${details.length ? ` [${details.join('; ')}]` : ''}`
      : `${input.token.name}: −${totalApplied} HP${details.length ? ` [${details.join('; ')}]` : ''}`;

    return {
      instantDeath,
      appliedAmount: totalApplied,
      hpBefore: vitals.hp,
      hpAfter: nextVitals.hp,
      hpMax: nextVitals.maxHp,
      tempBefore: vitals.tempHp,
      tempAfter: nextVitals.tempHp,
      shieldBefore,
      shieldAfter,
      shieldBlocked,
      shieldBroken,
      iwrSummary,
      summaryLine,
      ...patches,
    };
  },

  runTurnStart(input: CombatTurnTickInput): CombatTurnTickResult {
    const isRu = (input.locale ?? 'ru') === 'ru';
    const vitals = readActorVitals(input.token, input.actor);
    const conds = statusEffectsToConditionMap(input.token, input.actor);
    const res = runCombatTurnStart({ vitals, conditions: conds });
    const messages: CombatTurnTickMessage[] = [];
    const name = input.token?.name ?? input.actor?.name ?? '—';

    // `TempHP` rules that renew at the start of the turn
    const rulesActor = input.effectiveActor ?? (input.actor ? preparePf2eActor(input.actor) : null);
    const tempGain = bestTempHp(
      (rulesActor?.system.derived as { synthetics?: RuleElementSynthetics } | undefined)?.synthetics,
      rulesActor?.items ?? [],
      res.updatedVitals.tempHp,
      (e) => e.onTurnStart,
    );
    if (tempGain) {
      messages.push({
        title: isRu ? 'Временные ОЗ' : 'Temporary Hit Points',
        detail: tempHpMessage(name, tempGain, isRu ? 'ru' : 'en'),
        tone: 'success',
        ownersOnly: true,
      });
    }

    if (res.actionBudget.totalActions !== 3) {
      messages.push({
        title: isRu ? `Начало хода: ${name}` : `Turn Start: ${name}`,
        detail: isRu
          ? `Доступно действий: ${res.actionBudget.totalActions}`
          : `Actions available: ${res.actionBudget.totalActions}`,
        tone: res.actionBudget.totalActions < 3 ? 'warning' : 'success',
      });
    }

    if (res.fastHealingApplied > 0) {
      messages.push({
        title: isRu ? `Быстрое лечение: ${name}` : `Fast Healing: ${name}`,
        detail: `+${res.fastHealingApplied} HP (${vitals.hp} → ${res.updatedVitals.hp})`,
        tone: 'success',
      });
    }

    if (res.recoveryCheck) {
      messages.push({
        title: isRu ? `Проверка восстановления: ${name}` : `Recovery Check: ${name}`,
        detail: isRu
          ? `Бросок ${res.recoveryCheck.rolled} против КС ${res.recoveryCheck.dc} · При смерти: ${res.updatedVitals.dying}`
          : `Rolled ${res.recoveryCheck.rolled} vs DC ${res.recoveryCheck.dc} · Dying: ${res.updatedVitals.dying}`,
        tone: res.updatedVitals.dying === 0 ? 'success' : 'danger',
      });
    }

    const patches = input.token
      ? buildPersistencePatches(
          input.token,
          input.actor,
          tempGain ? { ...res.updatedVitals, tempHp: tempGain.value } : res.updatedVitals,
          null,
          res.updatedConditions,
          undefined,
          tempGain?.itemId,
        )
      : {};

    return {
      ...patches,
      tokenStatusEffects: conditionMapToStatusEffects(res.updatedConditions),
      messages,
    };
  },

  runTurnEnd(input: CombatTurnTickInput): CombatTurnTickResult {
    const isRu = (input.locale ?? 'ru') === 'ru';
    const vitals = readActorVitals(input.token, input.actor);
    const conds = statusEffectsToConditionMap(input.token, input.actor);
    const pdEntries = readPersistentDamage(input.actor);
    const res = runCombatTurnEnd({
      vitals,
      conditions: conds,
      persistentDamage: pdEntries,
      iwrProfile: readIwrProfile(input.actor),
    });

    const messages: CombatTurnTickMessage[] = [];
    const name = input.token?.name ?? input.actor?.name ?? '—';

    if (res.persistentDamage.ticks.length > 0) {
      const parts = res.persistentDamage.ticks.map((tk) =>
        isRu
          ? `${tk.damageType}: −${tk.finalDamage} ОЗ (снятие ${tk.recoveryRoll}/${tk.recoveryDc}${tk.recovered ? ' — снято!' : ''})`
          : `${tk.damageType}: −${tk.finalDamage} HP (flat ${tk.recoveryRoll}/${tk.recoveryDc}${tk.recovered ? ' — recovered!' : ''})`,
      );
      messages.push({
        title: isRu ? `Тикающий урон: ${name}` : `Persistent Damage: ${name}`,
        detail: parts.join('; '),
        tone: 'danger',
      });
    }

    if (res.conditionUpdates.reduced.length > 0 || res.conditionUpdates.removed.length > 0) {
      const note = [
        ...res.conditionUpdates.reduced.map((d) => `${d.slug} ${d.from}→${d.to}`),
        ...res.conditionUpdates.removed.map((r) => (isRu ? `${r} снято` : `${r} ended`)),
      ].join(', ');
      messages.push({
        title: isRu ? `Конец хода: ${name}` : `Turn End: ${name}`,
        detail: note,
        tone: 'info',
      });
    }

    const patches = input.token
      ? buildPersistencePatches(
          input.token,
          input.actor,
          res.updatedVitals,
          null,
          res.updatedConditions,
          res.persistentDamage.remaining,
        )
      : {};

    return {
      ...patches,
      tokenStatusEffects: conditionMapToStatusEffects(res.updatedConditions),
      messages,
    };
  },

  spendHeroPoint(actor: ActorDocument) {
    const prevSys = structuredClone(actor.system as Record<string, unknown>);
    const prevAttrs = (prevSys.attributes as Record<string, unknown> | undefined) ?? {};
    const hpObj = (prevAttrs.heroPoints as { value?: number; max?: number } | undefined) ?? {
      value: 0,
      max: 3,
    };
    const cur = typeof hpObj.value === 'number' ? hpObj.value : 0;
    if (cur <= 0) {
      return { ok: false, remaining: 0 };
    }
    const remaining = cur - 1;
    prevSys.attributes = {
      ...prevAttrs,
      heroPoints: { ...hpObj, value: remaining, max: hpObj.max ?? 3 },
    };
    return {
      ok: true,
      remaining,
      actorSystemPatch: prevSys,
    };
  },
};

function syncVitalsToConditions(base: ConditionMap, vitals: VitalsState): ConditionMap {
  const next: ConditionMap = { ...base };
  if (vitals.dying > 0) next['dying'] = vitals.dying;
  else delete next['dying'];
  if (vitals.wounded > 0) next['wounded'] = vitals.wounded;
  else delete next['wounded'];
  if (vitals.unconscious) next['unconscious'] = true;
  else delete next['unconscious'];
  return next;
}

function buildPersistencePatches(
  token: TokenDocument,
  actor: ActorDocument | null,
  nextVitals: VitalsState,
  updatedItems: ItemDocument[] | null,
  nextConditions?: ConditionMap,
  remainingPersistentDamage?: readonly PersistentDamageEntry[],
  /** Item that gives the temporary HP; left out when its source stays the same. */
  tempSource?: string | null,
): {
  actorSystemPatch?: Record<string, unknown>;
  actorItemsPatch?: ItemDocument[];
  tokenDeltaPatch?: Record<string, unknown>;
} {
  const sourcePatch =
    nextVitals.tempHp === 0 ? { tempSource: null } : tempSource !== undefined ? { tempSource } : {};
  if (token.actorLink && actor) {
    const prevSys = structuredClone(actor.system as Record<string, unknown>);
    delete prevSys['derived'];
    const prevAttrs = (prevSys.attributes as Record<string, unknown> | undefined) ?? {};
    const prevAttrHp = (prevAttrs.hp as Record<string, unknown> | undefined) ?? {};
    const prevTopHp = (prevSys.hp as Record<string, unknown> | undefined) ?? {};
    prevSys.hp = { ...prevTopHp, value: nextVitals.hp, max: nextVitals.maxHp };
    prevSys.attributes = {
      ...prevAttrs,
      hp: {
        ...prevAttrHp,
        value: nextVitals.hp,
        max: nextVitals.maxHp,
        temp: nextVitals.tempHp,
        ...sourcePatch,
      },
    };
    if (nextConditions) {
      prevSys.conditions = { ...nextConditions };
    }
    if (remainingPersistentDamage !== undefined) {
      prevSys.persistentDamage = [...remainingPersistentDamage];
    }
    return {
      actorSystemPatch: prevSys,
      ...(updatedItems ? { actorItemsPatch: updatedItems } : {}),
    };
  }

  const prevDelta = structuredClone(token.delta ?? {});
  const prevSys = (prevDelta.system as Record<string, unknown> | undefined) ?? {};
  const prevAttrs = (prevSys.attributes as Record<string, unknown> | undefined) ?? {};
  const prevAttrHp = (prevAttrs.hp as Record<string, unknown> | undefined) ?? {};
  const nextDeltaSys: Record<string, unknown> = {
    ...prevSys,
    hp: { value: nextVitals.hp, max: nextVitals.maxHp },
    attributes: {
      ...prevAttrs,
      hp: {
        ...prevAttrHp,
        value: nextVitals.hp,
        max: nextVitals.maxHp,
        temp: nextVitals.tempHp,
        ...sourcePatch,
      },
    },
  };
  if (nextConditions) {
    nextDeltaSys.conditions = { ...nextConditions };
  }
  if (remainingPersistentDamage !== undefined) {
    nextDeltaSys.persistentDamage = [...remainingPersistentDamage];
  }
  prevDelta.system = nextDeltaSys;
  return {
    tokenDeltaPatch: prevDelta,
    ...(updatedItems ? { actorItemsPatch: updatedItems } : {}),
  };
}
