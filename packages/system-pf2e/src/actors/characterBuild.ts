import type { ItemDocument } from '@delve/shared';
import { CORE_TRAIT_LABELS_RU } from '../compendium/traitLabels.js';
import {
  ARMOR_CATEGORIES,
  ATTRIBUTE_ABBREVIATIONS,
  BASE_WEAPONS,
  SAVE_TYPES,
  SKILL_SLUGS,
  SPECIFIC_LORES,
  WEAPON_CATEGORIES,
  WEAPON_GROUP_LABELS,
  calculateProficiencyBonus,
  slugifyLoreSkill,
  slugifyPf2e,
  type ArmorCategory,
  type AttributeSlug,
  type BilingualLabel,
  type ProficiencyRank,
  type SaveType,
  type SkillSlug,
  type WeaponCategory,
} from '../constants/index.js';
import { grantLinks, granterLink } from '../effects/grants.js';
import { isSubclassFeature } from '../feats/featData.js';
import {
  applyDotPathChange,
  type ActiveEffectLikeEntry,
  type MartialProficiencyEntry,
  type RankKeeper,
} from '../rules/elements/index.js';
import { evaluatePredicate, type RawPredicate } from '../rules/modifiers/index.js';
import type { AttributeBuild } from './attributeBuild.js';
import type {
  AncestrySystemData,
  BackgroundSystemData,
  CharacterSystemData,
  ClassSystemData,
  DeitySystemData,
  FeatSystemData,
  Pf2eSenseEntry,
} from '../schemas/index.js';

/**
 * What the ancestry, the background, the class and the features make of a character: ranks, class
 * DCs, languages and senses (`prepareActorData` of the items in `foundryvtt/pf2e`). Rules change the
 * ranks afterwards, in their order.
 */

type Text = Pick<BilingualLabel, 'ru' | 'en'>;

interface Ranked {
  rank: ProficiencyRank;
}

interface MartialState extends Ranked {
  label?: Text;
  definition?: RawPredicate;
  sameAs?: string;
  maxRank?: ProficiencyRank;
  custom?: boolean;
  visible?: boolean;
}

interface ClassDcState extends Ranked {
  attribute: AttributeSlug;
  label: Text;
  primary: boolean;
}

/** Named as the rules data names it: rules read and change these paths. */
interface BuildState {
  perception: Ranked;
  saves: Record<SaveType, Ranked>;
  /** `auto`: the rank without the increases that the player has spent. */
  skills: Record<string, Ranked & { auto: ProficiencyRank }>;
  proficiencies: {
    attacks: Record<string, MartialState>;
    defenses: Record<string, MartialState>;
    spellcasting: Ranked;
    classDCs: Record<string, ClassDcState>;
  };
  build: { languages: { max: number; granted: { slug: string; source: string }[] } };
}

/** A proficiency with weapons or armor, as the sheet lists it. */
export interface MartialProficiency {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly rank: ProficiencyRank;
  /** Proficiency bonus of the rank. */
  readonly bonus: number;
  /** Added by the player: may be changed and deleted. */
  readonly custom: boolean;
  readonly definition?: RawPredicate;
}

export interface CharacterRanks {
  readonly perception: ProficiencyRank;
  readonly fortitude: ProficiencyRank;
  readonly reflex: ProficiencyRank;
  readonly will: ProficiencyRank;
  readonly spellcasting: ProficiencyRank;
}

export interface ClassDcSource {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly rank: ProficiencyRank;
  readonly attribute: AttributeSlug;
  readonly primary: boolean;
}

/** A lore that a rule gives: Esoteric Lore of a thaumaturge, Additional Lore. */
export interface RuleLore {
  readonly slug: string;
  readonly labelRu: string;
  readonly labelEn: string;
  readonly rank: ProficiencyRank;
  readonly attribute: AttributeSlug;
}

export interface CharacterLanguages {
  /** Known without a choice, each with what gave it. */
  readonly granted: readonly { readonly slug: string; readonly source: string }[];
  /** How many more may be chosen. */
  readonly max: number;
  /** All that the character speaks. */
  readonly known: readonly string[];
}

const asRank = (value: unknown): ProficiencyRank =>
  Math.min(4, Math.max(0, Math.trunc(Number(value) || 0))) as ProficiencyRank;
const best = (...ranks: readonly unknown[]): ProficiencyRank =>
  asRank(Math.max(...ranks.map(asRank)));

const slugOf = (item: ItemDocument): string => {
  const { slug } = item.system as { slug?: unknown };
  return typeof slug === 'string' && slug ? slug : slugifyPf2e(item.name);
};
const systemOf = <T>(item: ItemDocument | undefined): T | undefined =>
  item?.system as T | undefined;

const titled = (slug: string): string =>
  slug.replace(
    /(^|-)([a-z])/g,
    (_, dash: string, ch: string) => (dash ? ' ' : '') + ch.toUpperCase(),
  );

/** Name of a class DC that an archetype gives. */
const classLabel = (slug: string): Text => ({
  ru: CORE_TRAIT_LABELS_RU[slug] ?? titled(slug),
  en: titled(slug),
});

const WEAPON_CATEGORY_LABELS: Readonly<Record<WeaponCategory, Text>> = {
  unarmed: { ru: 'Безоружные атаки', en: 'Unarmed Attacks' },
  simple: { ru: 'Простое оружие', en: 'Simple Weapons' },
  martial: { ru: 'Воинское оружие', en: 'Martial Weapons' },
  advanced: { ru: 'Экзотическое оружие', en: 'Advanced Weapons' },
};
const ARMOR_CATEGORY_LABELS: Readonly<Record<ArmorCategory, Text>> = {
  unarmored: { ru: 'Защита без доспехов', en: 'Unarmored Defense' },
  light: { ru: 'Лёгкие доспехи', en: 'Light Armor' },
  medium: { ru: 'Средние доспехи', en: 'Medium Armor' },
  heavy: { ru: 'Тяжёлые доспехи', en: 'Heavy Armor' },
};
const BASE_WEAPON_LABELS = new Map(BASE_WEAPONS.map((w) => [w.value, { ru: w.ru, en: w.en }]));

/** Name of a proficiency by its key: a category, `weapon-group-sword`, `weapon-base-longsword`. */
export function martialLabel(key: string): Text {
  const own: Readonly<Record<string, Text>> = {
    ...WEAPON_CATEGORY_LABELS,
    ...ARMOR_CATEGORY_LABELS,
  };
  if (own[key]) return own[key];
  const [, kind, slug = ''] = /^weapon-(group|base)-(.+)$/.exec(key) ?? [];
  const known =
    kind === 'group'
      ? (WEAPON_GROUP_LABELS as Readonly<Record<string, Text | undefined>>)[slug]
      : BASE_WEAPON_LABELS.get(slug);
  return known ?? { ru: titled(slug || key), en: titled(slug || key) };
}

/** Weapons that count as another one for proficiency (`CONFIG.PF2E.equivalentWeapons`). */
const EQUIVALENT_WEAPONS: Readonly<Record<string, string>> = {
  'composite-longbow': 'longbow',
  'composite-shortbow': 'shortbow',
  'big-boom-gun': 'hand-cannon',
  'spoon-gun': 'hand-cannon',
};

const OWN_PATH =
  /^(?:perception\.rank|saves\.[a-z]+\.rank|skills\.[a-z-]+\.rank|proficiencies\.(?:(?:attacks|defenses)\.[\w-]+|spellcasting)\.rank|proficiencies\.classDCs\.[a-z-]+\.(?:rank|attribute|ability)|build\.languages\.(?:max|granted))$/;

// ---------------------------------------------------------------------------
// Features that others switch off
// ---------------------------------------------------------------------------
/** `featCanHaveKeyOptions`: only a feature that makes a subclass has a say in such things. */
function isSubclass(item: ItemDocument, byId: ReadonlyMap<string, ItemDocument>): boolean {
  return isSubclassFeature(item, byId.get(granterLink(item)?.id ?? ''));
}

/** Features that do nothing while another one takes their place, with everything they granted. */
export function suppressedItems(items: readonly ItemDocument[]): ReadonlySet<string> {
  const byId = new Map(items.map((it) => [it.id, it]));
  const out = new Set<string>();
  const suppress = (item: ItemDocument): void => {
    if (out.has(item.id)) return;
    out.add(item.id);
    for (const { id } of Object.values(grantLinks(item))) {
      const given = byId.get(id);
      if (given?.type === 'feat' || given?.type === 'action') suppress(given);
    }
  };
  for (const item of items) {
    if (item.type !== 'feat') continue;
    const rawRefs = systemOf<FeatSystemData>(item)?.subfeatures?.suppressedFeatures ?? [];
    if (rawRefs.length === 0 || !isSubclass(item, byId)) continue;
    // The packs refer to a feature by its name, a feature dropped on the sheet has the id of its source
    const refs = new Set(rawRefs);
    const slugs = new Set(rawRefs.map((ref) => slugifyPf2e(ref.slice(ref.lastIndexOf('.') + 1))));
    for (const it of items) {
      if (it.type !== 'feat' || it.id === item.id) continue;
      const { sourceId } = (it.flags?.core ?? {}) as { sourceId?: string };
      if (slugs.has(slugOf(it)) || (sourceId && refs.has(sourceId))) suppress(it);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// The build
// ---------------------------------------------------------------------------
export interface CharacterBuildInput {
  readonly sys: CharacterSystemData;
  /** Items without the suppressed ones. */
  readonly items: readonly ItemDocument[];
  readonly classes: readonly ItemDocument[];
  readonly abilities: Readonly<Record<AttributeSlug, number>>;
  readonly keyOptions: readonly AttributeSlug[];
  readonly attributes: AttributeBuild;
}

/** Attributes the key attribute may be: those of the classes and of the subclasses. */
export function keyOptionsOf(
  items: readonly ItemDocument[],
  classes: readonly ItemDocument[],
): AttributeSlug[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  return [
    ...new Set([
      ...classes.flatMap((it) => systemOf<ClassSystemData>(it)?.keyAbilityOptions ?? []),
      ...items.flatMap((it) => {
        if (it.type !== 'feat') return [];
        const options = systemOf<FeatSystemData>(it)?.subfeatures?.keyOptions ?? [];
        return options.length > 0 && isSubclass(it, byId) ? options : [];
      }),
    ]),
  ];
}

export class CharacterBuild {
  /** Attributes the key attribute may be. */
  readonly keyOptions: readonly AttributeSlug[];
  readonly keyAttribute: AttributeSlug;
  readonly traits: readonly string[];
  /** Senses of the ancestry and of the features. */
  readonly senses: readonly Pf2eSenseEntry[];
  private readonly lores: readonly { readonly slug: string; readonly rank: ProficiencyRank }[];
  private readonly byType: ReadonlyMap<string, ItemDocument>;

  constructor(private readonly input: CharacterBuildInput) {
    const { sys, items, classes, abilities, keyOptions, attributes } = input;
    this.byType = new Map(items.map((it) => [it.type, it]));
    this.keyOptions = keyOptions;
    const stored = sys.details.keyAttribute;
    const isFree = classes.length === 0 || keyOptions.length === 0;
    this.keyAttribute = isFree
      ? stored
      : attributes.manual
        ? keyOptions.includes(stored)
          ? stored
          : [...keyOptions].sort((a, b) => abilities[b] - abilities[a])[0]!
        : (attributes.boosts.class ?? keyOptions[0]!);
    const traitsOf = (type: string): readonly string[] =>
      (this.byType.get(type)?.system.traits as { value?: string[] } | undefined)?.value ?? [];
    this.traits = [
      ...new Set([...sys.traits.value, ...traitsOf('ancestry'), ...traitsOf('heritage')]),
    ];
    this.senses = this.findSenses();
    this.lores = items
      .filter((it) => it.type === 'lore')
      .map((it) => ({
        slug: slugifyLoreSkill(slugOf(it)),
        rank: asRank((it.system as { proficient?: unknown }).proficient),
      }));
  }

  private get feats(): readonly ItemDocument[] {
    return this.input.items.filter((it) => it.type === 'feat');
  }

  // -------------------------------------------------------------------------
  // Senses (`FeatPF2e.prepareActorData`)
  // -------------------------------------------------------------------------
  private findSenses(): Pf2eSenseEntry[] {
    const ancestry = this.byType.get('ancestry');
    const own = systemOf<AncestrySystemData>(ancestry)?.senses ?? [];
    const found = new Map<string, Pf2eSenseEntry>(own.map((sense) => [sense.type, sense]));
    const reach = (sense: Pf2eSenseEntry): number => sense.range ?? Infinity;
    const keen = (sense: Pf2eSenseEntry): number =>
      ['vague', 'imprecise', 'precise'].indexOf(sense.acuity);
    for (const feat of this.feats) {
      const senses = systemOf<FeatSystemData>(feat)?.subfeatures?.senses ?? {};
      for (const [type, { acuity, range, special }] of Object.entries(senses)) {
        if (type === 'darkvision' && special && !this.seesInDark(feat, special)) continue;
        const sense: Pf2eSenseEntry = { type, acuity, range };
        const known = found.get(type);
        if (!known || reach(sense) > reach(known) || keen(sense) > keen(known))
          found.set(type, sense);
      }
    }
    return [...found.values()];
  }

  /** Darkvision that needs low-light vision, or the same feat taken before. */
  private seesInDark(
    feat: ItemDocument,
    special: { readonly ancestry: boolean; readonly llv: boolean; readonly second: boolean },
  ): boolean {
    if (!special.ancestry && !special.llv && !special.second) return true;
    const LLV = 'low-light-vision';
    const ancestry = this.byType.get('ancestry');
    const taken = (it: ItemDocument): number => systemOf<FeatSystemData>(it)?.levelTaken ?? 1;
    const senseRule = (it: ItemDocument | undefined): boolean =>
      ((it?.system.rules ?? []) as Record<string, unknown>[]).some(
        (r) => r.key === 'Sense' && !r.ignored && r.selector === LLV,
      );
    const gives = (it: ItemDocument): boolean =>
      Boolean(systemOf<FeatSystemData>(it)?.subfeatures?.senses[LLV]);
    const others = this.feats.filter((it) => it !== feat);
    const byAncestry =
      Boolean(systemOf<AncestrySystemData>(ancestry)?.senses.some((s) => s.type === LLV)) ||
      others.some(
        (it) =>
          gives(it) &&
          it.system.category === 'ancestryfeature' &&
          (it.system.location === ancestry?.id || granterLink(it)?.id === ancestry?.id),
      );
    const earlier = others.filter((it) => taken(it) <= taken(feat));
    return (
      (special.ancestry && byAncestry) ||
      (special.second && earlier.some((it) => slugOf(it) === slugOf(feat))) ||
      (special.llv &&
        (byAncestry ||
          senseRule(this.byType.get('heritage')) ||
          senseRule(this.byType.get('background')) ||
          earlier.some((it) => gives(it) || senseRule(it))))
    );
  }

  // -------------------------------------------------------------------------
  // Ranks before the rules
  // -------------------------------------------------------------------------
  private ranks(): BuildState {
    const { sys, classes, abilities } = this.input;
    const stored = sys.proficiencies;
    const martial = <K extends string>(keys: readonly K[], from: Record<K, unknown>) =>
      Object.fromEntries(keys.map((key) => [key, { rank: asRank(from[key]) }]));
    const ancestry = this.byType.get('ancestry');
    const { languages = [], additionalLanguagesCount = 0 } =
      systemOf<AncestrySystemData>(ancestry) ?? {};
    const state: BuildState = {
      perception: { rank: asRank(stored.perception) },
      saves: {
        fortitude: { rank: stored.saves.fortitude },
        reflex: { rank: stored.saves.reflex },
        will: { rank: stored.saves.will },
      },
      skills: Object.fromEntries(
        SKILL_SLUGS.map((slug) => [slug, { rank: asRank(stored.skills[slug]), auto: 0 as const }]),
      ),
      proficiencies: {
        attacks: martial(WEAPON_CATEGORIES, stored.attacks),
        defenses: martial(ARMOR_CATEGORIES, stored.defenses),
        spellcasting: { rank: 0 },
        classDCs: {},
      },
      build: {
        languages: {
          max: additionalLanguagesCount + Math.max(0, abilities.int),
          granted: languages.map((slug) => ({ slug, source: ancestry?.name ?? '' })),
        },
      },
    };
    const { attacks, defenses, classDCs, spellcasting } = state.proficiencies;
    for (const { slug, rank } of stored.custom) {
      const at = attacks[slug];
      attacks[slug] = { rank: best(at?.rank, rank), custom: !at };
    }

    const raise = (at: Ranked | undefined, rank: unknown): void => {
      if (at) at.rank = best(at.rank, rank);
    };
    const train = (slugs: readonly string[] = []): void => {
      for (const slug of slugs) {
        const skill = state.skills[slug];
        raise(skill, 1);
        if (skill) skill.auto = best(skill.auto, 1);
      }
    };
    train(systemOf<BackgroundSystemData>(this.byType.get('background'))?.trainedSkills);

    classes.forEach((item, index) => {
      const s = item.system as unknown as ClassSystemData;
      raise(state.perception, s.perception);
      for (const save of SAVE_TYPES) raise(state.saves[save], s.savingThrows[save]);
      for (const key of WEAPON_CATEGORIES) raise(attacks[key], s.attacks[key]);
      for (const key of ARMOR_CATEGORIES) raise(defenses[key], s.defenses[key]);
      raise(spellcasting, s.spellcasting);
      train(s.trainedSkills);
      const key = this.keyAttribute;
      classDCs[slugOf(item)] = {
        rank: 1,
        // The key attribute of the second class is its own
        attribute:
          s.keyAbilityOptions.length === 0 || s.keyAbilityOptions.includes(key) || index === 0
            ? key
            : [...s.keyAbilityOptions].sort((a, b) => abilities[b] - abilities[a])[0]!,
        label: { ru: item.name, en: item.name },
        primary: index === 0,
      };
    });

    for (const feat of this.feats) {
      const sub = systemOf<FeatSystemData>(feat)?.subfeatures;
      if (!sub) continue;
      state.build.languages.max += sub.languages.slots;
      state.build.languages.granted.push(
        ...sub.languages.granted.map((slug) => ({ slug, source: feat.name })),
      );
      for (const [slug, { rank, attribute }] of Object.entries(sub.proficiencies)) {
        if (slug === 'perception') raise(state.perception, rank);
        else if (slug === 'spellcasting') raise(spellcasting, rank);
        else if (slug in state.saves) raise(state.saves[slug as SaveType], rank);
        else if ((WEAPON_CATEGORIES as readonly string[]).includes(slug))
          raise(attacks[slug], rank);
        else if ((ARMOR_CATEGORIES as readonly string[]).includes(slug))
          raise(defenses[slug], rank);
        else {
          classDCs[slug] ??= {
            rank: 0,
            attribute: attribute ?? 'str',
            label: classLabel(slug),
            primary: false,
          };
          raise(classDCs[slug], rank);
        }
      }
    }
    return state;
  }

  /** A fresh set of ranks: every pass over the rules starts from what the items give. */
  start(level: number, proficiencyWithoutLevel: boolean): LiveRanks {
    return new LiveRanks(
      this.ranks(),
      this.lores,
      this.input.abilities,
      level,
      proficiencyWithoutLevel,
    );
  }

  /** `details.deities.primary` for the rules. */
  get deity(): { readonly skill: string | null; readonly weapons: readonly string[] } | null {
    const deity = systemOf<DeitySystemData>(this.byType.get('deity'));
    if (!deity) return null;
    const skill = deity.skills[0] ?? null;
    return { skill, weapons: deity.favoredWeapons };
  }
}

/** Ranks while the rules are at work. */
export class LiveRanks implements RankKeeper {
  private options: string[] = [];
  private readonly ruleLores = new Map<string, RuleLore>();
  private favoredWeaponRank = 0;
  /** For `@actor.skills.crafting.rank` and the like in formulas. */
  readonly data: Readonly<Record<string, unknown>>;
  /** `@actor.classDCs.alchemist.mod`, up to date after every change. */
  private readonly dcData: Record<string, { mod: number; rank: ProficiencyRank }> = {};
  /** `@actor.attributes.classDC`. */
  readonly primaryClassDc = { totalModifier: 0, value: 10 };

  constructor(
    private readonly state: BuildState,
    private readonly lores: readonly { readonly slug: string; readonly rank: ProficiencyRank }[],
    private readonly abilities: Readonly<Record<AttributeSlug, number>>,
    private readonly level: number,
    private readonly proficiencyWithoutLevel: boolean,
  ) {
    this.data = { ...state, classDCs: this.dcData };
  }

  private bonusOf(rank: ProficiencyRank): number {
    const { level, proficiencyWithoutLevel } = this;
    return calculateProficiencyBonus(level, rank, { proficiencyWithoutLevel });
  }

  private syncClassDcs(): void {
    for (const [slug, dc] of Object.entries(this.state.proficiencies.classDCs)) {
      const mod = this.abilities[dc.attribute] + this.bonusOf(dc.rank);
      this.dcData[slug] = { mod, rank: dc.rank };
      if (dc.primary) Object.assign(this.primaryClassDc, { totalModifier: mod, value: 10 + mod });
    }
  }

  /** Puts `skill:athletics:rank:2` and the like in place of the previous ones. */
  sync(options: Set<string>): void {
    this.syncClassDcs();
    for (const option of this.options) options.delete(option);
    const { perception, saves, skills, proficiencies } = this.state;
    this.options = [
      `perception:rank:${perception.rank}`,
      ...ATTRIBUTE_ABBREVIATIONS.map((a) => `attribute:${a}:mod:${this.abilities[a]}`),
      ...SAVE_TYPES.map((save) => `save:${save}:rank:${saves[save].rank}`),
      ...Object.entries(skills).map(([slug, { rank }]) => `skill:${slug}:rank:${rank}`),
      ...this.lores
        .filter(({ slug }) => !this.ruleLores.has(slug))
        .concat([...this.ruleLores.values()])
        .map(({ slug, rank }) => `skill:${slug}:rank:${rank}`),
      ...Object.entries(proficiencies.attacks).map(
        ([slug, { rank }]) => `attack:${slug}:rank:${rank}`,
      ),
      ...Object.entries(proficiencies.defenses).map(
        ([slug, { rank }]) => `defense:${slug}:rank:${rank}`,
      ),
    ];
    for (const option of this.options) options.add(option);
  }

  change(
    { path, mode, value }: Pick<ActiveEffectLikeEntry, 'path' | 'mode' | 'value'>,
    options: Set<string>,
  ): void {
    if (/^flags\.(?:system|pf2e)\.favoredWeaponRank$/.test(path)) {
      this.favoredWeaponRank = Math.max(this.favoredWeaponRank, asRank(value));
      return;
    }
    const lore = /^system\.skills\.(.+-lore)$/.exec(path)?.[1];
    if (lore && typeof value === 'object' && value !== null) {
      this.addLore(lore, value as Readonly<Record<string, unknown>>);
      this.sync(options);
      return;
    }
    const own = path.replace(/^system\./, '');
    if (own === path || !OWN_PATH.test(own)) return;
    const [, dcSlug, field] = /^proficiencies\.classDCs\.([a-z-]+)\.(\w+)$/.exec(own) ?? [];
    const { state } = this;
    if (dcSlug) {
      const dc = (state.proficiencies.classDCs[dcSlug] ??= {
        rank: 0,
        attribute: 'str',
        label: classLabel(dcSlug),
        primary: false,
      });
      if (field !== 'rank') {
        const attribute = String(value) as AttributeSlug;
        if (ATTRIBUTE_ABBREVIATIONS.includes(attribute)) dc.attribute = attribute;
        this.syncClassDcs();
        return;
      }
    }
    const skill = state.skills[/^skills\.([a-z-]+)\.rank$/.exec(own)?.[1] ?? ''];
    if (own.startsWith('skills.') && !skill) return;
    if (own.startsWith('build.')) {
      applyDotPathChange(state as unknown as Record<string, unknown>, own, mode, value);
      return;
    }
    if (typeof value !== 'number') return;
    applyDotPathChange(state as unknown as Record<string, unknown>, own, mode, value);
    const at = own
      .split('.')
      .slice(0, -1)
      .reduce<unknown>((cursor, key) => (cursor as Record<string, unknown>)[key], state) as Ranked;
    at.rank = asRank(at.rank);
    if (skill && (mode === 'upgrade' || mode === 'override' || mode === 'add')) {
      skill.auto = best(skill.auto, mode === 'add' ? skill.rank : value);
    }
    this.sync(options);
  }

  private addLore(slug: string, value: Readonly<Record<string, unknown>>): void {
    const known = SPECIFIC_LORES.find((it) => it.value === slug);
    const given =
      typeof value.label === 'string' && !value.label.startsWith('PF2E.') ? value.label : '';
    const attribute = ATTRIBUTE_ABBREVIATIONS.find((a) => a === value.attribute) ?? 'int';
    this.ruleLores.set(slug, {
      slug,
      labelRu: given || known?.ru || titled(slug),
      labelEn: given || known?.en || titled(slug),
      rank: best(this.lores.find((it) => it.slug === slug)?.rank, value.rank),
      attribute,
    });
  }

  addMartial(entry: MartialProficiencyEntry, options: Set<string>): void {
    const block = this.state.proficiencies[entry.kind === 'defense' ? 'defenses' : 'attacks'];
    const known = block[entry.slug];
    block[entry.slug] = {
      rank: best(known?.rank, entry.rank),
      label: { ru: entry.labelRu, en: entry.labelEn },
      definition: entry.definition,
      sameAs: entry.sameAs,
      maxRank: entry.maxRank,
      visible: entry.visible,
    };
    this.sync(options);
  }

  /** The ranks when all rules have had their say (`prepareMartialProficiencies`). */
  finish(options: Set<string>, favoredWeapons: readonly string[]): FinalRanks {
    const { state } = this;
    const { attacks, defenses, classDCs, spellcasting } = state.proficiencies;
    if (this.favoredWeaponRank > 0) {
      for (const weapon of favoredWeapons) {
        const key = `weapon-base-${weapon}`;
        attacks[key] = { ...attacks[key], rank: best(attacks[key]?.rank, this.favoredWeaponRank) };
      }
    }
    const listed = (block: Record<string, MartialState>): MartialProficiency[] => {
      for (const data of Object.values(block)) {
        const base = data.sameAs ? block[data.sameAs]?.rank : undefined;
        if (base !== undefined) data.rank = best(data.rank, Math.min(base, data.maxRank ?? 4));
      }
      // Several feats may define the same group of weapons
      const byDefinition = new Map<string, string>();
      for (const [slug, data] of Object.entries(block)) {
        if (!data.definition) continue;
        const text = JSON.stringify(data.definition);
        const twin = byDefinition.get(text);
        if (twin && block[twin]!.rank >= data.rank) delete block[slug];
        else {
          if (twin) delete block[twin];
          byDefinition.set(text, slug);
        }
      }
      return Object.entries(block)
        .filter(([, { visible }]) => visible !== false)
        .map(([slug, { rank, label, custom, definition }]) => {
          const { ru, en } = label ?? martialLabel(slug);
          return {
            slug,
            labelRu: ru,
            labelEn: en,
            rank,
            bonus: this.bonusOf(rank),
            custom: custom === true,
            definition,
          };
        });
    };
    const lists = { attacks: listed(attacks), defenses: listed(defenses) };
    this.sync(options);
    return {
      ranks: {
        perception: state.perception.rank,
        fortitude: state.saves.fortitude.rank,
        reflex: state.saves.reflex.rank,
        will: state.saves.will.rank,
        spellcasting: spellcasting.rank,
      },
      baseSpellcasting: { rank: spellcasting.rank, bonus: this.bonusOf(spellcasting.rank) },
      skills: state.skills as Record<SkillSlug, { rank: ProficiencyRank; auto: ProficiencyRank }>,
      ruleLores: [...this.ruleLores.values()],
      martial: lists,
      classDCs: Object.entries(classDCs).map(([slug, { label, ...dc }]) => ({
        slug,
        labelRu: label.ru,
        labelEn: label.en,
        ...dc,
      })),
      languages: {
        max: state.build.languages.max,
        granted: state.build.languages.granted.filter(
          (it, i, all) => it?.slug && all.findIndex((other) => other.slug === it.slug) === i,
        ),
      },
      attackRank: (weapon, itemOptions) =>
        best(
          attacks[weapon.category]?.rank,
          weapon.group ? attacks[`weapon-group-${weapon.group}`]?.rank : 0,
          weapon.base
            ? attacks[`weapon-base-${EQUIVALENT_WEAPONS[weapon.base] ?? weapon.base}`]?.rank
            : 0,
          definedRank(attacks, itemOptions),
        ),
      defenseRank: (category, itemOptions) =>
        best(defenses[category]?.rank, definedRank(defenses, itemOptions)),
    };
  }
}

const definedRank = (
  block: Record<string, MartialState>,
  options: ReadonlySet<string>,
): ProficiencyRank =>
  best(
    0,
    ...Object.values(block)
      .filter(({ definition }) => definition && evaluatePredicate(definition, options))
      .map(({ rank }) => rank),
  );

export interface FinalRanks {
  readonly ranks: CharacterRanks;
  readonly baseSpellcasting: { readonly rank: ProficiencyRank; readonly bonus: number };
  readonly skills: Record<
    SkillSlug,
    { readonly rank: ProficiencyRank; readonly auto: ProficiencyRank }
  >;
  readonly ruleLores: readonly RuleLore[];
  readonly martial: {
    readonly attacks: readonly MartialProficiency[];
    readonly defenses: readonly MartialProficiency[];
  };
  readonly classDCs: readonly ClassDcSource[];
  readonly languages: Omit<CharacterLanguages, 'known'>;
  readonly attackRank: (
    weapon: {
      readonly category: string;
      readonly group: string | null;
      readonly base: string | null;
    },
    itemOptions: ReadonlySet<string>,
  ) => ProficiencyRank;
  readonly defenseRank: (category: string, itemOptions: ReadonlySet<string>) => ProficiencyRank;
}
