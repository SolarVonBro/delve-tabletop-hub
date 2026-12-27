import type { ItemDocument } from '@delve/shared';
import { sourceIdOf } from '../effects/index.js';
import { isCantripSpell, spellBaseRank, spellSource } from '../magic/index.js';
import { rec, str, withSystem, type Locale } from './itemRules.js';

/** Where on the sheet a spell was dropped, and scrolls and wands made of a spell. */

export interface SpellTarget {
  readonly entryId: string;
  /** Rank of the list it was dropped on; 0 = cantrips. */
  readonly rank: number | null;
  /** Slot to prepare it in. */
  readonly slot: number | null;
}

const PREFIX = 'spell';
/** The spell was dropped among the gear: it becomes a scroll or a wand. */
export const INVENTORY_TARGET = 'inventory';
/** The GM dropped it with Alt: a physical item stays unidentified. */
export const MYSTIFIED_TARGET = 'mystified';

const numberOf = (part: string | undefined): number | null =>
  part && /^\d+$/.test(part) ? Number(part) : null;

export const spellTargetText = ({ entryId, rank, slot }: SpellTarget): string =>
  [PREFIX, entryId, rank ?? '', slot ?? ''].join(':');

export function readSpellTarget(target: string | null | undefined): SpellTarget | null {
  const [prefix, entryId, rank, slot] = (target ?? '').split(':');
  if (prefix !== PREFIX || !entryId) return null;
  return { entryId, rank: numberOf(rank), slot: numberOf(slot) };
}

export type SpellItemKind = 'scroll' | 'wand' | 'cantripDeck5';

const gear = (id: string): string => `Compendium.pf2e.equipment-srd.Item.${id}`;

/** The blank item of every rank (`scripts/config/spell-consumables.ts`). */
export const BLANKS: Record<SpellItemKind, readonly string[]> = {
  scroll: [
    'RjuupS9xyXDLgyIr',
    'Y7UD64foDbDMV9sx',
    'ZmefGBXGJF3CFDbn',
    'QSQZJ5BC3DeHv153',
    'tjLvRWklAylFhBHQ',
    '4sGIy77COooxhQuC',
    'fomEZZ4MxVVK3uVu',
    'iPki3yuoucnj7bIt',
    'cFHomF3tty8Wi1e5',
    'o1XIHJ4MJyroAHfF',
  ].map(gear),
  wand: [
    'UJWiN0K3jqVjxvKk',
    'vJZ49cgi8szuQXAD',
    'wrDmWkGxmwzYtfiA',
    'Sn7v9SsbEDMUIwrO',
    '5BF7zMnrPYzyigCs',
    'kiXh4SUWKr166ZeM',
    'nmXPj9zuMRQBNT60',
    'Qs8RgNH6thRPv2jt',
    'Fgv722039TVM5JTc',
  ].map(gear),
  cantripDeck5: ['tLa4bewBhyqzi6Ow'].map(gear),
};

export const SPELL_ITEM_NAMES: Record<SpellItemKind, Record<Locale, string>> = {
  scroll: { ru: 'Свиток', en: 'Scroll' },
  wand: { ru: 'Жезл', en: 'Wand' },
  cantripDeck5: { ru: 'Колода заговоров (5 карт)', en: 'Cantrip Deck (5-pack)' },
};

/** Kinds of items that can hold the spell, each with the ranks there are. */
export function spellItemOptions(
  spell: ItemDocument,
): readonly { readonly kind: SpellItemKind; readonly ranks: readonly number[] }[] {
  if (isCantripSpell(spell)) return [{ kind: 'cantripDeck5', ranks: [1] }];
  const base = spellBaseRank(spell);
  return (['scroll', 'wand'] as const)
    .map((kind) => ({
      kind,
      ranks: BLANKS[kind].map((_, i) => i + 1).filter((rank) => rank >= base),
    }))
    .filter(({ ranks }) => ranks.length > 0);
}

export const blankOf = (kind: SpellItemKind, rank: number): string | undefined =>
  BLANKS[kind][rank - 1];

/** Which blank scroll or wand the reference means. */
export function blankKindOf(
  uuid: string,
): { readonly kind: Exclude<SpellItemKind, 'cantripDeck5'>; readonly rank: number } | null {
  for (const kind of ['scroll', 'wand'] as const) {
    const at = BLANKS[kind].indexOf(uuid);
    if (at >= 0) return { kind, rank: at + 1 };
  }
  return null;
}

const TRADITIONS = ['arcane', 'divine', 'occult', 'primal'];

const traitsOf = (item: ItemDocument): string[] => {
  const { value } = rec(rec(item.system).traits);
  return Array.isArray(value) ? value.map(String) : [];
};

/** `createConsumableFromSpell`: the blank with the name and the traits of the spell. */
export function itemFromSpell(
  blank: ItemDocument,
  spell: ItemDocument,
  kind: SpellItemKind,
  rank: number,
  locale: Locale,
): ItemDocument {
  let traits = [...new Set([...traitsOf(blank), ...traitsOf(spell)])].sort();
  if (traits.some((it) => TRADITIONS.includes(it)))
    traits = traits.filter((it) => it !== 'magical');
  const sourceId = sourceIdOf(spell);
  const link = sourceId
    ? `<p>@UUID[${sourceId}]{${spell.name}}</p>`
    : str(rec(spell.system).description);
  const label = SPELL_ITEM_NAMES[kind][locale];
  return {
    ...withSystem(blank, {
      traits: {
        ...rec(rec(blank.system).traits),
        value: traits,
        rarity: str(rec(rec(spell.system).traits).rarity) || 'common',
      },
      description: `${link}<hr />${str(rec(blank.system).description)}`,
      ...(kind === 'cantripDeck5' ? {} : { spell: spellSource(spell, rank) }),
    }),
    name:
      kind === 'cantripDeck5'
        ? `${label}: ${spell.name}`
        : locale === 'ru'
          ? `${label}: ${spell.name} (${rank} круг)`
          : `${label} of ${spell.name} (Rank ${rank})`,
  };
}

export interface StaffSpellLink {
  readonly uuid: string;
  /** Rank it is cast at; 0 = a cantrip. */
  readonly rank: number;
}

/** Spells of a staff: its text lists them by rank (the way of the `pf2e-dailies` module). */
export const staffSpellLinks = (description: string): StaffSpellLink[] =>
  [...description.matchAll(/<li>(.*?)<\/li>/gs)].flatMap(([, line = '']) => {
    const [head = ''] = line.split('@UUID[', 1);
    const rank = Number(/\d+/.exec(head)?.[0] ?? 0);
    return [...line.matchAll(/@UUID\[(Compendium\.pf2e\.spells-srd\.Item\.[^\]]+)\]/g)].map(
      ([, uuid = '']) => ({ uuid, rank: Math.min(10, rank) }),
    );
  });
