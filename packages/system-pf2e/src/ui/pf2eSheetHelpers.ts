import {
  parseTemplateEnricher,
  shownIconsOf,
  type ActorDocument,
  type ChatCardTemplateMeta,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  MAGIC_TRADITIONS,
  PROFICIENCY_RANK_LABELS,
  RARITY_LABELS,
  SAVE_LABELS,
  type AttributeSlug,
  type MagicTradition,
  type ProficiencyRank,
  type Rarity,
  type SaveType,
} from '../constants/index.js';
import type { LinkedCondition } from '../actors/conditionState.js';
import { ACTOR_SOURCE, TRAIT_SOURCE } from '../actors/traitImmunities.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
import {
  CONDITION_CATALOG,
  CONDITION_SLUGS,
  normalizeConditionSlug,
  type ConditionSlug,
} from '../conditions/index.js';
import { formatCoins, type Coins } from '../inventory/index.js';
import { formatSignedModifier, type RollInspectionReport } from '../rules/modifiers/index.js';

export type Pf2eLocale = 'ru' | 'en';

export function pickText(locale: Pf2eLocale, ru: string, en: string): string {
  return locale === 'ru' ? ru : en;
}

/** Conditions that something keeps on the creature; with limited access the host tells them without the reason. */
export function linkedConditionsOf(
  ctx: SheetContext<ActorDocument>,
  actor: ActorDocument,
): (Pick<LinkedCondition, 'slug' | 'value'> & Partial<Pick<LinkedCondition, 'by'>>)[] {
  type Linked = readonly LinkedCondition[] | undefined;
  if (!ctx.isLimited) {
    const { linkedConditions } = (actor.system.derived ?? {}) as { linkedConditions?: Linked };
    return [...(linkedConditions ?? [])];
  }
  const token = ctx.getToken?.();
  if (token) {
    return shownIconsOf(token).flatMap(({ slug: raw, badge }) => {
      const slug = normalizeConditionSlug(raw);
      return slug ? [{ slug, value: badge ? Number(badge) : null }] : [];
    });
  }
  return [...((ctx.getRawDocument()?.system.linkedConditions as Linked) ?? [])];
}

export function formatBreakdownTooltip(report: RollInspectionReport, locale: Pf2eLocale): string {
  const parts: string[] = [];
  for (const mod of report.appliedModifiers) {
    const label = locale === 'ru' ? mod.labelRu || mod.label : mod.labelEn || mod.label;
    parts.push(`${label} ${formatSignedModifier(mod.modifier)}`);
  }
  const activeLine =
    parts.length > 0 ? parts.join(' · ') : `${formatSignedModifier(report.totalModifier)}`;
  if (report.suppressedModifiers.length === 0) {
    return `${report.formula} — ${activeLine}`;
  }
  const supParts = report.suppressedModifiers.map((m) => {
    const label = locale === 'ru' ? m.labelRu || m.label : m.labelEn || m.label;
    return `${label} ${formatSignedModifier(m.modifier)}`;
  });
  const supPrefix = locale === 'ru' ? 'Перебито' : 'Suppressed';
  return `${report.formula} — ${activeLine} | ${supPrefix}: ${supParts.join(', ')}`;
}

export { reportToSheetModifiers } from '../hud/actionRolls.js';

export function getProficiencyOptions(
  locale: Pf2eLocale,
): Array<{ value: ProficiencyRank; label: string }> {
  const ranks: ProficiencyRank[] = [0, 1, 2, 3, 4];
  return ranks.map((r) => ({
    value: r,
    label: locale === 'ru' ? PROFICIENCY_RANK_LABELS[r].ru : PROFICIENCY_RANK_LABELS[r].en,
  }));
}

export const getProficiencyLabel = (rank: ProficiencyRank, locale: Pf2eLocale): string =>
  PROFICIENCY_RANK_LABELS[rank][locale];

export function getProficiencyShort(rank: ProficiencyRank, locale: Pf2eLocale): string {
  const label = PROFICIENCY_RANK_LABELS[rank];
  return (locale === 'ru' ? label.shortRu : label.shortEn) ?? '';
}

export function getAttributeOptions(
  locale: Pf2eLocale,
): Array<{ value: AttributeSlug; label: string }> {
  return ATTRIBUTE_ABBREVIATIONS.map((slug) => ({
    value: slug,
    label: locale === 'ru' ? ATTRIBUTE_LABELS[slug].ru : ATTRIBUTE_LABELS[slug].en,
  }));
}

export function getAttributeShort(slug: AttributeSlug, locale: Pf2eLocale): string {
  const ru: Record<AttributeSlug, string> = {
    str: 'СИЛ',
    dex: 'ЛОВ',
    con: 'ВЫН',
    int: 'ИНТ',
    wis: 'МДР',
    cha: 'ХАР',
  };
  return locale === 'ru' ? ru[slug] : slug.toUpperCase();
}

export function getSaveLabel(save: SaveType, locale: Pf2eLocale): string {
  return locale === 'ru' ? SAVE_LABELS[save].ru : SAVE_LABELS[save].en;
}

export function getConditionLabel(slug: string, locale: Pf2eLocale): string {
  const spec = CONDITION_CATALOG[slug as ConditionSlug];
  if (!spec) return slug;
  return locale === 'ru' ? spec.ru : spec.en;
}

export function getConditionOptions(
  locale: Pf2eLocale,
): Array<{ value: ConditionSlug; label: string }> {
  return CONDITION_SLUGS.map((slug) => ({
    value: slug,
    label: locale === 'ru' ? CONDITION_CATALOG[slug].ru : CONDITION_CATALOG[slug].en,
  }));
}

export function getRarityLabel(rarity: Rarity, locale: Pf2eLocale): string {
  return locale === 'ru' ? RARITY_LABELS[rarity].ru : RARITY_LABELS[rarity].en;
}

export const TRADITION_DISPLAY: Record<MagicTradition, { ru: string; en: string }> = {
  arcane: { ru: 'Арканная', en: 'Arcane' },
  divine: { ru: 'Божественная', en: 'Divine' },
  occult: { ru: 'Оккультная', en: 'Occult' },
  primal: { ru: 'Природная', en: 'Primal' },
};

export function getTraditionOptions(
  locale: Pf2eLocale,
): Array<{ value: MagicTradition; label: string }> {
  return MAGIC_TRADITIONS.map((tr) => ({
    value: tr,
    label: locale === 'ru' ? TRADITION_DISPLAY[tr].ru : TRADITION_DISPLAY[tr].en,
  }));
}

export function formatCoinsLabel(coins: Partial<Coins> | undefined, locale: Pf2eLocale): string {
  return formatCoins(coins ?? {}, locale);
}

/** What gives an immunity, a weakness or a resistance: a trait, an actor type or a rule. */
export function iwrSourceLabel(source: string | undefined, locale: Pf2eLocale): string | undefined {
  if (!source) return undefined;
  if (source === `${ACTOR_SOURCE}hazard`) return locale === 'ru' ? 'Опасность' : 'Hazard';
  if (source === `${ACTOR_SOURCE}vehicle`) return locale === 'ru' ? 'Транспорт' : 'Vehicle';
  if (!source.startsWith(TRAIT_SOURCE)) return source;
  const trait = formatTraitLabel(source.slice(TRAIT_SOURCE.length), locale);
  return `${locale === 'ru' ? 'Трейт' : 'Trait'}: ${trait}`;
}

export function formatSigned(val: number): string {
  return formatSignedModifier(val);
}

export function formatActionCost(time: string | undefined, locale: Pf2eLocale): string {
  if (!time) return locale === 'ru' ? '1 действ.' : '1 act';
  const v = time.toLowerCase();
  if (v === '1' || v === 'action') return locale === 'ru' ? '1 действ.' : '1 action';
  if (v === '2') return locale === 'ru' ? '2 действ.' : '2 actions';
  if (v === '3') return locale === 'ru' ? '3 действ.' : '3 actions';
  if (v === 'reaction') return locale === 'ru' ? 'Реакция' : 'Reaction';
  if (v === 'free') return locale === 'ru' ? 'Свободное' : 'Free';
  if (v === 'passive') return locale === 'ru' ? 'Пассивное' : 'Passive';
  return time;
}

/** Extracts the first `@Template[...]` tag from an entity description into Chat Card template metadata. */
export function extractTemplateFromText(
  text: string | undefined | null,
): ChatCardTemplateMeta | null {
  if (!text) return null;
  const match = /@Template\[([^\]]+)\]/i.exec(text);
  if (!match?.[1]) return null;
  const parsed = parseTemplateEnricher(match[1]);
  return {
    t: parsed.templateType,
    distance: parsed.distance,
    width: parsed.width,
    angle: parsed.angle,
  };
}

/** New values of conditions; `null` takes one away. */
export type ConditionPatch = Readonly<Record<string, number | boolean | null>>;

export function withConditions(
  current: Readonly<Record<string, number | boolean>>,
  patch: ConditionPatch,
): Record<string, number | boolean> {
  const gone = (value: number | boolean | null): boolean =>
    value === null || value === false || (typeof value === 'number' && value <= 0);
  return Object.fromEntries(
    Object.entries({ ...current, ...patch }).filter(
      (entry): entry is [string, number | boolean] => !gone(entry[1]),
    ),
  );
}
