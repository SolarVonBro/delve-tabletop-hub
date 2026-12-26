import {
  DiceEngine,
  type ActorDocument,
  type ChatCardOutcomeNote,
  type DamagePart,
  type DamageRoll,
  type ItemDocument,
} from '@delve/shared';
import type {
  CombatDamageApplyInput,
  CombatDamageApplyResult,
  CombatDamageUndoInput,
  CombatDamageUndoResult,
  CreaturePatches,
  PendingCheck,
  ShieldOption,
} from '@delve/sdk';
import { conditionsOf } from '../actions/checkOutcome.js';
import {
  livePreparation,
  preparePf2eActor,
  readyShields,
  shieldState,
  type PreparedShieldSummary,
} from '../actors/index.js';
import { contextOfDamage, derivedOf } from '../checks/context.js';
import { inspection } from '../checks/inspection.js';
import type { ConditionMap } from '../conditions/index.js';
import { DAMAGE_TYPE_LABELS, type DamageType } from '../constants/index.js';
import {
  applyIwr,
  damageModifierOf,
  describeApplication,
  NO_IWR,
  passes,
  stackDamageModifiers,
  type DamageBypass,
  type IwrApplication,
  type IwrProfile,
} from '../damage/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { modeOfBeing, type ResolvedPf2eModifier } from '../rules/modifiers/index.js';
import { applyDamageToVitals, applyHealingToVitals, type VitalsState } from './dying.js';
import { buildPersistencePatches, readPersistentDamage } from './persistence.js';
import type { PersistentDamageEntry } from './persistentDamage.js';
import { readActorVitals } from './tokenGeometry.js';

/**
 * Damage and healing of one creature, as `ActorPF2e#applyDamage` and `#undoDamage` of `foundryvtt/pf2e`:
 * weaknesses and resistances, the shield, hardness, temporary hit points, stamina, instant death and
 * persistent damage. What went is remembered as a difference, so that undoing it keeps later changes.
 */

type Locale = 'ru' | 'en';
type InstantDeath = 'death-effect' | 'fine-powder' | 'destroyed' | 'massive-damage';

interface Defenses {
  readonly iwr?: IwrProfile;
  readonly hardness?: number;
  readonly negativeHealing?: boolean;
  readonly maxHp?: number;
  readonly traits?: readonly string[];
  readonly stamina?: { readonly value: number; readonly max: number } | null;
}

const defensesOf = (actor: ActorDocument | null): Defenses => (actor?.system.derived ?? {}) as Defenses;

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export const readIwr = (actor: ActorDocument | null): IwrProfile => defensesOf(actor).iwr ?? NO_IWR;

/** Vitality damage harms only those that heal from void, and void damage only the others (`HazardPF2e#isAffectedBy`). */
export const affectsActor =
  (actor: ActorDocument | null) =>
  (type: string): boolean => {
    if (actor?.type === 'hazard' || actor?.type === 'vehicle') {
      if ((defensesOf(actor).maxHp ?? 0) <= 0) return false;
      if (type === 'vitality' || type === 'void') {
        const { weaknesses, resistances } = readIwr(actor);
        return (
          weaknesses.some((w) => w.type === type) || resistances.some((r) => r.type === type)
        );
      }
      return true;
    }
    const { negativeHealing = false } = defensesOf(actor);
    return type === 'vitality' ? negativeHealing : type === 'void' ? !negativeHealing : true;
  };

// --- Texts ----------------------------------------------------------------------------------------------

const TEXTS = {
  fullHealth: {
    ru: '{actor} уже полностью здоров.',
    en: '{actor} is already at full health.',
  },
  healed: { ru: '{actor} исцеляет {hp} урона.', en: '{actor} is healed for {hp} damage.' },
  damaged: { ru: '{actor} получает {hp} урона.', en: '{actor} takes {hp} damage.' },
  damagedShield: {
    ru: 'Щит {actor} предотвращает {absorbed} урона, но {hp} урона проходит через щит.',
    en: "{actor}'s shield absorbs {absorbed} damage, with an additional {hp} making it through.",
  },
  shieldAbsorbs: {
    ru: '{actor} не пострадал, щит предотвращает {absorbed} урона.',
    en: '{actor} is unscathed, their shield completely absorbing {absorbed} damage.',
  },
  noDamage: { ru: '{actor} не получает урона.', en: '{actor} takes no damage.' },
  persistent: { ru: '{actor} начинает получать {persistent}.', en: '{actor} starts taking {persistent}.' },
  shieldDamaged: { ru: 'Щит также получает {shield} урона.', en: 'Their shield is also damaged for {shield}.' },
  shieldBreaks: {
    ru: 'Щит также получает {shield} урона и ломается.',
    en: 'Their shield also takes {shield} damage, breaking it.',
  },
  shieldDestroyed: {
    ru: 'Щит также получает {shield} урона и уничтожается.',
    en: 'Their shield also takes {shield} damage, destroying it.',
  },
  threshold: {
    ru: 'Отряд достиг следующего порога (осталось сегментов: {segments}).',
    en: 'The troop has reached their next threshold ({segments} segments remaining).',
  },
  'death-effect': {
    ru: 'Немедленно погибает из-за эффекта смерти.',
    en: 'The death effect immediately kills them.',
  },
  'fine-powder': {
    ru: 'Рассыпается в пыль, но снаряжение сохраняется.',
    en: 'They are reduced to a fine powder; their gear remains.',
  },
  destroyed: { ru: 'Существо уничтожено.', en: 'They are destroyed.' },
  'massive-damage': {
    ru: 'Немедленно погибает из-за массированного урона.',
    en: 'The massive damage immediately kills them.',
  },
  notRaised: { ru: '{actor} не поднял свой щит.', en: '{actor} has not raised their shield.' },
  noShield: { ru: '{actor}: в руках нет щита.', en: '{actor} has no shield in hand.' },
  shieldBroken: { ru: '{actor}: {name} сломан.', en: "{actor}'s {name} is broken." },
  shieldGone: { ru: '{actor}: {name} уничтожен.', en: "{actor}'s {name} is destroyed." },
  damageUndone: { ru: 'Урон, нанесённый {actor}, отменён.', en: 'Damage applied to {actor} was reverted.' },
  healingUndone: { ru: 'Исцеление {actor} отменено.', en: 'Healing applied to {actor} was reverted.' },
} as const;

type TextKey = keyof typeof TEXTS;

const textOf =
  (locale: Locale) =>
  (key: TextKey, data: Readonly<Record<string, string | number>> = {}): string =>
    TEXTS[key][locale].replace(/\{(\w+)\}/g, (whole, name: string) => String(data[name] ?? whole));

const formulaOf = (part: DamagePart): string => part.formula.replace(/\[[^\]]*\]/g, '').trim();

/** "1d6 bleed", "2d4 persistent fire damage". */
function persistentText(part: DamagePart, locale: Locale): string {
  const type = (DAMAGE_TYPE_LABELS[part.type as DamageType]?.[locale] ?? part.type).toLowerCase();
  const formula = formulaOf(part);
  if (part.type === 'bleed') return `${formula} ${type}`;
  return locale === 'ru' ? `${formula} продолжительного урона (${type})` : `${formula} persistent ${type} damage`;
}

// --- Parts of the calculation ---------------------------------------------------------------------------

/** Bonuses and penalties to healing, e.g. of a curse; damage has none of them. */
function healingBonus(
  actor: ActorDocument | null,
  options: ReadonlySet<string>,
  critical: boolean,
  locale: Locale,
): { readonly total: number; readonly breakdown: readonly string[] } {
  const { synthetics } = derivedOf(actor);
  const fits = (entry: { readonly critical?: boolean | null }): boolean =>
    entry.critical === null || entry.critical === undefined || entry.critical === critical;
  const modifiers = stackDamageModifiers(
    (synthetics?.modifiers.get('healing-received') ?? []).filter(fits),
    options,
  ).filter((mod: ResolvedPf2eModifier) => !mod.ignored);
  const engine = new DiceEngine();
  const dice = (synthetics?.damageDice ?? [])
    .filter((die) => die.selector === 'healing-received' && fits(die) && passes(die.predicate, options))
    .map((die) => {
      const formula = `${die.diceNumber}${die.dieSize ?? 'd6'}`;
      return { label: die.label[locale], formula, total: engine.roll(formula).total };
    });
  return {
    total: [...modifiers.map((mod) => mod.modifier), ...dice.map((die) => die.total)].reduce((a, b) => a + b, 0),
    breakdown: [
      ...dice.map((die) => `${die.label} ${die.formula} (${die.total})`),
      ...modifiers.map((mod) => {
        const { label, modifier } = damageModifierOf(mod, locale);
        return `${label} ${modifier < 0 ? '−' : '+'}${Math.abs(modifier)}`;
      }),
    ],
  };
}

function blockingShield(
  actor: ActorDocument | null,
  wanted: string | true,
): { readonly shield: PreparedShieldSummary | null; readonly item: ItemDocument | null } {
  const items = actor?.items ?? [];
  const chosen = typeof wanted === 'string' ? readyShields(items).find((it) => it.id === wanted) : undefined;
  const used = (rec(actor?.system.derived).shield as PreparedShieldSummary | null | undefined) ?? null;
  const own = chosen && shieldState(chosen, derivedOf(actor).synthetics?.activeEffectLikes ?? []);
  // Raising a shield is a state of the creature: any of those in its hands may block then
  const shield = own ? { ...own, raised: own.raised || used?.raised === true } : used;
  // The Shield spell blocks without an item
  return { shield, item: items.find((it) => it.type === 'shield' && it.id === shield?.itemId) ?? null };
}

/** An adamantine weapon halves the hardness of anything that is not harder than the weapon itself. */
function effectiveHardness(
  hardness: number,
  roll: DamageRoll | null,
  options: ReadonlySet<string>,
): { readonly value: number; readonly halved: boolean } {
  const adamantine = roll?.parts.some((part) => part.materials.includes('adamantine')) === true;
  const own = options.has('item:material:adamantine:high') ? 13 : 10;
  return adamantine && own >= hardness
    ? { value: Math.floor(hardness / 2), halved: true }
    : { value: hardness, halved: false };
}

/** A troop loses a segment at two thirds and at one third of its hit points. */
function troopSegments(actor: ActorDocument | null, hp: number, max: number): number | null {
  const { traits = [] } = defensesOf(actor);
  if (actor?.type !== 'npc' || !traits.includes('troop') || max < 3) return null;
  return hp <= Math.floor(max / 3) ? 2 : hp <= Math.floor((max * 2) / 3) ? 3 : 4;
}

const isCreature = (actor: ActorDocument | null): boolean =>
  !actor || ['character', 'npc', 'familiar'].includes(actor.type);

/** Nobody nurses a common enemy: at 0 HP it is dead, unless the world counts no dead. */
export const fallsDying = (
  actor: ActorDocument | null,
  getSetting: ((key: string) => unknown) | undefined,
): boolean =>
  actor?.type === 'npc' ? getSetting?.('actorsDeadAtZero') === 'neither' : isCreature(actor);

const damageIdOf = (index: number): string =>
  `pd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}-${index}`;

/** What takes the damage back: differences, not the values from before. */
interface DamageUndo {
  readonly healing?: true;
  readonly hp: number;
  readonly temp: number;
  readonly stamina?: number;
  readonly tempSource?: string;
  readonly shield?: { readonly id: string; readonly damage: number };
  readonly persistent?: readonly string[];
  readonly dying?: number;
  readonly wounded?: number;
  readonly unconscious?: boolean;
}

// --- Damage ---------------------------------------------------------------------------------------------

export function applyDamage(input: CombatDamageApplyInput): CombatDamageApplyResult | PendingCheck {
  const { target, damage, final = false, persistentNow = false, locale = 'ru', getSetting } = input;
  const token = target.token!;
  const say = textOf(locale);
  const context = final
    ? { actor: target.actor, options: new Set<string>() }
    : contextOfDamage({
        target,
        origin: input.origin ?? null,
        options: input.options ?? [],
        healing: typeof damage === 'number' && damage < 0,
        locale,
      });
  if ('missing' in context) return { pending: pf2eEffectLibrary.load(context.missing) };

  const { options } = context;
  const actor =
    context.actor &&
    (context.actor.system.derived
      ? context.actor
      : preparePf2eActor(context.actor, livePreparation()));
  const defenses = defensesOf(actor);
  const roll = typeof damage === 'number' ? null : damage;
  const conditions = conditionsOf(token, target.source ?? target.actor);
  const vitals = {
    ...readActorVitals(token, target.actor),
    unconscious: Boolean(conditions['unconscious']),
  };
  // A hazard may have no hit points at all
  const maxHp = defenses.maxHp === 0 ? 0 : vitals.maxHp;
  const critical = input.outcome === 'criticalSuccess';
  const stamina = actor?.type === 'character' ? (defenses.stamina ?? null) : null;
  const isDead =
    isCreature(actor) &&
    maxHp > 0 &&
    ((vitals.hp === 0 && !conditions['dying'] && !conditions['unconscious']) ||
      token.overlayEffect === 'dead' ||
      Boolean(conditions['dead']));

  const result = !roll
    ? { finalDamage: Math.trunc(damage as number), applications: [], persistent: [] }
    : isDead
      ? { finalDamage: 0, applications: [], persistent: [] }
      : final || getSetting?.('iwr') === false
        ? { finalDamage: roll.total, applications: [], persistent: persistentNow ? [] : roll.parts.filter((part) => part.persistent) }
        : applyIwr(roll, readIwr(actor), {
            options,
            critical,
            bypass: input.bypass as DamageBypass | undefined,
            affects: affectsActor(actor),
            persistentNow,
            locale,
          });
  const applications: IwrApplication[] = [...result.applications];

  const isHealing = result.finalDamage < 0;
  const bonus = isHealing && !final ? healingBonus(actor, options, critical, locale) : null;
  const amount = isHealing
    ? Math.min(0, result.finalDamage - (bonus?.total ?? 0))
    : Math.max(0, result.finalDamage);

  const domain = isHealing ? 'healing-received' : 'damage-received';
  const notes = (amount === 0 || final ? [] : (derivedOf(actor).synthetics?.rollNotes ?? []))
    .filter((note) => note.selector === domain && passes(note.predicate, options))
    .filter((note) => !input.outcome || !note.outcome?.length || note.outcome.includes(input.outcome))
    .map((note): ChatCardOutcomeNote => ({
      text: note.text[locale],
      ...(note.title ? { title: note.title[locale] } : {}),
      ...(note.visibility ? { visibility: note.visibility } : {}),
    }));

  // The shield takes its hardness off, and the rest hurts both it and the creature
  const warnings: string[] = [];
  const { shield, item: shieldItem } =
    input.shieldBlock && !isHealing && !final && isCreature(actor)
      ? blockingShield(actor, input.shieldBlock)
      : { shield: null, item: null };
  let blocks = false;
  if (input.shieldBlock && !isHealing && !final) {
    const name = shield?.name ?? '';
    const about = { actor: token.name, name };
    if (!shield) warnings.push(say('noShield', about));
    else if (shield.destroyed) warnings.push(say('shieldGone', about));
    else if (shield.broken) warnings.push(say('shieldBroken', about));
    else if (!shield.raised) warnings.push(say('notRaised', about));
    else blocks = true;
  }
  const absorbed = blocks ? Math.min(shield!.hardness, amount) : 0;
  const shieldDamage = blocks ? Math.min(shield!.hp, amount - absorbed) : 0;

  const hardness = effectiveHardness(final ? 0 : (defenses.hardness ?? 0), roll, options);
  const reduced = amount > 0 ? Math.min(amount - absorbed, hardness.value) : 0;
  if (reduced > 0) {
    applications.push({
      category: 'reduction',
      type: hardness.halved
        ? locale === 'ru'
          ? 'половина твёрдости'
          : 'half hardness'
        : locale === 'ru'
          ? 'твёрдость'
          : 'hardness',
      adjustment: -reduced,
    });
  }

  const change = maxHp === 0 ? 0 : amount - absorbed - reduced;
  const falls = fallsDying(actor, getSetting);
  const { next, staminaLoss } = afterChange(vitals, change, {
    stamina: stamina?.value ?? 0,
    critical,
    nonlethal: options.has('item:trait:nonlethal'),
    falls,
  });

  const instantDeath = ((): InstantDeath | null => {
    if (change <= 0 || next.hp > 0) return null;
    const immune = readIwr(actor).immunities.some((entry) => entry.type === 'death-effects');
    if (options.has('item:trait:death') && !immune) return 'death-effect';
    if (options.has('item:type:spell') && options.has('item:slug:disintegrate')) return 'fine-powder';
    if (actor?.type === 'npc' && modeOfBeing('npc', defenses.traits) === 'undead') return 'destroyed';
    return change >= (maxHp + (stamina?.max ?? 0)) * 2 ? 'massive-damage' : null;
  })();
  const wasAt = troopSegments(actor, vitals.hp, maxHp);
  const isAt = troopSegments(actor, next.hp, maxHp);

  const persistent = maxHp === 0 ? [] : result.persistent;
  const added = persistent.map((part, index): PersistentDamageEntry => ({
    id: damageIdOf(index),
    formula: formulaOf(part),
    damageType: part.type as DamageType,
    dc: 15,
    ...(critical ? { criticalHit: true } : {}),
    ...(part.materials.length > 0 ? { materials: part.materials } : {}),
  }));

  // --- Report
  const damageTaken = amount - reduced;
  const persistentOnly = added.length > 0 && damageTaken === 0;
  const list = new Intl.ListFormat(locale, { type: 'conjunction' });
  const data = {
    hp: Math.abs(change),
    absorbed,
    shield: shieldDamage,
    segments: isAt ?? 0,
    persistent: list.format(persistent.map((part) => persistentText(part, locale))),
  };
  const statement: TextKey = isHealing
    ? vitals.hp === maxHp
      ? 'fullHealth'
      : 'healed'
    : maxHp === 0 || damageTaken === 0
      ? persistentOnly
        ? 'persistent'
        : 'noDamage'
      : absorbed > 0
        ? change > 0
          ? 'damagedShield'
          : 'shieldAbsorbs'
        : 'damaged';
  const shieldLeft = (shield?.hp ?? 0) - shieldDamage;
  const statements = [
    say(statement, data),
    shieldDamage > 0
      ? say(
          shieldLeft <= 0
            ? 'shieldDestroyed'
            : shieldLeft <= shield!.brokenThreshold
              ? 'shieldBreaks'
              : 'shieldDamaged',
          data,
        )
      : '',
    wasAt !== null && isAt !== null && isAt !== wasAt ? say('threshold', data) : '',
    instantDeath ? say(instantDeath) : '',
  ];

  // --- Changes
  const dies = instantDeath !== null;
  const after = dies ? { ...next, dying: 0, unconscious: false } : next;
  const nextConditions: Record<string, number | boolean> = { ...conditions };
  if (isCreature(actor)) {
    for (const slug of ['dying', 'wounded'] as const) {
      if (after[slug] > 0) nextConditions[slug] = after[slug];
      else delete nextConditions[slug];
    }
    if (after.unconscious) nextConditions['unconscious'] = true;
    else delete nextConditions['unconscious'];
  }
  if (added.length > 0) nextConditions['persistent-damage'] = true;

  const source = target.source ?? target.actor;
  const hpGone = vitals.hp - after.hp;
  const tempGone = vitals.tempHp - after.tempHp;
  const loss = (slug: 'dying' | 'wounded'): number => (Number(conditions[slug]) || 0) - after[slug];
  const tempSource = rec(rec(rec(source?.system).attributes).hp).tempSource;
  const undo: DamageUndo = {
    ...(isHealing ? { healing: true as const } : {}),
    hp: hpGone,
    temp: tempGone,
    ...(staminaLoss > 0 ? { stamina: staminaLoss } : {}),
    ...(tempGone > 0 && after.tempHp === 0 && typeof tempSource === 'string' ? { tempSource } : {}),
    ...(shieldItem && shieldDamage > 0 ? { shield: { id: shieldItem.id, damage: shieldDamage } } : {}),
    ...(added.length > 0 ? { persistent: added.map((entry) => entry.id) } : {}),
    ...(loss('dying') !== 0 ? { dying: loss('dying') } : {}),
    ...(loss('wounded') !== 0 ? { wounded: loss('wounded') } : {}),
    ...(Boolean(conditions['unconscious']) !== after.unconscious && isCreature(actor)
      ? { unconscious: Boolean(conditions['unconscious']) }
      : {}),
  };
  const canUndo = change !== 0 || shieldDamage > 0 || added.length > 0;

  return {
    applied: change,
    hpAfter: after.hp,
    instantDeath: dies,
    text: statements.filter(Boolean).join(' '),
    persistent: persistentOnly ? [] : persistent.map((part) => persistentText(part, locale)),
    details: applications.map((entry) => describeApplication(entry, locale)),
    breakdown: bonus?.breakdown ?? [],
    notes,
    warnings,
    ...(final ? {} : { inspect: inspection('damage-taken', [domain], options) }),
    undo: canUndo ? { ...undo } : null,
    ...buildPersistencePatches({
      token,
      actor: source,
      vitals: after,
      conditions: nextConditions,
      ...(staminaLoss > 0 ? { stamina: stamina!.value - staminaLoss } : {}),
      ...(added.length > 0 ? { persistent: [...readPersistentDamage(source), ...added] } : {}),
      ...(shieldItem && shieldDamage > 0 && source
        ? { items: changeShield(source.items, shieldItem.id, -shieldDamage) }
        : {}),
    }),
  };
}

/** Temporary hit points go first, then stamina, then hit points. */
function afterChange(
  vitals: VitalsState,
  change: number,
  about: { readonly stamina: number; readonly critical: boolean; readonly nonlethal: boolean; readonly falls: boolean },
): { readonly next: VitalsState; readonly staminaLoss: number } {
  if (change < 0) return { next: applyHealingToVitals(vitals, -change).vitals, staminaLoss: 0 };
  if (change === 0) return { next: vitals, staminaLoss: 0 };
  const fromTemp = Math.min(vitals.tempHp, change);
  const staminaLoss = Math.min(about.stamina, change - fromTemp);
  const rest = change - fromTemp - staminaLoss;
  const { vitals: hurt } = applyDamageToVitals({ ...vitals, tempHp: 0 }, rest, {
    isCritical: about.critical,
    nonlethal: about.nonlethal,
  });
  return {
    next: {
      ...hurt,
      tempHp: vitals.tempHp - fromTemp,
      ...(about.falls ? {} : { dying: vitals.dying, unconscious: vitals.unconscious }),
    },
    staminaLoss,
  };
}

function changeShield(items: readonly ItemDocument[], id: string, change: number): ItemDocument[] {
  return items.map((item) => {
    if (item.id !== id) return item;
    const hp = rec(item.system.hp);
    return {
      ...item,
      system: { ...item.system, hp: { ...hp, value: Math.max(0, (Number(hp.value) || 0) + change) } },
    };
  });
}

// --- Undo -----------------------------------------------------------------------------------------------

export function undoDamage(input: CombatDamageUndoInput): CombatDamageUndoResult {
  const { target, locale = 'ru' } = input;
  const token = target.token!;
  const undo = input.undo as unknown as DamageUndo;
  const source = target.source ?? target.actor;
  const vitals = readActorVitals(token, target.actor);
  const conditions: ConditionMap = conditionsOf(token, source);
  const hp = Math.max(0, Math.min(vitals.maxHp, vitals.hp + (Number(undo.hp) || 0)));
  const tempHp = Math.max(0, vitals.tempHp + (Number(undo.temp) || 0));

  const next: Record<string, number | boolean> = { ...conditions };
  for (const slug of ['dying', 'wounded'] as const) {
    const value = (Number(conditions[slug]) || 0) + (Number(undo[slug]) || 0);
    if (value > 0 && (slug !== 'dying' || hp === 0)) next[slug] = value;
    else delete next[slug];
  }
  if (undo.unconscious === true) next['unconscious'] = true;
  else if (undo.unconscious === false) delete next['unconscious'];

  const gone = new Set(undo.persistent ?? []);
  const left = readPersistentDamage(source).filter((entry) => !gone.has(entry.id));
  if (gone.size > 0 && left.length === 0) delete next['persistent-damage'];
  const stamina = defensesOf(target.actor).stamina ?? null;
  const patches: CreaturePatches = buildPersistencePatches({
    token,
    actor: source,
    vitals: { ...vitals, hp, tempHp },
    conditions: next,
    ...(undo.tempSource && tempHp > 0 ? { tempSource: undo.tempSource } : {}),
    ...(undo.stamina && stamina ? { stamina: Math.min(stamina.max, stamina.value + undo.stamina) } : {}),
    ...(gone.size > 0 ? { persistent: left } : {}),
    ...(undo.shield && source ? { items: changeShield(source.items, undo.shield.id, undo.shield.damage) } : {}),
  });
  return {
    ...patches,
    hpAfter: hp,
    message: textOf(locale)(undo.healing ? 'healingUndone' : 'damageUndone', { actor: token.name }),
  };
}

/** Shields to choose from when a creature holds more than one. */
export const blockingShields = (actor: ActorDocument, locale: Locale): ShieldOption[] =>
  readyShields(actor.items).map((item) => {
    const hardness = shieldState(item, [])?.hardness ?? 0;
    return { id: item.id, name: item.name, hint: `${locale === 'ru' ? 'Твёрдость' : 'Hardness'}: ${hardness}` };
  });
