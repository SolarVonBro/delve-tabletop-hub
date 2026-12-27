import type { TokenHudViewerContext } from '@delve/sdk';
import type { ActorDocument, ItemDocument, RollCheckRef } from '@delve/shared';
import {
  calculateLevelBasedDC,
  type CharacterDerivedData,
  type FamiliarDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  type VehicleDerivedData,
} from '../actors/index.js';
import {
  MAGIC_TRADITION_LABELS,
  SAVE_LABELS,
  SKILL_DEFINITIONS,
  type SaveType,
  type SkillSlug,
} from '../constants/index.js';
import {
  resolveStatisticModifiers,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import { num, rec, type HudLocale } from './shared.js';

export interface HudStatistic {
  readonly slug: string;
  readonly mod: number;
  /** Proficiency rank 0..4, or `null` for actors without ranks. */
  readonly rank: number | null;
  readonly label: string;
  /** Where the modifier comes from; a familiar has bare numbers only. */
  readonly report?: RollInspectionReport;
  /** The DC and its parts when they are more than 10 and the modifier. */
  readonly dc?: number;
  readonly dcReport?: RollInspectionReport;
}

export const dcOfStatistic = (stat: Pick<HudStatistic, 'dc' | 'mod'>): number =>
  stat.dc ?? 10 + stat.mod;

/** A plain check of a statistic, as a click on it makes. */
export const statisticCheck = (statistic: string): RollCheckRef => ({
  action: 'statistic',
  statistic,
});

const isSave = (slug: string): slug is SaveType => slug in SAVE_LABELS;

const CLASS_DC = new Set(['class', 'class-dc', 'classdc']);
const SPELL = new Set(['spell', 'spell-attack', 'spell-dc']);

type Spellcasting = (CharacterDerivedData | NpcDerivedData)['spellcasting'][number];

const best = <T>(list: readonly T[], value: (entry: T) => number): T | undefined =>
  [...list].sort((a, b) => value(b) - value(a))[0];

/** The modifier of a statistic that is known by its DC. */
const ofDc = (
  slug: string,
  label: string,
  report: RollInspectionReport,
  extra: Partial<HudStatistic> = {},
): HudStatistic => ({
  slug,
  label,
  mod: report.totalModifier - 10,
  rank: null,
  dc: report.totalModifier,
  dcReport: report,
  ...extra,
});

/** Class and spell statistics; `undefined` = the name means something else. */
function castingStatistic(
  actor: ActorDocument,
  slug: string,
  locale: HudLocale,
  item: ItemDocument | null,
): HudStatistic | null | undefined {
  if (actor.type !== 'character' && actor.type !== 'npc') return undefined;
  const ru = locale === 'ru';
  const derived = actor.system.derived as CharacterDerivedData | NpcDerivedData;
  const entries: readonly Spellcasting[] = derived.spellcasting;
  const attack = (entry: Spellcasting): number => entry.spellAttack.totalModifier;
  const ofEntry = (entry: Spellcasting | undefined, label: string): HudStatistic | null =>
    entry
      ? ofDc(slug, label, entry.spellDC, {
          mod: entry.spellAttack.totalModifier,
          report: entry.spellAttack,
        })
      : null;
  const spellLabel = ru ? 'Заклинания' : 'Spell';
  const classLabel = ru ? 'Класс' : 'Class';
  // The spell is on the sheet: the entry it is in
  const own =
    item?.type === 'spell' ? entries.find((e) => e.entryId === item.system.entryId) : undefined;

  if (SPELL.has(slug)) {
    const by = slug === 'spell-dc' ? (e: Spellcasting) => e.spellDC.totalModifier : attack;
    return ofEntry(own ?? best(entries, by), spellLabel);
  }
  if (slug === 'counteract') {
    const report = (own ?? best(entries, (e) => e.counteract.totalModifier))?.counteract;
    if (!report) return null;
    const label = ru ? 'Нейтрализация' : 'Counteract';
    return { slug, label, mod: report.totalModifier, rank: null, report };
  }
  if (slug in MAGIC_TRADITION_LABELS) {
    const label = MAGIC_TRADITION_LABELS[slug as keyof typeof MAGIC_TRADITION_LABELS][locale];
    const known = actor.items.filter(
      (it) => it.type === 'spellcastingEntry' && it.system.tradition === slug,
    );
    return ofEntry(
      best(
        entries.filter((e) => known.some((it) => it.id === e.entryId)),
        attack,
      ),
      label,
    );
  }

  if (actor.type === 'npc') {
    if (!CLASS_DC.has(slug)) return undefined;
    // The DC of its level; elite and weak creatures have theirs changed as all others
    const { baseLevel, adjustment } = derived as NpcDerivedData;
    const dc =
      calculateLevelBasedDC(baseLevel) +
      (adjustment === 'elite' ? 2 : adjustment === 'weak' ? -2 : 0);
    return { slug, label: classLabel, mod: dc - 10, rank: null, dc };
  }
  const { classDC, classDCs } = derived as CharacterDerivedData;
  if (slug === 'class-spell') {
    const spell = ofEntry(best(entries, attack), spellLabel);
    const ofClass = ofDc(slug, classLabel, classDC);
    return spell && spell.mod > ofClass.mod ? spell : ofClass;
  }
  if (CLASS_DC.has(slug)) {
    return ofDc(slug, classLabel, classDC, { rank: classDCs.find((dc) => dc.primary)?.rank ?? 0 });
  }
  // By the name of the class or of the archetype
  const named = classDCs.find((dc) => dc.slug === slug);
  if (named)
    return ofDc(slug, ru ? named.labelRu : named.labelEn, named.report, { rank: named.rank });
  if (slug === 'base-spellcasting') {
    const { rank, bonus: mod } = (derived as CharacterDerivedData).baseSpellcasting;
    return { slug, label: spellLabel, mod, rank };
  }
  return specialStatistic(actor, slug, locale, item);
}

/** A statistic that a rule has made (`SpecialStatistic`): impulses, deviant abilities, scrolls of a thaumaturge. */
function specialStatistic(
  actor: ActorDocument,
  slug: string,
  locale: HudLocale,
  item: ItemDocument | null,
): HudStatistic | undefined {
  const { synthetics, abilities, domainModifiers, rollOptions } = actor.system
    .derived as CharacterDerivedData;
  const special = synthetics.specialStatistics.find((it) => it.slug === slug);
  if (!special) return undefined;
  const label = locale === 'ru' ? special.labelRu : special.labelEn;
  // One that names itself would go round in circles
  const base =
    special.extends && special.extends !== slug
      ? getStatistic(actor, special.extends, locale, item)
      : null;
  const selector = special.type === 'attack-roll' ? `${slug}-attack-roll` : slug;
  const extra = (domainModifiers.get(selector) ?? []) as readonly Pf2eModifierInput[];
  const own = resolveStatisticModifiers(selector, label, extra, new Set(rollOptions), {
    captureTraces: false,
  }).totalModifier;
  const mod =
    (base?.mod ?? 0) +
    (special.attribute && !base ? abilities[special.attribute] : 0) +
    (special.baseModifier?.mod ?? 0) +
    (special.baseModifier?.check ?? 0);
  return {
    slug,
    label,
    mod: mod + own,
    rank: base?.rank ?? null,
    ...(base?.report && own === 0 ? { report: base.report } : {}),
    ...(base ? { dc: dcOfStatistic(base), dcReport: base.dcReport } : {}),
  };
}

/**
 * Resolves a statistic of a PREPARED actor by its name (`Actor#getStatistic`): perception, saves, skills,
 * lores, armor, class and spells. `item`: the spell whose own entry counts.
 */
export function getStatistic(
  actor: ActorDocument,
  slug: string,
  locale: HudLocale,
  item: ItemDocument | null = null,
): HudStatistic | null {
  const ru = locale === 'ru';
  const derived = actor.system.derived;
  if (!derived) return null;
  if (slug === 'ac' || slug === 'armor') {
    const { ac } = derived as { ac?: RollInspectionReport };
    return ac && typeof ac === 'object' ? ofDc('ac', ru ? 'КБ' : 'AC', ac) : null;
  }
  const casting = castingStatistic(actor, slug, locale, item);
  if (casting !== undefined) return casting;
  const def = SKILL_DEFINITIONS[slug as SkillSlug] as
    { ru: string; en: string; attribute: string } | undefined;
  const label = isSave(slug)
    ? ru
      ? SAVE_LABELS[slug].ru
      : SAVE_LABELS[slug].en
    : slug === 'perception'
      ? ru
        ? 'Внимание'
        : 'Perception'
      : def
        ? ru
          ? def.ru
          : def.en
        : slug;

  if (actor.type === 'character') {
    const d = derived as CharacterDerivedData;
    if (slug === 'perception') {
      return {
        slug,
        mod: d.perception.totalModifier,
        rank: d.ranks.perception,
        label,
        report: d.perception,
      };
    }
    if (isSave(slug)) {
      return {
        slug,
        mod: d.saves[slug].totalModifier,
        rank: d.ranks[slug],
        label,
        report: d.saves[slug],
      };
    }
    const lore = d.loreSkills.find((l) => l.slug === slug);
    if (lore) {
      return {
        slug,
        mod: lore.totalModifier,
        rank: num(lore.rank, 1),
        label: ru ? lore.labelRu : lore.labelEn,
        report: lore.inspector,
      };
    }
    const skill = d.skills[slug as SkillSlug] as
      CharacterDerivedData['skills'][SkillSlug] | undefined;
    if (!skill) return null;
    return {
      slug,
      mod: skill.totalModifier,
      rank: skill.rank,
      label,
      report: skill.inspector,
    };
  }

  if (actor.type === 'npc') {
    const d = derived as NpcDerivedData;
    if (slug === 'perception')
      return { slug, mod: d.perception.totalModifier, rank: null, label, report: d.perception };
    if (isSave(slug)) {
      return { slug, mod: d.saves[slug].totalModifier, rank: null, label, report: d.saves[slug] };
    }
    const skill = d.skills[slug];
    if (skill) {
      return {
        slug,
        mod: skill.totalModifier,
        rank: null,
        label: def ? label : (ru ? d.skillInfo[slug]?.labelRu : d.skillInfo[slug]?.labelEn) || slug,
        report: skill,
      };
    }
    // The creature uses its attribute for a skill the stat block does not name
    const other = d.otherSkills[slug as SkillSlug];
    return other ? { slug, mod: other.totalModifier, rank: null, label, report: other } : null;
  }

  if (actor.type === 'hazard') {
    const d = derived as HazardDerivedData;
    if (slug === 'stealth') {
      return d.stealth
        ? { slug, mod: d.stealth.totalModifier, rank: null, label, report: d.stealth }
        : null;
    }
    if (isSave(slug)) {
      const save = d.saves[slug];
      return save ? { slug, mod: save.totalModifier, rank: null, label, report: save } : null;
    }
    return null;
  }

  // A vehicle has Fortitude with full breakdown (including Broken -2 & Rule Elements)
  if (actor.type === 'vehicle') {
    const d = derived as Partial<VehicleDerivedData>;
    if (slug === 'fortitude') {
      if (d.fortitudeReport) {
        return {
          slug,
          mod: d.fortitudeReport.totalModifier,
          rank: null,
          label,
          report: d.fortitudeReport,
        };
      }
      if (typeof d.fortitude === 'number') {
        return { slug, mod: d.fortitude, rank: null, label };
      }
    }
    const mod = isSave(slug) ? rec(rec(actor.system.attributes).saves)[slug] : undefined;
    return typeof mod === 'number' ? { slug, mod, rank: null, label } : null;
  }

  if (actor.type === 'familiar') {
    const d = derived as FamiliarDerivedData;
    if (slug === 'perception') {
      return { slug, mod: d.perception.totalModifier, rank: null, label, report: d.perception };
    }
    if (isSave(slug)) {
      return { slug, mod: d.saves[slug].totalModifier, rank: null, label, report: d.saves[slug] };
    }
    if (slug === 'attack-roll') {
      return {
        slug,
        mod: d.attack.totalModifier,
        rank: null,
        label: ru ? 'Проверка атаки' : 'Attack Roll',
        report: d.attack,
      };
    }
    if (!def) return null;
    const skill = d.skills[slug as SkillSlug];
    return { slug, mod: skill.totalModifier, rank: null, label, report: skill };
  }
  return null;
}

/** Who sees a roll with the Secret trait (`check.ts`); the setting makes it an ordinary roll. */
export const secretRollMode = (
  viewer: Pick<TokenHudViewerContext, 'isGm' | 'getSetting'>,
): 'gmroll' | 'blindroll' | undefined =>
  viewer.getSetting?.('metagameSecretChecks') === true
    ? undefined
    : viewer.isGm
      ? 'gmroll'
      : 'blindroll';
