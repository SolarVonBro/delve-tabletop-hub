import type { ActorItemQuestion } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import {
  formatTraitLabel,
  type CompendiumCategory,
  type CompendiumItemHit,
  type CompendiumItemQuery,
} from '../compendium/index.js';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  BASE_WEAPONS,
  CREATURE_TRAITS,
  DAMAGE_TYPE_LABELS,
  DEITY_DOMAINS,
  MAGIC_TRADITIONS,
  MAGIC_TRADITION_LABELS,
  PROFICIENCY_RANK_LABELS,
  SAVE_LABELS,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  SPECIFIC_LORES,
  WEAPON_GROUPS,
  WEAPON_GROUP_LABELS,
  slugifyPf2e,
  type ChoiceList,
  type DamageType,
  type ProficiencyRank,
  type SkillSlug,
} from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { WEAPON_PROPERTY_RUNES } from '../inventory/weaponPropertyRunes.js';
import {
  buildRollOptions,
  evaluatePredicate,
  itemTags,
  type RawPredicate,
} from '../rules/modifiers/index.js';
import { parseCompendiumRef, pf2eEffectLibrary } from './effectLibrary.js';
import { resolveActorPath } from './ruleInjection.js';

/**
 * The answers a ChoiceSet offers (`rules/rule-element/choice-set` of `foundryvtt/pf2e`), for effects
 * and for every other item.
 */

type Raw = Record<string, unknown>;
type Locale = 'ru' | 'en';
type Derived = Partial<CharacterDerivedData & NpcDerivedData>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const rec = (value: unknown): Raw => (isRecord(value) ? value : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');

export const itemSlugOf = (item: ItemDocument): string =>
  str(rec(item.system).slug) || slugifyPf2e(item.name);

export interface EffectChoice {
  readonly value: unknown;
  readonly label: string;
  readonly img?: string;
  /** The answer is an item that can be opened: a compendium entry or `Item.<id>` of the world. */
  readonly ref?: string;
  /** Answers of one kind stand together under this name. */
  readonly group?: string;
}

/** A ChoiceSet that has more than one answer and got none. */
export interface EffectChoiceRequest {
  readonly flag: string;
  readonly effectName: string;
  readonly prompt: string;
  readonly img: string;
  readonly choices: readonly EffectChoice[];
  /** The question may stay without an answer: text of that button. */
  readonly noneLabel?: string;
  /** An answer of one's own may be typed in. */
  readonly allowCustom?: boolean;
  /** Why the last answer was not taken. */
  readonly note?: string;
  /** An item that fits this text may be dropped in place of a listed answer. */
  readonly dropLabel?: string;
  /** Fields in place of the choices. */
  readonly form?: ActorItemQuestion['form'];
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------
const spaced = (camel: string): string =>
  camel
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim();
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const GENERIC_SEGMENTS = new Set(['label', 'name', 'title', 'note', 'description']);

/** Readable text for a localization key of Foundry: `PF2E.….Attack.CraneWing` is "Crane Wing". */
export function humanizeKey(key: string): string {
  const parts = key.split('.').filter((p) => !GENERIC_SEGMENTS.has(p.toLowerCase()));
  return capitalized(spaced(parts[parts.length - 1] ?? key));
}

export const isLocalizationKey = (text: string): boolean => /^PF2E\.[\w.-]+$/.test(text);

const SIMPLE_LABELS: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  YesLabel: { ru: 'Да', en: 'Yes' },
  NoLabel: { ru: 'Нет', en: 'No' },
  Lesser: { ru: 'Малое', en: 'Lesser' },
  Standard: { ru: 'Обычное', en: 'Standard' },
  Greater: { ru: 'Большое', en: 'Greater' },
  Prone: { ru: 'Большое (лёжа)', en: 'Greater (prone)' },
  SkillLore: { ru: 'Знание', en: 'Lore' },
  Summer: { ru: 'Лето', en: 'Summer' },
  Fall: { ru: 'Осень', en: 'Autumn' },
  Winter: { ru: 'Зима', en: 'Winter' },
  Spring: { ru: 'Весна', en: 'Spring' },
  criticalSuccess: { ru: 'Критический успех', en: 'Critical success' },
  success: { ru: 'Успех', en: 'Success' },
  SaveLabel: { ru: 'Спасбросок', en: 'Saving throw' },
  Attack: { ru: 'Бросок атаки', en: 'Attack roll' },
  Skill: { ru: 'Проверка навыка', en: 'Skill check' },
  SkillLabel: { ru: 'Проверка навыка', en: 'Skill check' },
};

/** Last segments of the remaining keys; English is read from the key itself. */
const KEY_LABELS_RU: Readonly<Record<string, string>> = {
  Dry: 'Сухой',
  Wet: 'Мокрый',
  SpiritRemnant: 'Останки духа',
  SpiritWisp: 'Огонёк духа',
  Envy: 'Зависть',
  Gluttony: 'Чревоугодие',
  Greed: 'Жадность',
  Lust: 'Похоть',
  Pride: 'Гордыня',
  Sloth: 'Лень',
  Wrath: 'Гнев',
  WeaponDamage: 'Урон оружия',
  Blue: 'Синий',
  Cyan: 'Голубой',
  Green: 'Зелёный',
  Indigo: 'Индиго',
  Magenta: 'Пурпурный',
  Orange: 'Оранжевый',
  Red: 'Красный',
  Violet: 'Фиолетовый',
  White: 'Белый',
  Yellow: 'Жёлтый',
  Claw: 'Коготь',
  claw: 'Коготь',
  Horn: 'Рог',
  Jaws: 'Челюсти',
  jaws: 'Челюсти',
  Tusk: 'Бивень',
  Tail: 'Хвост',
  Reach: 'Досягаемость',
  Accuracy: 'Точность',
  PreciousMaterialColdIron: 'Хладное железо',
  PreciousMaterialSilver: 'Серебро',
  PreciousMaterialAdamantine: 'Адамантин',
  TraitRazing: 'Разрушительное',
  Burrow: 'Копание',
  Climb: 'Лазание',
  Fly: 'Полёт',
  Swim: 'Плавание',
  PurpleWorm: 'Пурпурный червь',
  Hybrid: 'Гибрид',
  RuneOfDestruction: 'Руна разрушения',
  RuneOfFlames: 'Руна пламени',
  RuneOfPride: 'Руна гордыни',
  RuneOfSmiting: 'Руна кары',
  RuneOfSpace: 'Руна пространства',
  dagger: 'Кинжал',
  dart: 'Дротик',
  ActorSizeTiny: 'Крошечный',
  ActorSizeSmall: 'Маленький или средний',
  ActorSizeLarge: 'Большой или крупнее',
  ActorSizeHuge: 'Огромный',
  ReligionDCThirty: 'Религия, КС 30',
  ReligionDCForty: 'Религия, КС 40',
  Akkarok: 'Аккарок',
  Hazi: 'Хази',
  KingOfStorms: 'Король бурь',
  Nessek: 'Нессек',
  Zalok: 'Залок',
};

/** `en` and `ru` are the texts that the build put next to the key. */
export function choiceLabel(
  label: string,
  value: unknown,
  locale: Locale,
  texts: { readonly en?: string; readonly ru?: string } = {},
): string {
  const ru = locale === 'ru';
  const ready = ru ? texts.ru : texts.en;
  if (ready) return ready;
  if (label && !isLocalizationKey(label)) return label;
  const last = label.split('.').pop() ?? '';
  const feet = /^PF2E\.Foot\.Preformatted\.(\d+)$/.exec(label);
  if (feet) return ru ? `${feet[1]} футов` : `${feet[1]} feet`;
  if (/\.(?:Numbers|SpellRank)\.\w+$/.test(label)) return String(value);
  if (ru && label) {
    const named =
      label
        .split('.')
        .filter((p) => !GENERIC_SEGMENTS.has(p.toLowerCase()))
        .pop() ?? '';
    const own = KEY_LABELS_RU[named] ?? WEAPON_PROPERTY_RUNES[named]?.ru;
    if (own) return own;
  }
  const level = /^PF2E\.Level(\d+)$/.exec(label);
  if (level) return ru ? `Уровень ${level[1]}` : `Level ${level[1]}`;
  const actions = /^PF2E\.ActionNumber(\d)$/.exec(label);
  if (actions) return ru ? `Действия: ${actions[1]}` : `Actions: ${actions[1]}`;
  const rank = /^PF2E\.ProficiencyLevel([0-4])$/.exec(label);
  if (rank) return PROFICIENCY_RANK_LABELS[Number(rank[1]) as ProficiencyRank][locale];
  if (label.startsWith('PF2E.Skill.')) {
    const skill = SKILL_DEFINITIONS[last.toLowerCase() as SkillSlug];
    if (skill) return skill[locale];
  }
  const trait = /^PF2E\.(?:Trait|PreciousMaterial|ActorSize)(\w+)$/.exec(label);
  if (trait) {
    const slug = slugifyPf2e(spaced(trait[1]!));
    return DAMAGE_TYPE_LABELS[slug as DamageType]?.[locale] ?? formatTraitLabel(slug, locale);
  }
  const simple = SIMPLE_LABELS[last];
  if (simple) return simple[locale];
  if (label) return texts.en || humanizeKey(label);
  if (typeof value !== 'string') return String(value);
  const item = pf2eEffectLibrary.summary(value);
  if (item) return ru ? item.nameRu || item.nameEn : item.nameEn;
  return parseCompendiumRef(value)?.key ?? humanizeKey(value);
}

/** A text of a rule in the language of the user, `''` when it has none. */
export function ruleTextOf(rule: Raw, field: string, locale: Locale): string {
  const own = str(rule[locale === 'ru' ? `${field}Ru` : `${field}En`]) || str(rule[`${field}En`]);
  const raw = str(rule[field]);
  return own || (isLocalizationKey(raw) ? '' : raw);
}

// ---------------------------------------------------------------------------
// Roll options
// ---------------------------------------------------------------------------
const SIZE_ORDER = ['tiny', 'sm', 'med', 'lg', 'huge', 'grg'];
const SIZE_NAMES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Roll options of the actor for choices and grants, with the spellings of Foundry added. */
export function actorOptions(actor: ActorDocument): Set<string> {
  const d = (actor.system.derived ?? {}) as Derived;
  const options = new Set([...buildRollOptions({ self: actor }), ...(d.rollOptions ?? [])]);
  const size = [...options].map((o) => /^self:size:(\w+)$/.exec(o)?.[1]).find(Boolean);
  const index = size ? SIZE_ORDER.indexOf(size) : -1;
  if (index >= 0) options.add(`self:size:${index}`).add(`self:size:${SIZE_NAMES[index]}`);
  for (const it of actor.items) {
    if (it.type === 'effect') options.add(`self:effect:${itemSlugOf(it).replace(/^effect-/, '')}`);
  }
  return options;
}

const bulkOf = (value: unknown): number => {
  if (value === 'L') return 0.1;
  return Number(value) || 0;
};

/** Roll options of an item for the predicates of choices, with those of gear in hand. */
export function itemOptions(item: ItemDocument): Set<string> {
  const s = rec(item.system);
  const options = buildRollOptions({ item });
  options.add(
    `item:hands-held:${s.carryType === 'held' ? Math.max(1, Number(s.handsHeld) || 1) : 0}`,
  );
  if (s.bulk !== undefined) options.add(`item:bulk:${bulkOf(s.bulk)}`);
  if (s.reload !== undefined && s.reload !== null) options.add(`item:reload:${String(s.reload)}`);
  return options;
}

/** The same options as the rules of the item itself see them: `parent:level:4`, `parent:tag:…`. */
export function parentOptions(item: ItemDocument, granter?: ItemDocument | null): string[] {
  const of = (it: ItemDocument): string[] =>
    [...buildRollOptions({ item: it })].map((o) => o.replace(/^item:/, ''));
  const badge = rec(rec(item.system).badge).value;
  return [
    ...of(item).map((o) => `parent:${o}`),
    ...(typeof badge === 'number' ? [`parent:badge:value:${badge}`] : []),
    ...(granter ? of(granter).map((o) => `parent:granter:${o}`) : []),
  ];
}

// ---------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------
const ENERGY_TYPES = ['acid', 'cold', 'electricity', 'fire', 'force', 'sonic', 'vitality', 'void'];
const ELEMENTS = ['air', 'earth', 'fire', 'metal', 'water', 'wood'];

const range = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

const listed = (list: ChoiceList, locale: Locale): EffectChoice[] =>
  list.map((c) => ({ value: c.value, label: c[locale] }));

const byLabel = (choices: EffectChoice[], locale: Locale): EffectChoice[] =>
  choices.sort((a, b) => a.label.localeCompare(b.label, locale));

/** A list of `CONFIG.PF2E`, or `null` when the name is not one of them. */
function configChoices(config: string, locale: Locale): EffectChoice[] | null {
  const ru = locale === 'ru';
  const named = (
    slugs: readonly string[],
    label: (slug: never) => string | undefined,
  ): EffectChoice[] =>
    byLabel(
      slugs.map((s) => ({ value: s, label: label(s as never) ?? formatTraitLabel(s, locale) })),
      locale,
    );
  const numbered = (numbers: number[], label: (n: number) => string): EffectChoice[] =>
    numbers.map((n) => ({ value: n, label: label(n) }));
  const damage = (type: DamageType): string | undefined => DAMAGE_TYPE_LABELS[type]?.[locale];

  switch (config) {
    case 'skills':
      return named(SKILL_SLUGS, (s: SkillSlug) => SKILL_DEFINITIONS[s][locale]);
    case 'abilities':
      return ATTRIBUTE_ABBREVIATIONS.map((a) => ({ value: a, label: ATTRIBUTE_LABELS[a][locale] }));
    case 'saves':
      return SAVE_TYPES.map((s) => ({ value: s, label: SAVE_LABELS[s][locale] }));
    case 'magicTraditions':
      return MAGIC_TRADITIONS.map((m) => ({ value: m, label: MAGIC_TRADITION_LABELS[m][locale] }));
    case 'damageTypes':
      return named(Object.keys(DAMAGE_TYPE_LABELS), damage);
    case 'energyDamageTypes':
      return named(ENERGY_TYPES, damage);
    case 'elementTraits':
      return named(ELEMENTS, () => undefined);
    case 'creatureTraits':
      return named(CREATURE_TRAITS, () => undefined);
    case 'weaponGroups':
      return named(
        WEAPON_GROUPS,
        (g: keyof typeof WEAPON_GROUP_LABELS) => WEAPON_GROUP_LABELS[g][locale],
      );
    case 'baseWeaponTypes':
      return byLabel(listed(BASE_WEAPONS, locale), locale);
    case 'specificLore':
      return byLabel(listed(SPECIFIC_LORES, locale), locale);
    case 'deityDomains':
      return byLabel(listed(DEITY_DOMAINS, locale), locale);
    case 'ranks':
      return numbered(range(1, 10), (n) => (ru ? `Ранг ${n}` : `Rank ${n}`));
    case 'levels':
      return numbered(range(1, 20), (n) => (ru ? `Уровень ${n}` : `Level ${n}`));
    case 'actionsNumber':
      return numbered(range(1, 3), (n) => (ru ? `Действия: ${n}` : `Actions: ${n}`));
    case 'damageDice':
      return numbered(range(0, 4), String);
    default:
      return null;
  }
}

/** Domains of the deity of the character, with their apocryphal versions. */
function deityDomains(actor: ActorDocument, locale: Locale): EffectChoice[] {
  const deity = actor.items.find((it) => it.type === 'deity');
  const own = rec(deity?.system).domains;
  const slugs = Array.isArray(own) ? own.map(String) : [];
  const known = new Map(DEITY_DOMAINS.map((d) => [d.value, d[locale]]));
  const choices = slugs.flatMap((slug): EffectChoice[] => {
    const apocryphal = known.get(`${slug}-apocryphal`);
    return [
      { value: slug, label: known.get(slug) ?? humanizeKey(slug) },
      ...(apocryphal ? [{ value: `${slug}-apocryphal`, label: apocryphal }] : []),
    ];
  });
  return byLabel(choices, locale);
}

export const isItemRef = (value: unknown): value is string =>
  typeof value === 'string' && /^(?:Compendium\.|Item\.|slug:)/.test(value);

export interface ChoiceContext {
  /** With derived data. */
  readonly actor: ActorDocument;
  readonly options: ReadonlySet<string>;
  readonly locale: Locale;
  /** Resolves `{actor|…}` and `{item|…}`. */
  readonly inject?: (value: unknown) => unknown;
  /** Items that are being created together with the one that asks. */
  readonly temp?: readonly ItemDocument[];
  /** The answer is known beforehand: conditions of the choices do not count. */
  readonly unchecked?: boolean;
  /** What the compendium answered to `itemQueryOf`. */
  readonly found?: readonly EffectChoice[];
}

/** The search in the compendium that these choices need, or `null` when they need none. */
export function itemQueryOf(raw: unknown, ctx: ChoiceContext): CompendiumItemQuery | null {
  if (!isRecord(raw) || raw.config || raw.ownedItems || raw.attacks || raw.unarmedAttacks)
    return null;
  if (!Array.isArray(raw.filter) || raw.filter.length === 0) return null;
  return {
    category: (str(raw.itemType) || 'feat') as CompendiumCategory,
    filter: (ctx.inject?.(raw.filter) ?? raw.filter) as RawPredicate,
    options: [...ctx.options],
  };
}

/** Found items as choices: without the feats that the character has often enough already. */
export function choicesFromHits(
  raw: unknown,
  hits: readonly CompendiumItemHit[],
  worldItems: readonly ItemDocument[],
  ctx: ChoiceContext,
): EffectChoice[] {
  const { slugsAsValues } = rec(raw);
  const owned = [...ctx.actor.items, ...(ctx.temp ?? [])];
  const count = (type: string, slug: string): number =>
    owned.filter((it) => it.type === type && itemSlugOf(it) === slug).length;
  const allowed = (type: string, slug: string, max: number | null): boolean => {
    if (type === 'feat') return max === null || count(type, slug) < max;
    return type !== 'heritage' || count(type, slug) === 0;
  };
  const query = itemQueryOf(raw, ctx);
  const own = worldItems.filter(
    (it) =>
      it.type === query?.category &&
      evaluatePredicate(query.filter, new Set([...ctx.options, ...itemOptions(it)])),
  );
  return byLabel(
    [
      ...hits
        .filter((h) => allowed(h.category, h.slug, h.maxTakable))
        .map((h): EffectChoice => {
          return {
            value: slugsAsValues ? h.slug : h.uuid || `slug:${h.category}:${h.slug}`,
            label: ctx.locale === 'ru' ? h.nameRu || h.nameEn : h.nameEn,
            img: resolvePf2eIcon(h.img, h.category),
            ref: h.id,
          };
        }),
      ...own.map((it): EffectChoice => {
        const slug = itemSlugOf(it);
        const ref = `Item.${it.id}`;
        return {
          value: slugsAsValues ? slug : ref,
          label: it.name,
          img: resolvePf2eIcon(it.img, it.type),
          ref,
        };
      }),
    ],
    ctx.locale,
  );
}

function choicesFromArray(list: readonly unknown[], ctx: ChoiceContext): EffectChoice[] {
  return list
    .filter(isRecord)
    .filter(
      (c) =>
        ctx.unchecked ||
        evaluatePredicate(
          (ctx.inject?.(c.predicate ?? []) ?? c.predicate ?? []) as RawPredicate,
          ctx.options,
        ),
    )
    .map((c) => {
      const item = isItemRef(c.value) ? pf2eEffectLibrary.summary(c.value) : null;
      return {
        value: c.value,
        label: choiceLabel(str(c.label), c.value, ctx.locale, {
          en: str(c.labelEn),
          ru: str(c.labelRu),
        }),
        img: str(c.img) || (item ? resolvePf2eIcon(item.img, item.category) : undefined),
        ...(isItemRef(c.value) ? { ref: c.value } : {}),
      };
    });
}

/** Lists that other rules build on the actor: ikons of an exemplar, elements of a kineticist. */
function choicesFromActor(path: string, ctx: ChoiceContext): EffectChoice[] {
  if (path === 'system.details.deities.domains') return deityDomains(ctx.actor, ctx.locale);
  const data = resolveActorPath(ctx.actor, path);
  if (Array.isArray(data)) return byLabel(choicesFromArray(data, ctx), ctx.locale);
  return byLabel(
    Object.entries(rec(data)).flatMap(([value, label]) =>
      typeof label === 'string' ? [{ value, label: choiceLabel(label, value, ctx.locale) }] : [],
    ),
    ctx.locale,
  );
}

/** Every reference to an item among the choices, for `pf2eEffectLibrary.describe`. */
export function choiceRefs(raw: unknown, actor: ActorDocument): string[] {
  const list = typeof raw === 'string' && raw.includes('.') ? resolveActorPath(actor, raw) : raw;
  return Array.isArray(list) ? list.map((c) => rec(c).value).filter(isItemRef) : [];
}

export function inflateChoices(raw: unknown, ctx: ChoiceContext): EffectChoice[] {
  const { actor, options, locale } = ctx;
  if (typeof raw === 'string') return configChoices(raw, locale) ?? choicesFromActor(raw, ctx);
  if (Array.isArray(raw)) return choicesFromArray(raw, ctx);
  if (ctx.found) return [...ctx.found];
  const query = rec(raw);
  const predicate = (Array.isArray(query.predicate) ? query.predicate : []) as RawPredicate;
  if (typeof query.config === 'string') {
    return (configChoices(query.config, locale) ?? []).filter((c) => {
      if (ctx.unchecked) return true;
      const own = JSON.parse(
        JSON.stringify(predicate).replaceAll('{choice|value}', String(c.value)),
      ) as RawPredicate;
      return evaluatePredicate(own, options);
    });
  }
  const own = (ctx.inject?.(predicate) ?? predicate) as RawPredicate;
  const passes = (item: ItemDocument): boolean =>
    evaluatePredicate(own, new Set([...options, ...itemOptions(item)]));
  if (query.ownedItems) {
    const types = Array.isArray(query.types) ? query.types : [];
    const choice = (it: ItemDocument, value = it.id): EffectChoice => ({
      value,
      label: it.name,
      img: resolvePf2eIcon(it.img, it.type),
    });
    const items = [...actor.items, ...(ctx.temp ?? [])].filter((it) => types.includes(it.type));
    const wraps = query.includeHandwraps
      ? items.filter((it) => itemTags(it).includes('handwraps-of-mighty-blows') && passes(it))
      : [];
    return byLabel(
      [
        ...items
          .filter((it) => rec(it.system).category !== 'unarmed' && passes(it))
          .map((it) => choice(it)),
        ...wraps.map((it) => choice(it, 'unarmed')),
      ],
      locale,
    );
  }
  if (query.attacks || query.unarmedAttacks) {
    const seen = new Set<string>();
    return ((actor.system.derived as Derived | undefined)?.strikes ?? []).flatMap((strike) => {
      const { name } = strike;
      const slug = 'slug' in strike && strike.slug ? strike.slug : slugifyPf2e(name);
      const itemId = 'itemId' in strike ? strike.itemId : undefined;
      const item = actor.items.find((it) => it.type === 'weapon' && it.id === itemId);
      const fits = item
        ? passes(item)
        : evaluatePredicate(
            own,
            new Set([...options, 'item:category:unarmed', `item:slug:${slug}`]),
          );
      if (!fits || seen.has(slug)) return [];
      seen.add(slug);
      return [
        { value: slug, label: name, img: item ? resolvePf2eIcon(item.img, item.type) : undefined },
      ];
    });
  }
  return [];
}

export const camel = (slug: string): string =>
  slug.replace(/-+([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());

export function flagOf(rule: Raw, slug: string): string {
  const flag = str(rule.flag).replace(/[^-a-z0-9]/gi, '');
  return flag || camel(str(rule.slug) || slug);
}

export const NONE_LABEL: Readonly<Record<Locale, string>> = { ru: 'Без выбора', en: 'Decline' };

/** The name of an item after an answer: `Assurance (Athletics)`, or by the template of the rule. */
export function adjustedName(
  name: string,
  rule: Raw,
  flag: string,
  labels: Readonly<Record<string, string>>,
  locale: Locale,
): string {
  if (rule.adjustName === false) return name;
  if (typeof rule.adjustName === 'string') {
    const template = ruleTextOf(rule, 'adjustName', locale);
    return template ? template.replace(/\{(\w+)\}/g, (_, key: string) => labels[key] ?? '') : name;
  }
  const suffix = ` (${labels[flag] ?? ''})`;
  return name.endsWith(suffix) ? name : `${name}${suffix}`;
}

export const CHOICE_PROMPT: Readonly<Record<Locale, string>> = {
  ru: 'Выберите вариант',
  en: 'Choose an option',
};
