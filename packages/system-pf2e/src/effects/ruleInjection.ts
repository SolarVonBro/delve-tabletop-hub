import type { ActorDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { ATTRIBUTE_ABBREVIATIONS, CREATURE_TRAITS } from '../constants/index.js';
import { applyDotPathChange, rewriteMathCalls } from '../rules/elements/index.js';
import { buildOf } from '../rules/modifiers/index.js';

/**
 * Resolves the references of compendium rules that only make sense at the moment an item is created:
 * its own choices, its id, the actor it came from and values other rules put on the actor.
 * `@actor.level` and ability modifiers stay in place, because the rule pipeline keeps them current.
 */

type Raw = Record<string, unknown>;
type Derived = Partial<CharacterDerivedData & NpcDerivedData>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readPath(root: unknown, path: string): unknown {
  let cursor: unknown = root;
  for (const key of path.split('.')) {
    if (!isRecord(cursor) || !Object.prototype.hasOwnProperty.call(cursor, key)) return undefined;
    cursor = cursor[key];
  }
  return cursor;
}

/** Actor flags of a Foundry actor, rebuilt from the rules that set them. */
function readActorFlag(actor: ActorDocument, path: string): unknown {
  const synthetics = (actor.system.derived as Derived | undefined)?.synthetics;
  const flags: Raw = {};
  for (const change of synthetics?.activeEffectLikes ?? []) {
    const own = /^flags\.(?:system|pf2e)\.(.+)$/.exec(change.path);
    if (own) applyDotPathChange(flags, own[1]!, change.mode, change.value);
  }
  return readPath(flags, path) ?? synthetics?.choiceSelections[path];
}

/** `system.details` of what a character is made of, with the changes the rules make to it. */
function originDetails(actor: ActorDocument): Raw {
  const { classSlug, ancestrySlug, heritageSlug } = buildOf(actor.items);
  const isTrait = (CREATURE_TRAITS as readonly string[]).includes(heritageSlug ?? '');
  const system: Raw = {
    details: {
      class: classSlug ? { trait: classSlug } : null,
      ancestry: ancestrySlug
        ? { trait: ancestrySlug, adopted: null, versatile: null, countsAs: [ancestrySlug] }
        : null,
      heritage: heritageSlug ? { trait: isTrait ? heritageSlug : null } : null,
    },
  };
  const changes =
    (actor.system.derived as Derived | undefined)?.synthetics?.activeEffectLikes ?? [];
  for (const { path, mode, value } of changes) {
    const own = /^system\.(details\.(ancestry|class|heritage)\..+)$/.exec(path);
    if (own && (system.details as Raw)[own[2]!]) applyDotPathChange(system, own[1]!, mode, value);
  }
  return system;
}

export function resolveActorPath(actor: ActorDocument, path: string): unknown {
  const flag = /^flags\.(?:system|pf2e)\.(.+)$/.exec(path);
  if (flag) return readActorFlag(actor, flag[1]!);
  const d = (actor.system.derived ?? {}) as Derived;
  const clean = path.replace(/^system\./, '');
  const conditions = isRecord(actor.system.conditions) ? actor.system.conditions : {};

  if (/^details\.(?:ancestry|class|heritage)\./.test(clean))
    return readPath(originDetails(actor), clean);

  const ability = /^abilities\.(\w+)(?:\.mod)?$/.exec(clean);
  if (ability) {
    const stored = isRecord(actor.system.abilities)
      ? actor.system.abilities[ability[1]!]
      : undefined;
    return (
      (d.abilities as Raw | undefined)?.[ability[1]!] ?? (isRecord(stored) ? stored.mod : stored)
    );
  }
  const skillRank = /^skills\.([\w-]+)\.rank$/.exec(clean);
  if (skillRank) return readPath(d.skills, `${skillRank[1]!}.rank`) ?? 0;
  const condition = /^conditions\.([\w-]+)\.value$/.exec(clean);
  if (condition) return Number(conditions[condition[1]!] ?? 0) || 0;
  const speed = /^(?:movement\.speeds\.(\w+)|attributes\.speed)\.(?:value|total)$/.exec(clean);
  if (speed) return (d.speeds as Raw | undefined)?.[speed[1] ?? 'land'] ?? 0;

  switch (clean) {
    case 'level':
    case 'details.level.value':
      return d.level ?? d.effectiveLevel ?? readPath(actor.system, 'details.level');
    case 'attributes.hp.max':
    case 'hitPoints.max':
      return d.maxHp;
    case 'attributes.hp.value':
    case 'hitPoints.value':
      return d.currentHp;
    case 'attributes.shield.ac':
      return d.shield?.acBonus ?? 0;
    case 'attributes.shield.hardness':
      return d.shield?.hardness ?? 0;
    case 'details.keyability.value':
      return d.keyAttribute ?? readPath(actor.system, 'details.keyAttribute');
    case 'class.slug':
      return buildOf(actor.items).classSlug;
    case 'signature':
    case 'id':
      return actor.id;
    default:
      return readPath(actor.system, clean);
  }
}

export interface InjectionContext {
  readonly actor: ActorDocument;
  readonly origin?: ActorDocument | null;
  readonly item: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly level: number;
    readonly description?: string;
    /** Left out for effects with a counter: their rules are resolved again when it changes. */
    readonly badge?: number;
    /** Items it granted, by the flag of the rule. */
    readonly grants?: Readonly<Record<string, { readonly id: string }>>;
  };
  readonly selections: Readonly<Record<string, unknown>>;
}

function resolveItemPath(ctx: InjectionContext, path: string): unknown {
  const selection = /^flags\.(?:system|pf2e)\.rules[Ss]elections\.(.+)$/.exec(path);
  if (selection) return readPath(ctx.selections, selection[1]!);
  const grant = /^flags\.(?:system|pf2e)\.itemGrants\.(.+)$/.exec(path);
  if (grant) return readPath(ctx.item.grants, grant[1]!);
  const origin = /^origin\.(.+)$/.exec(path);
  if (origin) return resolveActorPath(ctx.origin ?? ctx.actor, origin[1]!);
  switch (path.replace(/^system\./, '')) {
    case 'id':
    case '_id':
      return ctx.item.id;
    case 'name':
      return ctx.item.name;
    case 'slug':
      return ctx.item.slug;
    case 'level':
    case 'level.value':
      return ctx.item.level;
    case 'description':
    case 'description.value':
      return ctx.item.description;
    case 'badge.value':
      return ctx.item.badge;
    default:
      return undefined;
  }
}

/** The pipeline resolves these itself, with the value of the moment. */
const LIVE_ACTOR_PATHS = new Set([
  'level',
  ...ATTRIBUTE_ABBREVIATIONS.map((a) => `abilities.${a}`),
]);

function resolveReference(ctx: InjectionContext, root: string, path: string): unknown {
  if (root === 'item') return resolveItemPath(ctx, path);
  return LIVE_ACTOR_PATHS.has(path) ? undefined : resolveActorPath(ctx.actor, path);
}

const BRACES = /\{(item|actor)\|([^{}]+)\}/g;
const AT_PATH = /@(item|actor)\.(\w+(?:\.\w+)*)/g;

/** Values that stand alone keep their type; inside a longer text they become a part of it. */
function injectString(source: string, ctx: InjectionContext): unknown {
  // The pipeline knows ability modifiers as plain numbers
  const text = source.replace(
    /@actor\.(?:system\.)?abilities\.(\w{3})\.mod\b/g,
    '@actor.abilities.$1',
  );
  for (const pattern of [BRACES, AT_PATH]) {
    pattern.lastIndex = 0;
    const only = pattern.exec(text);
    if (only && only[0] === text) {
      const value = resolveReference(ctx, only[1]!, only[2]!);
      return value === undefined || value === null ? text : value;
    }
  }
  const replace = (whole: string, root: string, path: string): string => {
    const value = resolveReference(ctx, root, path);
    return value === undefined || value === null || typeof value === 'object'
      ? whole
      : String(value);
  };
  return rewriteMathCalls(text.replace(BRACES, replace).replace(AT_PATH, replace));
}

export function injectReferences(value: unknown, ctx: InjectionContext): unknown {
  if (typeof value === 'string') return injectString(value, ctx);
  if (Array.isArray(value)) return value.map((v) => injectReferences(v, ctx));
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, injectReferences(v, ctx)]));
}

/** Replaces predicate statements whose answer never changes once the item exists. */
export function foldPredicate(value: unknown, known: (option: string) => boolean | null): unknown {
  if (typeof value === 'string') {
    const answer = known(value);
    return answer === null ? value : answer ? { and: [] } : { or: [] };
  }
  if (Array.isArray(value)) return value.map((v) => foldPredicate(v, known));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([op, args]) =>
      /^(?:and|or|not|nand|nor|xor)$/.test(op) ? [op, foldPredicate(args, known)] : [op, args],
    ),
  );
}
