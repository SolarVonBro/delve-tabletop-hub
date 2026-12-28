import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  CREATURE_TRAITS,
  FEATURE_CATEGORIES,
  MAGIC_TRADITIONS,
  slugifyPf2e,
} from '../../constants/index.js';

/**
 * Automatic RollOptions Builder:
 * Populates O(1) `Set<string>` roll option flags from context:
 * `self:*`, `target:*`, `origin:*`, `item:*`, `action:*`, `check:*`, `scene:*`, and user toggles.
 */

export interface RollOptionsActorInput {
  readonly type: string;
  readonly level?: number;
  readonly size?: string;
  readonly traits?: readonly string[];
  readonly conditions?: Readonly<Record<string, number | boolean>>;
  readonly armorCategory?: string;
  /** The shield in use. */
  readonly shield?: {
    readonly raised: boolean;
    readonly broken: boolean;
    readonly destroyed: boolean;
  } | null;
  readonly encumbered?: boolean;
  readonly hp?: { readonly value: number; readonly max: number; readonly temp?: number };
  readonly feats?: readonly string[];
  readonly features?: readonly string[];
  readonly ancestrySlug?: string;
  readonly heritageSlug?: string;
  readonly backgroundSlug?: string;
  readonly classSlug?: string;
  readonly extraOptions?: readonly string[];
}

export interface RollOptionsItemInput {
  readonly id?: string;
  /** Item whose rule granted this one. */
  readonly granterId?: string;
  readonly slug?: string;
  readonly type?: string;
  readonly category?: string;
  readonly group?: string;
  readonly level?: number;
  readonly traits?: readonly string[];
  readonly material?: string | null;
  readonly potencyRune?: number;
  readonly strikingRune?: string;
  readonly propertyRunes?: readonly string[];
  readonly hands?: number;
  readonly isMelee?: boolean;
  readonly isRanged?: boolean;
  readonly isThrown?: boolean;
  readonly baseType?: string;
  readonly tags?: readonly string[];
  readonly rarity?: string;
  /** Ancestry of a heritage; versatile heritages have none. */
  readonly ancestry?: string;
  readonly equipped?: boolean;
  readonly damageType?: string;
  readonly damageDice?: number;
  readonly damageDie?: string;
  readonly rangeIncrement?: number;
  /** Hands of the usage: `1`, `1+` or `2`. */
  readonly usageHands?: string;
  /** What an action or feat costs its user; passive ones cost nothing. */
  readonly actionCost?: { readonly type: string; readonly value: number };
  /** The action can be used only so often. */
  readonly isLimited?: boolean;
}

export interface RollOptionsContext {
  readonly self?: ActorDocument | RollOptionsActorInput | null;
  readonly target?: ActorDocument | RollOptionsActorInput | null;
  readonly origin?: ActorDocument | RollOptionsActorInput | null;
  readonly item?: ItemDocument | RollOptionsItemInput | null;
  readonly action?: { readonly slug: string; readonly traits?: readonly string[] } | null;
  readonly check?: {
    readonly type?: string;
    readonly slug?: string;
    readonly traits?: readonly string[];
  } | null;
  readonly scene?: {
    readonly darkness?: number;
    readonly traits?: readonly string[];
    readonly regions?: readonly string[];
  } | null;
  /** User-controlled RollOption toggles (e.g. `{ 'self:stance:mountain': true, 'target:flanked': true }`). */
  readonly toggles?: Readonly<Record<string, boolean>> | null;
  readonly extra?: readonly string[] | ReadonlySet<string> | null;
}

function isActorDocument(val: ActorDocument | RollOptionsActorInput): val is ActorDocument {
  return 'prototypeToken' in val && 'system' in val;
}

function isItemDocument(val: ItemDocument | RollOptionsItemInput): val is ItemDocument {
  return 'ownership' in val && 'system' in val;
}

function extractActorInput(actor: ActorDocument | RollOptionsActorInput): RollOptionsActorInput {
  if (!isActorDocument(actor)) return actor;

  const sys = actor.system as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const traitsObj = { ...(sys.traits as Record<string, unknown> | undefined) };
  const attributes = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const hpObj = (attributes.hp as Record<string, unknown> | undefined) ?? {};
  const shieldObj = (attributes.shield as Record<string, unknown> | undefined) ?? {};
  const derived = (sys.derived as Record<string, unknown> | undefined) ?? {};

  if (Array.isArray(derived.traits)) traitsObj.value = derived.traits;

  const levelRaw =
    typeof details.level === 'number'
      ? details.level
      : typeof (details.level as Record<string, unknown> | undefined)?.value === 'number'
        ? ((details.level as Record<string, unknown>).value as number)
        : undefined;

  const sizeRaw =
    typeof traitsObj.size === 'string'
      ? traitsObj.size
      : typeof (traitsObj.size as Record<string, unknown> | undefined)?.value === 'string'
        ? ((traitsObj.size as Record<string, unknown>).value as string)
        : undefined;

  const traitsList = Array.isArray(traitsObj.value)
    ? traitsObj.value.filter((t): t is string => typeof t === 'string')
    : [];

  const conditions: Record<string, number | boolean> = {};
  const rawConditions = sys.conditions;
  if (rawConditions && typeof rawConditions === 'object' && !Array.isArray(rawConditions)) {
    for (const [k, v] of Object.entries(rawConditions as Record<string, unknown>)) {
      if (typeof v === 'number' || typeof v === 'boolean') conditions[k] = v;
    }
  }

  let armorCategory: string | undefined;
  let shield: RollOptionsActorInput['shield'] = shieldObj.raised
    ? { raised: true, broken: false, destroyed: false }
    : null;

  for (const item of actor.items ?? []) {
    const isys = item.system as Record<string, unknown>;
    const slug =
      typeof isys.slug === 'string' && isys.slug.length > 0 ? isys.slug : slugifyPf2e(item.name);

    if (item.type === 'armor' && isys.equipped === true && typeof isys.category === 'string') {
      armorCategory = isys.category;
    } else if (item.type === 'shield' && isys.equipped === true && !shield?.raised) {
      const hp = isys.hp as { value?: unknown; max?: unknown } | undefined;
      const state = (isys.derived as { shield?: { isBroken: boolean; isDestroyed: boolean } })
        ?.shield;
      const own = Number(hp?.value ?? 1);
      shield = {
        raised: false,
        broken: state?.isBroken ?? own <= Math.floor((Number(hp?.max) || 0) / 2),
        destroyed: state?.isDestroyed ?? own <= 0,
      };
    } else if (item.type === 'condition') {
      const condSlug = typeof isys.slug === 'string' && isys.slug ? isys.slug : slug;
      const valObj = isys.value as Record<string, unknown> | undefined;
      if (valObj && typeof valObj.value === 'number') {
        conditions[condSlug] = valObj.value;
      } else {
        conditions[condSlug] = true;
      }
    }
  }

  const hpVal = typeof hpObj.value === 'number' ? hpObj.value : undefined;
  const hpMax = typeof hpObj.max === 'number' && hpObj.max > 0 ? hpObj.max : undefined;

  return {
    type: actor.type,
    level: levelRaw,
    size: sizeRaw,
    traits: traitsList,
    conditions,
    armorCategory,
    shield,
    encumbered: derived.encumbered === true,
    hp:
      hpVal !== undefined && hpMax !== undefined
        ? { value: hpVal, max: hpMax, temp: Number(hpObj.temp) || 0 }
        : undefined,
    ...buildOf(actor.items ?? []),
  };
}

/** What a character is made of: `feat:toughness`, `feature:rage`, `class:fighter` in the rules data. */
export function buildOf(
  items: readonly ItemDocument[],
): Pick<
  RollOptionsActorInput,
  | 'feats'
  | 'features'
  | 'ancestrySlug'
  | 'heritageSlug'
  | 'backgroundSlug'
  | 'classSlug'
  | 'extraOptions'
> {
  const feats: string[] = [];
  const features: string[] = [];
  const slugs: Partial<Record<string, string>> = {};
  for (const { type, name, system } of items) {
    const slug = typeof system.slug === 'string' && system.slug ? system.slug : slugifyPf2e(name);
    if (type === 'feat')
      (FEATURE_CATEGORIES.has(String(system.category)) ? features : feats).push(slug);
    else slugs[type] = slug;
  }
  return {
    feats,
    features,
    ancestrySlug: slugs.ancestry,
    heritageSlug: slugs.heritage,
    backgroundSlug: slugs.background,
    classSlug: slugs.class,
    extraOptions: [
      ...deityOptions(items.find((it) => it.type === 'deity')),
      // With the variant rule there are two
      ...items
        .filter((it) => it.type === 'class')
        .map((it) => `class:${String(it.system.slug || slugifyPf2e(it.name))}`),
    ],
  };
}

/** `deity:primary:*`: the deity of the character, its sanctification, favored weapons and fonts. */
function deityOptions(deity: ItemDocument | undefined): string[] {
  if (!deity) return [];
  const s = deity.system as {
    slug?: unknown;
    sanctification?: unknown;
    sanctificationModal?: unknown;
    favoredWeapons?: unknown;
    font?: unknown;
  };
  const slug = typeof s.slug === 'string' && s.slug ? s.slug : slugifyPf2e(deity.name);
  const listed = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
  const what =
    s.sanctification === 'either' ? ['holy', 'unholy'] : [String(s.sanctification ?? 'none')];
  const modal = s.sanctificationModal === 'must' ? 'must' : 'can';
  return [
    'deity',
    `deity:primary:${slug}`,
    `self:deity:slug:${slug}`,
    ...what.map((w) =>
      w === 'none'
        ? 'deity:primary:sanctification:none'
        : `deity:primary:sanctification:${modal}:${w}`,
    ),
    ...listed(s.favoredWeapons).map((w) => `deity:primary:favored-weapon:${w}`),
    ...listed(s.font).map((w) => `deity:primary:font:${w}`),
  ];
}

type ModeOfBeing = 'undead' | 'construct' | 'living';

/** Eidolons and characters are alive, whatever they are made of; only undead characters are not. */
export function modeOfBeing(type: string, traits: readonly string[] = []): ModeOfBeing {
  if (traits.includes('eidolon')) return 'living';
  if (traits.includes('undead')) return 'undead';
  return traits.includes('construct') && type !== 'character' ? 'construct' : 'living';
}

export function addShieldOptions(
  set: Set<string>,
  shield: NonNullable<RollOptionsActorInput['shield']>,
  prefix = 'self',
): void {
  set.add(`${prefix}:shield:equipped`);
  for (const state of ['raised', 'broken', 'destroyed'] as const) {
    if (shield[state]) set.add(`${prefix}:shield:${state}`);
    else set.delete(`${prefix}:shield:${state}`);
  }
}

/** Options about the hit points; the ones from before are replaced. */
export function setHitPointOptions(
  set: Set<string>,
  { value, max, temp = 0 }: NonNullable<RollOptionsActorInput['hp']>,
): void {
  for (const option of set)
    if (/^hp-(?:remaining|percent|temp):\d/.test(option)) set.delete(option);
  set.add(`hp-remaining:${value}`);
  set.add(`hp-percent:${Math.floor((value / Math.max(1, max)) * 100)}`);
  set.add(`hp-temp:${temp}`);
}

function addActorOptions(
  set: Set<string>,
  prefix: 'self' | 'target' | 'origin',
  actor: RollOptionsActorInput,
): void {
  set.add(`${prefix}:type:${actor.type}`);
  if (typeof actor.level === 'number' && Number.isFinite(actor.level)) {
    set.add(`${prefix}:level:${Math.trunc(actor.level)}`);
  }
  if (actor.size) {
    set.add(`${prefix}:size:${actor.size}`);
  }
  if (actor.traits) {
    for (const trait of actor.traits) {
      if (trait) set.add(`${prefix}:trait:${trait.toLowerCase()}`);
    }
  }
  if (actor.conditions) {
    for (const [cond, val] of Object.entries(actor.conditions)) {
      if (!val) continue;
      const slug = cond.toLowerCase();
      set.add(`${prefix}:condition:${slug}`);
      if (typeof val === 'number' && Number.isFinite(val)) {
        set.add(`${prefix}:condition:${slug}:${val}`);
      }
    }
  }
  if (actor.encumbered) {
    set.add(`${prefix}:condition:encumbered`);
  }
  if (actor.armorCategory) {
    set.add(`${prefix}:armor:category:${actor.armorCategory}`);
    if (actor.armorCategory !== 'unarmored') {
      set.add(`${prefix}:armored`);
    }
  } else {
    set.add(`${prefix}:armor:category:unarmored`);
  }
  if (actor.shield) addShieldOptions(set, actor.shield, prefix);
  set.add(`${prefix}:mode:${modeOfBeing(actor.type, actor.traits)}`);
  if (actor.hp && prefix === 'self') setHitPointOptions(set, actor.hp);
  if (prefix === 'self') {
    if (actor.ancestrySlug) set.add(`ancestry:${actor.ancestrySlug}`);
    if (actor.heritageSlug) set.add(`heritage:${actor.heritageSlug}`);
    if (actor.backgroundSlug) set.add(`background:${actor.backgroundSlug}`);
    if (actor.classSlug) set.add(`class:${actor.classSlug}`);
    for (const slug of actor.feats ?? []) set.add(`feat:${slug}`);
    for (const slug of actor.features ?? []) set.add(`feature:${slug}`);
  }
  if (actor.extraOptions) {
    for (const opt of actor.extraOptions) {
      if (opt) set.add(opt);
    }
  }
}

function extractItemInput(item: ItemDocument | RollOptionsItemInput): RollOptionsItemInput {
  if (!isItemDocument(item)) return item;
  const sys = item.system as Record<string, unknown>;
  const traitsObj = (sys.traits as Record<string, unknown> | undefined) ?? {};
  const traits = Array.isArray(traitsObj.value)
    ? traitsObj.value.filter((t): t is string => typeof t === 'string')
    : Array.isArray(sys.traits)
      ? sys.traits.filter((t): t is string => typeof t === 'string')
      : [];
  const runes = (sys.runes as Record<string, unknown> | undefined) ?? {};
  const material = (sys.material as Record<string, unknown> | undefined) ?? {};
  const slug =
    typeof sys.slug === 'string' && sys.slug.length > 0 ? sys.slug : slugifyPf2e(item.name);

  return {
    id: item.id,
    granterId: granterOf(item),
    slug,
    type:
      item.type === 'feat' && FEATURE_CATEGORIES.has(String(sys.category)) ? 'feature' : item.type,
    category: typeof sys.category === 'string' ? sys.category : undefined,
    group: typeof sys.group === 'string' ? sys.group : undefined,
    level: typeof sys.level === 'number' ? sys.level : undefined,
    traits,
    material: typeof material.type === 'string' ? material.type : null,
    potencyRune: typeof runes.potency === 'number' ? runes.potency : undefined,
    strikingRune: typeof runes.striking === 'string' ? runes.striking : undefined,
    propertyRunes: Array.isArray(runes.property)
      ? runes.property.filter((r): r is string => typeof r === 'string')
      : undefined,
    isMelee:
      item.type === 'weapon'
        ? sys.range === null || sys.range === 0 || sys.range === undefined
        : undefined,
    isRanged: item.type === 'weapon' ? typeof sys.range === 'number' && sys.range > 0 : undefined,
    isThrown: item.type === 'weapon' && traits.includes('thrown'),
    baseType: typeof sys.baseItem === 'string' ? sys.baseItem : undefined,
    tags: itemTags(item),
    rarity: typeof traitsObj.rarity === 'string' ? traitsObj.rarity : undefined,
    ancestry: typeof sys.ancestrySlug === 'string' ? sys.ancestrySlug : undefined,
    equipped: sys.equipped === true || sys.carryType === 'held',
    ...(item.type === 'weapon' ? weaponInput(sys) : {}),
    ...(item.type === 'action' || item.type === 'feat' ? abilityInput(item) : {}),
  };
}

/** `getActionCostRollOptions`, and the limited frequency that only actions tell about. */
function abilityInput({ type, system }: ItemDocument): Partial<RollOptionsItemInput> {
  const { actionType, actions, frequency, deathNote } = system as Record<string, unknown>;
  const cost = { action: Number(actions) || 0, reaction: 1, free: 0 }[String(actionType)];
  return {
    ...(cost === undefined ? {} : { actionCost: { type: String(actionType), value: cost } }),
    isLimited: type === 'action' && (Boolean(frequency) || deathNote === true),
  };
}

function granterOf(item: ItemDocument): string | undefined {
  const flags = item.flags?.pf2e as { grantedBy?: { id?: unknown } | null } | undefined;
  return typeof flags?.grantedBy?.id === 'string' ? flags.grantedBy.id : undefined;
}

/** `system.traits.otherTags` of the rules data. */
export function itemTags(item: ItemDocument): string[] {
  const sys = item.system as { otherTags?: unknown; traits?: { otherTags?: unknown } };
  const list = sys.otherTags ?? sys.traits?.otherTags;
  return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string') : [];
}

function weaponInput(sys: Record<string, unknown>): Partial<RollOptionsItemInput> {
  const damage = (sys.damage as Record<string, unknown> | undefined) ?? {};
  return {
    damageType: typeof damage.damageType === 'string' ? damage.damageType : undefined,
    damageDice: typeof damage.dice === 'number' ? damage.dice : undefined,
    damageDie: typeof damage.die === 'string' ? damage.die : undefined,
    rangeIncrement: typeof sys.range === 'number' && sys.range > 0 ? sys.range : undefined,
    usageHands: typeof sys.hands === 'string' ? sys.hands : undefined,
  };
}

const DAMAGE_CATEGORY_OF: Readonly<Record<string, string>> = {
  bludgeoning: 'physical',
  piercing: 'physical',
  slashing: 'physical',
  bleed: 'physical',
  acid: 'energy',
  cold: 'energy',
  electricity: 'energy',
  fire: 'energy',
  force: 'energy',
  sonic: 'energy',
  vitality: 'energy',
  void: 'energy',
};

const MAGICAL_TRAITS: ReadonlySet<string> = new Set(['magical', ...MAGIC_TRADITIONS]);
const ANCESTRY_FEAT_TRAITS: ReadonlySet<string> = new Set(['ancestry', ...CREATURE_TRAITS]);

function addItemOptions(set: Set<string>, item: RollOptionsItemInput): void {
  if (item.id) set.add(`item:id:${item.id}`);
  if (item.granterId) set.add(`item:granter:id:${item.granterId}`);
  if (item.slug) set.add(`item:${item.slug}`).add(`item:slug:${item.slug}`);
  if (item.type) set.add(`item:type:${item.type}`);
  if (item.category) set.add(`item:category:${item.category}`);
  if (item.rarity && item.type !== 'feature') set.add(`item:rarity:${item.rarity}`);
  if (item.ancestry) set.add(`item:ancestry:${item.ancestry}`);
  if (item.group) set.add(`item:group:${item.group}`);
  if (typeof item.level === 'number') set.add(`item:level:${item.level}`);
  if (item.material) set.add(`item:material:${item.material}`);
  if (typeof item.potencyRune === 'number' && item.potencyRune > 0) {
    set.add(`item:rune:potency:${item.potencyRune}`);
    set.add('item:magical');
  }
  if (item.strikingRune) {
    set.add(`item:rune:striking:${item.strikingRune}`);
    set.add('item:magical');
  }
  if (item.propertyRunes) {
    for (const pr of item.propertyRunes) {
      if (pr) {
        // `ghostTouch` is `ghost-touch` in predicates
        set.add(`item:rune:property:${pr.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
        set.add('item:magical');
      }
    }
  }
  if (item.isMelee) set.add('item:melee');
  if (item.isRanged) set.add('item:ranged');
  if (item.isThrown) set.add('item:thrown');
  if (item.baseType) set.add(`item:base:${item.baseType}`);
  for (const tag of item.tags ?? []) set.add(`item:tag:${tag}`);
  if (item.equipped) set.add('item:equipped');
  if (item.damageType) {
    set.add(`item:damage:type:${item.damageType}`);
    const category = DAMAGE_CATEGORY_OF[item.damageType];
    if (category) set.add(`item:damage:category:${category}`);
  }
  if (item.damageDie) {
    set.add(`item:damage:die:faces:${item.damageDie.replace(/^d/, '')}`);
    if (item.damageDice) {
      set.add(`item:damage:die:number:${item.damageDice}`);
      set.add(`item:damage-dice:${item.damageDice}`);
    }
  }
  if (item.rangeIncrement) set.add(`item:range-increment:${item.rangeIncrement}`);
  if (item.usageHands && item.usageHands !== '0') set.add(`item:usage:hands:${item.usageHands}`);
  if (typeof item.hands === 'number') set.add(`item:hands:${item.hands}`);
  if (item.actionCost) {
    set.add(`item:action:type:${item.actionCost.type}`);
    set.add(`item:action:cost:${item.actionCost.value}`);
  }
  if (item.isLimited) set.add('item:frequency:limited');
  if (item.traits) {
    for (const t of item.traits) {
      if (t) set.add(`item:trait:${t.toLowerCase()}`);
    }
    if (item.type === 'spell' || item.traits.some((t) => MAGICAL_TRAITS.has(t))) {
      set.add('item:magical');
    }
    // An ancestry feat without the trait of an ancestry is open to every ancestry
    if (
      item.type === 'feat' &&
      item.category === 'ancestry' &&
      !item.traits.some((t) => ANCESTRY_FEAT_TRAITS.has(t))
    ) {
      set.add('item:tag:universal');
    }
  }
}

export function buildRollOptions(ctx: RollOptionsContext = {}): Set<string> {
  const options = new Set<string>();

  if (ctx.self) addActorOptions(options, 'self', extractActorInput(ctx.self));
  if (ctx.target) addActorOptions(options, 'target', extractActorInput(ctx.target));
  if (ctx.origin) addActorOptions(options, 'origin', extractActorInput(ctx.origin));
  if (ctx.item) addItemOptions(options, extractItemInput(ctx.item));

  if (ctx.action) {
    options.add(`action:${ctx.action.slug}`);
    if (ctx.action.traits) {
      for (const t of ctx.action.traits) options.add(`action:trait:${t.toLowerCase()}`);
    }
  }

  if (ctx.check) {
    if (ctx.check.type) options.add(`check:type:${ctx.check.type}`);
    if (ctx.check.slug) options.add(`check:statistic:${ctx.check.slug}`);
    if (ctx.check.traits) {
      for (const t of ctx.check.traits) options.add(`check:trait:${t.toLowerCase()}`);
    }
  }

  if (ctx.scene) {
    if (typeof ctx.scene.darkness === 'number') {
      options.add(`scene:darkness:${Math.round(ctx.scene.darkness * 100)}`);
      if (ctx.scene.darkness >= 0.75) options.add('scene:dark');
    }
    if (ctx.scene.traits) {
      for (const t of ctx.scene.traits) options.add(`scene:trait:${t.toLowerCase()}`);
    }
    if (ctx.scene.regions) {
      for (const r of ctx.scene.regions) options.add(`scene:region:${r}`);
    }
  }

  if (ctx.toggles) {
    for (const [flag, enabled] of Object.entries(ctx.toggles)) {
      if (enabled) options.add(flag);
      else options.delete(flag);
    }
  }

  if (ctx.extra) {
    for (const opt of ctx.extra) {
      if (opt) options.add(opt);
    }
  }

  return options;
}
