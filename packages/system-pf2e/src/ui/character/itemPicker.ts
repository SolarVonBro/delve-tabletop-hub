import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { Pf2eCompendiumEntry } from '../../compendium/index.js';
import { RARITIES, slugifyPf2e, type Rarity } from '../../constants/index.js';
import { pf2eEffectLibrary } from '../../effects/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';

/** What a character has one of (`ABCPicker` of `foundryvtt/pf2e`). */
export const PICKED_TYPES = ['ancestry', 'heritage', 'background', 'class', 'deity'] as const;
export type PickedType = (typeof PICKED_TYPES)[number];

export interface PickerItem {
  /** `Item.<id>` of the world or the id of a compendium entry. */
  readonly ref: string;
  readonly name: string;
  /** The name in the other language: search finds it too. */
  readonly otherName: string;
  readonly img: string;
  readonly rarity: Rarity;
  /** Book; empty for an item of the world without one. */
  readonly source: string;
  readonly world: boolean;
  /** A heritage that fits any ancestry. */
  readonly versatile: boolean;
}

interface Candidate extends PickerItem {
  readonly traits: readonly string[];
  /** Ancestry of a heritage. */
  readonly ancestry: string | null;
}

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function ofEntry(entry: Pf2eCompendiumEntry, locale: 'ru' | 'en'): Candidate {
  const [name, otherName] =
    locale === 'ru' ? [entry.nameRu, entry.nameEn] : [entry.nameEn, entry.nameRu];
  const ancestry = (entry.system as { ancestrySlug?: unknown }).ancestrySlug;
  return {
    ref: entry.id,
    name: name || otherName,
    otherName,
    img: resolvePf2eIcon(entry.img, entry.category),
    rarity: entry.rarity,
    source: entry.source,
    world: false,
    versatile: !ancestry,
    traits: entry.traits,
    ancestry: typeof ancestry === 'string' && ancestry ? ancestry : null,
  };
}

function ofItem(item: ItemDocument): Candidate {
  const { system } = item;
  const { rarity, value } = rec(system.traits);
  const ancestry = system.ancestrySlug;
  return {
    ref: `Item.${item.id}`,
    name: item.name,
    otherName: String(rec(item.flags.pf2e).originalName ?? ''),
    img: resolvePf2eIcon(item.img, item.type),
    rarity: RARITIES.find((it) => it === rarity) ?? 'common',
    source: String(rec(system.publication).title ?? system.source ?? ''),
    world: true,
    versatile: !ancestry,
    traits: Array.isArray(value) ? value.map(String) : [],
    ancestry: typeof ancestry === 'string' && ancestry ? ancestry : null,
  };
}

/** Heritages go with the ancestry of the character, and eidolons are not for characters. */
export function pickerItems(
  type: PickedType,
  actor: ActorDocument,
  entries: readonly Pf2eCompendiumEntry[],
  worldItems: readonly ItemDocument[],
  locale: 'ru' | 'en',
): PickerItem[] {
  const ancestry = actor.items.find((it) => it.type === 'ancestry');
  const ancestrySlug = ancestry ? String(ancestry.system.slug || slugifyPf2e(ancestry.name)) : null;
  return [
    ...worldItems.filter((it) => it.type === type).map(ofItem),
    ...entries.map((entry) => ofEntry(entry, locale)),
  ]
    .filter(
      (it) =>
        !it.traits.includes('eidolon') &&
        (type !== 'heritage' || it.versatile || it.ancestry === ancestrySlug),
    )
    .sort(
      (a, b) =>
        (type === 'heritage' ? Number(a.versatile) - Number(b.versatile) : 0) ||
        RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity) ||
        a.name.localeCompare(b.name, locale),
    );
}

export async function loadPickerItems(
  type: PickedType,
  actor: ActorDocument,
  worldItems: readonly ItemDocument[],
  locale: 'ru' | 'en',
): Promise<PickerItem[]> {
  // Only the full entry of a heritage says whose it is
  const entries = await pf2eEffectLibrary.catalog(type, type === 'heritage');
  return pickerItems(type, actor, entries, worldItems, locale);
}
