import type { ItemDocument } from '@delve/shared';
import { isCantripSpell, spellBaseRank } from './spellData.js';

/**
 * The spell of a scroll or a wand is kept inside of it (`ConsumablePF2e#embeddedSpell` of
 * `foundryvtt/pf2e`). Whoever needs the spell gets a document made from it, with an id of its own.
 */

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

const ID_SUFFIX = '-spell';
const HOLDERS: ReadonlySet<unknown> = new Set(['scroll', 'wand']);

/** Using it casts a spell; a blank one is simply used up. */
export const isSpellConsumable = (item: ItemDocument): boolean =>
  item.type === 'consumable' && HOLDERS.has(rec(item.system).category);

const made = new WeakMap<ItemDocument, ItemDocument | null>();

function makeSpell(holder: ItemDocument): ItemDocument | null {
  const { name, img, system, flags, type } = rec(rec(holder.system).spell);
  if (holder.type !== 'consumable' || type !== 'spell' || typeof name !== 'string') return null;
  return {
    ...holder,
    id: `${holder.id}${ID_SUFFIX}`,
    type: 'spell',
    name,
    img: typeof img === 'string' ? img : '',
    system: { ...rec(system), entryId: holder.id },
    flags: rec(flags) as ItemDocument['flags'],
  };
}

export function embeddedSpell(holder: ItemDocument): ItemDocument | null {
  let spell = made.get(holder);
  if (spell === undefined) made.set(holder, (spell = makeSpell(holder)));
  return spell;
}

/** The item a spell with this id is written in. */
export function holderOfSpell(
  items: readonly ItemDocument[],
  spellId: string,
): ItemDocument | undefined {
  if (!spellId.endsWith(ID_SUFFIX)) return undefined;
  const id = spellId.slice(0, -ID_SUFFIX.length);
  return items.find((it) => it.id === id && embeddedSpell(it) !== null);
}

/** A spell of the creature, those written in its scrolls and wands included. */
export function findSpell(items: readonly ItemDocument[], id: string): ItemDocument | null {
  const own = items.find((it) => it.id === id);
  if (own) return own.type === 'spell' ? own : null;
  const holder = holderOfSpell(items, id);
  return holder ? embeddedSpell(holder) : null;
}

/** What a scroll or a wand keeps of a spell: not where the spell stood before. */
export function spellSource(spell: ItemDocument, rank: number | null): Raw {
  const {
    entryId: _entry,
    signature: _signature,
    uses: _uses,
    derived: _derived,
    ...system
  } = rec(spell.system);
  const { pf2e: _pf2e, delve: _delve, ...flags } = rec(spell.flags);
  const isHigher = rank !== null && !isCantripSpell(spell) && rank > spellBaseRank(spell);
  return structuredClone({
    type: 'spell',
    name: spell.name,
    img: spell.img ?? '',
    system: { ...system, heightenedRank: isHigher ? rank : null },
    ...(Object.keys(flags).length > 0 ? { flags } : {}),
  });
}

/**
 * The compendium keeps the spells of the scrolls and wands of a creature next to them: there they share
 * their texts with the spells they were copied from. The creature itself gets them back inside.
 */
export function withEmbeddedSpells(items: readonly ItemDocument[]): ItemDocument[] {
  const written = new Map(
    items
      .filter((it) => it.type === 'spell')
      .map((it) => [String(rec(it.system).entryId), it] as const),
  );
  const holders = new Set(
    items.filter((it) => isSpellConsumable(it) && written.has(it.id)).map((it) => it.id),
  );
  if (holders.size === 0) return [...items];
  return items
    .filter((it) => it.type !== 'spell' || !holders.has(String(rec(it.system).entryId)))
    .map((it) => {
      if (!holders.has(it.id)) return it;
      const spell = written.get(it.id)!;
      const rank = Number(rec(spell.system).heightenedRank) || null;
      return { ...it, system: { ...it.system, spell: spellSource(spell, rank) } };
    });
}
