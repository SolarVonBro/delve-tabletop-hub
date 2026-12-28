/**
 * Exact spell casting-time normalization, compact sidecar index validation and ordering.
 *
 * Foundry PF2e sluggifies `system.time.value` (with a special `reaction` rule) and stores the exact
 * value in `time:<key>` options. Delve keeps `actionCost` for the historical action-cost filter and
 * adds `castingTime` alongside it, so intervals such as `1-to-3`, `1-minute` and `10-minutes` stay
 * distinct instead of being collapsed into action buckets.
 */

export const COMPENDIUM_CASTING_TIMES_FORMAT = 'delve-pf2e-casting-times';
export const COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION = 2;

export interface CompendiumCastingTimesIndex {
  readonly format: typeof COMPENDIUM_CASTING_TIMES_FORMAT;
  readonly schemaVersion: typeof COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION;
  readonly sourceVersion: string;
  readonly sourceFingerprint: string;
  /** SHA-256 of the raw index file (offline diagnostics; fingerprint is what runtime verifies). */
  readonly sourceIndexSha256?: string;
  readonly sourceEntries: number;
  /** Distinct normalized casting-time keys, indexed by `entries` values. */
  readonly values: readonly string[];
  /** Entry id -> index into `values`. */
  readonly entries: Readonly<Record<string, number>>;
  /**
   * Spell ids explicitly confirmed to have no casting time in the source data. Together with
   * `entries` this covers every spell row of the source index; no time is ever invented.
   */
  readonly absent: readonly string[];
}

export type CastingTimeUnit = 'action' | 'round' | 'minute' | 'hour' | 'day' | 'week';

export type ParsedCastingTimeKey =
  | { readonly kind: 'special'; readonly special: 'free' | 'reaction'; readonly key: string }
  | {
      readonly kind: 'duration';
      readonly unit: CastingTimeUnit;
      readonly from: number;
      readonly to: number;
      readonly connector?: 'to' | 'or';
      readonly key: string;
    }
  | { readonly kind: 'unknown'; readonly key: string };

function sluggifyCastingTime(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Matches Foundry PF2e's spell-tab normalization:
 * `value.toLowerCase().includes('reaction') ? 'reaction' : sluggify(value)`.
 */
export function normalizeCastingTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const key = trimmed.toLocaleLowerCase('en').includes('reaction')
    ? 'reaction'
    : sluggifyCastingTime(trimmed);
  return key || undefined;
}

/** Normalized, order-independent and deduplicated casting-time selection. */
export function normalizeCastingTimeSelection(values: readonly unknown[] | undefined): string[] {
  if (!values || values.length === 0) return [];
  const out = new Set<string>();
  for (const value of values) {
    const key = normalizeCastingTime(value);
    if (key) out.add(key);
  }
  return [...out].sort(compareCastingTimes);
}

/** Stable 128-bit fingerprint of the raw `compendium.json` text, usable in browser and Node. */
export function compendiumIndexFingerprint(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c + i), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 + (c << 3), 0x27d4eb2d) >>> 0;
  }
  return [h1, h2, h3, h4].map((part) => part.toString(16).padStart(8, '0')).join('');
}

const UNIT_BY_TOKEN: Readonly<Record<string, CastingTimeUnit>> = {
  action: 'action',
  actions: 'action',
  round: 'round',
  rounds: 'round',
  minute: 'minute',
  minutes: 'minute',
  hour: 'hour',
  hours: 'hour',
  day: 'day',
  days: 'day',
  week: 'week',
  weeks: 'week',
};

export function parseCastingTimeKey(key: string): ParsedCastingTimeKey {
  if (key === 'free' || key === 'reaction') {
    return { kind: 'special', special: key, key };
  }
  const bareVariable = /^(\d+)-(to|or)-(\d+)$/.exec(key);
  if (bareVariable) {
    return {
      kind: 'duration',
      unit: 'action',
      from: Number(bareVariable[1]),
      to: Number(bareVariable[3]),
      connector: bareVariable[2] as 'to' | 'or',
      key,
    };
  }
  if (/^\d+$/.test(key)) {
    const n = Number(key);
    return { kind: 'duration', unit: 'action', from: n, to: n, key };
  }
  const measured =
    /^(\d+)(?:-(to|or)-(\d+))?-(actions?|rounds?|minutes?|hours?|days?|weeks?)$/.exec(key);
  if (measured) {
    const unit = UNIT_BY_TOKEN[measured[4] ?? ''];
    if (unit) {
      const from = Number(measured[1]);
      const to = measured[3] ? Number(measured[3]) : from;
      return {
        kind: 'duration',
        unit,
        from,
        to,
        ...(measured[2] ? { connector: measured[2] as 'to' | 'or' } : {}),
        key,
      };
    }
  }
  return { kind: 'unknown', key };
}

const UNIT_ORDER: Readonly<Record<CastingTimeUnit, number>> = {
  action: 2,
  round: 4,
  minute: 5,
  hour: 6,
  day: 7,
  week: 8,
};

function castingTimeOrder(key: string): {
  rank: number;
  from: number;
  to: number;
  connector: number;
} {
  const parsed = parseCastingTimeKey(key);
  if (parsed.kind === 'special') {
    return { rank: parsed.special === 'free' ? 0 : 1, from: 0, to: 0, connector: 0 };
  }
  if (parsed.kind === 'duration') {
    const variableAction =
      parsed.unit === 'action' && parsed.connector !== undefined && parsed.from !== parsed.to;
    const rank = variableAction ? 3 : UNIT_ORDER[parsed.unit];
    return {
      rank,
      from: parsed.from,
      to: parsed.to,
      connector: parsed.connector === 'to' ? 1 : parsed.connector === 'or' ? 2 : 0,
    };
  }
  return { rank: 9, from: 0, to: 0, connector: 0 };
}

/**
 * Casting-time option order: free, reaction, 1/2/3 actions, variable actions, rounds, minutes
 * (numerically), hours, days, weeks, then any remaining real values.
 */
export function compareCastingTimes(a: string, b: string): number {
  const oa = castingTimeOrder(a);
  const ob = castingTimeOrder(b);
  return (
    oa.rank - ob.rank ||
    oa.from - ob.from ||
    oa.to - ob.to ||
    oa.connector - ob.connector ||
    a.localeCompare(b)
  );
}

export function sortCastingTimes(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareCastingTimes);
}

/**
 * Stable identifier of the exact casting-time data actually applied to search summaries:
 * absence of exact data, built-in `ct=` facets and sidecar entries all produce distinct values.
 */
export function castingTimesDataId(
  source: 'index' | 'sidecar' | 'none',
  entries: Iterable<readonly [string, string]>,
): string {
  const pairs = [...entries];
  if (pairs.length === 0) return 'ct:none';
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const fingerprint = compendiumIndexFingerprint(
    pairs.map(([id, value]) => `${id}\t${value}`).join('\n'),
  );
  return `ct:${source}:${fingerprint}`;
}

/**
 * Validates an additional `entryId -> castingTime` index against the exact source compendium
 * version, raw-index fingerprint, row count and (when supplied) every spell id of the index.
 * Returns `null` for malformed, stale, unknown or incomplete indices.
 */
export function decodeCastingTimesIndex(
  raw: unknown,
  expected: {
    readonly version: string;
    readonly fingerprint: string;
    readonly entryCount: number;
    readonly spellIds?: readonly string[];
  },
): ReadonlyMap<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (
    data.format !== COMPENDIUM_CASTING_TIMES_FORMAT ||
    (data.schemaVersion !== 1 && data.schemaVersion !== COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION) ||
    data.sourceVersion !== expected.version ||
    data.sourceFingerprint !== expected.fingerprint ||
    data.sourceEntries !== expected.entryCount
  ) {
    return null;
  }
  if (!Array.isArray(data.values) || data.values.length === 0) return null;
  const values: string[] = [];
  const seenValues = new Set<string>();
  for (const value of data.values) {
    if (typeof value !== 'string') return null;
    const normalized = normalizeCastingTime(value);
    if (!normalized || normalized !== value || seenValues.has(value)) return null;
    seenValues.add(value);
    values.push(value);
  }
  const entries = data.entries;
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return null;
  const out = new Map<string, string>();
  for (const [id, rawCode] of Object.entries(entries as Record<string, unknown>)) {
    if (!id || typeof rawCode !== 'number' || !Number.isInteger(rawCode)) return null;
    const value = values[rawCode];
    if (value === undefined) return null;
    out.set(id, value);
  }
  if (data.absent !== undefined && !Array.isArray(data.absent)) return null;
  const rawAbsent = Array.isArray(data.absent) ? data.absent : [];
  const absent = new Set<string>();
  for (const id of rawAbsent) {
    if (typeof id !== 'string' || !id || absent.has(id) || out.has(id)) return null;
    absent.add(id);
  }
  if (expected.spellIds) {
    const expectedIds = new Set<string>();
    for (const id of expected.spellIds) {
      if (typeof id !== 'string' || !id || expectedIds.has(id)) return null;
      expectedIds.add(id);
    }
    for (const id of out.keys()) if (!expectedIds.has(id)) return null;
    for (const id of absent) if (!expectedIds.has(id)) return null;
    for (const id of expectedIds) if (!out.has(id) && !absent.has(id)) return null;
  }
  return out;
}

export function isCastingTimesIndexShape(raw: unknown): raw is CompendiumCastingTimesIndex {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const data = raw as Record<string, unknown>;
  return (
    data.format === COMPENDIUM_CASTING_TIMES_FORMAT &&
    (data.schemaVersion === 1 || data.schemaVersion === COMPENDIUM_CASTING_TIMES_SCHEMA_VERSION) &&
    typeof data.sourceVersion === 'string' &&
    typeof data.sourceFingerprint === 'string' &&
    typeof data.sourceEntries === 'number' &&
    Array.isArray(data.values) &&
    Boolean(data.entries) &&
    typeof data.entries === 'object' &&
    !Array.isArray(data.entries) &&
    (data.absent === undefined || Array.isArray(data.absent))
  );
}
