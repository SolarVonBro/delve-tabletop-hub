import type { ItemDocument } from '@delve/shared';
import {
  applyLayer,
  spellBaseRank,
  spellTraits,
  spellVariants,
  type SpellDamagePart,
  type SpellHeightening,
  type SpellLayer,
  type SpellVariant,
} from './spellData.js';

/**
 * What the sheet of a spell does to its variants and its heightening at fixed ranks: `SpellOverlayCollection`
 * and `SpellSheetPF2e` of `foundryvtt/pf2e`.
 */

type Raw = Record<string, unknown>;
type Spell = Pick<ItemDocument, 'system'>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

/** Equal as they would be saved: a missing field is the same as `undefined`, their order says nothing. */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Raw, b as Raw];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) =>
    isSame(x[key], y[key]),
  );
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------
const VARIANT_MARK = '~';

/** Id under which the sheet of a variant is opened. */
export const variantItemId = (spellId: string, variantId: string): string =>
  `${spellId}${VARIANT_MARK}${variantId}`;

/** The spell and the variant such an id stands for; `null` = the id of an item of its own. */
export function splitVariantId(id: string): { spellId: string; variantId: string } | null {
  const at = id.lastIndexOf(VARIANT_MARK);
  return at > 0 ? { spellId: id.slice(0, at), variantId: id.slice(at + 1) } : null;
}

export const isVariantItem = (item: Pick<ItemDocument, 'id' | 'type'>): boolean =>
  item.type === 'spell' && splitVariantId(item.id) !== null;

/** Fields a variant may have of its own. Its text is that of the spell. */
const PLAIN_FIELDS = [
  'target',
  'range',
  'time',
  'cost',
  'requirements',
  'duration',
  'sustained',
  'area',
  'traditions',
  'defenseSave',
  'basicSave',
  'defensePassive',
] as const satisfies readonly (keyof SpellLayer)[];

const damageOf = (system: Raw): Record<string, SpellDamagePart> =>
  rec(system.damage) as Record<string, SpellDamagePart>;
const heighteningOf = (system: Raw): SpellHeightening | null =>
  (system.heightening as SpellHeightening | null | undefined) ?? null;

/** A variant as a spell of its own, for its sheet. */
export function variantItem(spell: ItemDocument, variantId: string): ItemDocument | null {
  const variant = spellVariants(spell).find((it) => it.id === variantId);
  if (!variant) return null;
  const system = rec(spell.system);
  const { traits, ...layer } = variant.system;
  return {
    ...spell,
    id: variantItemId(spell.id, variantId),
    name: variant.name || spell.name,
    system: {
      ...applyLayer(
        { ...system, damage: damageOf(system), heightening: heighteningOf(system) },
        layer,
      ),
      ...(traits ? { traits: { ...rec(system.traits), value: [...traits] } } : {}),
      variants: [],
      rules: [],
    },
  };
}

const PART_FIELDS = ['formula', 'type', 'category', 'materials', 'kinds', 'applyMod'] as const;

/** Changed and new parts; `null` = the variant does without a part of the spell. */
function damageChanges(own: Raw, next: Raw): SpellLayer['damage'] {
  const [before, after] = [damageOf(own), damageOf(next)];
  const changes: Record<string, Partial<SpellDamagePart> | null> = {};
  for (const id of Object.keys(before)) if (!(id in after)) changes[id] = null;
  for (const [id, part] of Object.entries(after)) {
    const old = before[id];
    if (!old) changes[id] = part;
    else if (!isSame(old, part)) {
      changes[id] = Object.fromEntries(
        PART_FIELDS.filter((key) => !isSame(old[key], part[key])).map((key) => [
          key,
          part[key] ?? null,
        ]),
      ) as Partial<SpellDamagePart>;
    }
  }
  return Object.keys(changes).length > 0 ? changes : undefined;
}

function heighteningChanges(own: Raw, next: Raw): SpellHeightening | null | undefined {
  const [before, after] = [heighteningOf(own), heighteningOf(next)];
  if (isSame(before, after)) return undefined;
  if (before?.type !== 'interval' || after?.type !== 'interval') return after;
  const [old, steps] = [before.damage ?? {}, after.damage ?? {}];
  const damage = Object.fromEntries(
    // A step taken away has to be said, or that of the spell comes back
    [...new Set([...Object.keys(old), ...Object.keys(steps)])]
      .filter((id) => old[id] !== steps[id])
      .map((id) => [id, steps[id] ?? '']),
  );
  return {
    type: 'interval',
    interval: after.interval,
    ...(before.area === after.area ? {} : { area: after.area ?? 0 }),
    ...(Object.keys(damage).length > 0 ? { damage } : {}),
  };
}

/** The spell after its variant was edited as an item: only what differs is kept (`updateOverride`). */
export function withVariantItem(
  spell: ItemDocument,
  variantId: string,
  edited: ItemDocument,
): ItemDocument {
  const [own, next] = [rec(spell.system), rec(edited.system)];
  const traits = spellTraits(edited);
  const damage = damageChanges(own, next);
  const heightening = heighteningChanges(own, next);
  const system = {
    ...Object.fromEntries(
      PLAIN_FIELDS.filter((key) => !isSame(own[key], next[key])).map((key) => [key, next[key]]),
    ),
    ...(isSame(spellTraits(spell), traits) ? {} : { traits: [...traits] }),
    ...(damage ? { damage } : {}),
    ...(heightening === undefined ? {} : { heightening }),
  } as SpellLayer;
  return withVariants(
    spell,
    spellVariants(spell).map((it) =>
      it.id === variantId
        ? { ...it, name: edited.name === spell.name ? '' : edited.name, system }
        : it,
    ),
  );
}

export const withVariants = (
  spell: ItemDocument,
  variants: readonly SpellVariant[],
): ItemDocument => ({ ...spell, system: { ...spell.system, variants: [...variants] } });

export const addVariant = (spell: Spell, id: string): SpellVariant[] => {
  const variants = spellVariants(spell);
  const last = variants[variants.length - 1]?.sort ?? 0;
  return [...variants, { id, name: '', sort: Math.max(last, variants.length) + 1, system: {} }];
};

/** `moved` takes the place before `target`. */
export function sortVariants(spell: Spell, moved: string, target: string): SpellVariant[] {
  const variants = spellVariants(spell);
  const own = variants.find((it) => it.id === moved);
  if (!own || moved === target) return [...variants];
  const rest = variants.filter((it) => it.id !== moved);
  const at = rest.findIndex((it) => it.id === target);
  rest.splice(at < 0 ? rest.length : at, 0, own);
  return rest.map((it, i) => ({ ...it, sort: i + 1 }));
}

// ---------------------------------------------------------------------------
// Heightening
// ---------------------------------------------------------------------------
/** What a fixed rank may change, in the order of the sheet. */
export const LAYER_FIELDS = ['traits', 'time', 'target', 'area', 'range', 'damage'] as const;
export type LayerField = (typeof LAYER_FIELDS)[number];

export interface HeightenLevel {
  readonly rank: number;
  readonly layer: SpellLayer;
}

export function heightenLevels(spell: Spell): HeightenLevel[] {
  const heightening = heighteningOf(rec(spell.system));
  if (heightening?.type !== 'fixed') return [];
  return Object.entries(heightening.levels ?? {})
    .map(([rank, layer]) => ({ rank: Number(rank), layer }))
    .sort((a, b) => a.rank - b.rank);
}

const fixed = (levels: readonly HeightenLevel[]): SpellHeightening | null =>
  levels.length > 0
    ? { type: 'fixed', levels: Object.fromEntries(levels.map((it) => [String(it.rank), it.layer])) }
    : null;

/** Ranks above that of the spell nothing is written for yet. */
export function freeRanks(spell: Spell): number[] {
  const taken = new Set(heightenLevels(spell).map(({ rank }) => rank));
  return [2, 3, 4, 5, 6, 7, 8, 9, 10].filter(
    (rank) => rank > spellBaseRank(spell) && !taken.has(rank),
  );
}

/** One more rank: the one after the last, or the lowest free one. */
export function addHeightenLevel(spell: Spell): SpellHeightening | null {
  const levels = heightenLevels(spell);
  const last = levels[levels.length - 1]?.rank;
  const rank = last && last < 10 ? last + 1 : freeRanks(spell)[0];
  return rank === undefined ? fixed(levels) : fixed([...levels, { rank, layer: {} }]);
}

/** Without its last rank the spell is not heightened at all. */
export const removeHeightenLevel = (spell: Spell, rank: number): SpellHeightening | null =>
  fixed(heightenLevels(spell).filter((it) => it.rank !== rank));

export const moveHeightenLevel = (
  spell: Spell,
  from: number,
  to: number,
): SpellHeightening | null =>
  fixed(heightenLevels(spell).map((it) => (it.rank === from ? { ...it, rank: to } : it)));

/** Changes a rank; `undefined` takes a field away from it. */
export function patchHeightenLevel(
  spell: Spell,
  rank: number,
  patch: Partial<Record<keyof SpellLayer, unknown>>,
): SpellHeightening | null {
  return fixed(
    heightenLevels(spell).map((it) => {
      if (it.rank !== rank) return it;
      const next = Object.entries({ ...it.layer, ...patch }).filter(([, v]) => v !== undefined);
      return { rank, layer: Object.fromEntries(next) as SpellLayer };
    }),
  );
}

/** A new field of a rank starts with what the spell has at the highest rank that says something about it. */
export function startingValue(spell: Spell, field: LayerField): unknown {
  const system = rec(spell.system);
  const layers = heightenLevels(spell).map(({ layer }) => layer);
  const own = {
    ...system,
    traits: spellTraits(spell),
    damage: damageOf(system),
  } as unknown as SpellLayer;
  const found = [own, ...layers].reverse().find((layer) => layer[field]);
  if (found) return structuredClone(found[field]);
  return field === 'area' ? { value: 5, type: 'burst' } : field === 'damage' ? {} : '';
}

/** `+1`, `+2`...: every part starts without a gain. */
export const newInterval = (spell: Spell): SpellHeightening => ({
  type: 'interval',
  interval: 1,
  area: 0,
  damage: Object.fromEntries(Object.keys(damageOf(rec(spell.system))).map((id) => [id, '0'])),
});

/** Is nothing without the part of the spell it changes. */
const isComplete = (part: Partial<SpellDamagePart> | null | undefined): boolean =>
  Boolean(part?.formula && part.type);

function heighteningWithout(
  heightening: SpellHeightening | null,
  id: string,
): SpellHeightening | null {
  if (heightening?.type === 'interval') {
    const { [id]: _step, ...damage } = heightening.damage ?? {};
    return { ...heightening, damage };
  }
  if (heightening?.type !== 'fixed') return heightening;
  return {
    type: 'fixed',
    levels: Object.fromEntries(
      Object.entries(heightening.levels ?? {}).map(([rank, layer]) => [
        rank,
        layerWithout(layer, id),
      ]),
    ),
  };
}

function layerWithout(layer: SpellLayer, id: string): SpellLayer {
  const out: { -readonly [K in keyof SpellLayer]: SpellLayer[K] } = { ...layer };
  if (layer.damage && id in layer.damage && !isComplete(layer.damage[id])) {
    const { [id]: _part, ...damage } = layer.damage;
    out.damage = damage;
  }
  if (layer.heightening) out.heightening = heighteningWithout(layer.heightening, id);
  return out;
}

/** The part goes with its gain at higher ranks and with what the variants change in it. */
export function withoutDamagePart(spell: Spell, id: string): Raw {
  const system = rec(spell.system);
  const { [id]: _part, ...damage } = damageOf(system);
  return {
    damage,
    heightening: heighteningWithout(heighteningOf(system), id),
    variants: spellVariants(spell).map((it) => ({ ...it, system: layerWithout(it.system, id) })),
  };
}
