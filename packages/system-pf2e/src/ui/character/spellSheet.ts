import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { spellTargetText } from '../../creation/spellItems.js';
import type { AttributeSlug, MagicTradition, SpellcastingType } from '../../constants/index.js';
import { num, sysOf, text } from '../../hud/shared.js';
import { createPf2eItem } from '../../schemas/index.js';
import {
  entryKind,
  isFlexibleEntry,
  isItemsEntry,
  isRitualSpell,
  RITUALS_ID,
  SPELL_PREPARATION_PANEL,
  type SpellCollection,
  type SpellGroupId,
} from '../../spells/index.js';
import { ownDragged, readDrag } from '../sheetDrops.js';
import { actOnSheet } from '../sheetRolls.js';

/** What the spellcasting tab and the preparation window have in common. */

/** What the owner of an entry chooses in it, by the fields of its document. */
export interface EntrySettings {
  readonly preparedType: SpellcastingType;
  readonly flexible: boolean;
  readonly validItems: '' | 'scroll';
  /** `null`: that of the spell. */
  readonly tradition: MagicTradition | null;
  readonly attribute: AttributeSlug;
  readonly proficiencySlug: string;
  readonly autoHeightenRank: number | null;
}

/** `null` = an entry that is still to be made. */
export function entrySettings(entry: ItemDocument | null): EntrySettings {
  const stored = entry ? sysOf(entry) : {};
  const kind = entry ? (isItemsEntry(entry) ? 'items' : entryKind(entry)) : 'innate';
  return {
    preparedType: kind as SpellcastingType,
    flexible: entry !== null && isFlexibleEntry(entry),
    validItems: stored.validItems === 'scroll' ? 'scroll' : '',
    tradition:
      stored.tradition === null ? null : ((text(stored.tradition) || 'arcane') as MagicTradition),
    attribute: (text(stored.attribute) || 'cha') as AttributeSlug,
    proficiencySlug: text(stored.proficiencySlug),
    autoHeightenRank: num(stored.autoHeightenRank) || null,
  };
}

export const rankOfGroup = (id: SpellGroupId): number | null =>
  id === 'cantrips' ? 0 : id === 'focus' ? null : id;

/** Reads `+2`, `-1` and plain numbers typed into a counter. */
export function typedNumber(ev: Event, current: number): number | null {
  const input = ev.target as HTMLInputElement;
  const typed = input.value.trim();
  const next = /^[+-]/.test(typed) ? current + Number(typed) : Number(typed);
  input.value = String(current);
  return typed && Number.isFinite(next) && next !== current ? next : null;
}

/** The compendium with the spells that fit (`compendiumBrowser.openSpellTab`). */
export function browseSpells(
  ctx: SheetContext<ActorDocument>,
  entry: Pick<SpellCollection, 'item' | 'kind'>,
  maxRank: number,
): void {
  const ranks = Array.from({ length: maxRank }, (_, i) => i + 1);
  const { tradition } = entry.item ? sysOf(entry.item) : {};
  const ofTradition = tradition ? { traditions: [text(tradition)] } : {};
  ctx.openCompendium({
    tab: 'spells',
    filters:
      entry.kind === 'focus'
        ? { spellCategories: ['focus'], spellRanks: ranks }
        : entry.kind === 'ritual'
          ? { spellCategories: ['ritual'], spellRanks: ranks }
          : maxRank === 0
            ? { spellCategories: ['cantrip'], ...ofTradition }
            : { spellCategories: ['spell'], spellRanks: ranks, ...ofTradition },
  });
}

/** A blank spell of the rank in the entry; `rank: 0` = a cantrip. */
export function createSpell(
  ctx: SheetContext<ActorDocument>,
  entry: Pick<SpellCollection, 'id' | 'item' | 'kind'>,
  rank: number,
  name: string,
): void {
  const isCantrip = rank === 0;
  const isFocus = entry.kind === 'focus';
  const { tradition } = entry.item ? sysOf(entry.item) : {};
  ctx.addEmbeddedItem(
    createPf2eItem('spell', name, {
      rank: Math.max(1, rank),
      isCantrip,
      isFocus,
      isRitual: entry.kind === 'ritual',
      traits: {
        value: [...(isCantrip ? ['cantrip'] : []), ...(isFocus ? ['focus'] : [])],
        rarity: 'common',
      },
      traditions: tradition ? [tradition] : [],
      entryId: entry.id === RITUALS_ID ? null : entry.id,
    } as never),
  );
}

export interface SpellDropSpot {
  readonly entry: Pick<SpellCollection, 'id' | 'kind' | 'flexible' | 'spells'>;
  readonly rank: number | null;
  /** Slot of a prepared caster. */
  readonly slot?: number | null;
  /** Spell it was dropped on, and whether it goes after that one. */
  readonly neighbour?: { readonly id: string; readonly after: boolean } | null;
}

/** Rituals of the creature, or the place for them while there are none. */
export const ritualsOf = (
  collections: readonly SpellCollection[],
  level: number,
  name: string,
): SpellCollection =>
  collections.find((it) => it.id === RITUALS_ID) ?? {
    item: null,
    id: RITUALS_ID,
    name,
    kind: 'ritual',
    flexible: false,
    tradition: null,
    dc: null,
    attack: null,
    spells: [],
    showSlotless: false,
    highestRank: Math.max(1, Math.ceil(level / 2)),
    groups: [],
    flexibleAvailable: null,
  };

/** Marks a dragged spell with the slot it lies in. */
export const slotTag = (entryId: string, rank: number, slot: number): string =>
  `${entryId}:${rank}:${slot}`;

/**
 * Something was dropped on an entry (`CreatureSheetPF2e#_onSortItem`, `_handleDroppedItem`): a spell or
 * another entry finds its place here, any other item comes to the character as usual.
 */
export function dropOnEntry(
  ctx: SheetContext<ActorDocument>,
  actor: ActorDocument,
  ev: DragEvent,
  { entry, rank, slot = null, neighbour = null }: SpellDropSpot,
): void {
  const data = ctx.editable ? readDrag(ev) : null;
  if (!data) return;
  const [kind, id, itemId, actorId, tokenId, uuid] = [
    data.kind,
    data.id,
    data.itemId,
    data.actorId,
    data.tokenId,
    data.uuid,
  ].map(text);
  const own = ownDragged(ctx, actor, data);
  if (own?.type === 'spellcastingEntry') {
    if (own.id !== entry.id) actOnSheet(ctx, `sort-entry:${own.id}:${entry.id}`);
    return;
  }
  if (own) {
    if (own.type === 'spell') dropOwn(ctx, own, text(data.slot), { entry, rank, slot, neighbour });
    return;
  }
  const foreign = kind === 'SystemAction';
  if (!kind || !(foreign ? itemId : id || uuid)) return;
  ctx.handleDrop({
    kind: foreign ? 'Item' : kind,
    id: foreign ? itemId! : id || uuid,
    name: text(data.name),
    packId: text(data.packId) || undefined,
    documentType: text(data.documentType) || undefined,
    ...(uuid ? { uuid } : {}),
    ...(typeof data.conditionValue === 'number' && Number.isFinite(data.conditionValue)
      ? { conditionValue: data.conditionValue }
      : {}),
    ...(foreign ? { actorId, ...(tokenId ? { tokenId } : {}) } : {}),
    targetSlot: entry.id === RITUALS_ID ? null : spellTargetText({ entryId: entry.id, rank, slot }),
  });
  // A spell on the list of a prepared caster has to be prepared next
  const isSpell =
    data.actionKind === 'spell' ||
    data.itemType === 'spell' ||
    ctx.getWorldItems?.().some((it) => it.id === id && it.type === 'spell') === true;
  if (isSpell && entry.kind === 'prepared' && slot === null) openPreparation(ctx, entry.id);
}

function dropOwn(
  ctx: SheetContext<ActorDocument>,
  spell: ItemDocument,
  from: string,
  { entry, rank, slot, neighbour }: SpellDropSpot,
): void {
  if (isRitualSpell(spell) !== (entry.id === RITUALS_ID)) return;
  const isMember = entry.spells.some((it) => it.id === spell.id);
  if (isMember && slot !== null && slot !== undefined && rank !== null) {
    const [fromEntry, fromRank, fromSlot] = from.split(':');
    actOnSheet(
      ctx,
      fromEntry === entry.id && Number(fromRank) === rank
        ? `swap-slots:${entry.id}:${rank}:${fromSlot}:${slot}`
        : `prepare-spell:${entry.id}:${rank}:${slot}:${spell.id}`,
    );
    return;
  }
  const beside = entry.spells.find((it) => it.id === neighbour?.id);
  const known = Number(sysOf(spell).heightenedRank) || Number(sysOf(spell).rank);
  if (
    isMember &&
    beside &&
    (rank === null || rank === 0 || rank === known || entry.kind === 'prepared')
  ) {
    if (beside.id !== spell.id) {
      actOnSheet(ctx, `sort-spell:${spell.id}:${beside.id}:${Number(neighbour!.after)}`);
    }
    return;
  }
  if (entry.id !== RITUALS_ID) actOnSheet(ctx, `move-spell:${spell.id}:${entry.id}:${rank || ''}`);
}

/** The pointer is over the lower half of the row: the dropped spell goes after it. */
export function isLowerHalf(ev: DragEvent): boolean {
  const box = (ev.currentTarget as HTMLElement).getBoundingClientRect();
  return ev.clientY > box.top + box.height / 2;
}

export const openPreparation = (ctx: SheetContext<ActorDocument>, entryId: string): void =>
  ctx.toggleActorPanel?.(SPELL_PREPARATION_PANEL, entryId);
