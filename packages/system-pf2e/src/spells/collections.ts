import type { ActorDocument, ItemDocument } from '@delve/shared';
import { isUnidentifiedItem, num, rec, sysOf, text, type HudLocale } from '../hud/shared.js';
import { containerOf, stowsItems } from '../inventory/index.js';
import { isCantripSpell, spellBaseRank } from '../magic/index.js';
import {
  autoRankOf,
  castRankIn,
  consumableRank,
  consumableSpell,
  countsUses,
  entryForItem,
  focusPoolOf,
  innateUsesOf,
  isItemsEntry,
  isSignatureSpell,
  isStaff,
  knownRankOf,
  levelOf,
  MAX_RANK,
  showsSlotless,
  slotOf,
  sortSpells,
  spellEntriesOf,
  staffChargesOf,
  statisticForItem,
  type SpellEntryView,
  type ValueAndMax,
} from './entries.js';

/** Spells of an entry by rank: `SpellCollection#getSpellData` of `foundryvtt/pf2e`. */

export type SpellGroupId = 'cantrips' | 'focus' | number;

export interface ActiveSpell {
  readonly spell: ItemDocument;
  readonly castRank: number;
  readonly expended: boolean;
  /** Uses of an innate spell; `null` = as often as one likes. */
  readonly uses: ValueAndMax | null;
  readonly signature: boolean;
  /** A signature spell at a rank other than its own. */
  readonly virtual: boolean;
}

export interface SpellGroup {
  readonly id: SpellGroupId;
  /** Rank of its slots in the document; 0 for cantrips. */
  readonly rank: number;
  /** `value: null`: every slot is spent on its own. */
  readonly uses: { readonly value: number | null; readonly max: number } | null;
  /** `null` = an empty slot. */
  readonly active: readonly (ActiveSpell | null)[];
}

export interface SpellCollection extends SpellEntryView {
  readonly showSlotless: boolean;
  /** Highest rank the entry can have spells of. */
  readonly highestRank: number;
  readonly groups: readonly SpellGroup[];
  /** Spells picked for the day by a flexible caster. */
  readonly flexibleAvailable: ValueAndMax | null;
}

const RANKS = Array.from({ length: MAX_RANK + 1 }, (_, rank) => rank);

type Draft = { -readonly [K in keyof ActiveSpell]: ActiveSpell[K] };

export function collectionOf(prepared: ActorDocument, entry: SpellEntryView): SpellCollection {
  const level = levelOf(prepared);
  const autoRank = autoRankOf(entry.item, level);
  const { item, kind, flexible, spells } = entry;
  const isEmpty = item !== null && isItemsEntry(item) && spells.length === 0;
  const showSlotless = item !== null && showsSlotless(item);
  const highestRank = Math.min(
    MAX_RANK,
    Math.max(1, Math.ceil(level / 2), ...spells.map((spell) => knownRankOf(spell, autoRank))),
  );
  const ranks = RANKS.slice(0, highestRank + 1);
  const slotAt = (rank: number): ReturnType<typeof slotOf> => (item ? slotOf(item, rank) : null);
  const plain = (spell: ItemDocument, castRank = knownRankOf(spell, autoRank)): Draft => ({
    spell,
    castRank,
    expended: false,
    uses: null,
    signature: false,
    virtual: false,
  });
  const rankOf = (spell: ItemDocument): number =>
    isCantripSpell(spell) ? 0 : knownRankOf(spell, autoRank);
  const idOf = (rank: number): SpellGroupId => (rank === 0 ? 'cantrips' : rank);
  const groups: (Omit<SpellGroup, 'active'> & { active: (Draft | null)[] })[] = [];

  // The spells of a creature nobody prepared: only the number of its slots counts
  const countsSlots =
    kind === 'prepared' &&
    prepared.type !== 'character' &&
    !RANKS.some((rank) => rank > 0 && slotAt(rank)?.preparedIds.some(Boolean));

  if (kind === 'prepared' && !countsSlots) {
    const byId = new Map(spells.map((spell) => [spell.id, spell]));
    for (const rank of ranks) {
      const slot = slotAt(rank);
      const max = slot?.max ?? 0;
      const active = (slot?.preparedIds ?? []).map((id, i) => {
        const spell = byId.get(id);
        return spell
          ? {
              ...plain(spell, castRankIn(spell, rank, autoRank)),
              expended: slot!.expended[i] === true,
            }
          : null;
      });
      if (rank === 0 && max === 0 && prepared.type !== 'character') {
        // Same: the cantrips of a creature are always ready
        const cantrips = spells.filter(isCantripSpell).map((spell) => plain(spell));
        groups.push({ id: 'cantrips', rank, uses: null, active: cantrips });
        continue;
      }
      groups.push({
        id: idOf(rank),
        rank,
        uses: { value: rank > 0 && flexible ? (slot?.value ?? 0) : null, max },
        active: rank === 0 || !flexible ? active : [],
      });
    }
  } else if (kind === 'focus') {
    const cantrips = spells.filter(isCantripSpell);
    const others = spells.filter((spell) => !isCantripSpell(spell));
    if (cantrips.length > 0) {
      groups.push({ id: 'cantrips', rank: 0, uses: null, active: cantrips.map((sp) => plain(sp)) });
    }
    if (others.length > 0) {
      const pool = focusPoolOf(prepared);
      const active = others.map((spell) => ({ ...plain(spell), expended: pool.value < 1 }));
      groups.push({ id: 'focus', rank: autoRank, uses: pool, active });
    }
  } else {
    const innate = countsUses(entry);
    for (const rank of ranks) {
      const slot = slotAt(rank);
      const active = spells
        .filter((spell) => rankOf(spell) === rank)
        .map((spell) => {
          const uses = innate ? innateUsesOf(spell) : null;
          return { ...plain(spell), uses, expended: uses?.value === 0 };
        });
      if (active.length === 0 && (kind === 'ritual' || !item)) continue;
      const counted = (kind === 'spontaneous' || countsSlots) && rank > 0;
      groups.push({
        id: idOf(rank),
        rank,
        uses: counted ? { value: slot?.value ?? 0, max: slot?.max ?? 0 } : null,
        active,
      });
    }
  }

  const signatures =
    kind === 'spontaneous' || flexible
      ? spells
          .filter((spell) => isSignatureSpell(spell) && !isCantripSpell(spell))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  for (const spell of signatures) {
    for (const group of groups) {
      if (group.id === 'cantrips' || spellBaseRank(spell) > group.rank) continue;
      const own = group.active.find((it) => it?.spell.id === spell.id);
      if (own) own.signature = true;
      else if (group.uses?.max) {
        group.active.push({ ...plain(spell, group.rank), signature: true, virtual: true });
      }
    }
  }
  for (const { id, uses, active } of groups) {
    if (id === 'cantrips' || uses?.value !== 0) continue;
    for (const it of active) if (it) it.expended = true;
  }

  return {
    ...entry,
    showSlotless,
    highestRank,
    groups: groups.filter(
      ({ uses, active }) => (showSlotless && !isEmpty) || active.length > 0 || (uses?.max ?? 0) > 0,
    ),
    flexibleAvailable: flexible
      ? {
          value: signatures.length,
          max: groups.reduce(
            (sum, { id, uses }) => sum + (id === 'cantrips' ? 0 : (uses?.max ?? 0)),
            0,
          ),
        }
      : null,
  };
}

export const spellCollectionsOf = (prepared: ActorDocument, locale: HudLocale): SpellCollection[] =>
  spellEntriesOf(prepared, locale).map((entry) => collectionOf(prepared, entry));

/** Spells of a scroll, a wand or a staff that the actor can use. */
export interface SpellItemView {
  readonly item: ItemDocument;
  readonly kind: 'scroll' | 'wand' | 'staff';
  /** Spellcasting it is used with. */
  readonly entry: SpellEntryView | null;
  /** It has to be drawn before it can be used. */
  readonly mustDraw: boolean;
  /** Charges of a staff, uses of a wand. */
  readonly charges: ValueAndMax | null;
  readonly groups: readonly SpellGroup[];
}

export const isSpellConsumable = (item: ItemDocument): boolean =>
  item.type === 'consumable' && ['scroll', 'wand'].includes(text(sysOf(item).category));

/** What lies in a bandolier or a sheath stays at hand. */
const isStowed = (actor: ActorDocument, item: ItemDocument): boolean => {
  const container = containerOf(actor.items, item);
  return container ? stowsItems(container) : sysOf(item).carryType === 'stowed';
};

/** Activations: identified items at hand whose spell the actor is able to cast. */
export function spellItemsOf(prepared: ActorDocument, locale: HudLocale): SpellItemView[] {
  const entries = spellEntriesOf(prepared, locale);
  const autoRank = autoRankOf(null, levelOf(prepared));
  const active = (spell: ItemDocument, castRank: number, expended: boolean): ActiveSpell => ({
    spell,
    castRank,
    expended,
    uses: null,
    signature: false,
    virtual: false,
  });
  return prepared.items
    .filter((item) => !isUnidentifiedItem(item) && !isStowed(prepared, item))
    .flatMap((item): SpellItemView[] => {
      const mustDraw = prepared.type === 'character' && sysOf(item).carryType !== 'held';
      if (isStaff(item)) {
        const spells = sortSpells(
          prepared.items.filter((it) => it.type === 'spell' && sysOf(it).entryId === item.id),
          locale,
        );
        if (spells.length === 0) return [];
        const charges = staffChargesOf(item);
        const rankOf = (spell: ItemDocument): number =>
          isCantripSpell(spell) ? 0 : knownRankOf(spell, autoRank);
        const ranks = [...new Set(spells.map(rankOf))].sort((a, b) => a - b);
        return [
          {
            item,
            kind: 'staff',
            entry: statisticForItem(entries, spells[0]!),
            mustDraw,
            charges,
            groups: ranks.map((rank) => ({
              id: rank === 0 ? 'cantrips' : rank,
              rank,
              uses: null,
              active: spells
                .filter((spell) => rankOf(spell) === rank)
                .map((spell) =>
                  active(
                    spell,
                    rank === 0 ? knownRankOf(spell, autoRank) : rank,
                    charges.value < rank,
                  ),
                ),
            })),
          },
        ];
      }
      if (!isSpellConsumable(item) || num(sysOf(item).quantity, 1) < 1) return [];
      const spell = consumableSpell(prepared, item);
      const entry = spell && entryForItem(entries, spell, item);
      if (!spell || !entry) return [];
      const cantrip = isCantripSpell(spell);
      const rank = Math.max(consumableRank(item), spellBaseRank(spell));
      const uses = rec(sysOf(item).uses);
      const max = Math.max(1, num(uses.max, 1));
      const left = Math.max(0, num(uses.value, max));
      const isWand = sysOf(item).category === 'wand';
      return [
        {
          item,
          kind: isWand ? 'wand' : 'scroll',
          entry,
          mustDraw,
          charges: isWand ? { value: left, max } : null,
          groups: [
            {
              id: cantrip ? 'cantrips' : rank,
              rank: cantrip ? 0 : rank,
              uses: null,
              active: [active(spell, cantrip ? knownRankOf(spell, autoRank) : rank, left < 1)],
            },
          ],
        },
      ];
    });
}
