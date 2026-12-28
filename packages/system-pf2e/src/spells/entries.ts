import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  NO_ENTRY,
  type CharacterDerivedData,
  type NpcDerivedData,
  type NpcSpellcasting,
} from '../actors/index.js';
import {
  num,
  rec,
  replaceItem,
  sysOf,
  text,
  traitsOf,
  type HudLocale,
  type Raw,
} from '../hud/shared.js';
import {
  calculateAutoHeightenedRank,
  embeddedSpell,
  isCantripSpell,
  isFocusSpell,
  isRitual,
  itemCastingById,
  ruleCastingsFor,
  spellBaseRank,
  type ItemCasting,
} from '../magic/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';

/** Spellcasting entries, slots, uses and charges as the documents keep them. */

export type SpellEntryKind = 'prepared' | 'spontaneous' | 'focus' | 'innate' | 'ritual' | 'free';

export interface ValueAndMax {
  readonly value: number;
  readonly max: number;
}

export interface SlotState extends ValueAndMax {
  readonly key: string;
  readonly preparedIds: readonly string[];
  readonly expended: readonly boolean[];
}

export interface SpellEntryView {
  /** `null` for rituals and for spells of an actor without any entry. */
  readonly item: ItemDocument | null;
  readonly id: string;
  readonly name: string;
  readonly kind: SpellEntryKind;
  readonly flexible: boolean;
  readonly tradition: string | null;
  readonly dc: number | null;
  readonly attack: number | null;
  readonly attackReport?: RollInspectionReport;
  readonly counteract?: RollInspectionReport;
  readonly spells: readonly ItemDocument[];
}

/** Id of the collection of all rituals of a creature: they belong to no entry. */
export const RITUALS_ID = 'rituals';
export const MAX_RANK = 10;

export const isRitualSpell = (spell: ItemDocument): boolean => isRitual(spell);
export const isSignatureSpell = (spell: ItemDocument): boolean => sysOf(spell).signature === true;
/** Its rank grows with the level of the one who casts it. */
export const isAutoHeightened = (spell: ItemDocument): boolean =>
  isCantripSpell(spell) || isFocusSpell(spell);

export const isStaff = (item: ItemDocument): boolean =>
  (item.type === 'weapon' || item.type === 'equipment') && traitsOf(item).includes('staff');

export function levelOf(prepared: ActorDocument): number {
  const d = rec(prepared.system.derived);
  return num(d.level, num(d.effectiveLevel, num(rec(prepared.system.details).level, 1)));
}

/** Slots are keyed `"3"` by the sheet and the importer, and `"slot3"` by the Delve mapper. */
export function slotOf(entry: ItemDocument, rank: number): SlotState | null {
  const slots = rec(sysOf(entry).slots);
  const key = [String(rank), `slot${rank}`].find((k) => slots[k] !== undefined);
  if (!key) return null;
  const raw = rec(slots[key]);
  const max = Math.max(0, num(raw.max));
  const value = Math.max(0, Math.min(max, num(raw.value, max)));
  const ids = Array.isArray(raw.preparedIds) ? raw.preparedIds.map(String) : [];
  const stored = Array.isArray(raw.expended) ? raw.expended : null;
  return {
    key,
    value,
    max,
    preparedIds: Array.from({ length: max }, (_, i) => ids[i] ?? ''),
    // Without per-slot marks only the number of spent slots is known: the first ones count as spent
    expended: Array.from({ length: max }, (_, i) =>
      stored ? stored[i] === true : i < max - value,
    ),
  };
}

export const emptySlot = (rank: number): SlotState => ({
  key: String(rank),
  value: 0,
  max: 0,
  preparedIds: [],
  expended: [],
});

/** Most slots of one rank an entry can have. */
export const MAX_SLOTS = 99;

/** A slot with another number of places, or of those that are left. */
export function resizedSlot(
  entry: ItemDocument,
  rank: number,
  change: { readonly value?: number; readonly max?: number },
): SlotState {
  const slot = slotOf(entry, rank) ?? emptySlot(rank);
  const clamp = (n: number, most: number): number => Math.max(0, Math.min(most, Math.trunc(n)));
  if (change.max === undefined)
    return { ...slot, value: clamp(change.value ?? slot.value, slot.max) };
  const max = clamp(change.max, MAX_SLOTS);
  const preparedIds = Array.from({ length: max }, (_, i) => slot.preparedIds[i] ?? '');
  const expended = Array.from({ length: max }, (_, i) => slot.expended[i] === true);
  const byMarks = entryKind(entry) === 'prepared' && !isFlexibleEntry(entry);
  const value = byMarks ? expended.filter((it) => !it).length : Math.min(slot.value, max);
  return { ...slot, max, value, preparedIds, expended };
}

/** Items of the actor with one slot of an entry changed. */
export function patchSlot(
  actor: ActorDocument,
  entry: ItemDocument,
  slot: SlotState,
  patch: Raw,
): ActorDocument['items'] {
  const slots = rec(sysOf(entry).slots);
  return replaceItem(actor, entry.id, {
    slots: { ...slots, [slot.key]: { ...rec(slots[slot.key]), ...patch } },
  });
}

export function setSlotExpended(
  actor: ActorDocument,
  entry: ItemDocument,
  slot: SlotState,
  index: number,
  spent: boolean,
): ActorDocument['items'] {
  const expended = slot.expended.map((e, i) => (i === index ? spent : e));
  return patchSlot(actor, entry, slot, { expended, value: expended.filter((e) => !e).length });
}

export function entryKind(entry: ItemDocument): SpellEntryKind {
  const { preparedType } = sysOf(entry);
  switch (preparedType) {
    case 'spontaneous':
    case 'focus':
    case 'innate':
    case 'ritual':
      return preparedType;
    case 'items':
      return 'free';
    default:
      return 'prepared';
  }
}

export const isFlexibleEntry = (entry: ItemDocument): boolean =>
  entryKind(entry) === 'prepared' &&
  (sysOf(entry).flexible === true || sysOf(entry).preparedType === 'flexible');

/** Ranks without slots and without spells are listed as well. */
export const showsSlotless = (entry: ItemDocument): boolean => sysOf(entry).showSlotless !== false;

/** Rank of the cantrips and focus spells of an entry. */
export function autoRankOf(entry: ItemDocument | null, level: number): number {
  const fixed = entry ? num(sysOf(entry).autoHeightenRank) : 0;
  return fixed >= 1 ? Math.min(MAX_RANK, fixed) : calculateAutoHeightenedRank(level);
}

/** Rank the spell is known at: an innate or a spontaneous one may be learned at a higher rank. */
export function knownRankOf(spell: ItemDocument, autoRank: number): number {
  const base = spellBaseRank(spell);
  if (isAutoHeightened(spell)) return Math.max(base, autoRank);
  const s = sysOf(spell);
  return Math.max(base, Math.min(MAX_RANK, num(s.heightenedRank)));
}

/** Rank a spell gets in a slot (`SpellPF2e#computeCastRank`). */
export const castRankIn = (spell: ItemDocument, rank: number, autoRank: number): number =>
  isAutoHeightened(spell)
    ? knownRankOf(spell, autoRank)
    : Math.max(spellBaseRank(spell), Math.min(MAX_RANK, rank));

/** Stat blocks say it in the name: "Charm (At Will)", "Truespeech (Constant)". */
const AT_WILL = /\([^)]*(?:\bat[- ]will\b|\bconstant\b|по желанию|постоянн)[^)]*\)/i;

/**
 * Uses of an innate spell: one a day unless told otherwise. Cantrips, rituals and what a creature casts at
 * will have none.
 */
export function innateUsesOf(spell: ItemDocument): ValueAndMax | null {
  if (isCantripSpell(spell) || isRitualSpell(spell) || AT_WILL.test(spell.name)) return null;
  const uses = rec(sysOf(spell).uses);
  const max = Math.max(0, num(uses.max, 1));
  return { value: Math.max(0, Math.min(max, num(uses.value, max))), max };
}

/** Spells of the entry are cast so many times a day; those of a creature without an entry at will. */
export const countsUses = ({ kind, item }: Pick<SpellEntryView, 'kind' | 'item'>): boolean =>
  kind === 'innate' || (kind === 'free' && item !== null);

export const staffChargesOf = (item: ItemDocument): ValueAndMax => {
  const c = rec(sysOf(item).charges);
  const max = Math.max(0, num(c.max));
  return { value: Math.max(0, Math.min(max, num(c.value))), max };
};

/** Rank of the spell in a scroll or a wand; a blank one tells it by its level (1, 3, 5... or 3, 5, 7...). */
export function consumableRank(item: ItemDocument): number {
  const spell = embeddedSpell(item);
  if (spell) {
    return Math.max(spellBaseRank(spell), Math.min(MAX_RANK, num(sysOf(spell).heightenedRank)));
  }
  const s = sysOf(item);
  const level = num(s.level, 1);
  return Math.max(
    1,
    Math.min(MAX_RANK, s.category === 'wand' ? Math.floor((level - 1) / 2) : Math.ceil(level / 2)),
  );
}

export function highestSlotRank(actor: ActorDocument): number {
  let best = 0;
  for (const entry of actor.items) {
    if (entry.type !== 'spellcastingEntry') continue;
    for (let rank = 1; rank <= MAX_RANK; rank++) {
      if ((slotOf(entry, rank)?.max ?? 0) > 0) best = Math.max(best, rank);
    }
  }
  return best;
}

/**
 * Focus Points. A character has one for every focus spell, up to three, and what the rules add; the
 * number of a creature is written in its document.
 */
export function focusPoolOf(prepared: ActorDocument): ValueAndMax {
  const stored = rec(rec(prepared.system.attributes).focusPoints);
  const max = Math.max(
    0,
    prepared.type === 'character'
      ? num(rec(prepared.system.derived).focusMax, num(stored.max))
      : num(stored.max),
  );
  return { value: Math.max(0, Math.min(max, num(stored.value))), max };
}

/** Spells of a character that belong to no entry and to no item: they cannot be cast. */
export function looseSpellsOf(actor: ActorDocument): ItemDocument[] {
  if (actor.type !== 'character') return [];
  const holders = new Set(actor.items.filter((it) => it.type !== 'spell').map((it) => it.id));
  return actor.items.filter(
    (it) => it.type === 'spell' && !isRitualSpell(it) && !holders.has(text(sysOf(it).entryId)),
  );
}

export const sortSpells = (spells: readonly ItemDocument[], locale: HudLocale): ItemDocument[] =>
  [...spells].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name, locale));

/** Every way the actor casts its own spells, in the order of the sheet. */
export function spellEntriesOf(prepared: ActorDocument, locale: HudLocale): SpellEntryView[] {
  const isCharacter = prepared.type === 'character';
  const entries = prepared.items
    .filter((it) => it.type === 'spellcastingEntry')
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const ids = new Set(prepared.items.filter((it) => it.type !== 'spell').map((it) => it.id));
  const spells = prepared.items.filter((it) => it.type === 'spell');
  const derived = rec(prepared.system.derived) as Partial<CharacterDerivedData & NpcDerivedData>;
  const stats: readonly NpcSpellcasting[] = derived.spellcasting ?? [];
  const npcDc = typeof derived.spellDC === 'number' ? derived.spellDC : null;
  const npcAttack = typeof derived.spellAttack === 'number' ? derived.spellAttack : null;
  // A spell of a creature without a (living) entry belongs to its first one
  const fallback = isCharacter ? '' : (entries[0]?.id ?? NO_ENTRY);
  const ownerOf = (spell: ItemDocument): string => {
    if (isRitualSpell(spell)) return RITUALS_ID;
    const id = text(sysOf(spell).entryId);
    return id && ids.has(id) ? id : fallback;
  };
  const spellsOf = (id: string): ItemDocument[] =>
    sortSpells(
      spells.filter((spell) => ownerOf(spell) === id),
      locale,
    );

  const views = entries.map((item): SpellEntryView => {
    const stat = stats.find((x) => x.entryId === item.id);
    return {
      item,
      id: item.id,
      name: item.name,
      kind: entryKind(item),
      flexible: isFlexibleEntry(item),
      tradition: text(sysOf(item).tradition) || null,
      dc: stat?.spellDC.totalModifier ?? npcDc,
      attack: stat?.spellAttack.totalModifier ?? npcAttack,
      attackReport: stat?.spellAttack,
      counteract: stat?.counteract,
      spells: spellsOf(item.id),
    };
  });

  if (!isCharacter && entries.length === 0) {
    const own = spellsOf(NO_ENTRY);
    const stat = stats.find((x) => x.entryId === NO_ENTRY);
    if (own.length > 0) {
      views.push({
        item: null,
        id: NO_ENTRY,
        name: locale === 'ru' ? 'Заклинания' : 'Spells',
        kind: 'free',
        flexible: false,
        tradition: null,
        dc: npcDc,
        attack: npcAttack,
        attackReport: stat?.spellAttack,
        counteract: stat?.counteract,
        spells: own,
      });
    }
  }
  const rituals = spellsOf(RITUALS_ID);
  if (rituals.length > 0) {
    views.push({
      item: null,
      id: RITUALS_ID,
      name: locale === 'ru' ? 'Ритуалы' : 'Rituals',
      kind: 'ritual',
      flexible: false,
      tradition: null,
      dc: null,
      attack: null,
      spells: rituals,
    });
  }
  return views;
}

const best = (entries: readonly SpellEntryView[]): SpellEntryView | null =>
  entries.reduce<SpellEntryView | null>(
    (acc, e) => (e.dc !== null && (acc === null || (acc.dc ?? 0) < e.dc) ? e : acc),
    null,
  );

const slugOf = (spell: ItemDocument): string => text(sysOf(spell).slug) || spell.name;

/** An entry without spells: scrolls and wands are read with it. */
export const isItemsEntry = (entry: ItemDocument): boolean => sysOf(entry).preparedType === 'items';

/** The spell is on the spell list of the entry, so its scroll can be read (`canCast`). */
export function canCastFromItem(
  entry: SpellEntryView,
  spell: ItemDocument,
  origin?: ItemDocument,
): boolean {
  if (entry.item && isItemsEntry(entry.item)) {
    return (
      origin !== undefined &&
      (sysOf(entry.item).validItems !== 'scroll' || sysOf(origin).category === 'scroll')
    );
  }
  if (!entry.item || (entry.kind !== 'prepared' && entry.kind !== 'spontaneous')) return false;
  const { traditions } = sysOf(spell);
  return (
    (Array.isArray(traditions) && traditions.includes(sysOf(entry.item).tradition)) ||
    entry.spells.some((own) => slugOf(own) === slugOf(spell))
  );
}

/** Spellcasting without an entry of its own, as the sheet and the cards see the others. */
const viewOf = (casting: ItemCasting, locale: HudLocale): SpellEntryView => ({
  item: null,
  id: casting.entryId,
  name: casting.name[locale],
  kind: 'free',
  flexible: false,
  tradition: casting.tradition,
  dc: casting.spellDC.totalModifier,
  attack: casting.spellAttack.totalModifier,
  attackReport: casting.spellAttack,
  counteract: casting.counteract,
  spells: [],
});

/** The spellcasting a scroll, a wand or a staff is used with. `null`: the creature cannot cast it. */
export const entryForItem = (
  prepared: ActorDocument,
  entries: readonly SpellEntryView[],
  spell: ItemDocument,
  origin: ItemDocument,
): SpellEntryView | null =>
  best([
    ...entries.filter((entry) => canCastFromItem(entry, spell, origin)),
    ...ruleCastingsFor(prepared, spell, origin).map((it) => viewOf(it, 'ru')),
  ]);

/** The same for a staff, or simply the best one: the sidebar shows every staff with spells. */
export const statisticForItem = (
  prepared: ActorDocument,
  entries: readonly SpellEntryView[],
  spell: ItemDocument,
  origin: ItemDocument,
): SpellEntryView | null => entryForItem(prepared, entries, spell, origin) ?? best(entries);

/** The spellcasting a chat card remembers by its id. */
export function entryWithId(
  prepared: ActorDocument,
  id: string | undefined,
  locale: HudLocale,
): SpellEntryView | null {
  const own = spellEntriesOf(prepared, locale).find((entry) => entry.id === id);
  const casting = own ? null : itemCastingById(prepared, id);
  return own ?? (casting && viewOf(casting, locale));
}
