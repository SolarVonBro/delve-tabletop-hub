/**
 * Zero-dependency codec between plain JS values and Firestore REST `Value` JSON
 * (https://firebase.google.com/docs/firestore/reference/rest/v1/Value).
 *
 * Conventions match the Firebase JS SDK used by the Delve site, so records written by the VTT are
 * indistinguishable from records written by the site:
 * - safe integers → `integerValue` (Delve stores timestamps as epoch-ms numbers), other numbers → `doubleValue`;
 * - `undefined` fields are dropped (the site writes through `clean()` which removes them);
 * - `Date` → `timestampValue`; decoded timestamps become epoch milliseconds (numbers).
 */
export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number | string }
  | { timestampValue: string }
  | { stringValue: string }
  | { bytesValue: string }
  | { referenceValue: string }
  | { geoPointValue: { latitude: number; longitude: number } }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export type FirestoreFields = Record<string, FirestoreValue>;

export type PlainData = Record<string, unknown>;

/** Sentinel for `update` patches: removes the field (the SDK's `deleteField()`). */
export const DELETE_FIELD: unique symbol = Symbol('delve.firestore.deleteField');

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeValue(value: unknown): FirestoreValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value)) return { integerValue: String(value) };
    if (Number.isNaN(value)) return { doubleValue: 'NaN' };
    if (!Number.isFinite(value)) return { doubleValue: value > 0 ? 'Infinity' : '-Infinity' };
    return { doubleValue: value };
  }
  if (typeof value === 'bigint') return { integerValue: value.toString() };
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (value instanceof Uint8Array) return { bytesValue: bytesToBase64(value) };
  if (Array.isArray(value)) {
    const values: FirestoreValue[] = [];
    // Firestore arrays cannot hold `undefined`: the JS SDK rejects them, the site never writes them.
    for (const item of value) values.push(encodeValue(item) ?? { nullValue: null });
    return { arrayValue: { values } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: encodeFields(value as PlainData) } };
  }
  return undefined;
}

export function encodeFields(data: PlainData): FirestoreFields {
  const out: FirestoreFields = {};
  for (const [key, v] of Object.entries(data)) {
    const enc = encodeValue(v);
    if (enc !== undefined) out[key] = enc;
  }
  return out;
}

export function decodeValue(value: FirestoreValue | null | undefined): unknown {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return String(value.stringValue);
  if ('timestampValue' in value) return Date.parse(value.timestampValue) || 0;
  if ('bytesValue' in value) return base64ToBytes(value.bytesValue);
  if ('referenceValue' in value) return value.referenceValue;
  if ('geoPointValue' in value) return { ...value.geoPointValue };
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map((v) => decodeValue(v));
  if ('mapValue' in value) return decodeFields(value.mapValue.fields);
  return null;
}

export function decodeFields(fields: FirestoreFields | null | undefined): PlainData {
  const out: PlainData = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) out[k] = decodeValue(v);
  return out;
}

/** `projects/p/databases/(default)/documents/worlds/w/entities/e` → `e`. */
export function docIdFromName(name: string): string {
  const idx = name.lastIndexOf('/');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

/** `projects/p/databases/(default)/documents/worlds/w/entities/e` → `worlds/w/entities/e`. */
export function docPathFromName(name: string): string {
  const marker = '/documents/';
  const idx = name.indexOf(marker);
  return idx >= 0 ? name.slice(idx + marker.length) : name;
}

const SIMPLE_SEGMENT = /^[A-Za-z_][A-Za-z_0-9]*$/;

/** Quotes one field-path segment the way Firestore expects (`` `odd-key` ``). */
export function quoteFieldSegment(segment: string): string {
  if (SIMPLE_SEGMENT.test(segment)) return segment;
  return '`' + segment.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`';
}

/** Encodes a dotted path (`fields.calendar.current`) into a Firestore field path. */
export function encodeFieldPath(path: string): string {
  return path.split('.').map(quoteFieldSegment).join('.');
}

/**
 * Turns `{ 'fields.calendar.current': {…}, updatedAt: 1 }` into a nested object plus the list of
 * updated field paths (the `updateMask`) — the REST equivalent of the SDK's `update()` with dotted keys.
 */
export function expandDottedPatch(patch: PlainData): { data: PlainData; fieldPaths: string[] } {
  const data: PlainData = {};
  const fieldPaths: string[] = [];
  for (const [path, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const segments = path.split('.');
    if (value === DELETE_FIELD) {
      // In the mask but absent from the data: Firestore removes the field.
      fieldPaths.push(segments.map(quoteFieldSegment).join('.'));
      continue;
    }
    let cursor = data;
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]!;
      const next = cursor[seg];
      if (!next || typeof next !== 'object' || Array.isArray(next)) cursor[seg] = {};
      cursor = cursor[seg] as PlainData;
    }
    cursor[segments[segments.length - 1]!] = value;
    fieldPaths.push(segments.map(quoteFieldSegment).join('.'));
  }
  return { data, fieldPaths };
}
