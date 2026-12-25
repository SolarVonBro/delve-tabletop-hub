import { iwrLabel, type IwrImmunity, type IwrProfile } from '../damage/iwr.js';
import type { ActorDocument, TokenDocument } from '@delve/shared';
import type { TokenHudInfoBadge, TokenHudModel, TokenHudStatPill } from '@delve/sdk';
import { SAVE_TYPES, languageLabel } from '../constants/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import type { HudLocale } from './shared.js';
import { getStatistic, statisticCheck } from './stats.js';

/** Statistic pills, speeds, IWR and info badges shared by the HUD models of every actor type. */

export const STAT_VISUALS = {
  fortitude: { icon: 'castle', color: '#6fd492' },
  reflex: { icon: 'zap', color: '#f0b85a' },
  will: { icon: 'sparkles', color: '#b88cff' },
  perception: { icon: 'eye', color: '#e6c87a' },
  stealth: { icon: 'eye-off', color: '#72b8e8' },
  athletics: { icon: 'hand', color: '#e8866e' },
} as const;

export function dispositionToAlliance(
  disposition: TokenDocument['disposition'],
): 'party' | 'opposition' | 'neutral' {
  if (disposition === 'friendly') return 'party';
  if (disposition === 'hostile') return 'opposition';
  return 'neutral';
}

export function formatInspectorTooltip(
  label: string,
  total: number,
  modifiers: readonly {
    labelRu?: string;
    labelEn?: string;
    label: string;
    modifier: number;
    enabled?: boolean;
  }[],
  locale: 'ru' | 'en',
): string {
  const parts = modifiers
    .filter((m) => m.enabled !== false && m.modifier !== 0)
    .map(
      (m) =>
        `${locale === 'ru' ? (m.labelRu ?? m.label) : (m.labelEn ?? m.label)} ${formatSignedModifier(m.modifier)}`,
    );
  return parts.length > 0 ? `${label} ${total} (${parts.join(', ')})` : `${label} ${total}`;
}

export function buildSpeedsList(
  rawSpeeds: Record<string, unknown> | undefined,
  locale: 'ru' | 'en',
): Array<{ type: string; label: string; value: number }> {
  if (!rawSpeeds) return [];
  const isRu = locale === 'ru';
  const labels: Record<string, string> = {
    land: isRu ? 'Пешком' : 'Land',
    fly: isRu ? 'Полёт' : 'Fly',
    swim: isRu ? 'Плавание' : 'Swim',
    climb: isRu ? 'Лазание' : 'Climb',
    burrow: isRu ? 'Копание' : 'Burrow',
  };
  const out: Array<{ type: string; label: string; value: number }> = [];
  for (const key of ['land', 'fly', 'swim', 'climb', 'burrow']) {
    const val = Number(rawSpeeds[key] ?? 0);
    if (Number.isFinite(val) && val > 0) {
      out.push({ type: key, label: labels[key]!, value: val });
    }
  }
  return out;
}

export function formatIwrList(
  iwr: Partial<IwrProfile> | undefined,
  locale: 'ru' | 'en',
): TokenHudModel['iwr'] {
  const names = (entries: readonly IwrImmunity[] | undefined): string[] =>
    (entries ?? []).map((entry) => iwrLabel(entry, locale));
  const immunities = names(iwr?.immunities);
  const weaknesses = names(iwr?.weaknesses);
  const resistances = names(iwr?.resistances);
  if (immunities.length + weaknesses.length + resistances.length === 0) return null;
  return { immunities, weaknesses, resistances };
}

export function buildInfoBadges(
  actor: ActorDocument,
  iwr: TokenHudModel['iwr'],
  sensesList: readonly string[],
  locale: 'ru' | 'en',
): TokenHudInfoBadge[] {
  const isRu = locale === 'ru';
  const sys = actor.system as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const { languages: ofCharacter } = (sys.derived ?? {}) as { languages?: { known?: unknown[] } };
  const rawLangs = ofCharacter?.known ?? details.languages;
  const written: unknown[] = Array.isArray(rawLangs)
    ? rawLangs
    : ((rawLangs as { value?: unknown[] } | undefined)?.value ?? []);
  const langs = written.map((language) => languageLabel(String(language), locale));

  return [
    {
      id: 'languages',
      label: isRu ? 'Языки' : 'Languages',
      icon: 'message-square',
      active: langs.length > 0,
      tooltip:
        langs.length > 0
          ? `${isRu ? 'Языки' : 'Languages'}: ${langs.join(', ')}`
          : isRu
            ? 'Языки: —'
            : 'Languages: —',
    },
    {
      id: 'senses',
      label: isRu ? 'Чувства' : 'Senses',
      icon: 'eye',
      active: sensesList.length > 0,
      tooltip:
        sensesList.length > 0
          ? `${isRu ? 'Чувства' : 'Senses'}: ${sensesList.join(', ')}`
          : isRu
            ? 'Чувства: обычные'
            : 'Senses: normal',
    },
    {
      id: 'immunities',
      label: isRu ? 'Иммунитеты' : 'Immunities',
      icon: 'shield-check',
      active: Boolean(iwr?.immunities.length),
      tooltip: iwr?.immunities.length
        ? `${isRu ? 'Иммунитеты' : 'Immunities'}: ${iwr.immunities.join(', ')}`
        : isRu
          ? 'Иммунитеты: нет'
          : 'Immunities: none',
    },
    {
      id: 'resistances',
      label: isRu ? 'Сопротивления' : 'Resistances',
      icon: 'shield',
      active: Boolean(iwr?.resistances.length),
      tooltip: iwr?.resistances.length
        ? `${isRu ? 'Сопротивления' : 'Resistances'}: ${iwr.resistances.join(', ')}`
        : isRu
          ? 'Сопротивления: нет'
          : 'Resistances: none',
    },
    {
      id: 'weaknesses',
      label: isRu ? 'Слабости' : 'Weaknesses',
      icon: 'heart-pulse',
      active: Boolean(iwr?.weaknesses.length),
      tooltip: iwr?.weaknesses.length
        ? `${isRu ? 'Слабости' : 'Weaknesses'}: ${iwr.weaknesses.join(', ')}`
        : isRu
          ? 'Слабости: нет'
          : 'Weaknesses: none',
    },
  ];
}

const SHORT_LABELS: Record<
  keyof typeof STAT_VISUALS,
  { readonly ru: string; readonly en: string }
> = {
  fortitude: { ru: 'Стойк', en: 'Fort' },
  reflex: { ru: 'Реакц', en: 'Ref' },
  will: { ru: 'Воля', en: 'Will' },
  perception: { ru: 'Вним', en: 'Per' },
  stealth: { ru: 'Скрыт', en: 'Stl' },
  athletics: { ru: 'Атлет', en: 'Ath' },
};

/** Clickable pill for a flat statistic (hazards, vehicles, familiars). */
export function flatStatPill(
  slug: keyof typeof STAT_VISUALS,
  mod: number,
  label: string,
  locale: HudLocale,
  tooltip?: string,
): TokenHudStatPill {
  const isSave = (SAVE_TYPES as readonly string[]).includes(slug);
  return {
    id: isSave ? `save-${slug}` : slug === 'perception' ? slug : `skill-${slug}`,
    label,
    shortLabel: SHORT_LABELS[slug][locale],
    value: formatSignedModifier(mod),
    formula: formatCheckFormula(mod),
    kind: isSave ? 'save' : slug === 'perception' ? 'check' : 'skill',
    check: statisticCheck(slug),
    icon: STAT_VISUALS[slug].icon,
    color: STAT_VISUALS[slug].color,
    clickable: true,
    tooltip,
  };
}

/** The same pill resolved from the prepared actor. */
export function statisticPill(
  actor: ActorDocument,
  slug: keyof typeof STAT_VISUALS,
  locale: HudLocale,
): TokenHudStatPill | null {
  const stat = getStatistic(actor, slug, locale);
  return stat ? flatStatPill(slug, stat.mod, stat.label, locale) : null;
}
