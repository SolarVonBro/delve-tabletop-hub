import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type {
  CombatAttackContextInput,
  CombatAttackContextResult,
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
} from '../actors/index.js';
import type { DamageType } from '../constants/index.js';
import { normalizeConditionSlug, type ConditionMap } from '../conditions/index.js';
import { collectRequiredFlatChecks, rollRequiredFlatChecks } from './attacksAndDamage.js';
import {
  applyDamageToVitals,
  applyHealingToVitals,
  runCombatTurnEnd,
  runCombatTurnStart,
  type VitalsState,
} from './dyingAndAfflictions.js';
import { evaluateFlanking, type MapTokenGeometry } from './flankingAndCover.js';
import { evaluateIwrDamage, type IwrProfile } from './iwr.js';
import type { PersistentDamageEntry } from './persistentDamage.js';
import { resolveShieldBlock } from './shieldBlock.js';

function statusEffectsToConditionMap(
  token: TokenDocument | null,
  actor: ActorDocument | null,
): ConditionMap {
  const map: ConditionMap = {};
  const sysConds = (actor?.system?.['conditions'] as Record<string, unknown> | undefined) ?? {};
  for (const [rawKey, val] of Object.entries(sysConds)) {
    const slug = normalizeConditionSlug(rawKey);
    if (!slug) continue;
    if (typeof val === 'number' && val > 0) map[slug] = val;
    else if (val === true) map[slug] = true;
  }
  for (const raw of token?.statusEffects ?? []) {
    const [k, v] = raw.split(':');
    const slug = normalizeConditionSlug(k ?? '');
    if (!slug) continue;
    const n = v !== undefined && v !== '' ? Number(v) : NaN;
    map[slug] = Number.isFinite(n) && n > 0 ? n : true;
  }
  return map;
}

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

function tokenToGeometry(t: TokenDocument): MapTokenGeometry {
  return {
    id: t.id,
    x: t.x,
    y: t.y,
    widthSquares: t.width,
    heightSquares: t.height,
    elevation: t.elevation,
    disposition: t.disposition === 'secret' ? 'neutral' : t.disposition,
    reachFt: 5,
    canThreaten: !t.hidden,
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

/**
 * Live PF2e Remaster Combat Automation Provider registered strictly via `@delve/sdk`:
 * - Map Flanking & Cover + Stealth/Concealed/Hidden/Dazzled/Stupefied Flat Checks
 * - Full IWR (`Immunities -> Weaknesses -> Resistances`) + Shield Block + Dying/Wounded vitals
 * - Turn-Start (Dying Recovery Check, Slowed/Stunned/Quickened budget, Fast Healing) &
 *   Turn-End (Persistent Damage + DC 15 flat checks, Frightened -1 decay)
 * - Hero Point reroll deduction
 */
export const PF2E_COMBAT_AUTOMATION: CombatAutomationProvider = {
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

    if (isMelee && input.attackerToken && input.targetToken) {
      const others = input.allTokens.map(tokenToGeometry);
      const flank = evaluateFlanking(
        tokenToGeometry(input.attackerToken),
        tokenToGeometry(input.targetToken),
        others,
        { gridSize: input.gridSize, gridDistance: input.gridDistance },
      );
      if (flank.isFlanked) {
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
    }

    // 2. Cover bonus to target AC
    if (input.coverLevel && input.coverLevel !== 'none') {
      coverBonus = input.coverLevel === 'greater' ? 4 : input.coverLevel === 'standard' ? 2 : 1;
      if (targetAc !== null) targetAc += coverBonus;
      notes.push(`Укрытие цели (+${coverBonus} к КБ)`);
    }

    // 3. Automatic flat checks (Concealed DC 5, Hidden/Undetected DC 11, Dazzled DC 5, Stupefied DC 5+N)
    const attackerConds = statusEffectsToConditionMap(input.attackerToken, input.attackerActor);
    const reqChecks = collectRequiredFlatChecks({
      attackerConditions: attackerConds,
      targetConditions: targetConds,
      isSpell: input.isSpell,
      isManipulate: traits.includes('manipulate'),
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
      const patches = buildPersistencePatches(input.token, input.actor, healed.vitals, null);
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
          ? `${input.token.name}: лечение +${applied} ОЗ (${vitals.hp} → ${healed.vitals.hp})`
          : `${input.token.name}: healed +${applied} HP (${vitals.hp} → ${healed.vitals.hp})`,
        ...patches,
      };
    }

    // 1. Evaluate PF2e IWR pipeline (Immunities -> Weaknesses -> Resistances)
    const damageType = (input.damageType || 'untyped').toLowerCase();
    const iwrProfile = readIwrProfile(input.actor);
    const iwrRes = evaluateIwrDamage([{ amount: scaled, damageType }], iwrProfile, 'full');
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

    const totalApplied = Math.max(
      0,
      vitals.hp + vitals.tempHp - (nextVitals.hp + nextVitals.tempHp),
    );
    const patches = buildPersistencePatches(
      input.token,
      input.actor,
      nextVitals,
      updatedItems ?? null,
    );

    const details: string[] = [];
    if (iwrSummary) details.push(iwrSummary);
    if (shieldBlocked > 0) {
      details.push(
        isRu
          ? `Блок щитом −${shieldBlocked} (щит ${shieldBefore}→${shieldAfter}${shieldBroken ? ', сломан!' : ''})`
          : `Shield Block −${shieldBlocked} (shield ${shieldBefore}→${shieldAfter}${shieldBroken ? ', broken!' : ''})`,
      );
    }

    const summaryLine = isRu
      ? `${input.token.name}: −${totalApplied} ОЗ (${vitals.hp} → ${nextVitals.hp})${details.length ? ` [${details.join('; ')}]` : ''}`
      : `${input.token.name}: −${totalApplied} HP (${vitals.hp} → ${nextVitals.hp})${details.length ? ` [${details.join('; ')}]` : ''}`;

    return {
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
          res.updatedVitals,
          null,
          res.updatedConditions,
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

function buildPersistencePatches(
  token: TokenDocument,
  actor: ActorDocument | null,
  nextVitals: VitalsState,
  updatedItems: ItemDocument[] | null,
  nextConditions?: ConditionMap,
  remainingPersistentDamage?: readonly PersistentDamageEntry[],
): {
  actorSystemPatch?: Record<string, unknown>;
  actorItemsPatch?: ItemDocument[];
  tokenDeltaPatch?: Record<string, unknown>;
} {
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
  prevDelta.system = {
    ...prevSys,
    hp: { value: nextVitals.hp, max: nextVitals.maxHp },
    attributes: {
      ...prevAttrs,
      hp: {
        ...prevAttrHp,
        value: nextVitals.hp,
        max: nextVitals.maxHp,
        temp: nextVitals.tempHp,
      },
    },
  };
  return {
    tokenDeltaPatch: prevDelta,
    ...(updatedItems ? { actorItemsPatch: updatedItems } : {}),
  };
}
