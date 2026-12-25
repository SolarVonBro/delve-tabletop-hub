import type { ActorDocument, ItemDocument } from '@delve/shared';
import { isCantripSpell, spellBaseRank } from '../magic/index.js';
import type { SpellCollection } from './collections.js';
import { entryKind, isSignatureSpell, MAX_RANK, slotOf } from './entries.js';

/** What the window of spell preparation shows (`SpellPreparationApp` of `foundryvtt/pf2e`). */

export const SPELL_PREPARATION_PANEL = 'pf2e-spell-preparation';

export function spellPreparationTitle(
  actor: ActorDocument,
  entryId: string,
  locale: 'ru' | 'en',
): string | null {
  const entry = actor.items.find((it) => it.id === entryId && it.type === 'spellcastingEntry');
  if (!entry || entryKind(entry) !== 'prepared') return null;
  return locale === 'ru'
    ? `${actor.name}: подготовка заклинаний`
    : `${actor.name}: Spell Preparation`;
}

export interface PreparationRow {
  readonly spell: ItemDocument;
  readonly prepared: number;
  /** Ranks with a free slot the spell fits. */
  readonly canPrepare: readonly number[];
  readonly canUnprepare: readonly { readonly rank: number; readonly count: number }[];
  /** `null`: the spell is prepared into slots. Otherwise a flexible caster picks it for the day. */
  readonly picked: boolean | null;
  readonly pickDisabled: boolean;
}

export interface PreparationGroup {
  readonly rank: number;
  readonly usage: { readonly value: number; readonly max: number } | null;
  readonly rows: readonly PreparationRow[];
}

export function preparationOf(entry: SpellCollection): PreparationGroup[] {
  const { item, flexible, flexibleAvailable, spells, highestRank } = entry;
  if (!item) return [];
  const own = new Set(spells.map((spell) => spell.id));
  const ranks = Array.from({ length: Math.min(MAX_RANK, highestRank) + 1 }, (_, rank) => rank);
  // A flexible caster prepares only cantrips into slots
  const slots = ranks
    .filter((rank) => !flexible || rank === 0)
    .map((rank) => {
      const slot = slotOf(item, rank);
      return {
        rank,
        max: slot?.max ?? 0,
        ids: (slot?.preparedIds ?? []).filter((id) => own.has(id)),
      };
    });
  const isFull = flexibleAvailable !== null && flexibleAvailable.value >= flexibleAvailable.max;

  const rowOf = (spell: ItemDocument): PreparationRow => {
    const cantrip = isCantripSpell(spell);
    const canUnprepare = slots
      .map(({ rank, ids }) => ({ rank, count: ids.filter((id) => id === spell.id).length }))
      .filter(({ count }) => count > 0);
    const prepared = canUnprepare.reduce((sum, { count }) => sum + count, 0);
    const picked = flexible && !cantrip ? isSignatureSpell(spell) : null;
    return {
      spell,
      prepared,
      canUnprepare,
      canPrepare:
        picked !== null
          ? []
          : slots
              .filter(({ max, ids }) => ids.length < max)
              // The second copy of a cantrip gives nothing
              .filter(({ rank }) =>
                cantrip ? rank === 0 && prepared === 0 : rank > 0 && rank >= spellBaseRank(spell),
              )
              .map(({ rank }) => rank),
      picked,
      pickDisabled: picked === false && isFull,
    };
  };

  return ranks.map((rank) => {
    const slot = slots.find((it) => it.rank === rank);
    return {
      rank,
      usage: slot && slot.max > 0 ? { value: slot.ids.length, max: slot.max } : null,
      rows: spells
        .filter((spell) => (isCantripSpell(spell) ? 0 : spellBaseRank(spell)) === rank)
        .map(rowOf),
    };
  });
}
