import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/prepareCharacter.js';
import { slugifyPf2e } from '../constants/index.js';
import { grantLinks, granterLink, locationOf } from '../effects/grants.js';
import { resolveActorPath } from '../effects/ruleInjection.js';

/**
 * Feats of a character by groups and slots: `CharacterFeats` and `FeatGroup` of `foundryvtt/pf2e`.
 * The place of a feat is `system.location` (a slot, a group, or the item that gave it) together with
 * `system.levelTaken`. Delve adds the slots of the second class and of Ancestry Paragon.
 */

export type MythicSetting = 'disabled' | 'enabled' | 'variant-tiers';

/** World settings that make feat slots. */
export interface FeatSettings {
  readonly freeArchetype: boolean;
  readonly ancestryParagon: boolean;
  readonly dualClass: boolean;
  readonly mythic: MythicSetting;
  readonly campaignFeats: boolean;
}

export const NO_FEAT_SETTINGS: FeatSettings = {
  freeArchetype: false,
  ancestryParagon: false,
  dualClass: false,
  mythic: 'disabled',
  campaignFeats: false,
};

/** Reads the settings from wherever they are at hand: a sheet, the HUD, the plugin itself. */
export function readFeatSettings(get: ((key: string) => unknown) | undefined): FeatSettings {
  const mythic = get?.('mythic');
  return {
    freeArchetype: Boolean(get?.('freeArchetype')),
    ancestryParagon: Boolean(get?.('ancestryParagon')),
    dualClass: Boolean(get?.('dualClass')),
    mythic: mythic === 'enabled' || mythic === 'variant-tiers' ? mythic : 'disabled',
    campaignFeats: Boolean(get?.('campaignFeats')),
  };
}

export type FeatGroupId =
  | 'ancestryfeature'
  | 'classfeature'
  | 'ancestry'
  | 'class'
  | 'archetype'
  | 'skill'
  | 'general'
  | 'mythic'
  | 'campaign'
  | 'bonus';

type Text = Readonly<Record<'ru' | 'en', string>>;

export const FEAT_GROUP_LABELS: Readonly<Record<FeatGroupId, Text>> = {
  ancestryfeature: { ru: 'Особенности родословной', en: 'Ancestry Features' },
  classfeature: { ru: 'Особенности класса', en: 'Class Features' },
  ancestry: { ru: 'Черты родословной', en: 'Ancestry Feats' },
  class: { ru: 'Черты класса', en: 'Class Feats' },
  archetype: { ru: 'Черты архетипов', en: 'Archetype Feats' },
  skill: { ru: 'Черты навыков', en: 'Skill Feats' },
  general: { ru: 'Общие черты', en: 'General Feats' },
  mythic: { ru: 'Мифические черты', en: 'Mythic Feats' },
  campaign: { ru: 'Черты кампании', en: 'Campaign Feats' },
  bonus: { ru: 'Бонусные черты', en: 'Bonus Feats' },
};

/** What the compendium browser shows for a group or a slot. */
export interface FeatFilter {
  readonly categories: readonly string[];
  readonly traits?: readonly string[];
  readonly omitTraits?: readonly string[];
  /** How the traits combine; `or` when not said. */
  readonly conjunction?: 'and' | 'or';
}

export type FeatPlaceholder = 'empty' | 'mythic' | 'calling' | 'destiny';

/** A feat with those it gave under it. */
export interface FeatNode {
  readonly feat: ItemDocument;
  readonly children: readonly FeatNode[];
}

export interface FeatRow {
  /** Id of the slot; `null`: a feat that takes no slot. */
  readonly slotId: string | null;
  readonly level: number | null;
  /** Text of the badge: a level or a mythic tier. */
  readonly label: string | null;
  /** Slots that are not named by their level. */
  readonly kind: 'background' | 'calling' | null;
  readonly placeholder: FeatPlaceholder;
  readonly filter: FeatFilter | null;
  /** With two classes: the one the slot belongs to. */
  readonly className: string | null;
  readonly node: FeatNode | null;
}

export interface FeatGroup {
  readonly id: FeatGroupId;
  readonly slotted: boolean;
  /** Categories the group takes; empty = any. */
  readonly supported: readonly string[];
  readonly filter: FeatFilter;
  readonly rows: readonly FeatRow[];
  /** Highest level of a slot, or the level of the character. */
  readonly level: number;
  /** A limit the player sets: the mythic tier. */
  readonly customLimit: {
    readonly value: number;
    readonly min: number;
    readonly max: number;
  } | null;
}

interface SlotSpec {
  readonly id: string;
  readonly level: number | null;
  readonly tier?: number;
  readonly label?: string;
  readonly kind?: 'background' | 'calling';
  readonly placeholder?: FeatPlaceholder;
  readonly filter?: FeatFilter;
  readonly className?: string;
}

interface GroupSpec {
  readonly id: FeatGroupId;
  readonly supported?: readonly string[];
  readonly filter?: Omit<FeatFilter, 'categories'>;
  readonly slots?: readonly SlotSpec[];
  readonly tierLimit?: number;
  /** Nothing but the first slot is offered until it is filled. */
  readonly requiresInitial?: boolean;
}

type FeatLevels =
  'ancestryFeatLevels' | 'classFeatLevels' | 'generalFeatLevels' | 'skillFeatLevels';

const EVEN_LEVELS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
/** What Ancestry Paragon adds to the levels of the class. */
const PARAGON_LEVELS = [1, 3, 7, 11, 15, 19];
const MAX_TIER = 10;

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export const featCategoryOf = (item: ItemDocument): string =>
  String(item.system?.category ?? 'general').toLowerCase();

const traitsOf = (item: ItemDocument): readonly string[] =>
  (item.system.traits as { value?: readonly string[] } | undefined)?.value ?? [];

/** Boons and curses are not feats of any group. */
export const isBoonOrCurse = (item: ItemDocument): boolean =>
  ['pfsboon', 'deityboon', 'curse'].includes(featCategoryOf(item));

const isFeature = (item: ItemDocument): boolean =>
  ['ancestryfeature', 'classfeature'].includes(featCategoryOf(item));

const derivedOf = (actor: ActorDocument): Partial<CharacterDerivedData> =>
  (actor.system.derived ?? {}) as Partial<CharacterDerivedData>;

const levelOf = (actor: ActorDocument): number =>
  Math.min(20, Math.max(1, Number(derivedOf(actor).level ?? rec(actor.system.details).level) || 1));

/** Traits of the ancestry, with those that rules let the character count as. */
function ancestryTraits(actor: ActorDocument): string[] {
  const traits = resolveActorPath(actor, 'system.details.ancestry.countsAs');
  return Array.isArray(traits) ? traits.filter((it): it is string => typeof it === 'string') : [];
}

const range = (group: string, levels: readonly number[]): SlotSpec[] => {
  const seen = new Map<number, number>();
  return [...levels]
    .sort((a, b) => a - b)
    .map((level) => {
      // `ancestry-1`, and `ancestry-1-1` for the second slot of the level
      const index = seen.get(level) ?? 0;
      seen.set(level, index + 1);
      return { id: index > 0 ? `${group}-${level}-${index}` : `${group}-${level}`, level };
    });
};

/** The groups of a character before the feats are put into them, in the order of the sheet. */
function groupSpecs(actor: ActorDocument, settings: FeatSettings): GroupSpec[] {
  const feats = actor.items.filter((it) => it.type === 'feat');
  const classes = actor.items
    .filter((it) => it.type === 'class')
    .slice(0, settings.dualClass ? 2 : 1);
  const background = actor.items.find((it) => it.type === 'background');
  const levelsOf = (cls: ItemDocument, key: FeatLevels): readonly number[] =>
    (cls.system[key] as readonly number[] | undefined) ?? [];
  /** Of two classes a character has the slots of either, but not both at one level. */
  const levels = (key: FeatLevels): number[] => [
    ...new Set(classes.flatMap((cls) => levelsOf(cls, key))),
  ];
  const archetypeTrait = feats.some((it) => traitsOf(it).includes('dedication'))
    ? 'archetype'
    : 'dedication';
  const classTrait = (cls: ItemDocument): string =>
    String(cls.system.slug || slugifyPf2e(cls.name));

  const classSlots = classes
    .flatMap((cls) => levelsOf(cls, 'classFeatLevels').map((level) => ({ cls, level })))
    .sort((a, b) => a.level - b.level);
  const classIds = range(
    'class',
    classSlots.map(({ level }) => level),
  );

  return [
    { id: 'ancestryfeature', supported: ['ancestryfeature'] },
    { id: 'classfeature', supported: ['classfeature'] },
    {
      id: 'ancestry',
      supported: ['ancestry'],
      filter: { traits: [...ancestryTraits(actor), 'ancestry'] },
      slots: range('ancestry', [
        ...levels('ancestryFeatLevels'),
        ...(settings.ancestryParagon && classes.length > 0 ? PARAGON_LEVELS : []),
      ]),
    },
    {
      id: 'class',
      supported: ['class', 'archetype'],
      filter: { traits: [...classes.map(classTrait), archetypeTrait] },
      slots: classSlots.map(({ cls }, i) => ({
        ...classIds[i]!,
        ...(classes.length > 1
          ? {
              className: cls.name,
              filter: { categories: ['class'], traits: [classTrait(cls), archetypeTrait] },
            }
          : {}),
      })),
    },
    ...(settings.freeArchetype
      ? [
          {
            id: 'archetype' as const,
            supported: ['class', 'archetype'],
            filter: { traits: [archetypeTrait] },
            slots: range('archetype', EVEN_LEVELS),
          },
        ]
      : []),
    {
      id: 'skill',
      supported: ['skill'],
      slots: [
        ...(background && ((background.system.items as unknown[] | undefined) ?? []).length > 0
          ? [{ id: background.id, level: 1, kind: 'background' as const }]
          : []),
        ...range('skill', levels('skillFeatLevels')),
      ],
    },
    {
      id: 'general',
      supported: ['general', 'skill'],
      slots: range('general', levels('generalFeatLevels')),
    },
    ...(settings.mythic === 'disabled' ? [] : [mythicSpec(actor, settings.mythic)]),
    ...(settings.campaignFeats ? [{ id: 'campaign' as const }] : []),
  ];
}

export const mythicTierOf = (actor: ActorDocument): number => {
  const limits = rec(rec(rec(actor.flags).pf2e).featLimits);
  return Math.min(MAX_TIER, Math.max(0, Math.trunc(Number(limits.mythic) || 0)));
};

function mythicSpec(actor: ActorDocument, setting: 'enabled' | 'variant-tiers'): GroupSpec {
  const byTier = setting === 'variant-tiers';
  return {
    id: 'mythic',
    filter: { traits: ['mythic'] },
    requiresInitial: true,
    ...(byTier ? { tierLimit: mythicTierOf(actor) } : {}),
    slots: [
      {
        id: 'mythic-calling',
        level: null,
        kind: 'calling',
        placeholder: 'calling',
        filter: { categories: ['calling'] },
      },
      ...EVEN_LEVELS.map((level, i): SlotSpec => ({
        id: `mythic-${level}`,
        level,
        label: String(byTier ? i + 1 : level),
        ...(byTier ? { tier: i + 1 } : {}),
        ...(level === 12
          ? { placeholder: 'destiny', filter: { categories: [], traits: ['destiny'] } }
          : {
              placeholder: 'mythic',
              filter: {
                categories: ['class'],
                traits: ['mythic'],
                omitTraits: ['calling', 'destiny'],
                conjunction: 'and',
              },
            }),
      })),
    ],
  };
}

interface Building {
  readonly spec: GroupSpec;
  readonly rows: { row: Omit<FeatRow, 'node'>; node: FeatNode | null }[];
  readonly limit: number;
}

function build(spec: GroupSpec, level: number): Building {
  const limit = spec.tierLimit ?? level;
  return {
    spec,
    limit,
    rows: (spec.slots ?? [])
      .filter((slot) => slot.level === null || (slot.tier ?? slot.level) <= limit)
      .map((slot) => ({
        row: {
          slotId: slot.id,
          level: slot.level,
          label: slot.label ?? (slot.level === null ? null : String(slot.level)),
          kind: slot.kind ?? null,
          placeholder: slot.placeholder ?? 'empty',
          filter: slot.filter ?? null,
          className: slot.className ?? null,
        },
        node: null,
      })),
  };
}

type ItemsById = ReadonlyMap<string, ItemDocument>;

/** The feat that another one is listed under, unless it has its own place or the rule says otherwise. */
function parentOf(item: ItemDocument, byId: ItemsById): ItemDocument | null {
  if (item.type === 'feat' && locationOf(item)) return null;
  const granter = byId.get(granterLink(item)?.id ?? '');
  if (granter?.type !== 'feat') return null;
  const link = Object.values(grantLinks(granter)).find((it) => it.id === item.id);
  return link !== undefined && link.nested !== false ? granter : null;
}

/** Shown under the feat that gave it. Of feats that give each other none is: all would be hidden. */
function isNested(item: ItemDocument, byId: ItemsById): boolean {
  const seen = new Set<string>();
  let parent = parentOf(item, byId);
  if (!parent) return false;
  while (parent && !seen.has(parent.id)) {
    if (parent.id === item.id) return false;
    seen.add(parent.id);
    parent = parentOf(parent, byId);
  }
  return true;
}

function nodeOf(feat: ItemDocument, byId: ItemsById): FeatNode {
  return {
    feat,
    children: Object.values(grantLinks(feat)).flatMap((link) => {
      const given = byId.get(link.id);
      const isListed = given?.type === 'feat' || given?.type === 'heritage';
      return given && isListed && parentOf(given, byId)?.id === feat.id && isNested(given, byId)
        ? [nodeOf(given, byId)]
        : [];
    }),
  };
}

/** The groups of the sheet with the feats in their places. `actor` is prepared. */
export function buildFeatGroups(actor: ActorDocument, settings: FeatSettings): FeatGroup[] {
  const level = levelOf(actor);
  const suppressed = new Set(derivedOf(actor).suppressed ?? []);
  const byId = new Map(actor.items.map((it) => [it.id, it]));
  const groups = groupSpecs(actor, settings).map((spec) => build(spec, level));
  const bonus = build({ id: 'bonus' }, level);
  const bySlot = new Map(
    groups.flatMap((group) => group.rows.map(({ row }) => [row.slotId!, group] as const)),
  );
  const byGroup = new Map<string, Building>(groups.map((group) => [group.spec.id, group]));

  const assign = (group: Building, feat: ItemDocument): boolean => {
    const location = locationOf(feat);
    const slotId = location === group.spec.id ? String(feat.system.levelTaken ?? '') : location;
    const slot = group.rows.find(({ row }) => row.slotId !== null && row.slotId === slotId);
    if (slot ? slot.node !== null : group.spec.slots) return false;
    const node = nodeOf(feat, byId);
    if (slot) slot.node = node;
    else {
      const label =
        featCategoryOf(feat) === 'classfeature' ? String(Number(feat.system.level) || 1) : null;
      group.rows.push({
        row: {
          slotId: null,
          level: null,
          label,
          kind: null,
          placeholder: 'empty',
          filter: null,
          className: null,
        },
        node,
      });
    }
    return true;
  };

  const feats = actor.items
    .filter((it) => it.type === 'feat' && !isBoonOrCurse(it) && !suppressed.has(it.id))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  for (const feat of feats) {
    if (isNested(feat, byId)) continue;
    const location = locationOf(feat);
    const group =
      bySlot.get(location) ?? byGroup.get(location) ?? byGroup.get(featCategoryOf(feat));
    if (!group || !assign(group, feat)) assign(bonus, feat);
  }

  return [...groups, bonus].map(({ spec, rows, limit }): FeatGroup => {
    if (spec.id === 'classfeature') {
      rows.sort((a, b) => Number(a.row.label) - Number(b.row.label));
    }
    const isLocked = Boolean(spec.requiresInitial) && !rows[0]?.node;
    const shown = isLocked ? rows.filter(({ node }, i) => i === 0 || node) : rows;
    const supported = spec.supported ?? [];
    const levels = rows.flatMap(({ row }) =>
      row.slotId !== null && row.level !== null ? [row.level] : [],
    );
    const own: FeatFilter = {
      categories: supported.filter((category) => category !== 'archetype'),
      ...spec.filter,
    };
    return {
      id: spec.id,
      slotted: spec.slots !== undefined,
      supported,
      filter: (isLocked ? rows[0]?.row.filter : null) ?? own,
      rows: shown.map(({ row, node }) => ({ ...row, node })),
      level: levels.length > 0 ? Math.max(...levels) : level,
      customLimit: spec.tierLimit === undefined ? null : { value: limit, min: 0, max: MAX_TIER },
    };
  });
}

// ---------------------------------------------------------------------------
// Putting a feat into a place
// ---------------------------------------------------------------------------
/** Where a feat is dropped; the sheet writes it as text: `class/class-2`, `bonus`. */
export interface FeatTarget {
  readonly groupId: string;
  readonly slotId: string | null;
}

export const featTargetText = ({ groupId, slotId }: FeatTarget): string =>
  slotId ? `${groupId}/${slotId}` : groupId;

export function readFeatTarget(text: string | null | undefined): FeatTarget | null {
  if (!text) return null;
  const at = text.indexOf('/');
  return at < 0
    ? { groupId: text, slotId: null }
    : { groupId: text.slice(0, at), slotId: text.slice(at + 1) };
}

export type FeatMove =
  | {
      readonly kind: 'put';
      readonly groupId: FeatGroupId;
      readonly location: string | null;
      readonly levelTaken: number | null;
      /** Feats that lose the place. */
      readonly displaced: readonly string[];
    }
  /** The group does not take such feats. */
  | { readonly kind: 'refused'; readonly groupId: FeatGroupId }
  /** It is there already. */
  | { readonly kind: 'none' };

const takes = (group: FeatGroup | undefined, feat: ItemDocument): boolean =>
  group !== undefined &&
  (group.supported.length === 0 || group.supported.includes(featCategoryOf(feat)));

/** `CharacterFeats#insertFeat`: a new feat, or one of the character's own that is dragged. */
export function placeFeat(
  actor: ActorDocument,
  settings: FeatSettings,
  feat: ItemDocument,
  target: FeatTarget | null,
): FeatMove {
  const level = levelOf(actor);
  const isOwn = actor.items.some((it) => it.id === feat.id);
  const put = (
    groupId: FeatGroupId,
    location: string | null,
    levelTaken: number | null,
    displaced: readonly string[] = [],
  ): FeatMove => ({ kind: 'put', groupId, location, levelTaken, displaced });
  const taken = Number(feat.system.levelTaken) || null;
  if (isBoonOrCurse(feat)) return isOwn ? { kind: 'none' } : put('bonus', null, level);

  const groups = buildFeatGroups(actor, settings);
  const requested = target ? groups.find((it) => it.id === target.groupId) : undefined;
  // Bonus feats are no group of their own: whatever is dropped there leaves its place
  const direct = requested?.id !== 'bonus' && takes(requested, feat) ? requested : undefined;
  const found = direct
    ? { group: direct, slotId: target?.slotId ?? null }
    : bestPlace(groups, feat, requested?.id);

  if (!found) {
    if (requested && requested.id !== 'bonus') return { kind: 'refused', groupId: requested.id };
    if (!isOwn) return put('bonus', null, level);
    return locationOf(feat) ? put('bonus', null, taken) : { kind: 'none' };
  }

  const { group } = found;
  const row = group.rows.find((it) => it.slotId !== null && it.slotId === found.slotId);
  if (row?.node?.feat.id === feat.id) return { kind: 'none' };
  // Between the slots of a group: a new feat becomes a bonus one, an own one stays where it is
  if (group.slotted && !row) return isOwn ? { kind: 'none' } : put('bonus', null, level);
  const location = row ? row.slotId : group.id;
  if (isOwn && !row && locationOf(feat) === location) return { kind: 'none' };
  return put(
    group.id,
    location,
    row ? (row.level ?? taken ?? level) : isOwn ? taken : level,
    row?.node ? [row.node.feat.id] : [],
  );
}

function bestPlace(
  groups: readonly FeatGroup[],
  feat: ItemDocument,
  requested: FeatGroupId | undefined,
): { readonly group: FeatGroup; readonly slotId: string | null } | null {
  if (isFeature(feat)) {
    const own = groups.find((it) => it.id === featCategoryOf(feat));
    return own ? { group: own, slotId: null } : null;
  }
  if (requested === 'bonus') return null;
  const hasRoom = (group: FeatGroup): boolean =>
    !group.slotted || group.rows.some((row) => !row.node);
  const fitting = groups.filter((it) => it.id !== 'bonus' && takes(it, feat) && hasRoom(it));
  const [group] = fitting;
  if (!group || fitting.length > 1) return null;
  return {
    group,
    slotId: group.slotted ? (group.rows.find((row) => !row.node)?.slotId ?? null) : null,
  };
}
