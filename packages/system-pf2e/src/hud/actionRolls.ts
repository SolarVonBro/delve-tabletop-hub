import type { ActorDocument, ChatCardOutcomeNote, RollCheckRef } from '@delve/shared';
import type { SheetModifierEntry, SheetRollRequest } from '@delve/sdk';
import {
  actionCheckOf,
  actionTraitsOf,
  outcomeNotesOf,
  withResultNames,
} from '../actions/actionChecks.js';
import type { CharacterDerivedData } from '../actors/index.js';
import { modifierTypeOf } from '../checks/stacking.js';
import {
  formatCheckFormula,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import {
  num,
  rec,
  sysOf,
  traitsOf,
  type HudActionContext,
  type HudLocale,
  type Pf2eActionGlyph,
} from './shared.js';
import { getStatistic, secretRollMode, type HudStatistic } from './stats.js';

/**
 * One roll of a skill or basic action (`ActionMacroHelpers.simpleRollActionCheck` of `foundryvtt/pf2e`):
 * the statistic with its modifiers, what the action adds to it, traits and the text of every result.
 * The DC of the target is added where the roll is made, see `resolveCheck`.
 */
export interface ActionRollSpec {
  /** Key in `ACTION_CHECKS`. */
  readonly action: string;
  readonly variant?: string;
  readonly label: string;
  readonly glyph?: Pf2eActionGlyph;
  readonly img?: string;
  readonly statistic: HudStatistic;
  /** Multiple attack penalty, 0 or negative. */
  readonly map?: number;
  readonly dc?: number;
  /** Replaces the texts of the action. */
  readonly notes?: readonly ChatCardOutcomeNote[];
}

export function reportToSheetModifiers(
  report: RollInspectionReport,
  locale: HudLocale,
): SheetModifierEntry[] {
  const entries = (list: RollInspectionReport['appliedModifiers'], suppressed: boolean) =>
    list.map((mod) => ({
      slug: mod.slug,
      label: (locale === 'ru' ? mod.labelRu : mod.labelEn) || mod.label,
      type: mod.type,
      modifier: mod.modifier,
      enabled: true,
      suppressed,
    }));
  return [...entries(report.appliedModifiers, false), ...entries(report.suppressedModifiers, true)];
}

/** Modifiers of a statistic; a creature without a breakdown has a single one. */
export function statisticModifiers(stat: HudStatistic, locale: HudLocale): SheetModifierEntry[] {
  if (stat.report) return reportToSheetModifiers(stat.report, locale);
  return stat.mod === 0
    ? []
    : [{ slug: stat.slug, label: stat.label, type: 'untyped', modifier: stat.mod, enabled: true }];
}

/** Bonuses of one type do not add up: the smaller one stays on the card, crossed out. */
export function withBonus(
  modifiers: readonly SheetModifierEntry[],
  bonus: SheetModifierEntry,
): SheetModifierEntry[] {
  const rival = modifiers.find((m) => !m.suppressed && m.type === bonus.type && m.modifier > 0);
  if (!rival || bonus.type === 'untyped' || bonus.modifier < 0) return [...modifiers, bonus];
  if (rival.modifier >= bonus.modifier) return [...modifiers, { ...bonus, suppressed: true }];
  return [...modifiers.map((m) => (m === rival ? { ...m, suppressed: true } : m)), bonus];
}

export const totalOf = (modifiers: readonly SheetModifierEntry[]): number =>
  modifiers.reduce((sum, m) => (m.enabled && !m.suppressed ? sum + m.modifier : sum), 0);

type BonusContext = Pick<HudActionContext, 'prepared' | 't'>;

const POTENCY = new Set(['weapon-potency', 'abp-attack-potency']);

/** Potency of the best held weapon with the trait of the maneuver (`getManeuverWeapon`). */
function weaponModifiers({ prepared, t }: BonusContext, trait: string): SheetModifierEntry[] {
  // A ranged weapon trips from afar, but with a penalty
  const traits = trait === 'trip' ? ['trip', 'ranged-trip'] : [trait];
  const fits = (list: readonly string[]): boolean => traits.some((tr) => list.includes(tr));
  const held = new Set(
    prepared.items.filter((it) => sysOf(it).carryType === 'held').map((it) => it.id),
  );
  const candidates =
    prepared.type === 'character'
      ? (prepared.system.derived as CharacterDerivedData).strikes
          .filter((s) => fits(s.traits))
          .filter(
            (s) =>
              held.has(s.itemId) ||
              !prepared.items.some((it) => it.id === s.itemId && it.type === 'weapon'),
          )
          .map((s) => ({
            name: s.name,
            traits: s.traits,
            potency: Math.max(
              0,
              ...s.inspector.appliedModifiers
                .filter((m) => POTENCY.has(m.slug))
                .map((m) => m.modifier),
            ),
          }))
      : prepared.items
          .filter((it) => it.type === 'weapon' && held.has(it.id) && fits(traitsOf(it)))
          .map((it) => ({
            name: it.name,
            traits: traitsOf(it),
            potency: num(rec(sysOf(it).runes).potency),
          }));
  const best = [...candidates].sort((a, b) => b.potency - a.potency)[0];
  if (!best) return [];
  const out: SheetModifierEntry[] = [];
  if (best.potency > 0) {
    out.push({
      slug: 'potency',
      label: `${t('Руна потенции', 'Potency')}: ${best.name}`,
      type: 'item',
      modifier: best.potency,
      enabled: true,
    });
  }
  if (best.traits.includes('ranged-trip')) {
    out.push({
      slug: 'ranged-trip',
      label: t('Дистанционная подножка', 'Ranged Trip'),
      type: 'circumstance',
      modifier: -2,
      enabled: true,
    });
  }
  return out;
}

function speedModifiers(
  { prepared, t }: BonusContext,
  speed: 'climb' | 'swim',
): SheetModifierEntry[] {
  const speeds = rec(rec(prepared.system.derived).speeds);
  if (num(speeds[speed]) <= 0) return [];
  return [
    {
      slug: `${speed}-speed`,
      label:
        speed === 'climb'
          ? t('Скорость лазания', 'Climb Speed')
          : t('Скорость плавания', 'Swim Speed'),
      type: 'circumstance',
      modifier: 4,
      enabled: true,
    },
  ];
}

export const mapModifier = (ctx: HudActionContext, penalty: number): SheetModifierEntry => ({
  slug: 'multiple-attack-penalty',
  label: ctx.t('Штраф за множественные атаки', 'Multiple Attack Penalty'),
  type: 'untyped',
  modifier: penalty,
  enabled: true,
});

function bonusesOf(ctx: BonusContext, action: string, variant?: string): SheetModifierEntry[] {
  const def = actionCheckOf(action, variant);
  return [
    ...(def?.weaponTrait ? weaponModifiers(ctx, def.weaponTrait) : []),
    ...(def?.speedBonus ? speedModifiers(ctx, def.speedBonus) : []),
  ];
}

/** What the action itself adds to the statistic: potency of the weapon, a Speed that helps. */
export const actionBonuses = (
  prepared: ActorDocument,
  { action, variant }: Pick<RollCheckRef, 'action' | 'variant'>,
  locale: HudLocale,
): Pf2eModifierInput[] =>
  bonusesOf({ prepared, t: (ru, en) => (locale === 'ru' ? ru : en) }, action, variant).map((m) => ({
    slug: m.slug ?? action,
    label: m.label,
    type: modifierTypeOf(m.type ?? 'untyped'),
    modifier: m.modifier,
  }));

/** Everything the action changes in the statistic; the card and its roll show the same number. */
export function actionModifiers(
  ctx: HudActionContext,
  spec: Pick<ActionRollSpec, 'action' | 'variant' | 'statistic' | 'map'>,
): SheetModifierEntry[] {
  let modifiers = statisticModifiers(spec.statistic, ctx.locale);
  for (const bonus of bonusesOf(ctx, spec.action, spec.variant))
    modifiers = withBonus(modifiers, bonus);
  if (spec.map) {
    modifiers.push(mapModifier(ctx, spec.map));
  }
  return modifiers;
}

const SAVES = ['fortitude', 'reflex', 'will'];

export function actionRollRequest(ctx: HudActionContext, spec: ActionRollSpec): SheetRollRequest {
  const { statistic: stat, action, variant, label } = spec;
  const def = actionCheckOf(action, variant);
  const traits = actionTraitsOf(action, variant);
  const modifiers = actionModifiers(ctx, spec);
  const check: RollCheckRef = {
    action,
    ...(variant ? { variant } : {}),
    statistic: stat.slug,
    ...(spec.map ? { map: spec.map < -5 ? 2 : 1 } : {}),
  };
  return {
    label: `${label} (${stat.label})`,
    formula: formatCheckFormula(totalOf(modifiers)),
    kind: SAVES.includes(stat.slug) ? 'save' : stat.slug === 'perception' ? 'check' : 'skill',
    modifiers,
    traits,
    dc: spec.dc,
    img: spec.img,
    actionCost: spec.glyph && spec.glyph !== 'P' ? spec.glyph : undefined,
    rollMode: traits.includes('secret') ? secretRollMode(ctx.viewer) : undefined,
    notes: withResultNames(spec.notes ?? outcomeNotesOf(def, ctx.locale), ctx.locale),
    check,
  };
}

/** Escape uses the best of the unarmed attack, Acrobatics and Athletics. */
export function escapeStatistic(prepared: ActorDocument, locale: HudLocale): HudStatistic {
  const options = ['acrobatics', 'athletics'].flatMap(
    (slug) => getStatistic(prepared, slug, locale) ?? [],
  );
  if (prepared.type === 'character') {
    const fist = (prepared.system.derived as CharacterDerivedData).strikes.find(
      (s) => s.itemId === 'unarmed-fist' || s.slug === 'fist',
    );
    if (fist) {
      options.unshift({
        slug: 'unarmed',
        label: locale === 'ru' ? 'Безоружная атака' : 'Unarmed Attack',
        mod: fist.attackModifier,
        rank: fist.proficiencyRank,
        report: fist.inspector,
      });
    }
  }
  const none: HudStatistic = { slug: 'unarmed', label: '', mod: 0, rank: null };
  return options.reduce((best, s) => (s.mod > best.mod ? s : best), options[0] ?? none);
}
