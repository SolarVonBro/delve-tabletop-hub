import type { DocumentQuery } from './types.js';

function getSearchableText(doc: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const field of ['name', 'title', 'label', 'description', 'content', 'flavor']) {
    const val = doc[field];
    if (typeof val === 'string' && val.length > 0) {
      parts.push(val);
    }
  }
  return parts.join(' ').toLowerCase();
}

function getSortKey(
  doc: Record<string, unknown>,
  field: NonNullable<DocumentQuery['sortBy']>,
): string | number {
  if (field === 'name') {
    const val = doc.name ?? doc.title ?? doc.label ?? doc.id ?? '';
    return String(val).toLowerCase();
  }
  const val = doc[field];
  return typeof val === 'number' ? val : 0;
}

export function applyDocumentQuery<T extends Record<string, unknown>>(
  docs: readonly T[],
  query?: DocumentQuery,
): T[] {
  let result = docs.slice();

  if (query?.ids) {
    const allowed = new Set(query.ids);
    result = result.filter((d) => typeof d.id === 'string' && allowed.has(d.id));
  }

  if (query && 'folder' in query && query.folder !== undefined) {
    result = result.filter((d) => (d.folder ?? null) === query.folder);
  }

  if (query?.type !== undefined) {
    result = result.filter((d) => d.type === query.type);
  }

  if (query?.search && query.search.trim().length > 0) {
    const tokens = query.search
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 0);
    result = result.filter((d) => {
      const text = getSearchableText(d);
      return tokens.every((tok) => text.includes(tok));
    });
  }

  if (query?.sortBy) {
    const sortBy = query.sortBy;
    const dir = query.sortOrder === 'desc' ? -1 : 1;
    result.sort((a, b) => {
      const ka = getSortKey(a, sortBy);
      const kb = getSortKey(b, sortBy);
      if (ka < kb) return -1 * dir;
      if (ka > kb) return 1 * dir;
      return 0;
    });
  }

  if (query?.offset !== undefined && query.offset > 0) {
    result = result.slice(query.offset);
  }

  if (query?.limit !== undefined && query.limit >= 0) {
    result = result.slice(0, query.limit);
  }

  return result;
}
