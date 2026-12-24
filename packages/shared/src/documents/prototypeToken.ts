import { TOKEN_DISPLAY_MODES, TOKEN_DISPOSITIONS, TOKEN_TURN_MARKER_MODES } from './embedded.js';
import type { PrototypeToken } from './core.js';

/**
 * World-wide overrides of prototype tokens: the same fields and rules as the core Foundry v13 setting
 * `prototypeTokenOverrides`. A field that is not set leaves the prototype as it is.
 */
export interface PrototypeTokenOverride {
  displayName?: PrototypeToken['displayName'];
  displayBars?: PrototypeToken['displayBars'];
  disposition?: PrototypeToken['disposition'];
  lockRotation?: boolean;
  sight?: { enabled?: boolean };
  ring?: { enabled?: boolean };
  turnMarker?: Partial<PrototypeToken['turnMarker']>;
}

/** Overrides by actor type; `base` is for every type. */
export type PrototypeTokenOverrides = Record<string, PrototypeTokenOverride>;

export const PROTOTYPE_OVERRIDES_BASE = 'base';
export const TURN_MARKER_ANIMATIONS = ['spin', 'pulse', 'spinPulse', 'none'] as const;

const rec = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.find((item) => item === v);
const flag = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);

/** Drops fields that are not set, so that an override without fields is an empty object. */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, v]) => v !== undefined && !(typeof v === 'object' && v !== null && Object.keys(v).length === 0),
    ),
  ) as T;
}

function parseOverride(raw: unknown): PrototypeTokenOverride {
  const o = rec(raw);
  const marker = rec(o.turnMarker);
  return compact({
    displayName: oneOf(TOKEN_DISPLAY_MODES, o.displayName),
    displayBars: oneOf(TOKEN_DISPLAY_MODES, o.displayBars),
    disposition: oneOf(TOKEN_DISPOSITIONS, o.disposition),
    lockRotation: flag(o.lockRotation),
    sight: compact({ enabled: flag(rec(o.sight).enabled) }),
    ring: compact({ enabled: flag(rec(o.ring).enabled) }),
    turnMarker: compact({
      mode: oneOf(TOKEN_TURN_MARKER_MODES, marker.mode),
      animation: oneOf(TURN_MARKER_ANIMATIONS, marker.animation),
      src: typeof marker.src === 'string' && marker.src ? marker.src : undefined,
      disposition: flag(marker.disposition),
    }),
  });
}

/** Reads the stored setting; unknown fields and values are ignored. */
export function parsePrototypeTokenOverrides(raw: unknown): PrototypeTokenOverrides {
  const out: PrototypeTokenOverrides = {};
  for (const [type, value] of Object.entries(rec(raw))) {
    const parsed = parseOverride(value);
    if (Object.keys(parsed).length > 0) out[type] = parsed;
  }
  return out;
}

/** The prototype with the world's overrides: first those of every type, then those of `actorType`. */
export function applyPrototypeTokenOverrides(
  proto: PrototypeToken,
  actorType: string,
  overrides: PrototypeTokenOverrides,
): PrototypeToken {
  let next = proto;
  for (const key of new Set([PROTOTYPE_OVERRIDES_BASE, actorType])) {
    const o = Object.hasOwn(overrides, key) ? overrides[key] : undefined;
    if (!o) continue;
    next = {
      ...next,
      ...o,
      sight: { ...next.sight, ...o.sight },
      ring: { ...next.ring, ...o.ring },
      turnMarker: { ...next.turnMarker, ...o.turnMarker },
    };
  }
  return next;
}

/** The name that prototypes had by default in worlds of earlier versions. */
const OLD_PLACEHOLDER = 'Токен';

/** Name of a new token: the one of the prototype, otherwise the one of the actor. */
export function prototypeTokenName(actor: {
  readonly name: string;
  readonly prototypeToken: { readonly name: string };
}): string {
  const own = actor.prototypeToken.name.trim();
  return own && own !== OLD_PLACEHOLDER ? own : actor.name;
}
