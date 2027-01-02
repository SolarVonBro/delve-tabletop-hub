import type {
  DamageFormulaResolution,
  TextDamageLink,
  TextLink,
  TextLinkViewer,
  TextSource,
} from '@delve/sdk';
import {
  createDocument,
  resolveFormulaData,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import type { NpcDerivedData } from '../actors/index.js';
import { persistentImageOf } from '../combat/persistentDamage.js';
import { DAMAGE_TYPES } from '../constants/index.js';
import {
  DAMAGE_MATERIALS,
  adjustDamage,
  alterBase,
  applyDamageRules,
  createDamageFormula,
  damageModifierOf,
  describeDamage,
  parseTextDamage,
  type BaseDamage,
  type DamageMaterial,
  type DamageParts,
  type DamageRules,
} from '../damage/index.js';
import { itemOptions, mergedTraits, optionsOfLink } from '../hud/checkLinks.js';
import { normalizePreciousMaterial } from '../inventory/index.js';
import { resolveDeferredValues } from '../rules/elements/index.js';
import { derivedOf } from './context.js';
import { rollDataOf, slugOfItem } from './rollData.js';

/** `@Damage[(@actor.level)d6[fire]|traits:…]` of a text (`augmentInlineDamageRoll`). */

type Locale = 'ru' | 'en';
type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};

/** A text that belongs to nobody still has damage. */
export const NO_CREATURE: ActorDocument = createDocument('Actor', { name: 'text', type: 'text' });

const wordsOf = (text: string | undefined): string[] =>
  (text ?? '').split(',').flatMap((word) => word.trim() || []);

/** Materials the damage of an item counts as: that of a weapon, or those a consumable lists. */
function materialEffectsOf(item: ItemDocument | null | undefined): DamageMaterial[] {
  const { type, effects } = (item?.system.material ?? {}) as { type?: unknown; effects?: unknown };
  const listed = [
    ...(Array.isArray(effects) ? effects : []),
    normalizePreciousMaterial(type as string),
  ];
  return DAMAGE_MATERIALS.filter((slug) => listed.includes(slug));
}

const DOMAIN = /^[a-z][-a-z0-9]+-damage$/;

/** The damage formula of a link resolved against the creature and item that the text belongs to. */
export function resolveDamageFormula(
  link: Pick<TextLink, 'params' | 'item' | 'rank' | 'actorIncomplete' | 'itemIncomplete'>,
  actor: ActorDocument | null,
  dataOverride?: Raw,
): DamageFormulaResolution {
  const formula = (link.params['value'] ?? '').trim();
  if (!formula) return { status: 'unsupported', reason: 'empty-formula' };
  const data =
    dataOverride ??
    rollDataOf(
      link.actorIncomplete ? null : actor,
      link.itemIncomplete ? null : (link.item ?? null),
      link.rank,
    );
  const resolved = resolveFormulaData(formula, data);
  if (resolved.status !== 'resolved') {
    return { status: 'missing-context', missing: resolved.missing };
  }
  const read = parseTextDamage(resolved.formula);
  if (!read || read.base.length === 0) {
    return { status: 'unsupported', reason: 'unparseable-formula' };
  }
  return { status: 'resolved', formula: resolved.formula };
}

export interface TextDamage {
  readonly name: string;
  readonly domains: readonly string[];
  readonly options: readonly string[];
  readonly itemOptions: readonly string[];
  readonly traits: readonly string[];
  readonly isAttack: boolean;
  readonly parts: (given: Iterable<string>, target?: unknown) => DamageParts;
}

function damageOf(
  link: TextLink,
  actor: ActorDocument | null,
  locale: Locale,
  dataOverride?: Raw,
): TextDamage | null {
  const { params } = link;
  const resolution = resolveDamageFormula(link, actor, dataOverride);
  if (resolution.status !== 'resolved') return null;
  const read = parseTextDamage(resolution.formula);
  if (!read || read.base.length === 0) return null;
  const { kinds } = read;
  const effectiveActor = link.actorIncomplete ? null : actor;
  const item = link.itemIncomplete ? null : link.item;
  const namedItem = link.item;
  const isFixed = params['immutable'] === 'true';
  const traits = mergedTraits(params, item);
  const slug = item && slugOfItem(item);
  const domains = isFixed
    ? []
    : [
        ...kinds,
        ...kinds.map((kind) => `inline-${kind}`),
        ...(item
          ? kinds.flatMap((kind) => [`${item.id}-inline-${kind}`, `${slug}-inline-${kind}`])
          : []),
        ...wordsOf(params['domains']).filter((domain) => DOMAIN.test(domain)),
      ];
  const about = itemOptions(item);
  const own = [
    ...traits,
    ...traits.map((trait) => `item:trait:${trait}`),
    ...wordsOf(params['options']),
    ...optionsOfLink({ ...link, params: { ...params, rollerrole: 'origin' } }, traits).filter(
      (option) => !option.startsWith('target:'),
    ),
  ];
  return {
    name: params['name'] ?? namedItem?.name ?? '',
    domains,
    options: own,
    itemOptions: about,
    traits,
    isAttack: traits.includes('attack'),
    parts: (given, target) => {
      const { synthetics, domainModifiers, adjustment } = (effectiveActor?.system.derived ??
        {}) as Partial<NpcDerivedData>;
      const options = new Set([...given, ...own, ...about]);
      const rules: DamageRules = { synthetics, domains, options, roll: { target }, locale };
      const change =
        (options.has('item:frequency:limited') ? 4 : 2) * (adjustment === 'elite' ? 1 : -1);
      const isChanged = adjustment === 'elite' || adjustment === 'weak';
      const materials = materialEffectsOf(item);
      // The mindshift trait of psychics: the damage may become mental
      const typed = item?.system.mindshift
        ? read.base.map((part): BaseDamage => ({ ...part, damageType: 'mental' }))
        : read.base;
      const base = typed.map((part, i): BaseDamage =>
        i > 0
          ? part
          : {
              ...part,
              terms: isChanged ? [...part.terms, { modifier: change, dice: null }] : part.terms,
              materials: [...new Set([...(part.materials ?? []), ...materials])],
            },
      );
      const bonuses = resolveDeferredValues(
        domains.flatMap((domain) => domainModifiers?.get(domain) ?? []),
        rules.roll,
      );
      const byRules = effectiveActor
        ? applyDamageRules(
            { base, dice: [], modifiers: [], bonuses: adjustDamage(rules, bonuses) },
            rules,
          )
        : { dice: [], modifiers: [] };
      return {
        base: effectiveActor && item ? alterBase(base, rules) : base,
        ...byRules,
        materials: [...new Set(base.flatMap((part) => part.materials ?? []))],
        notes: [],
        bypass: {},
        options,
        kinds,
      };
    },
  };
}

export function textDamage(
  link: TextLink,
  actor: ActorDocument | null,
  locale: Locale,
  dataOverride?: Raw,
): TextDamage | null {
  return damageOf(link, actor, locale, dataOverride);
}

/** The formula as the creature deals it, typed: `{(2d6 + 2)[fire]}`. */
function formulaOf(
  link: TextLink,
  actor: ActorDocument | null,
  locale: Locale,
  dataOverride?: Raw,
): string | null {
  const damage = damageOf(link, actor, locale, dataOverride);
  if (!damage) return null;
  const effectiveActor = link.actorIncomplete ? null : actor;
  const parts = damage.parts(effectiveActor ? (derivedOf(effectiveActor).rollOptions ?? []) : []);
  const modifiers = parts.modifiers.map((mod) => damageModifierOf(mod, locale));
  return createDamageFormula({ ...parts, modifiers }, { locale })?.formula ?? null;
}

const PART = /(\((?:[^()]|\([^()]*\))*\)|[^{},[\]]+)\[([^\]]+)\]/g;

/** Persistent damage goes onto a creature together with the link; other damage has to be rolled. */
function persistentItemOf(formula: string, locale: Locale): ItemDocument | null {
  const parts = [...formula.matchAll(PART)].map(([, dice = '', words = '']) => {
    const flavor = wordsOf(words);
    const expression = dice.trim();
    return {
      isPersistent: flavor.includes('persistent') || flavor.includes('bleed'),
      formula: expression.startsWith('(') ? expression.slice(1, -1).trim() : expression,
      damageType: DAMAGE_TYPES.find((type) => flavor.includes(type)) ?? 'untyped',
    };
  });
  if (parts.length === 0 || !parts.every((part) => part.isPersistent)) return null;
  const persistentDamage = parts.map((part) => ({
    formula: part.formula,
    damageType: part.damageType,
  }));
  return createDocument('Item', {
    name: locale === 'ru' ? 'Продолжительный урон' : 'Persistent Damage',
    type: 'condition',
    img: persistentImageOf(parts[0]!.damageType),
    system: { slug: 'persistent-damage', persistentDamage },
  });
}

const NOBODY: TextSource = { actor: null, item: null };

function missingContextLink(
  params: Readonly<Record<string, string>>,
  locale: Locale,
  label: string | undefined,
  missing: readonly string[],
): TextDamageLink {
  const original = (params['value'] ?? '').trim();
  const resolution: DamageFormulaResolution = { status: 'missing-context', missing };
  const why = missing.join(', ');
  const suffix = locale === 'ru' ? ' — нужен контекст' : ' — context required';
  return {
    label: `${label ?? original}${suffix}`,
    icon: 'dices',
    title:
      locale === 'ru' ? `Нет данных для формулы: ${why}` : `Missing context for formula: ${why}`,
    resolution,
  };
}

function unsupportedLink(
  params: Readonly<Record<string, string>>,
  locale: Locale,
  label: string | undefined,
  reason: string,
): TextDamageLink {
  const original = (params['value'] ?? '').trim();
  const resolution: DamageFormulaResolution = { status: 'unsupported', reason };
  const suffix = locale === 'ru' ? ' — формула не поддерживается' : ' — unsupported formula';
  return {
    label: `${label ?? original}${suffix}`,
    icon: 'dices',
    title:
      locale === 'ru' ? `Формула не поддерживается: ${reason}` : `Unsupported formula: ${reason}`,
    resolution,
  };
}

/** The numbers the display of a base (not yet changed by the creature) formula uses. */
function itemLevelForBase(item: ItemDocument | null): number {
  if (!item) return 1;
  if (item.type === 'spell') {
    const system = rec(item.system);
    const rank = Number(system.rank);
    if (Number.isFinite(rank) && rank > 0) return rank;
    const heightened = Number(system.heightenedRank);
    return Number.isFinite(heightened) && heightened > 0 ? heightened : 1;
  }
  const system = rec(item.system);
  const level = Number(system.level ?? rec(system.level).value);
  return Number.isFinite(level) && level > 0 ? level : 1;
}

function baseFormulaOf(link: TextLink, item: ItemDocument | null, locale: Locale): string | null {
  const data = rollDataOf(null, link.itemIncomplete ? null : item, link.rank);
  const baseData = { ...data, actor: { level: itemLevelForBase(item) } };
  return formulaOf({ ...link, item, actor: null }, null, locale, baseData);
}

export function pf2eDamageLink(
  params: Readonly<Record<string, string>>,
  locale: Locale,
  { source = NOBODY }: TextLinkViewer,
  label?: string,
): TextDamageLink | null {
  const link: TextLink = { ...source, params };
  const resolution = resolveDamageFormula(link, source.actor);
  if (resolution.status === 'missing-context') {
    return missingContextLink(params, locale, label, resolution.missing);
  }
  if (resolution.status === 'unsupported') {
    return unsupportedLink(params, locale, label, resolution.reason);
  }
  const formula = formulaOf(link, source.actor, locale);
  if (!formula) return unsupportedLink(params, locale, label, 'empty-damage-formula');
  const said = describeDamage(formula, locale);
  // What the text gives to a creature of the item's level, before its rules
  const plain =
    source.actor && !link.actorIncomplete ? baseFormulaOf(link, source.item, locale) : null;
  const altered = plain !== null && plain !== formula;
  const faces = /d(4|6|8|10|12)\b/.exec(formula)?.[1];
  const title = label
    ? said
    : altered
      ? `${locale === 'ru' ? 'Базовая' : 'Base'}: ${describeDamage(plain, locale)}`
      : undefined;
  const short = formula
    .replace(/^\{|\}$/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/,/g, ' + ');
  const dragItem = persistentItemOf(formula, locale);
  return {
    label: params['shortlabel'] ? short : (label ?? said),
    ...(dragItem ? { dragItem } : {}),
    icon: faces ? `dice-d${faces}` : 'dices',
    ...(title ? { title } : {}),
    ...(altered ? { altered } : {}),
    resolution: { status: 'resolved', formula: resolution.formula },
  };
}
