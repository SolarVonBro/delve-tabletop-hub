import type { ActorDocument, ItemDocument } from '@delve/shared';
import { slugifyPf2e } from '../../constants/index.js';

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
  readonly shieldRaised?: boolean;
  readonly encumbered?: boolean;
  readonly hpPercent?: number;
  readonly feats?: readonly string[];
  readonly ancestrySlug?: string;
  readonly heritageSlug?: string;
  readonly backgroundSlug?: string;
  readonly classSlug?: string;
  readonly extraOptions?: readonly string[];
}

export interface RollOptionsItemInput {
  readonly id?: string;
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
  const traitsObj = (sys.traits as Record<string, unknown> | undefined) ?? {};
  const attributes = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const hpObj = (attributes.hp as Record<string, unknown> | undefined) ?? {};
  const shieldObj = (attributes.shield as Record<string, unknown> | undefined) ?? {};
  const derived = (sys.derived as Record<string, unknown> | undefined) ?? {};
  const bulkObj = (derived.bulk as Record<string, unknown> | undefined) ?? {};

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

  const feats: string[] = [];
  let ancestrySlug: string | undefined;
  let heritageSlug: string | undefined;
  let backgroundSlug: string | undefined;
  let classSlug: string | undefined;
  let armorCategory: string | undefined;
  let shieldRaised = Boolean(shieldObj.raised);

  for (const item of actor.items ?? []) {
    const isys = item.system as Record<string, unknown>;
    const slug =
      typeof isys.slug === 'string' && isys.slug.length > 0 ? isys.slug : slugifyPf2e(item.name);

    if (item.type === 'feat') feats.push(slug);
    else if (item.type === 'ancestry') ancestrySlug = slug;
    else if (item.type === 'heritage') heritageSlug = slug;
    else if (item.type === 'background') backgroundSlug = slug;
    else if (item.type === 'class') classSlug = slug;
    else if (item.type === 'armor' && isys.equipped === true && typeof isys.category === 'string') {
      armorCategory = isys.category;
    } else if (item.type === 'shield' && isys.raised === true) {
      shieldRaised = true;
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
  const hpPercent =
    hpVal !== undefined && hpMax !== undefined ? Math.round((hpVal / hpMax) * 100) : undefined;

  return {
    type: actor.type,
    level: levelRaw,
    size: sizeRaw,
    traits: traitsList,
    conditions,
    armorCategory,
    shieldRaised,
    encumbered: Boolean(bulkObj.isEncumbered),
    hpPercent,
    feats,
    ancestrySlug,
    heritageSlug,
    backgroundSlug,
    classSlug,
  };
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
  if (actor.shieldRaised) {
    set.add(`${prefix}:shield:raised`);
  }
  if (typeof actor.hpPercent === 'number' && Number.isFinite(actor.hpPercent)) {
    set.add(`${prefix}:hp:percent:${actor.hpPercent}`);
  }
  if (prefix === 'self') {
    if (actor.ancestrySlug) set.add(`ancestry:${actor.ancestrySlug}`);
    if (actor.heritageSlug) set.add(`heritage:${actor.heritageSlug}`);
    if (actor.backgroundSlug) set.add(`background:${actor.backgroundSlug}`);
    if (actor.classSlug) set.add(`class:${actor.classSlug}`);
    if (actor.feats) {
      for (const f of actor.feats) {
        if (f) set.add(`feat:${f}`);
      }
    }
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
    slug,
    type: item.type,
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
  };
}

function addItemOptions(set: Set<string>, item: RollOptionsItemInput): void {
  if (item.id) set.add(`item:id:${item.id}`);
  if (item.slug) set.add(`item:slug:${item.slug}`);
  if (item.type) set.add(`item:type:${item.type}`);
  if (item.category) set.add(`item:category:${item.category}`);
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
        set.add(`item:rune:property:${pr}`);
        set.add('item:magical');
      }
    }
  }
  if (item.isMelee) set.add('item:melee');
  if (item.isRanged) set.add('item:ranged');
  if (typeof item.hands === 'number') set.add(`item:hands:${item.hands}`);
  if (item.traits) {
    for (const t of item.traits) {
      if (t) set.add(`item:trait:${t.toLowerCase()}`);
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
