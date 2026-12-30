import type {
  ActorDocument,
  ChatMessageDocument,
  ItemDocument,
  TokenDocument,
} from '../../documents/index.js';

/**
 * Supported rich-text fields of the documents whose `@Check` links the host resolves.
 * Only these fields are rewritten as interactive text; arbitrary system strings keep the ordinary
 * HTML visibility filtering and are never parsed as check links.
 */
export const ACTOR_RICH_TEXT_FIELDS = [
  'system.details.publicNotes',
  'system.details.description',
  'system.details.disable',
  'system.details.routine',
  'system.details.reset',
  'system.attributes.stealth.details',
  'system.description',
  'system.details.biography.appearance',
  'system.details.biography.backstory',
  'system.details.biography.campaignNotes',
  'system.details.biography.allies',
  'system.details.biography.enemies',
  'system.details.biography.organizations',
] as const;

export const ITEM_RICH_TEXT_FIELDS = [
  'system.description',
  'system.identification.unidentified.description',
] as const;

export type ActorRichTextField = (typeof ACTOR_RICH_TEXT_FIELDS)[number];
export type ItemRichTextField = (typeof ITEM_RICH_TEXT_FIELDS)[number];

type Raw = Record<string, unknown>;

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

/** Reads a dotted field path; only a string leaf counts. */
export function textAtPath(root: unknown, path: string): string | undefined {
  let value: unknown = root;
  for (const key of path.split('.')) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    if (!Object.prototype.hasOwnProperty.call(value, key)) return undefined;
    value = (value as Raw)[key];
  }
  return typeof value === 'string' ? value : undefined;
}

/** Chat text fields whose `@Check` links are authored on the host: message content and roll notes. */
const CHAT_ROLL_NOTE_FIELD = /^rolls\.(\d+)\.notes\.(\d+)\.text$/;

export type ChatTextFieldPath = 'content' | `rolls.${number}.notes.${number}.text`;

/** Reads one supported rich-text field of a chat message. */
export function chatMessageFieldText(
  message: Pick<ChatMessageDocument, 'content' | 'rolls'>,
  fieldPath: string,
): string | undefined {
  if (fieldPath === 'content')
    return typeof message.content === 'string' ? message.content : undefined;
  const match = CHAT_ROLL_NOTE_FIELD.exec(fieldPath);
  if (!match) return undefined;
  const rollIndex = Number(match[1]);
  const noteIndex = Number(match[2]);
  const rolls = Array.isArray(message.rolls) ? (message.rolls as unknown[]) : [];
  const roll = rec(rolls[rollIndex]);
  const notes = Array.isArray(roll['notes']) ? (roll['notes'] as unknown[]) : [];
  const note = rec(notes[noteIndex]);
  return typeof note['text'] === 'string' ? note['text'] : undefined;
}

/** Writes a supported rich-text field of a chat message; `false` when the field does not exist. */
export function setChatMessageFieldText(
  message: Record<string, unknown>,
  fieldPath: string,
  text: string,
): boolean {
  if (fieldPath === 'content') {
    if (typeof message['content'] !== 'string') return false;
    message['content'] = text;
    return true;
  }
  const match = CHAT_ROLL_NOTE_FIELD.exec(fieldPath);
  if (!match) return false;
  const rollIndex = Number(match[1]);
  const noteIndex = Number(match[2]);
  const rolls = Array.isArray(message['rolls']) ? (message['rolls'] as unknown[]) : [];
  const roll = rec(rolls[rollIndex]);
  const notes = Array.isArray(roll['notes']) ? (roll['notes'] as unknown[]) : [];
  const note = rec(notes[noteIndex]);
  if (typeof note['text'] !== 'string') return false;
  note['text'] = text;
  return true;
}

/** Replaces an existing string leaf at a dotted field path; `false` when the leaf is not a string. */
export function setTextAtPath(root: unknown, path: string, text: string): boolean {
  const keys = path.split('.');
  let parent: unknown = root;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (typeof parent !== 'object' || parent === null || Array.isArray(parent)) return false;
    const next = (parent as Raw)[keys[i]!];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) return false;
    parent = next;
  }
  const leaf = keys[keys.length - 1]!;
  if (typeof parent !== 'object' || parent === null || Array.isArray(parent)) return false;
  if (typeof (parent as Raw)[leaf] !== 'string') return false;
  (parent as Raw)[leaf] = text;
  return true;
}

/** Writes a string at a dotted path, creating missing plain objects on the way. */
export function writeTextAtPath(root: unknown, path: string, text: string): void {
  if (typeof root !== 'object' || root === null || Array.isArray(root)) return;
  const keys = path.split('.');
  let parent = root as Raw;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i]!;
    if (!isRawRecord(parent[key])) parent[key] = {};
    parent = parent[key] as Raw;
  }
  parent[keys[keys.length - 1]!] = text;
}

export function deleteAtPath(root: unknown, path: string): void {
  const keys = path.split('.');
  let parent: unknown = root;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (typeof parent !== 'object' || parent === null || Array.isArray(parent)) return;
    parent = (parent as Raw)[keys[i]!];
  }
  const leaf = keys[keys.length - 1]!;
  if (typeof parent === 'object' && parent !== null && !Array.isArray(parent)) {
    delete (parent as Raw)[leaf];
  }
}

/** One step of the host-side nested item chain. Never sent by a client. */
export interface ItemChainStep {
  readonly rel: 'item' | 'subitem' | 'spell' | 'variant';
  readonly id?: string;
  /** Which equal-id sibling the grant was issued for. */
  readonly nth?: number;
}

/** Items attached to or kept inside another item (`system.subitems`). */
export function itemSubitems(item: ItemDocument): ItemDocument[] {
  const raw = rec(item.system).subitems;
  return Array.isArray(raw)
    ? raw.filter(
        (entry): entry is ItemDocument =>
          typeof rec(entry).id === 'string' && rec(entry).system !== undefined,
      )
    : [];
}

/** The spell written in a scroll or wand (same shape as `system-pf2e` `embeddedSpell`). */
export function embeddedSpellOfItem(holder: ItemDocument): ItemDocument | null {
  if (holder.type !== 'consumable') return null;
  const spell = rec(rec(holder.system).spell);
  if (spell.type !== 'spell' || typeof spell.name !== 'string') return null;
  return {
    ...holder,
    id: `${holder.id}-spell`,
    type: 'spell',
    name: spell.name,
    img: typeof spell.img === 'string' ? spell.img : '',
    // Share the stored system object: filtering a clone writes the rewritten text back into it.
    system: rec(spell.system) as ItemDocument['system'],
    flags: rec(spell.flags) as ItemDocument['flags'],
  };
}

export function spellHasVariant(item: ItemDocument, variantId: string): boolean {
  const variants = rec(item.system).variants;
  return Array.isArray(variants) && variants.some((variant) => rec(variant).id === variantId);
}

/** `spellId~variantId`: a variant sheet shows the spell's text but carries its own item id. */
export function variantAliasOf(sourceItemId: string, rootItem: ItemDocument): boolean {
  const at = sourceItemId.lastIndexOf('~');
  if (at <= 0) return false;
  if (sourceItemId.slice(0, at) !== rootItem.id) return false;
  return spellHasVariant(rootItem, sourceItemId.slice(at + 1));
}

function pickSibling<T extends { readonly id: string }>(
  list: readonly T[],
  id: string,
  nth: number,
): T | null {
  const matches = list.filter((entry) => entry.id === id);
  return matches[nth] ?? null;
}

const freshEmbeddedSpell = (holder: ItemDocument): ItemDocument | null =>
  embeddedSpellOfItem(holder);

/** Resolves the exact nested item a grant was issued for. */
export function resolveItemChain(
  items: readonly ItemDocument[],
  chain: readonly ItemChainStep[],
): ItemDocument | null {
  if (chain.length === 0) return null;
  let current: ItemDocument | null = null;
  for (let i = 0; i < chain.length; i += 1) {
    const step = chain[i]!;
    const nth = Math.max(0, step.nth ?? 0);
    if (step.rel === 'item' || step.rel === 'subitem') {
      if (!step.id) return null;
      if (i === 0) {
        if (step.rel !== 'item') return null;
        current = pickSibling(items, step.id, nth);
        if (!current) return null;
        continue;
      }
      if (!current || step.rel !== 'subitem') return null;
      current = pickSibling(itemSubitems(current), step.id, nth);
      if (!current) return null;
      continue;
    }
    if (step.rel === 'spell') {
      if (!current) return null;
      current = freshEmbeddedSpell(current);
      if (!current) return null;
      continue;
    }
    // The variant keeps its parent spell's text; the item sheet only uses the variant id.
    if (!current || !step.id || !spellHasVariant(current, step.id)) return null;
  }
  return current;
}

/** The chain of every nested item below `items`, for host filtering and resolution. */
export function walkItemChains(
  items: readonly ItemDocument[],
  visit: (item: ItemDocument, chain: readonly ItemChainStep[]) => void,
): void {
  const seenIds = new Map<string, number>();
  for (const item of items) {
    const nth = seenIds.get(item.id) ?? 0;
    seenIds.set(item.id, nth + 1);
    const chain: ItemChainStep[] = [{ rel: 'item', id: item.id, nth }];
    visit(item, chain);
    walkChildren(item, chain, visit);
  }
}

function walkChildren(
  item: ItemDocument,
  chain: readonly ItemChainStep[],
  visit: (item: ItemDocument, chain: readonly ItemChainStep[]) => void,
): void {
  const subSeen = new Map<string, number>();
  for (const sub of itemSubitems(item)) {
    const nth = subSeen.get(sub.id) ?? 0;
    subSeen.set(sub.id, nth + 1);
    const next = [...chain, { rel: 'subitem', id: sub.id, nth } satisfies ItemChainStep];
    visit(sub, next);
    walkChildren(sub, next, visit);
  }
  const spell = embeddedSpellOfItem(item);
  if (spell) {
    const next = [...chain, { rel: 'spell', id: spell.id } satisfies ItemChainStep];
    visit(spell, next);
    walkChildren(spell, next, visit);
  }
}

function isRawRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMergePlain(base: Raw, patch: Raw): Raw {
  const out: Raw = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const old = out[key];
    out[key] =
      isRawRecord(value) && isRawRecord(old) ? deepMergePlain(old, value) : structuredClone(value);
  }
  return out;
}

const hasOwn = (value: unknown, key: string): boolean =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.prototype.hasOwnProperty.call(value, key);

/** Reads a string from `base` with `patch` merged over it, following `deepMergePlain` rules. */
function textAtMergedPath(
  base: unknown,
  patch: unknown,
  keys: readonly string[],
  index: number,
): string | undefined {
  if (index === keys.length) {
    return typeof patch === 'string' ? patch : typeof base === 'string' ? base : undefined;
  }
  const key = keys[index]!;
  if (hasOwn(patch, key)) {
    const patchValue = (patch as Raw)[key];
    const baseValue = hasOwn(base, key) ? (base as Raw)[key] : undefined;
    if (index === keys.length - 1) return typeof patchValue === 'string' ? patchValue : undefined;
    if (isRawRecord(patchValue)) {
      return textAtMergedPath(
        isRawRecord(baseValue) ? baseValue : undefined,
        patchValue,
        keys,
        index + 1,
      );
    }
    return undefined;
  }
  const baseValue = hasOwn(base, key) ? (base as Raw)[key] : undefined;
  if (index === keys.length - 1) return typeof baseValue === 'string' ? baseValue : undefined;
  return textAtMergedPath(baseValue, undefined, keys, index + 1);
}

/**
 * Reads one supported field of the effective actor of a token without cloning and merging the
 * whole actor. Same result as `textAtPath(rawTokenActor(token, base), fieldPath)` for string leaves.
 */
export function tokenActorFieldText(
  token: TokenDocument,
  base: ActorDocument | null | undefined,
  fieldPath: string,
): string | undefined {
  if (!base) return undefined;
  if (token.actorLink) return textAtPath(base, fieldPath);
  const delta = rec(token.delta);
  if (fieldPath.startsWith('system.')) {
    const keys = fieldPath.slice('system.'.length).split('.');
    return textAtMergedPath(rec(base.system), rec(delta.system), keys, 0);
  }
  // delta only carries system/items/name/img/flags; other actor paths come from the base.
  return textAtPath(base, fieldPath);
}

/** Items of the effective actor of a token (same replacement rules as `rawTokenActor`), by reference. */
export function effectiveTokenItems(
  token: TokenDocument,
  base: ActorDocument | null | undefined,
): ItemDocument[] {
  if (!base) return [];
  if (token.actorLink) return base.items;
  const delta = rec(token.delta);
  const deltaItems = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
  if (deltaItems.length === 0 && !Array.isArray(delta.deletedItemIds)) return base.items;
  const deleted = new Set(
    Array.isArray(delta.deletedItemIds) ? (delta.deletedItemIds as string[]) : [],
  );
  const overrides = new Map(deltaItems.map((item) => [item.id, item]));
  const items: ItemDocument[] = [];
  for (const baseItem of base.items) {
    if (deleted.has(baseItem.id)) continue;
    const override = overrides.get(baseItem.id);
    items.push(override ?? baseItem);
    if (override) overrides.delete(baseItem.id);
  }
  for (const extra of overrides.values()) items.push(extra);
  return items;
}

/**
 * Raw effective actor of a token (same merge rules as the client's prepared synthetic actor,
 * without running rule preparation): a linked token keeps its world actor, an unlinked one
 * overlays `token.delta` and hides items named in `deletedItemIds`.
 */
export function rawTokenActor(
  token: TokenDocument,
  base: ActorDocument | null | undefined,
): ActorDocument | null {
  if (!base) return null;
  if (token.actorLink) return base;
  const delta = rec(token.delta);
  const deltaSystem = rec(delta.system);
  const deltaItems = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
  const deleted = new Set(
    Array.isArray(delta.deletedItemIds) ? (delta.deletedItemIds as string[]) : [],
  );
  const overrides = new Map(deltaItems.map((item) => [item.id, item]));
  const items: ItemDocument[] = [];
  for (const baseItem of base.items) {
    if (deleted.has(baseItem.id)) continue;
    const override = overrides.get(baseItem.id);
    items.push(override ?? baseItem);
    if (override) overrides.delete(baseItem.id);
  }
  for (const extra of overrides.values()) items.push(extra);
  return {
    ...base,
    name:
      typeof delta.name === 'string' && delta.name.trim() ? delta.name : token.name || base.name,
    img: typeof delta.img === 'string' && delta.img.trim() ? delta.img : base.img,
    system: deepMergePlain(structuredClone(rec(base.system)), structuredClone(deltaSystem)),
    items,
    flags: {
      ...base.flags,
      ...(isRawRecord(delta.flags) ? delta.flags : {}),
    } as ActorDocument['flags'],
  };
}

/** The prepended chain for an item at the root of an effective actor (`items` array). */
export const rootItemChain = (item: ItemDocument): ItemChainStep[] => [
  { rel: 'item', id: item.id, nth: 0 },
];
