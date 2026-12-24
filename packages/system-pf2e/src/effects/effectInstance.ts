import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { formatTraitLabel, type CompendiumCategory, type Pf2eCompendiumEntry } from '../compendium/index.js';
import {
  DAMAGE_TYPE_LABELS,
  PROFICIENCY_RANK_LABELS,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  slugifyPf2e,
  type DamageType,
  type ProficiencyRank,
  type SkillSlug,
} from '../constants/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { buildRollOptions, evaluatePredicate, type RawPredicate } from '../rules/modifiers/index.js';
import { createPf2eItem } from '../schemas/index.js';
import { pf2eEffectLibrary, parseCompendiumRef, slugRef } from './effectLibrary.js';
import { foldPredicate, injectReferences, type InjectionContext } from './ruleInjection.js';

/**
 * Turns a compendium effect into an item for an actor, as `foundryvtt/pf2e` does when an effect is
 * created (`rules/rule-element/choice-set`, `rules/rule-element/grant-item`): choices are answered,
 * references resolved and granted items created together with the effect.
 */

type Raw = Record<string, unknown>;
type Locale = 'ru' | 'en';
type Derived = Partial<CharacterDerivedData & NpcDerivedData>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const rec = (value: unknown): Raw => (isRecord(value) ? value : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface EffectChoice {
  readonly value: unknown;
  readonly label: string;
  readonly img?: string;
}

/** A ChoiceSet that has more than one answer and got none. */
export interface EffectChoiceRequest {
  readonly flag: string;
  readonly effectName: string;
  readonly prompt: string;
  readonly img: string;
  readonly choices: readonly EffectChoice[];
}

export interface EffectAuraContext {
  readonly slug: string;
  /** Key of the token group (actor or unlinked token) that emits the aura. */
  readonly origin: string;
  readonly removeOnExit: boolean;
  readonly level: number | null;
  readonly traits: readonly string[];
  readonly parentOptions: readonly string[];
  readonly otherTags: readonly string[];
  /** The effect lasts while the creature is in the aura. */
  readonly unlimited: boolean;
}

export interface EffectBuildInput {
  readonly entry: Pf2eCompendiumEntry;
  /** Reference the entry was found by; written as the source id of the item. */
  readonly ref?: string;
  /** The actor that gets the effect, with derived data. */
  readonly actor: ActorDocument;
  readonly origin?: ActorDocument | null;
  readonly originTokenId?: string | null;
  readonly locale: Locale;
  /** Answers of ChoiceSets by flag. */
  readonly choices?: Readonly<Record<string, unknown>>;
  /** Nobody can be asked: the first allowed choice is taken. */
  readonly autoChoose?: boolean;
  /** The action or feat that applies the effect to its user. */
  readonly sourceItem?: ItemDocument;
  readonly traits?: readonly string[];
  readonly aura?: EffectAuraContext;
}

export type EffectBuildResult =
  | { readonly items: readonly ItemDocument[]; readonly choice?: undefined }
  | { readonly choice: EffectChoiceRequest; readonly items?: undefined };

// ---------------------------------------------------------------------------
// Identity
// ---------------------------------------------------------------------------
const pf2eFlags = (item: ItemDocument): Raw => rec(rec(item.flags).pf2e);

export const sourceIdOf = (item: ItemDocument): string => str(rec(rec(item.flags).core).sourceId);

export const itemSlugOf = (item: ItemDocument): string =>
  str(rec(item.system).slug) || slugifyPf2e(item.name);

const idOfRef = (ref: string): string => parseCompendiumRef(ref)?.key ?? '';

/** The item was made from this entry. Items without a source id are matched by slug. */
export function isMadeFrom(item: ItemDocument, entry: Pf2eCompendiumEntry): boolean {
  if (item.type !== entry.category) return false;
  const source = sourceIdOf(item);
  if (source && entry.id.startsWith('fvtt-')) return idOfRef(source) === entry.id.slice(5);
  return itemSlugOf(item) === entry.slug;
}

function sourceIdFor(entry: Pf2eCompendiumEntry, ref: string | undefined): string {
  const pack = (ref ? parseCompendiumRef(ref)?.pack : undefined) ?? `${entry.category}s`;
  return entry.id.startsWith('fvtt-') ? `Compendium.pf2e.${pack}.Item.${entry.id.slice(5)}` : '';
}

/** Items without `ids` and without everything those items granted, except grants that detach. */
export function removeWithGrants(
  items: readonly ItemDocument[],
  ids: Iterable<string>,
): ItemDocument[] {
  const removed = new Set(ids);
  for (let size = -1; size !== removed.size; ) {
    size = removed.size;
    for (const item of items) {
      const granter = rec(pf2eFlags(item).grantedBy);
      if (removed.has(str(granter.id)) && granter.onDelete !== 'detach') removed.add(item.id);
    }
  }
  return items.filter((item) => !removed.has(item.id));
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
function humanizeKey(key: string): string {
  const parts = key.split('.').filter((p) => !GENERIC_SEGMENTS.has(p.toLowerCase()));
  return capitalized(spaced(parts[parts.length - 1] ?? key));
}

const isLocalizationKey = (text: string): boolean => /^PF2E\.[\w.-]+$/.test(text);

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
  corrosive: 'Едкая',
  greaterCorrosive: 'Едкая (высшая)',
  flaming: 'Пылающая',
  greaterFlaming: 'Пылающая (высшая)',
  frost: 'Морозная',
  greaterFrost: 'Морозная (высшая)',
  shock: 'Шоковая',
  greaterShock: 'Шоковая (высшая)',
  thundering: 'Громовая',
  greaterThundering: 'Громовая (высшая)',
  disrupting: 'Разрушающая нежить',
  greaterDisrupting: 'Разрушающая нежить (высшая)',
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

export function choiceLabel(label: string, value: unknown, locale: Locale): string {
  const ru = locale === 'ru';
  if (label && !isLocalizationKey(label)) return label;
  const last = label.split('.').pop() ?? '';
  const feet = /^PF2E\.Foot\.Preformatted\.(\d+)$/.exec(label);
  if (feet) return ru ? `${feet[1]} футов` : `${feet[1]} feet`;
  if (/\.(?:Numbers|SpellRank)\.\w+$/.test(label)) return String(value);
  if (ru && label) {
    const named = label.split('.').filter((p) => !GENERIC_SEGMENTS.has(p.toLowerCase())).pop() ?? '';
    const own = KEY_LABELS_RU[named];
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
  if (label) return humanizeKey(label);
  return typeof value === 'string' ? (parseCompendiumRef(value)?.key ?? humanizeKey(value)) : String(value);
}

// ---------------------------------------------------------------------------
// Roll options
// ---------------------------------------------------------------------------
const SIZE_ORDER = ['tiny', 'sm', 'med', 'lg', 'huge', 'grg'];
const SIZE_NAMES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Roll options of the actor for choices and grants, with the spellings of Foundry added. */
function actorOptions(actor: ActorDocument): Set<string> {
  const d = (actor.system.derived ?? {}) as Derived;
  const options = new Set([...buildRollOptions({ self: actor }), ...(d.rollOptions ?? [])]);
  const size = [...options].map((o) => /^self:size:(\w+)$/.exec(o)?.[1]).find(Boolean);
  const index = size ? SIZE_ORDER.indexOf(size) : -1;
  if (index >= 0) options.add(`self:size:${index}`).add(`self:size:${SIZE_NAMES[index]}`);
  const skills = rec(d.skills);
  for (const slug of SKILL_SLUGS) {
    const rank = rec(skills[slug]).rank;
    if (typeof rank === 'number') options.add(`skill:${slug}:rank:${rank}`);
  }
  for (const it of actor.items) {
    if (it.type === 'effect') options.add(`self:effect:${itemSlugOf(it).replace(/^effect-/, '')}`);
  }
  return options;
}

function weaponOptions(item: ItemDocument): Set<string> {
  const s = rec(item.system);
  const options = buildRollOptions({ item });
  options.add(`item:hands-held:${s.carryType === 'held' ? Math.max(1, Number(s.handsHeld) || 1) : 0}`);
  return options;
}

// ---------------------------------------------------------------------------
// Choices
// ---------------------------------------------------------------------------
const ENERGY_TYPES = ['acid', 'cold', 'electricity', 'fire', 'force', 'sonic', 'vitality', 'void'];

function configChoices(config: string, locale: Locale): EffectChoice[] {
  const damage = (type: string): EffectChoice => ({
    value: type,
    label: DAMAGE_TYPE_LABELS[type as DamageType]?.[locale] ?? formatTraitLabel(type, locale),
  });
  const byLabel = (list: EffectChoice[]): EffectChoice[] =>
    list.sort((a, b) => a.label.localeCompare(b.label));
  switch (config) {
    case 'skills':
      return byLabel(SKILL_SLUGS.map((s) => ({ value: s, label: SKILL_DEFINITIONS[s][locale] })));
    case 'damageTypes':
      return byLabel(Object.keys(DAMAGE_TYPE_LABELS).map(damage));
    case 'energyDamageTypes':
      return byLabel(ENERGY_TYPES.map(damage));
    case 'ranks':
      return Array.from({ length: 10 }, (_, i) => ({
        value: i + 1,
        label: locale === 'ru' ? `Ранг ${i + 1}` : `Rank ${i + 1}`,
      }));
    default:
      return [];
  }
}

function inflateChoices(
  raw: unknown,
  actor: ActorDocument,
  options: ReadonlySet<string>,
  locale: Locale,
): EffectChoice[] {
  if (typeof raw === 'string') return configChoices(raw, locale);
  if (Array.isArray(raw)) {
    return raw
      .filter(isRecord)
      .filter((c) => evaluatePredicate((c.predicate ?? []) as RawPredicate, options))
      .map((c) => ({
        value: c.value,
        label: choiceLabel(str(c.label), c.value, locale),
        img: str(c.img) || undefined,
      }));
  }
  const query = rec(raw);
  const predicate = (Array.isArray(query.predicate) ? query.predicate : []) as RawPredicate;
  if (typeof query.config === 'string') {
    return configChoices(query.config, locale).filter((c) => {
      const own = JSON.parse(
        JSON.stringify(predicate).replaceAll('{choice|value}', String(c.value)),
      ) as RawPredicate;
      return evaluatePredicate(own, options);
    });
  }
  if (typeof query.itemType === 'string') {
    // Any item of the compendium, by the filter of the rule
    const type = query.itemType as CompendiumCategory;
    const filter = (Array.isArray(query.filter) ? query.filter : []) as RawPredicate;
    return pf2eEffectLibrary
      .list(type)
      .filter((e) =>
        evaluatePredicate(
          filter,
          new Set([...options, ...weaponOptions(createFromEntry(e, e.nameEn, locale))]),
        ),
      )
      .map((e) => ({
        value: query.slugsAsValues ? e.slug : slugRef(type, e.slug),
        label: locale === 'ru' ? e.nameRu || e.nameEn : e.nameEn,
        img: resolvePf2eIcon(e.img, e.category),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, locale));
  }
  const weapons = actor.items.filter((it) => it.type === 'weapon');
  const passes = (item: ItemDocument): boolean =>
    evaluatePredicate(predicate, new Set([...options, ...weaponOptions(item)]));
  if (query.ownedItems) {
    const types = Array.isArray(query.types) ? query.types : [];
    return actor.items
      .filter((it) => types.includes(it.type) && rec(it.system).category !== 'unarmed' && passes(it))
      .map((it) => ({ value: it.id, label: it.name, img: resolvePf2eIcon(it.img, it.type) }));
  }
  if (query.attacks || query.unarmedAttacks) {
    const seen = new Set<string>();
    return ((actor.system.derived as Derived | undefined)?.strikes ?? []).flatMap((strike) => {
      const { name } = strike;
      const slug = 'slug' in strike && strike.slug ? strike.slug : slugifyPf2e(name);
      const itemId = 'itemId' in strike ? strike.itemId : undefined;
      const item = weapons.find((it) => it.id === itemId);
      const own = item
        ? passes(item)
        : evaluatePredicate(
            predicate,
            new Set([...options, 'item:category:unarmed', `item:slug:${slug}`]),
          );
      if (!own || seen.has(slug)) return [];
      seen.add(slug);
      return [
        { value: slug, label: name, img: item ? resolvePf2eIcon(item.img, item.type) : undefined },
      ];
    });
  }
  return [];
}

const camel = (slug: string): string =>
  slug.replace(/-+([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());

function flagOf(rule: Raw, slug: string): string {
  const flag = str(rule.flag).replace(/[^-a-z0-9]/gi, '');
  return flag || camel(str(rule.slug) || slug);
}

const CHOICE_PROMPT: Readonly<Record<Locale, string>> = {
  ru: 'Выберите вариант',
  en: 'Choose an option',
};

interface AnsweredChoices {
  readonly rules: Raw[];
  readonly selections: Record<string, unknown>;
  readonly nameSuffixes: readonly string[];
}

function answerChoices(
  input: EffectBuildInput,
  name: string,
  options: Set<string>,
): AnsweredChoices | EffectChoiceRequest {
  const { entry, actor, locale } = input;
  const selections: Record<string, unknown> = {};
  const nameSuffixes: string[] = [];
  const rules: Raw[] = [];
  const known = knownOptions(input);
  for (const rule of entry.rules as readonly Raw[]) {
    if (rule.key !== 'ChoiceSet') {
      rules.push({ ...rule });
      continue;
    }
    const folded = foldPredicate(rule.predicate ?? [], known) as RawPredicate;
    // As in Foundry: a choice that does not apply, or has no answers, takes no part
    if (!evaluatePredicate(folded, options)) continue;
    const flag = flagOf(rule, entry.slug);
    const choices = inflateChoices(foldChoices(rule.choices, known), actor, options, locale);
    if (choices.length === 0) continue;
    const answer = input.choices?.[flag];
    const picked =
      choices.find((c) => same(c.value, answer)) ??
      (choices.length === 1 || input.autoChoose ? choices[0] : undefined);
    if (!picked) {
      return {
        flag,
        effectName: name,
        prompt: isLocalizationKey(str(rule.prompt)) || !rule.prompt ? CHOICE_PROMPT[locale] : str(rule.prompt),
        img: resolvePf2eIcon(entry.img, entry.category),
        choices,
      };
    }
    selections[flag] = picked.value;
    if (rule.adjustName !== false) nameSuffixes.push(picked.label);
    const scalar = typeof picked.value === 'string' || typeof picked.value === 'number';
    if (scalar && str(rule.rollOption)) options.add(`${str(rule.rollOption)}:${String(picked.value)}`);
    const answered: Raw = { ...rule, flag, choices: choices.map((c) => ({ ...c })), selection: picked.value };
    delete answered.predicate;
    if (!scalar) delete answered.rollOption;
    rules.push(answered);
  }
  return { rules, selections, nameSuffixes };
}

/** `parent:*` and the signature of the origin are fixed for the life of the effect. */
function knownOptions(input: EffectBuildInput): (option: string) => boolean | null {
  const parent = new Set(input.aura?.parentOptions ?? []);
  return (option) => {
    if (option.startsWith('parent:') && input.aura) return parent.has(option);
    const signature = /^self:signature:(.+)$/.exec(option)?.[1];
    return signature && !signature.includes('{') ? signature === input.actor.id : null;
  };
}

const foldChoices = (choices: unknown, known: (option: string) => boolean | null): unknown =>
  Array.isArray(choices)
    ? choices.map((c) =>
        isRecord(c) && c.predicate ? { ...c, predicate: foldPredicate(c.predicate, known) } : c,
      )
    : choices;

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------
const stripPrefix = (name: string): string =>
  name.replace(/^(?:spell effect|effect|stance|aura|эффект заклинания|эффект|стойка|аура):\s*/i, '');

const readsBadge = (rules: unknown): boolean => /item[.|](?:system\.)?badge\.value/.test(JSON.stringify(rules));

function injectBadge(rules: readonly Raw[], value: number): Raw[] {
  const text = JSON.stringify(rules)
    .replace(/"@item\.(?:system\.)?badge\.value"/g, String(value))
    .replace(/@item\.(?:system\.)?badge\.value|\{item\|(?:system\.)?badge\.value\}/g, String(value));
  return JSON.parse(text) as Raw[];
}

/** New rules of an effect whose counter changed, or `null` when they do not depend on it. */
export function rulesForBadge(item: ItemDocument, value: number): Raw[] | null {
  const template = pf2eFlags(item).badgeRules;
  return Array.isArray(template) ? injectBadge(template as Raw[], value) : null;
}

function prepareRules(
  input: EffectBuildInput,
  rules: readonly Raw[],
  ctx: InjectionContext,
): Raw[] {
  const known = knownOptions(input);
  const label = stripPrefix(ctx.item.name);
  return rules.map((rule) => {
    const out = injectReferences(rule, ctx) as Raw;
    if (Array.isArray(out.predicate)) out.predicate = foldPredicate(out.predicate, known);
    if (typeof out.label === 'string' && isLocalizationKey(out.label)) {
      out.label = humanizeKey(out.label);
    } else if (!out.label && ['FlatModifier', 'DamageDice', 'Aura'].includes(String(out.key))) {
      out.label = label;
    }
    if (out.key === 'Aura' && !out.slug) out.slug = ctx.item.slug;
    return out;
  });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------
function createFromEntry(entry: Pf2eCompendiumEntry, name: string, locale: Locale): ItemDocument {
  const description = locale === 'ru' ? entry.descRu || entry.descEn : entry.descEn || entry.descRu;
  return createPf2eItem(
    entry.category as Parameters<typeof createPf2eItem>[0],
    name,
    {
      slug: entry.slug,
      description,
      descriptionEn: entry.descEn,
      traits: { value: [...entry.traits], rarity: entry.rarity },
      rules: [...entry.rules],
      source: entry.source,
      ...entry.system,
    } as Record<string, unknown>,
    { img: entry.img ?? '' },
  );
}

const withFlags = (item: ItemDocument, sourceId: string, flags: Raw): ItemDocument => ({
  ...item,
  flags: {
    ...item.flags,
    ...(sourceId ? { core: { ...rec(rec(item.flags).core), sourceId } } : {}),
    pf2e: { ...pf2eFlags(item), ...flags },
  } as ItemDocument['flags'],
});

/** Items granted by the rules of `parent`, linked to it. */
function grantItems(
  input: EffectBuildInput,
  parent: ItemDocument,
  options: ReadonlySet<string>,
  depth: number,
): { readonly items: ItemDocument[]; readonly links: Raw } {
  const items: ItemDocument[] = [];
  const links: Raw = {};
  const rules = rec(parent.system).rules;
  for (const rule of (Array.isArray(rules) ? rules : []).filter(isRecord)) {
    if (rule.key !== 'GrantItem' || typeof rule.uuid !== 'string' || depth >= 3) continue;
    if (!evaluatePredicate((rule.predicate ?? []) as RawPredicate, options)) continue;
    const entry = pf2eEffectLibrary.lookup(rule.uuid);
    if (!entry || entry.documentType !== 'Item') continue;
    if (rule.allowDuplicate === false && input.actor.items.some((it) => isMadeFrom(it, entry))) continue;

    const actions = rec(rule.onDeleteActions);
    const grantedBy = { id: parent.id, onDelete: str(actions.granter) || 'cascade' };
    let granted: ItemDocument[];
    if (entry.category === 'effect') {
      const built = buildEffectItems(
        {
          entry,
          ref: rule.uuid,
          actor: input.actor,
          origin: input.origin,
          originTokenId: input.originTokenId,
          locale: input.locale,
          choices: rec(rule.preselectChoices),
          autoChoose: true,
        },
        depth + 1,
      );
      granted = [...(built.items ?? [])];
    } else {
      const name = input.locale === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn;
      granted = [withFlags(createFromEntry(entry, name, input.locale), sourceIdFor(entry, rule.uuid), {})];
    }
    const [first, ...nested] = granted;
    if (!first) continue;
    let system = rec(first.system);
    for (const change of (Array.isArray(rule.alterations) ? rule.alterations : []).filter(isRecord)) {
      if (change.property !== 'badge-value' || typeof change.value !== 'number') continue;
      system =
        first.type === 'condition'
          ? { ...system, value: { isValued: true, value: change.value } }
          : { ...system, badge: { ...rec(system.badge), value: change.value } };
    }
    const item = withFlags({ ...first, system } as ItemDocument, '', { grantedBy });
    items.push(item, ...nested);
    links[str(rule.flag) || camel(itemSlugOf(item))] = {
      id: item.id,
      onDelete: str(actions.grantee) || 'detach',
    };
  }
  return { items, links };
}

/** The effect and everything it grants, or the question that has to be answered first. */
export function buildEffectItems(input: EffectBuildInput, depth = 0): EffectBuildResult {
  const { entry, actor, locale, aura, sourceItem } = input;
  const baseName = locale === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn || entry.nameRu;
  const options = actorOptions(actor);
  const answered = answerChoices(input, baseName, options);
  if ('flag' in answered) return { choice: answered };

  const suffix = answered.nameSuffixes.join(', ');
  const name = suffix ? `${baseName} (${suffix})` : baseName;
  const draft = createFromEntry(entry, name, locale);
  const system: Raw = { ...rec(draft.system) };
  if (aura && aura.level !== null) system.level = aura.level;

  const badge = rec(system.badge).value;
  const counts = readsBadge(answered.rules);
  const rules = prepareRules(input, answered.rules, {
    actor,
    origin: input.origin,
    item: {
      id: draft.id,
      name: baseName,
      slug: entry.slug,
      level: Number(system.level) || 1,
      description: str(system.description),
    },
    selections: answered.selections,
  });
  const badgeValue = typeof badge === 'number' ? badge : 1;
  system.rules = counts ? injectBadge(rules, badgeValue) : rules;

  const traits = { ...rec(system.traits) };
  const own = Array.isArray(traits.value) ? traits.value.map(String) : [];
  if (input.traits) traits.value = [...input.traits];
  else if (aura && own.length === 0) traits.value = [...aura.traits];
  if (aura && aura.otherTags.length > 0) {
    traits.otherTags = [
      ...new Set([...(Array.isArray(traits.otherTags) ? traits.otherTags : []), ...aura.otherTags]),
    ];
  }
  system.traits = traits;
  if (aura?.unlimited) {
    system.duration = { ...rec(system.duration), value: -1, unit: 'unlimited', sustained: false };
  }
  system.context = {
    origin: {
      actor: (input.origin ?? actor).id,
      token: input.originTokenId ?? null,
      item: sourceItem?.id ?? null,
    },
  };

  const effect = withFlags({ ...draft, system } as ItemDocument, sourceIdFor(entry, input.ref), {
    rulesSelections: answered.selections,
    ...(counts ? { badgeRules: rules } : {}),
    ...(sourceItem ? { selfEffectOf: sourceItem.id } : {}),
    ...(aura
      ? { aura: { slug: aura.slug, origin: aura.origin, removeOnExit: aura.removeOnExit } }
      : {}),
  });
  const grants = grantItems(input, effect, options, depth);
  if (grants.items.length === 0) return { items: [effect] };
  return { items: [withFlags(effect, '', { itemGrants: grants.links }), ...grants.items] };
}
