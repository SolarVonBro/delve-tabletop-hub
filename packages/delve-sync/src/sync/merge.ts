import { stableStringify } from './hash.js';

/**
 * Three-way merge used by «Объединить» when an article / actor / pin was edited both in the VTT and on
 * the Delve site since the last sync. `base` is the payload both sides started from.
 */
export interface MergeResult<T> {
  readonly merged: T;
  /** Field names (or `html#n` hunks) that changed differently on both sides. */
  readonly conflicts: readonly string[];
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

/**
 * Splits HTML into its top-level blocks (`<p>…</p>`, `<div data-secret>…</div>`, `<img>`, text runs) so
 * merges work on paragraphs rather than characters. Whitespace-only runs between blocks are dropped.
 */
export function splitHtmlBlocks(html: string): string[] {
  const blocks: string[] = [];
  const tagRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^<>]*)?\/?>/g;
  let depth = 0;
  let blockStart = 0;
  let textStart = 0;
  let m: RegExpExecArray | null;
  const pushText = (end: number): void => {
    const text = html.slice(textStart, end);
    if (text.trim()) blocks.push(text.trim());
  };
  while ((m = tagRe.exec(html)) !== null) {
    const full = m[0];
    if (full.startsWith('<!--')) continue;
    const name = (m[1] ?? '').toLowerCase();
    const closing = full.startsWith('</');
    const selfClosing = full.endsWith('/>') || VOID_TAGS.has(name);
    if (closing) {
      // A stray closing tag at the top level simply stays part of the surrounding text run.
      if (depth === 0) continue;
      depth--;
      if (depth === 0) {
        blocks.push(html.slice(blockStart, tagRe.lastIndex));
        textStart = tagRe.lastIndex;
      }
      continue;
    }
    if (depth === 0) {
      pushText(m.index);
      blockStart = m.index;
      if (selfClosing) {
        blocks.push(full);
        textStart = tagRe.lastIndex;
        continue;
      }
    }
    if (!selfClosing) depth++;
  }
  if (depth > 0) blocks.push(html.slice(blockStart));
  else pushText(html.length);
  return blocks;
}

/** Longest-common-subsequence matching: `result[i]` = index in `b` matched with `a[i]`, or -1. */
function lcsMatch(a: readonly string[], b: readonly string[]): number[] {
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const match = new Array<number>(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      match[i] = j;
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return match;
}

const sameSeq = (x: readonly string[], y: readonly string[]): boolean =>
  x.length === y.length && x.every((v, i) => v === y[i]);

/**
 * Classic diff3 over block sequences. Non-overlapping edits are combined; a hunk changed differently on
 * both sides keeps both versions (local first) and is reported as a conflict.
 */
export function diff3Merge(
  base: readonly string[],
  local: readonly string[],
  remote: readonly string[],
): { merged: string[]; conflicts: number } {
  if (base.length * Math.max(local.length, remote.length) > 4_000_000) {
    // Pathologically large documents: keep both versions rather than spending seconds in the DP.
    return sameSeq(local, remote)
      ? { merged: [...local], conflicts: 0 }
      : { merged: [...local, ...remote], conflicts: 1 };
  }
  const mA = lcsMatch(base, local);
  const mB = lcsMatch(base, remote);
  const merged: string[] = [];
  let conflicts = 0;
  let io = 0;
  let ia = 0;
  let ib = 0;
  const flush = (oEnd: number, aEnd: number, bEnd: number): void => {
    const o = base.slice(io, oEnd);
    const a = local.slice(ia, aEnd);
    const b = remote.slice(ib, bEnd);
    if (sameSeq(a, o)) merged.push(...b);
    else if (sameSeq(b, o)) merged.push(...a);
    else if (sameSeq(a, b)) merged.push(...a);
    else if (a.length === o.length && b.length === o.length) {
      // Same number of blocks on all sides (paragraphs edited in place, e.g. adjacent paragraphs changed
      // by different people): merge block by block instead of failing the whole hunk.
      for (let i = 0; i < o.length; i++) {
        if (a[i] === o[i] || a[i] === b[i]) merged.push(b[i]!);
        else if (b[i] === o[i]) merged.push(a[i]!);
        else {
          merged.push(a[i]!, b[i]!);
          conflicts++;
        }
      }
    } else {
      merged.push(...a, ...b);
      conflicts++;
    }
  };
  for (let k = 0; k < base.length; k++) {
    const a = mA[k]!;
    const b = mB[k]!;
    if (a < 0 || b < 0 || a < ia || b < ib) continue;
    flush(k, a, b);
    merged.push(base[k]!);
    io = k + 1;
    ia = a + 1;
    ib = b + 1;
  }
  flush(base.length, local.length, remote.length);
  return { merged, conflicts };
}

/** Block-level three-way merge of two HTML documents. */
export function mergeHtml3(
  base: string,
  local: string,
  remote: string,
): { html: string; conflicts: number } {
  if (local === remote) return { html: local, conflicts: 0 };
  if (local === base) return { html: remote, conflicts: 0 };
  if (remote === base) return { html: local, conflicts: 0 };
  const res = diff3Merge(splitHtmlBlocks(base), splitHtmlBlocks(local), splitHtmlBlocks(remote));
  return { html: res.merged.join(''), conflicts: res.conflicts };
}

const eq = (x: unknown, y: unknown): boolean => stableStringify(x) === stableStringify(y);

/**
 * Field-level three-way merge of flat payloads. String fields listed in `htmlFields` are merged by
 * blocks; other fields take whichever side changed (local wins when both changed differently).
 */
export function mergePayload3<T extends Record<string, unknown>>(
  base: T,
  local: T,
  remote: T,
  options: { htmlFields?: readonly string[] } = {},
): MergeResult<T> {
  const htmlFields = new Set(options.htmlFields ?? []);
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  const merged: Record<string, unknown> = {};
  const conflicts: string[] = [];
  for (const key of keys) {
    const o = base[key];
    const a = local[key];
    const b = remote[key];
    if (eq(a, b)) merged[key] = a;
    else if (eq(a, o)) merged[key] = b;
    else if (eq(b, o)) merged[key] = a;
    else if (htmlFields.has(key) && typeof a === 'string' && typeof b === 'string') {
      const res = mergeHtml3(typeof o === 'string' ? o : '', a, b);
      merged[key] = res.html;
      if (res.conflicts > 0) conflicts.push(`${key}#${res.conflicts}`);
    } else {
      merged[key] = a;
      conflicts.push(key);
    }
  }
  return { merged: merged as T, conflicts };
}
