import type { TextDamageLink, TextLink, TextLinkViewer, TextSource } from '@delve/sdk';
import {
  createDocument,
  fillFormulaData,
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

export interface TextDamage {
  readonly name: string;
  readonly domains: readonly string[];
  readonly options: readonly string[];
  readonly itemOptions: readonly string[];
  readonly traits: readonly string[];
  readonly isAttack: boolean;
  readonly parts: (given: Iterable<string>, target?: unknown) => DamageParts;
}

export function textDamage(
  link: TextLink,
  actor: ActorDocument | null,
  locale: Locale,
): TextDamage | null {
  const { params, item, rank } = link;
  const formula = params['value'] ?? '';
  const read = parseTextDamage(fillFormulaData(formula, rollDataOf(actor, item, rank)));
  if (!read || read.base.length === 0) return null;
  const { kinds } = read;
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
    name: params['name'] ?? item?.name ?? '',
    domains,
    options: own,
    itemOptions: about,
    traits,
    isAttack: traits.includes('attack'),
    parts: (given, target) => {
      const { synthetics, domainModifiers, adjustment } = (actor?.system.derived ??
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
      const byRules = actor
        ? applyDamageRules(
            { base, dice: [], modifiers: [], bonuses: adjustDamage(rules, bonuses) },
            rules,
          )
        : { dice: [], modifiers: [] };
      return {
        base: actor && item ? alterBase(base, rules) : base,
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

/** The formula as the creature deals it, typed: `{(2d6 + 2)[fire]}`. */
function formulaOf(link: TextLink, actor: ActorDocument | null, locale: Locale): string | null {
  const damage = textDamage(link, actor, locale);
  if (!damage) return null;
  const parts = damage.parts(actor ? (derivedOf(actor).rollOptions ?? []) : []);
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

export function pf2eDamageLink(
  params: Readonly<Record<string, string>>,
  locale: Locale,
  { source = NOBODY }: TextLinkViewer,
  label?: string,
): TextDamageLink | null {
  const formula = formulaOf({ ...source, params }, source.actor, locale);
  if (!formula) return null;
  const said = describeDamage(formula, locale);
  // What the text gives to a creature of the item's level, before its rules
  const plain = source.actor ? formulaOf({ ...source, actor: null, params }, null, locale) : null;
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
  };
}
