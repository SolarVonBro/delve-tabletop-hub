import {
  buildRollOptions,
  evaluatePredicate,
  type RawPredicate,
} from '../rules/modifiers/index.js';
import type { CompendiumCategory, Pf2eCompendiumEntry } from './types.js';

/**
 * Item choices of rules (`choices.filter` of a ChoiceSet): a predicate tested against every item of a
 * category. There are 7 843 feats, so the runtime answers it in the compendium worker.
 */
export interface CompendiumItemQuery {
  readonly category: CompendiumCategory;
  readonly filter: RawPredicate;
  /** Roll options of the actor and of the item that asks. */
  readonly options: readonly string[];
}

export interface CompendiumItemHit {
  readonly id: string;
  readonly uuid: string;
  readonly slug: string;
  readonly nameEn: string;
  readonly nameRu: string;
  readonly img?: string;
  readonly category: CompendiumCategory;
  /** How many copies a character may have; `null` = any number. */
  readonly maxTakable: number | null;
}

/** What a query needs of an entry; kept between queries instead of the full entries. */
export interface CompendiumItemRow {
  readonly hit: CompendiumItemHit;
  readonly options: readonly string[];
}

const PACK_OF: Readonly<Partial<Record<string, string>>> = {
  action: 'actionspf2e',
  ancestry: 'ancestries',
  background: 'backgrounds',
  class: 'classes',
  condition: 'conditionitems',
  deity: 'deities',
  feat: 'feats-srd',
  heritage: 'heritages',
  spell: 'spells-srd',
  weapon: 'equipment-srd',
  armor: 'equipment-srd',
  shield: 'equipment-srd',
  equipment: 'equipment-srd',
  consumable: 'equipment-srd',
  ammo: 'equipment-srd',
  book: 'equipment-srd',
  backpack: 'equipment-srd',
  treasure: 'equipment-srd',
  kit: 'equipment-srd',
};

const FEATURE_PACKS: Readonly<Record<string, string>> = {
  ancestryfeature: 'ancestryfeatures',
  classfeature: 'classfeatures',
};

/** `Compendium.pf2e.….Item.<id>`; empty for the entries that have no document id of Foundry. */
export function entryUuid(
  entry: Pick<Pf2eCompendiumEntry, 'id' | 'category' | 'system'>,
  pack?: string,
): string {
  if (!entry.id.startsWith('fvtt-')) return '';
  const own =
    pack ??
    FEATURE_PACKS[String((entry.system as { category?: unknown } | undefined)?.category)] ??
    PACK_OF[entry.category] ??
    `${entry.category}s`;
  return `Compendium.pf2e.${own}.Item.${entry.id.slice(5)}`;
}

export function itemQueryRow(entry: Pf2eCompendiumEntry): CompendiumItemRow {
  const system = {
    slug: entry.slug,
    level: entry.level,
    traits: { value: entry.traits, rarity: entry.rarity },
    ...entry.system,
  } as Record<string, unknown>;
  const options = buildRollOptions({
    item: { type: entry.category, name: entry.nameEn, system, ownership: {} } as never,
  });
  const { maxTakable } = entry.system as { maxTakable?: unknown };
  return {
    hit: {
      id: entry.id,
      uuid: entryUuid(entry),
      slug: entry.slug,
      nameEn: entry.nameEn,
      nameRu: entry.nameRu,
      img: entry.img,
      category: entry.category,
      maxTakable: typeof maxTakable === 'number' ? maxTakable : null,
    },
    options: [...options],
  };
}

function atomsOf(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (Array.isArray(value)) for (const v of value) atomsOf(v, into);
  else if (value && typeof value === 'object') atomsOf(Object.values(value), into);
  return into;
}

export function matchItemRows(
  rows: readonly CompendiumItemRow[],
  query: CompendiumItemQuery,
): CompendiumItemHit[] {
  // Hundreds of options describe the actor; only those the filter names can change the answer
  const atoms = atomsOf(query.filter);
  const asked = (option: string): boolean =>
    atoms.has(option) || atoms.has(option.slice(0, Math.max(0, option.lastIndexOf(':'))));
  const base = query.options.filter(asked);
  return rows
    .filter(({ options }) =>
      evaluatePredicate(query.filter, new Set([...options.filter(asked), ...base])),
    )
    .map(({ hit }) => hit);
}
