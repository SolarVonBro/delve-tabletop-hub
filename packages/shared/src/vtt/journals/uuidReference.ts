/**
 * Classification of `@UUID[...]` link references shared by the enricher and the client.
 * A compendium reference is recognised before any world collection is looked at.
 */
export type UuidReference =
  | { readonly kind: 'compendium' }
  | {
      readonly kind: 'embedded-item';
      readonly ownerKind: 'Actor' | 'Token';
      readonly ownerId: string;
      readonly itemId: string;
    }
  | { readonly kind: 'actor'; readonly id: string }
  | { readonly kind: 'item'; readonly id: string }
  | { readonly kind: 'journal'; readonly id: string }
  | { readonly kind: 'scene'; readonly id: string }
  | { readonly kind: 'macro'; readonly id: string }
  | { readonly kind: 'legacy-short'; readonly id: string }
  | { readonly kind: 'other'; readonly head: string; readonly id: string };

const WORLD_DOCUMENT_TYPES: ReadonlySet<string> = new Set([
  'Actor',
  'Item',
  'Token',
  'JournalEntry',
  'JournalEntryPage',
  'Scene',
  'Macro',
  'RollTable',
  'Cards',
  'Playlist',
  'Combat',
  'Adventure',
  'Folder',
  'User',
  'TableResult',
]);

const BARE_COMPENDIUM_ID = /^[A-Za-z0-9]{16}$/;
const COMPENDIUM_SLUG = /^slug:[^:]+:.+$/;

function partAt(parts: readonly string[], index: number): string {
  return parts[index] ?? '';
}

/**
 * Classifies a document UUID before any world collection is touched. Compendium UUIDs never
 * fall through to a world document whose id matches the last segment.
 */
export function classifyUuidReference(uuid: string): UuidReference {
  const raw = typeof uuid === 'string' ? uuid.trim() : '';
  if (!raw) return { kind: 'other', head: '', id: '' };
  if (raw.startsWith('Compendium.') || COMPENDIUM_SLUG.test(raw) || BARE_COMPENDIUM_ID.test(raw)) {
    return { kind: 'compendium' };
  }

  const parts = raw.split('.');
  const head = partAt(parts, 0);
  const id = partAt(parts, parts.length - 1);

  if (head === 'Actor') {
    if (parts.length === 2 && parts[1]) return { kind: 'actor', id: parts[1] };
    if (parts.length === 4 && parts[2] === 'Item' && parts[1] && parts[3]) {
      return { kind: 'embedded-item', ownerKind: 'Actor', ownerId: parts[1], itemId: parts[3] };
    }
    return { kind: 'other', head, id };
  }
  if (head === 'Token') {
    if (parts.length === 4 && parts[2] === 'Item' && parts[1] && parts[3]) {
      return { kind: 'embedded-item', ownerKind: 'Token', ownerId: parts[1], itemId: parts[3] };
    }
    return { kind: 'other', head, id };
  }
  if (head === 'Item' && parts.length === 2 && parts[1]) return { kind: 'item', id: parts[1] };
  if (head === 'JournalEntry' && parts.length === 2 && parts[1]) {
    return { kind: 'journal', id: parts[1] };
  }
  if (head === 'Scene' && parts.length === 2 && parts[1]) return { kind: 'scene', id: parts[1] };
  if (head === 'Macro' && parts.length === 2 && parts[1]) return { kind: 'macro', id: parts[1] };
  if (parts.length === 1 && head) return { kind: 'legacy-short', id: head };
  if (WORLD_DOCUMENT_TYPES.has(head)) return { kind: 'other', head, id };
  return { kind: 'other', head, id };
}
