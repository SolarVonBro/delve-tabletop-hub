import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import {
  compendiumHtmlToText,
  formatTraitLabel,
  normalizeCastingTime,
  parseCastingTimeKey,
  resolveHazardStealthDc,
} from '../compendium/index.js';
import {
  CREATURE_SIZE_DATA,
  DAMAGE_TYPE_LABELS,
  MAGIC_TRADITION_LABELS,
  RARITY_LABELS,
  SAVE_TYPES,
  SPEED_LABELS,
  SPEED_TYPES,
  SPELL_PASSIVE_DEFENSES,
  type CreatureSize,
  type DamageType,
  type MagicTradition,
  type Rarity,
  type SaveType,
  type SpellPassiveDefense,
  type SpeedType,
} from '../constants/index.js';
import { areaLabel, spellDefense, spellDuration, spellTerms } from '../magic/index.js';
import { formatSignedModifier } from '../rules/modifiers/index.js';
import {
  ACTION_CATEGORY_LABELS,
  CREATURE_SIZE_LABELS,
  SPELL_AREA_LABELS,
  formatPriceCompact,
} from './compendiumBrowserConfig.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from './i18n/pf2eUiMessages.js';

type Locale = 'ru' | 'en';
type Raw = Record<string, unknown>;

/** One compact stat chip: labels stay in the UI language, values follow content language. */
export interface CompendiumCardStat {
  readonly id: string;
  readonly labelKey: string;
  readonly value: string;
  readonly title?: string;
}

export interface CompendiumCardLocale {
  readonly ui: Locale;
  readonly content: Locale;
}

const MESSAGES: Readonly<Record<Locale, unknown>> = {
  ru: pf2eUiMessagesRu,
  en: pf2eUiMessagesEn,
};

const PHYSICAL_WITHOUT_COMMON: ReadonlySet<string> = new Set([
  'spell',
  'npc',
  'hazard',
  'weapon',
  'armor',
  'shield',
  'feat',
  'action',
  'condition',
  'effect',
]);

function rec(value: unknown): Raw {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function interpolate(template: string, vars: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (full, key: string) => {
    const value = vars[key];
    return value === undefined ? full : String(value);
  });
}

/** Existing UI message dictionaries, used for values whose language is the content language. */
function cardMessage(locale: Locale, path: string): string {
  let current = MESSAGES[locale];
  for (const part of path.split('.')) {
    const holder = rec(current);
    current = holder[part];
  }
  return typeof current === 'string' ? current : '';
}

function pluralForm(count: number, locale: Locale): 'one' | 'few' | 'many' {
  if (locale !== 'ru') return count === 1 ? 'one' : 'many';
  const mod10 = Math.abs(count) % 10;
  const mod100 = Math.abs(count) % 100;
  if (mod10 === 1 && mod100 !== 11) return 'one';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
  return 'many';
}

/** Casting/action time in the content language (`2`, `reaction`, `10 minutes`, `1 to 3`). */
export function formatCardCastingTime(raw: string, locale: Locale): string {
  const value = raw.trim();
  if (!value) return '';
  const key = normalizeCastingTime(value);
  if (!key) return spellTerms(value, locale) || value;
  const parsed = parseCastingTimeKey(key);
  if (parsed.kind === 'special') {
    return cardMessage(locale, `pf2e.browser.castingTime.${parsed.special}`) || value;
  }
  if (parsed.kind === 'duration') {
    const unit = cardMessage(
      locale,
      `pf2e.browser.castingTime.units.${parsed.unit}.${pluralForm(parsed.to, locale)}`,
    );
    if (parsed.connector === 'to') {
      const template = cardMessage(locale, 'pf2e.browser.castingTime.rangeTo');
      return template ? interpolate(template, { from: parsed.from, to: parsed.to, unit }) : value;
    }
    if (parsed.connector === 'or') {
      const template = cardMessage(locale, 'pf2e.browser.castingTime.rangeOr');
      return template ? interpolate(template, { from: parsed.from, to: parsed.to, unit }) : value;
    }
    const template = cardMessage(locale, 'pf2e.browser.castingTime.value');
    if (template && unit) return interpolate(template, { n: parsed.from, unit });
    return value;
  }
  return spellTerms(value, locale) || value;
}

export function formatCardRarity(rarity: string, locale: Locale): string {
  const label = RARITY_LABELS[rarity as Rarity];
  return label?.[locale] ?? rarity;
}

export function formatCardTradition(tradition: string, locale: Locale): string {
  const label = MAGIC_TRADITION_LABELS[tradition as MagicTradition];
  return label?.[locale] ?? formatTraitLabel(tradition, locale);
}

export function formatCardSize(size: unknown, locale: Locale): string | undefined {
  const slug = text(size);
  if (!slug) return undefined;
  const pair = CREATURE_SIZE_LABELS[slug as CreatureSize];
  if (pair) return pair[locale];
  const fallback = CREATURE_SIZE_DATA[slug as CreatureSize];
  return fallback?.[locale] ?? slug;
}

export function formatCardDamageType(slug: unknown, locale: Locale): string {
  const value = text(slug);
  if (!value) return '';
  const label = DAMAGE_TYPE_LABELS[value as DamageType];
  if (label) return label[locale];
  const trait = formatTraitLabel(value, locale);
  return trait || value;
}

export function formatCardBulk(bulk: unknown, locale: Locale): string | undefined {
  if (bulk === undefined || bulk === null) return undefined;
  if (bulk === '-' || bulk === '—') {
    return (
      cardMessage(locale, 'pf2e.itemSheet.bulkNegligible') ||
      (locale === 'ru' ? 'Незначительная' : 'Negligible')
    );
  }
  if (bulk === 'L' || bulk === 'Л') {
    return (
      cardMessage(locale, 'pf2e.itemSheet.bulkLight') || (locale === 'ru' ? 'Лёгкая' : 'Light')
    );
  }
  if (typeof bulk === 'number') {
    return Number.isFinite(bulk) ? String(bulk) : undefined;
  }
  const raw = text(bulk);
  return raw || undefined;
}

function feetText(n: number, locale: Locale): string {
  const template =
    cardMessage(locale, 'pf2e.common.feet') || (locale === 'ru' ? '{n} фт' : '{n} ft');
  return interpolate(template, { n });
}

function formatSpeedText(speed: Raw, locale: Locale): string | undefined {
  const present = SPEED_TYPES.map((type) => ({
    type,
    value: finiteNumber(speed[type]),
  })).filter(
    (entry): entry is { type: SpeedType; value: number } =>
      entry.value !== undefined && entry.value > 0,
  );
  if (present.length === 0) return undefined;
  if (present.length === 1 && present[0]!.type === 'land') {
    return feetText(present[0]!.value, locale);
  }
  return present
    .map(({ type, value }) => `${SPEED_LABELS[type][locale]} ${feetText(value, locale)}`)
    .join(', ');
}

function formatSave(save: unknown): string {
  const value = finiteNumber(save);
  return value === undefined ? '—' : formatSignedModifier(value);
}

function formatWeaponDamage(damage: Raw, locale: Locale): string | undefined {
  const dice = finiteNumber(damage.dice);
  if (dice === undefined || dice <= 0) return undefined;
  const die = text(damage.die);
  const diceText = die ? `${Math.trunc(dice)}${die}` : `${Math.trunc(dice)}`;
  const type = formatCardDamageType(damage.damageType, locale);
  return type ? `${diceText} ${type}` : diceText;
}

function formatBadge(badge: Raw): string {
  const type = text(badge.type);
  if (!type) return '';
  const value = finiteNumber(badge.value);
  if (type === 'formula') {
    const formula = text(badge.formula);
    if (formula) return formula;
  }
  const labels = Array.isArray(badge.labels)
    ? badge.labels.filter((item): item is string => typeof item === 'string')
    : [];
  const index = value === undefined ? 0 : Math.trunc(value) - 1;
  const chosen = index >= 0 ? labels[index]?.trim() : undefined;
  if (chosen) return chosen;
  if (value !== undefined) return String(value);
  return '';
}

function formatDefense(sys: Raw, locale: Locale): string {
  const passiveRaw = text(sys.defensePassive);
  const passive = (SPELL_PASSIVE_DEFENSES as readonly string[]).includes(passiveRaw)
    ? (passiveRaw as SpellPassiveDefense)
    : null;
  const saveRaw = text(sys.defenseSave);
  const save = (SAVE_TYPES as readonly string[]).includes(saveRaw) ? (saveRaw as SaveType) : null;
  if (!passive && !save) return '';
  return spellDefense(
    {
      defensePassive: passive,
      defenseSave: save,
      basicSave: sys.basicSave === true,
    },
    locale,
  );
}

function addCommonPhysicalStats(
  out: CompendiumCardStat[],
  entry: Pf2eCompendiumEntry,
  sys: Raw,
  locale: Locale,
): void {
  const hardness = finiteNumber(sys.hardness);
  if (hardness !== undefined && hardness > 0) {
    out.push({ id: 'hardness', labelKey: 'pf2e.common.hardness', value: String(hardness) });
  }
  const price =
    typeof entry.priceCp === 'number' && Number.isFinite(entry.priceCp) && entry.priceCp > 0
      ? formatPriceCompact(entry.priceCp, locale)
      : '';
  if (price) out.push({ id: 'price', labelKey: 'pf2e.browser.price', value: price });
  const bulk = formatCardBulk(sys.bulk, locale);
  if (bulk !== undefined) {
    out.push({ id: 'bulk', labelKey: 'pf2e.browser.bulk', value: bulk });
  }
}

/**
 * Builds the compact preview stats of an entry.
 *
 * System labels (`labelKey`) are translated by the UI language in the component; every value that
 * belongs to the document follows the content language. Missing data never turns into `0`, `—`
 * values that imply a fact, `undefined`, `null` or `NaN`.
 */
export function buildCompendiumCardStats(
  entry: Pf2eCompendiumEntry,
  locale: CompendiumCardLocale,
): CompendiumCardStat[] {
  if (entry.partial) return [];
  const content = locale.content;
  const sys = rec(entry.system);
  const out: CompendiumCardStat[] = [];

  if (entry.category === 'spell') {
    const time = text(sys.time);
    if (time) {
      const value = formatCardCastingTime(time, content);
      if (value) out.push({ id: 'castTime', labelKey: 'pf2e.browser.castTime', value });
    }
    const range = text(sys.range);
    if (range) {
      out.push({
        id: 'range',
        labelKey: 'pf2e.browser.range',
        value: spellTerms(range, content) || range,
      });
    }
    const area = rec(sys.area);
    const areaType = text(area.type);
    if (areaType in SPELL_AREA_LABELS) {
      const typedArea = areaType as keyof typeof SPELL_AREA_LABELS;
      const areaValue = finiteNumber(area.value);
      const value =
        areaValue !== undefined && areaValue > 0
          ? areaLabel({ type: typedArea, value: Math.trunc(areaValue) }, content)
          : SPELL_AREA_LABELS[typedArea][content];
      if (value) out.push({ id: 'area', labelKey: 'pf2e.browser.area', value });
    }
    const defense = formatDefense(sys, content);
    if (defense) out.push({ id: 'defense', labelKey: 'pf2e.browser.defense', value: defense });
    const duration = text(sys.duration);
    const sustained = sys.sustained === true;
    if (duration || sustained) {
      const value = spellDuration({ duration, sustained }, content);
      if (value) out.push({ id: 'duration', labelKey: 'pf2e.browser.duration', value });
    }
  } else if (entry.category === 'npc') {
    const attrs = rec(sys.attributes);
    const hp = rec(attrs.hp);
    const saves = rec(attrs.saves);
    const ac = finiteNumber(attrs.ac);
    if (ac !== undefined) out.push({ id: 'ac', labelKey: 'pf2e.common.ac', value: String(ac) });
    const maxHp = finiteNumber(hp.max);
    if (maxHp !== undefined) {
      out.push({ id: 'hp', labelKey: 'pf2e.common.hp', value: String(maxHp) });
    }
    const perception = finiteNumber(attrs.perception);
    if (perception !== undefined) {
      out.push({
        id: 'perception',
        labelKey: 'pf2e.common.perceptionShort',
        value: formatSignedModifier(perception),
      });
    }
    const saveValues = SAVE_TYPES.map((type) => saves[type]);
    if (saveValues.some((value) => finiteNumber(value) !== undefined)) {
      out.push({
        id: 'saves',
        labelKey: 'pf2e.browser.saves',
        value: saveValues.map(formatSave).join(' / '),
      });
    }
    const speed = formatSpeedText(rec(attrs.speed), content);
    if (speed) out.push({ id: 'speed', labelKey: 'pf2e.browser.speed', value: speed });
    const traitSize = rec(sys.traits).size;
    const rawSize =
      text(entry.facets?.size) ||
      (typeof traitSize === 'string' ? traitSize : text(rec(traitSize).value));
    const size = formatCardSize(rawSize, content);
    if (size) out.push({ id: 'size', labelKey: 'pf2e.browser.size', value: size });
  } else if (entry.category === 'hazard') {
    const attrs = rec(sys.attributes);
    const hp = rec(attrs.hp);
    const details = rec(sys.details);
    const stealth = rec(attrs.stealth);
    const isComplex =
      typeof entry.facets?.isComplex === 'boolean'
        ? entry.facets.isComplex
        : typeof details.isComplex === 'boolean'
          ? details.isComplex
          : undefined;
    if (isComplex !== undefined) {
      out.push({
        id: 'hazardKind',
        labelKey: 'pf2e.hazard.hazard',
        value: cardMessage(content, isComplex ? 'pf2e.hazard.complex' : 'pf2e.hazard.simple'),
      });
    }
    const stealthDc = resolveHazardStealthDc(entry.facets?.stealthDc, stealth);
    if (stealthDc !== undefined) {
      const detailsText = compendiumHtmlToText(text(stealth.details));
      out.push({
        id: 'stealthDc',
        labelKey: 'pf2e.browser.stealthDc',
        value: String(stealthDc),
        ...(detailsText ? { title: detailsText } : {}),
      });
    }
    const ac = finiteNumber(attrs.ac);
    if (ac !== undefined && ac > 0) {
      out.push({ id: 'ac', labelKey: 'pf2e.common.ac', value: String(ac) });
    }
    const hardness = finiteNumber(attrs.hardness);
    if (hardness !== undefined && hardness > 0) {
      out.push({ id: 'hardness', labelKey: 'pf2e.common.hardness', value: String(hardness) });
    }
    const maxHp = finiteNumber(hp.max);
    if (maxHp !== undefined && maxHp > 0) {
      out.push({ id: 'hp', labelKey: 'pf2e.common.hp', value: String(maxHp) });
    }
  } else if (entry.category === 'weapon') {
    const damage = rec(sys.damage);
    const damageText = formatWeaponDamage(damage, content);
    if (damageText) {
      out.push({ id: 'damage', labelKey: 'pf2e.common.damage', value: damageText });
    }
    addCommonPhysicalStats(out, entry, sys, content);
  } else if (entry.category === 'armor' || entry.category === 'shield') {
    const acBonus = finiteNumber(sys.acBonus);
    if (acBonus !== undefined) {
      out.push({
        id: 'acBonus',
        labelKey: 'pf2e.common.ac',
        value: formatSignedModifier(acBonus),
      });
    }
    addCommonPhysicalStats(out, entry, sys, content);
  } else if (entry.category === 'feat') {
    const prereqs = Array.isArray(sys.prerequisites)
      ? sys.prerequisites
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    if (prereqs.length > 0) {
      out.push({
        id: 'prerequisites',
        labelKey: 'pf2e.browser.prerequisites',
        value: prereqs.join('; '),
      });
    }
  } else if (entry.category === 'action') {
    const actionType = text(sys.actionType);
    const actionsCount = finiteNumber(sys.actions);
    let cost = '';
    if (actionType === 'reaction' || actionType === 'free') {
      cost = formatCardCastingTime(actionType, content);
    } else if (actionType === 'passive') {
      cost = cardMessage(content, 'pf2e.itemSheet.actionTypes.passive') || actionType;
    } else if (actionsCount !== undefined && actionsCount > 0) {
      cost = formatCardCastingTime(String(Math.trunc(actionsCount)), content);
    } else if (actionType === 'action') {
      cost = cardMessage(content, 'pf2e.itemSheet.actionTypes.action') || actionType;
    }
    if (cost) out.push({ id: 'actionCost', labelKey: 'pf2e.browser.actionCost', value: cost });
    const category = text(sys.category);
    if (category) {
      const label = ACTION_CATEGORY_LABELS[category]?.[content];
      out.push({
        id: 'actionCategory',
        labelKey: 'pf2e.browser.actionCategory',
        value: label ?? category,
      });
    }
  } else if (entry.category === 'condition') {
    const value = rec(sys.value);
    const amount = finiteNumber(value.value);
    if (value.isValued === true && amount !== undefined) {
      out.push({
        id: 'conditionValue',
        labelKey: 'pf2e.itemSheet.affliction.conditionValue',
        value: String(amount),
      });
    }
  } else if (entry.category === 'effect') {
    const badgeText = formatBadge(rec(sys.badge));
    if (badgeText) {
      out.push({ id: 'effectBadge', labelKey: 'pf2e.browser.badge', value: badgeText });
    }
  } else if (!PHYSICAL_WITHOUT_COMMON.has(entry.category)) {
    addCommonPhysicalStats(out, entry, sys, content);
  }

  return out;
}
