import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import { isCantripSpell, isFocusSpell, spellBaseRank } from '../magic/index.js';
import {
  autoRankOf,
  emptySlot,
  entryKind,
  innateUsesOf,
  isFlexibleEntry,
  isRitualSpell,
  knownRankOf,
  levelOf,
  MAX_RANK,
  patchSlot,
  showsSlotless,
  slotOf,
  sortSpells,
  type SlotState,
} from '../spells/index.js';
import {
  num,
  refuse,
  replaceItem,
  sysOf,
  text,
  withItemSystem,
  type HudActionContext,
} from './shared.js';

/**
 * Changes to a spellcasting entry: slots, prepared spells, the place of a spell (`SpellCollection` and
 * the handlers of `actor/creature/sheet.ts` in `foundryvtt/pf2e`).
 */

const MAX_SLOTS = 99;
const clamp = (value: number, max: number): number => Math.max(0, Math.min(max, Math.trunc(value)));

const rankName = ({ t }: Pick<HudActionContext, 't'>, rank: number): string =>
  rank === 0 ? t('заговоров', 'cantrips') : t(`${rank} круга`, `rank ${rank}`);

/** Why the spell cannot be prepared in a slot of the rank; `null` = it can. */
export function prepareRefusal(
  ctx: Pick<HudActionContext, 't'>,
  spell: ItemDocument,
  rank: number,
): string | null {
  const { t } = ctx;
  const cantrip = isCantripSpell(spell);
  if (cantrip && rank !== 0) {
    return t(
      `${spell.name} — заговор: его нельзя подготовить в ячейке круга`,
      `${spell.name} is a cantrip and cannot be prepared in a ranked slot`,
    );
  }
  if (!cantrip && rank === 0) {
    return t(
      `${spell.name} — не заговор: его нельзя подготовить среди заговоров`,
      `${spell.name} is not a cantrip and cannot be prepared as one`,
    );
  }
  const own = spellBaseRank(spell);
  return !cantrip && own > rank
    ? t(
        `${spell.name} (${own} круг) нельзя подготовить в ячейке ${rank} круга`,
        `${spell.name} (rank ${own}) cannot be prepared in a rank ${rank} slot`,
      )
    : null;
}

/** The slot with spells of the entry only: the mark of a deleted spell counts as an empty place. */
function livingSlot(actor: ActorDocument, entry: ItemDocument, rank: number): SlotState {
  const slot = slotOf(entry, rank) ?? emptySlot(rank);
  const own = new Set(
    actor.items
      .filter((it) => it.type === 'spell' && sysOf(it).entryId === entry.id)
      .map((it) => it.id),
  );
  return { ...slot, preparedIds: slot.preparedIds.map((id) => (own.has(id) ? id : '')) };
}

/** Gives the item the place next to `target`, or the last one. */
function placed(
  items: readonly ItemDocument[],
  siblings: readonly ItemDocument[],
  id: string,
  targetId: string,
  after: boolean,
): ItemDocument[] {
  const order = siblings.map((it) => it.id).filter((it) => it !== id);
  const at = order.indexOf(targetId);
  order.splice(at < 0 ? order.length : at + Number(after), 0, id);
  const sorts = new Map(order.map((it, i) => [it, (i + 1) * 100]));
  return items.map((it) => (sorts.has(it.id) ? { ...it, sort: sorts.get(it.id)! } : it));
}

/** What a spell gets when it comes into an entry at a rank, or why it cannot. */
export function spellPlacement(
  ctx: Pick<HudActionContext, 'prepared' | 't'>,
  spell: ItemDocument,
  entry: ItemDocument,
  rank: number | null,
): { entryId: string; heightenedRank: number | null } | { refusal: string } {
  const { t } = ctx;
  const kind = entryKind(entry);
  const own = spellBaseRank(spell);
  if (isFocusSpell(spell) && kind !== 'focus') {
    return {
      refusal: t(
        `${spell.name} — фокусное заклинание: ему нужна запись фокусных заклинаний`,
        `${spell.name} is a focus spell and belongs to a focus spellcasting entry`,
      ),
    };
  }
  const standard = !isCantripSpell(spell) && !isFocusSpell(spell) && !isRitualSpell(spell);
  if (!standard || (kind !== 'innate' && kind !== 'spontaneous')) {
    return { entryId: entry.id, heightenedRank: null };
  }
  const known = knownRankOf(spell, autoRankOf(entry, levelOf(ctx.prepared)));
  const wanted = rank ?? known;
  if (own > wanted && sysOf(spell).entryId === entry.id) {
    return {
      refusal: t(
        `${spell.name} (${own} круг) нельзя перенести на ${rankName(ctx, wanted)}`,
        `${spell.name} (rank ${own}) cannot be moved to ${rankName(ctx, wanted)}`,
      ),
    };
  }
  const heightenedRank = Math.max(own, Math.min(MAX_RANK, wanted));
  return { entryId: entry.id, heightenedRank: heightenedRank > own ? heightenedRank : null };
}

/** Returns `undefined` when `actionId` belongs to another module. */
export function handleSpellbookAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, locale, t } = ctx;
  const [verb, a = '', b = '', c = '', d = ''] = actionId.split(':') as [string, ...string[]];
  const find = (id: string, type: string): ItemDocument | undefined =>
    actor.items.find((it) => it.id === id && it.type === type);
  const items = (patch: ActorDocument['items']): TokenHudInteractionResult => ({
    actorItemsPatch: patch,
  });

  switch (verb) {
    case 'set-slot': {
      const entry = find(a, 'spellcastingEntry');
      const rank = num(b, -1);
      if (!entry || rank < 0 || rank > MAX_RANK) return null;
      const slot = slotOf(entry, rank) ?? emptySlot(rank);
      if (c === 'value')
        return items(patchSlot(actor, entry, slot, { value: clamp(num(d), slot.max) }));
      if (c !== 'max') return null;
      const max = clamp(num(d), MAX_SLOTS);
      const preparedIds = Array.from({ length: max }, (_, i) => slot.preparedIds[i] ?? '');
      const expended = Array.from({ length: max }, (_, i) => slot.expended[i] === true);
      const byMarks = entryKind(entry) === 'prepared' && !isFlexibleEntry(entry);
      const value = byMarks ? expended.filter((it) => !it).length : Math.min(slot.value, max);
      return items(patchSlot(actor, entry, slot, { max, value, preparedIds, expended }));
    }
    case 'reset-slots': {
      const entry = find(a, 'spellcastingEntry');
      const slot = entry && slotOf(entry, num(b, -1));
      if (!entry || !slot) return null;
      return items(
        patchSlot(actor, entry, slot, {
          value: slot.max,
          expended: slot.expended.map(() => false),
        }),
      );
    }
    case 'set-innate':
    case 'reset-innate': {
      const spell = find(a, 'spell');
      const uses = spell && innateUsesOf(actor, spell);
      if (!uses) return null;
      const max = b === 'max' ? clamp(num(c), MAX_SLOTS) : uses.max;
      const value = verb === 'reset-innate' ? max : b === 'value' ? num(c) : uses.value;
      return items(replaceItem(actor, a, { uses: { value: clamp(value, max), max } }));
    }
    // `prepare-spell:<entry>:<rank>:<slot or nothing for the first free one>:<spell>`
    case 'prepare-spell': {
      const entry = find(a, 'spellcastingEntry');
      const spell = find(d, 'spell');
      const rank = num(b, -1);
      if (!entry || !spell || rank < 0 || sysOf(spell).entryId !== a) return null;
      const refusal = prepareRefusal(ctx, spell, rank);
      if (refusal) return refuse(refusal);
      const slot = livingSlot(actor, entry, rank);
      const index = c === '' ? slot.preparedIds.indexOf('') : num(c, -1);
      if (index < 0 || index >= slot.max) {
        return refuse(
          t(
            `Нет пустой ячейки для ${rankName(ctx, rank)}`,
            `No empty slot for ${rankName(ctx, rank)}`,
          ),
        );
      }
      return items(
        patchSlot(actor, entry, slot, {
          preparedIds: slot.preparedIds.map((id, i) => (i === index ? spell.id : id)),
          expended: slot.expended,
        }),
      );
    }
    // `unprepare-spell:<entry>:<rank>:<slot>` or `...::<spell>` for the first slot with it
    case 'unprepare-spell': {
      const entry = find(a, 'spellcastingEntry');
      const slot = entry && slotOf(entry, num(b, -1));
      if (!entry || !slot) return null;
      const index = c === '' ? slot.preparedIds.indexOf(d) : num(c, -1);
      if (!slot.preparedIds[index]) return null;
      return items(
        patchSlot(actor, entry, slot, {
          preparedIds: slot.preparedIds.map((id, i) => (i === index ? '' : id)),
          expended: slot.expended,
        }),
      );
    }
    case 'swap-slots': {
      const entry = find(a, 'spellcastingEntry');
      const slot = entry && slotOf(entry, num(b, -1));
      const [from, to] = [num(c, -1), num(d, -1)];
      if (
        !entry ||
        !slot ||
        from === to ||
        Math.min(from, to) < 0 ||
        Math.max(from, to) >= slot.max
      ) {
        return null;
      }
      const swap = <T>(list: readonly T[]): T[] =>
        list.map((it, i) => (i === from ? list[to]! : i === to ? list[from]! : it));
      return items(
        patchSlot(actor, entry, slot, {
          preparedIds: swap(slot.preparedIds),
          expended: swap(slot.expended),
        }),
      );
    }
    case 'toggle-slotless': {
      const entry = find(a, 'spellcastingEntry');
      return entry ? items(replaceItem(actor, a, { showSlotless: !showsSlotless(entry) })) : null;
    }
    // `move-spell:<spell>:<entry>:<rank or nothing>`
    case 'move-spell': {
      const spell = find(a, 'spell');
      const entry = find(b, 'spellcastingEntry');
      if (!spell || !entry || isRitualSpell(spell)) return null;
      const place = spellPlacement(ctx, spell, entry, c === '' ? null : num(c));
      if ('refusal' in place) return refuse(place.refusal);
      const { entryId, heightenedRank } = sysOf(spell);
      if (entryId === place.entryId && (heightenedRank ?? null) === place.heightenedRank)
        return null;
      const from = entryId === b ? undefined : find(text(entryId), 'spellcastingEntry');
      const moved = { ...withItemSystem(spell, place), sort: 0 };
      return items(
        actor.items.map((it) =>
          it.id === a ? moved : it.id === from?.id ? withoutSpell(it, a) : it,
        ),
      );
    }
    // `sort-spell:<spell>:<neighbour>:<after>`
    case 'sort-spell': {
      const spell = find(a, 'spell');
      const target = find(b, 'spell');
      if (!spell || !target || a === b) return null;
      const siblings = isRitualSpell(spell)
        ? actor.items.filter((it) => it.type === 'spell' && isRitualSpell(it))
        : actor.items.filter(
            (it) => it.type === 'spell' && sysOf(it).entryId === sysOf(spell).entryId,
          );
      if (!siblings.includes(target)) return null;
      return items(placed(actor.items, sortSpells(siblings, locale), a, b, c === '1'));
    }
    case 'sort-entry': {
      const entries = actor.items
        .filter((it) => it.type === 'spellcastingEntry')
        .sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0));
      const from = entries.findIndex((it) => it.id === a);
      const to = entries.findIndex((it) => it.id === b);
      if (from < 0 || to < 0 || from === to) return null;
      return items(placed(actor.items, entries, a, b, from < to));
    }
    default:
      return undefined;
  }
}

/** The entry without the spell in its slots. */
export function withoutSpell(entry: ItemDocument, spellId: string): ItemDocument {
  const slots = sysOf(entry).slots as Record<string, { preparedIds?: string[] }> | undefined;
  if (!Object.values(slots ?? {}).some((slot) => slot.preparedIds?.includes(spellId))) return entry;
  return withItemSystem(entry, {
    slots: Object.fromEntries(
      Object.entries(slots ?? {}).map(([key, slot]) => [
        key,
        { ...slot, preparedIds: (slot.preparedIds ?? []).map((id) => (id === spellId ? '' : id)) },
      ]),
    ),
  });
}
