import { cloneDefault } from '../schema/index.js';
import {
  createDocument,
  validateDocument,
  type ActorDocument,
  type DocumentFlags,
  type TokenDocument,
  type TokenVariant,
} from '../documents/index.js';
import { isGmFlagKey } from './gmFlags.js';
import { withPlayerOwnedMark } from './playerOwner.js';

/**
 * What a player may change on a token of an actor they own (Foundry: OWNER of the actor updates its
 * tokens). Position goes through the move command, which checks pause and walls; what is configured in
 * the token window needs the world permission `tokenConfigure`; the rest belongs to the GM.
 */
export const TOKEN_PLAY_FIELDS = [
  'elevation',
  'rotation',
  'sort',
  'movementAction',
  'overlayEffect',
  'statusEffects',
  'delta',
  'activeVariantId',
] as const satisfies readonly (keyof TokenDocument)[];

export const TOKEN_CONFIG_FIELDS = [
  'name',
  'displayName',
  'width',
  'height',
  'depth',
  'shape',
  'lockRotation',
  'alpha',
  'occludable',
  'texture',
  'variants',
  'circularMask',
  'selectionShape',
  'ring',
  'displayBars',
  'bar1',
  'bar2',
  'bars',
  'turnMarker',
  'sight',
  'detectionModes',
  'light',
  'auras',
  'flags',
] as const satisfies readonly (keyof TokenDocument)[];

export const TOKEN_GM_FIELDS = [
  'hidden',
  'locked',
  'disposition',
  'actorId',
  'actorLink',
  'gmNotes',
] as const satisfies readonly (keyof TokenDocument)[];

const PLAY = new Set<string>(TOKEN_PLAY_FIELDS);
const CONFIG = new Set<string>(TOKEN_CONFIG_FIELDS);
/** Fields a token variant sets by itself. */
const VARIANT_FIELDS = new Set<string>(['texture', 'ring', 'width', 'height']);

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Variants a token can switch between: its own list, else the list of its actor's prototype. */
export function availableTokenVariants(
  token: TokenDocument,
  actor: ActorDocument | null | undefined,
): readonly TokenVariant[] {
  return token.variants.length > 0 ? token.variants : (actor?.prototypeToken.variants ?? []);
}

/** The token changes that showing `variant` means. */
export function tokenVariantPatch(
  token: TokenDocument,
  variant: TokenVariant,
): Partial<TokenDocument> {
  return {
    activeVariantId: variant.id,
    ...(variant.width && variant.width > 0 ? { width: variant.width } : {}),
    ...(variant.height && variant.height > 0 ? { height: variant.height } : {}),
    texture: {
      ...token.texture,
      src: variant.src,
      scaleX: variant.scaleX,
      scaleY: variant.scaleY,
    },
    ...(variant.ringColor || variant.subjectSrc
      ? {
          ring: {
            ...token.ring,
            ...(variant.ringColor ? { ringColor: variant.ringColor } : {}),
            ...(variant.subjectSrc ? { subjectSrc: variant.subjectSrc } : {}),
          },
        }
      : {}),
  };
}

/** A texture patch that only mirrors the image (the flip buttons), not a new image or scale. */
function isTextureFlip(token: TokenDocument, value: unknown): boolean {
  if (!isRecord(value)) return false;
  const current = token.texture as unknown as JsonRecord;
  return Object.entries(value).every(([key, next]) => {
    const now = current[key];
    if (key === 'scaleX' || key === 'scaleY') {
      return typeof next === 'number' && Math.abs(next) === Math.abs(Number(now));
    }
    return Object.is(next, now);
  });
}

/**
 * The part of `patch` a player may send. The client uses it to forward only what the host will accept;
 * the host decides with `applyPlayerTokenPatch`.
 */
export function pickPlayerTokenPatch(
  token: TokenDocument,
  patch: Partial<TokenDocument>,
  rights: { configure: boolean },
): Partial<TokenDocument> {
  const out: JsonRecord = {};
  for (const [key, value] of Object.entries(patch)) {
    if (PLAY.has(key)) {
      if (key === 'activeVariantId' && value === null && !rights.configure) continue;
      out[key] = value;
    } else if (CONFIG.has(key)) {
      if (rights.configure || (key === 'texture' && isTextureFlip(token, value))) out[key] = value;
    }
  }
  return out as Partial<TokenDocument>;
}

/** Keeps what the player never received (the host stripped it), so their copy cannot erase it. */
function restoreGmFlags(existing: DocumentFlags, incoming: DocumentFlags): DocumentFlags {
  const out: DocumentFlags = {};
  for (const [ns, data] of Object.entries(incoming)) {
    if (isGmFlagKey(ns) || !isRecord(data)) continue;
    out[ns] = Object.fromEntries(Object.entries(data).filter(([key]) => !isGmFlagKey(key)));
  }
  for (const [ns, data] of Object.entries(existing)) {
    if (isGmFlagKey(ns)) {
      out[ns] = data;
      continue;
    }
    for (const [key, value] of Object.entries(data)) {
      if (isGmFlagKey(key)) out[ns] = { ...(out[ns] ?? {}), [key]: value };
    }
  }
  return out;
}

const GM_DELTA_KEYS = ['gmNotes', 'ownership'] as const;

function restoreGmDelta(existing: JsonRecord, incoming: JsonRecord): JsonRecord {
  const out: JsonRecord = { ...incoming };
  for (const key of GM_DELTA_KEYS) {
    if (key in existing) out[key] = existing[key];
    else delete out[key];
  }
  if (isRecord(existing['flags']) || isRecord(incoming['flags'])) {
    out['flags'] = restoreGmFlags(
      (isRecord(existing['flags']) ? existing['flags'] : {}) as DocumentFlags,
      (isRecord(incoming['flags']) ? incoming['flags'] : {}) as DocumentFlags,
    );
  }
  if (Array.isArray(incoming['items'])) {
    const before = new Map<unknown, JsonRecord>();
    for (const item of Array.isArray(existing['items']) ? existing['items'] : []) {
      if (isRecord(item)) before.set(item['id'], item);
    }
    out['items'] = incoming['items'].filter(isRecord).map((item) => {
      const old = before.get(item['id']);
      const next = { ...item };
      if (old && 'gmNotes' in old) next['gmNotes'] = old['gmNotes'];
      else delete next['gmNotes'];
      if (isRecord(item['flags']) || isRecord(old?.['flags'])) {
        next['flags'] = restoreGmFlags(
          (isRecord(old?.['flags']) ? old['flags'] : {}) as DocumentFlags,
          (isRecord(item['flags']) ? item['flags'] : {}) as DocumentFlags,
        );
      }
      return next;
    });
  }
  return out;
}

export type TokenEditResult =
  | { ok: true; token: TokenDocument }
  | { ok: false; code: 'FORBIDDEN' | 'PAUSED' | 'VALIDATION_FAILED'; message: string };

function parseToken(raw: unknown): TokenDocument | null {
  const parsed = validateDocument('Token', raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Host side: applies an edit to a token after checking every field. `gm` skips the field rules (not the
 * schema); ownership of the actor is the caller's check. Fields absent from the patch keep their stored
 * objects, so an unchanged part of the token stays the same reference.
 */
export function applyPlayerTokenPatch(params: {
  token: TokenDocument;
  patch: Record<string, unknown>;
  actor: ActorDocument | null | undefined;
  gm: boolean;
  configure: boolean;
  paused: boolean;
}): TokenEditResult {
  const { token, actor, gm, configure, paused } = params;
  const patch: JsonRecord = {};
  for (const [key, value] of Object.entries(params.patch)) {
    if (value !== undefined) patch[key] = value;
  }
  if ('id' in patch || Object.keys(patch).some((key) => !(key in token))) {
    return { ok: false, code: 'VALIDATION_FAILED', message: 'Unknown token field.' };
  }
  let next: JsonRecord = patch;

  if (!gm) {
    if ('x' in patch || 'y' in patch) {
      return { ok: false, code: 'VALIDATION_FAILED', message: 'Use token.move for positions.' };
    }
    if (paused && 'elevation' in patch && patch['elevation'] !== token.elevation) {
      return { ok: false, code: 'PAUSED', message: 'Game is paused.' };
    }
    const variant =
      typeof patch['activeVariantId'] === 'string'
        ? availableTokenVariants(token, actor).find((v) => v.id === patch['activeVariantId'])
        : undefined;
    if (!configure && 'activeVariantId' in patch && !variant) {
      return { ok: false, code: 'FORBIDDEN', message: 'Unknown token variant.' };
    }
    for (const [key, value] of Object.entries(patch)) {
      if (PLAY.has(key)) continue;
      const allowed =
        CONFIG.has(key) &&
        (configure ||
          (variant !== undefined && VARIANT_FIELDS.has(key)) ||
          (key === 'texture' && isTextureFlip(token, value)));
      if (!allowed) {
        return { ok: false, code: 'FORBIDDEN', message: `Cannot change token field "${key}".` };
      }
    }
    next = { ...patch };
    if (variant && !configure) {
      // The look of a variant comes from the stored variant, not from what the peer sent.
      for (const key of VARIANT_FIELDS) delete next[key];
      Object.assign(next, tokenVariantPatch(token, variant));
    }
    if (isRecord(next['delta'])) next['delta'] = restoreGmDelta(token.delta, next['delta']);
    if (isRecord(next['flags'])) {
      // The host computes the owner mark for each copy it sends: a player's copy carries it back.
      next['flags'] = withPlayerOwnedMark(
        restoreGmFlags(token.flags, next['flags'] as DocumentFlags),
        false,
      );
    }
    if (Array.isArray(next['auras'])) {
      const gmAuras = token.auras.filter((aura) => aura.visibility === 'gm');
      const gmIds = new Set(gmAuras.map((aura) => aura.id));
      // The player's copy of such an aura is only its picture: the aura itself is kept
      next['auras'] = [
        ...next['auras'].filter(
          (a) => isRecord(a) && a['visibility'] !== 'gm' && !gmIds.has(String(a['id'])),
        ),
        ...gmAuras,
      ];
    }
  }

  const parsed = parseToken({ ...token, ...next, id: token.id });
  if (!parsed) {
    return { ok: false, code: 'VALIDATION_FAILED', message: 'Invalid token data.' };
  }
  const result: JsonRecord = { ...token };
  for (const key of Object.keys(next)) {
    result[key] = (parsed as unknown as JsonRecord)[key];
  }
  return { ok: true, token: result as unknown as TokenDocument };
}

/**
 * Host side: a token a player places for an actor they own. It starts from the actor's prototype token;
 * the player's data sets the place and the state of play, and the look only with `tokenConfigure`.
 * GM-only fields always come from the prototype.
 */
export function buildPlayerToken(params: {
  data: Record<string, unknown>;
  actor: ActorDocument;
  configure: boolean;
  id: string;
}): TokenEditResult {
  const { data, actor, configure, id } = params;
  const proto = cloneDefault(actor.prototypeToken) as unknown as JsonRecord;
  const model = createDocument('Token', {}, { id }) as unknown as JsonRecord;
  const base: JsonRecord = { ...model };
  for (const key of Object.keys(model)) {
    if (key in proto && proto[key] !== undefined) base[key] = proto[key];
  }
  const texture = base['texture'] as TokenDocument['texture'];
  // The name carries the prototype's number or adjective, which the placing client adds.
  const name = data['name'];
  Object.assign(base, {
    id,
    ...(typeof name === 'string' ? { name: name.slice(0, 160) } : {}),
    actorId: actor.id,
    hidden: false,
    gmNotes: '',
    texture: { ...texture, src: texture.src || actor.img },
  });
  const placed = parseToken({ ...base, x: data['x'] ?? 0, y: data['y'] ?? 0 });
  if (!placed) return { ok: false, code: 'VALIDATION_FAILED', message: 'Invalid token data.' };

  const patch: JsonRecord = {};
  const variants = availableTokenVariants(placed, actor);
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (key === 'activeVariantId') {
      if (variants.some((v) => v.id === value)) patch[key] = value;
    } else if (PLAY.has(key) || (configure && CONFIG.has(key))) {
      patch[key] = value;
    }
  }
  return applyPlayerTokenPatch({
    token: placed,
    patch,
    actor,
    gm: false,
    configure,
    paused: false,
  });
}
