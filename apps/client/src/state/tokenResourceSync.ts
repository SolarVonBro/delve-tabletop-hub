import type { ActorDocument, TokenDocument } from '@delve/shared';
import type { TokenResourceValue } from '@delve/engine';

export interface TokenHpSnapshot {
  current: number;
  max: number;
  temp: number;
  shieldCurrent: number | null;
  shieldMax: number | null;
}

/**
 * Parses Foundry-style resource bar input:
 * - Relative delta: `"-8"` -> `current - 8`, `"+5"` -> `current + 5`
 * - Absolute value: `"15"` -> `15`
 * Returns `null` if the string is not a valid number expression.
 */
export function parseRelativeOrAbsoluteValue(
  raw: string,
  current: number,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;
  const isDelta = trimmed.startsWith('+') || trimmed.startsWith('-');
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  const next = isDelta ? current + parsed : parsed;
  const clamped = Math.min(Math.max(min, max), Math.max(min, Math.round(next)));
  return clamped;
}

function readHpRecord(
  sys: Record<string, unknown> | undefined | null,
): { value?: number; max?: number; temp?: number } | null {
  if (!sys || typeof sys !== 'object') return null;
  const attrs = sys.attributes as Record<string, unknown> | undefined;
  const attrHp = attrs?.hp as Record<string, unknown> | undefined;
  const topHp = sys.hp as Record<string, unknown> | undefined;
  const derived = sys.derived as Record<string, unknown> | undefined;
  const derivedHp =
    (derived?.hp as Record<string, unknown> | undefined) ??
    (typeof derived?.maxHp === 'number' ? { max: derived.maxHp } : undefined);

  const value =
    typeof attrHp?.value === 'number'
      ? attrHp.value
      : typeof topHp?.value === 'number'
        ? topHp.value
        : undefined;
  const max =
    typeof derivedHp?.max === 'number'
      ? derivedHp.max
      : typeof attrHp?.max === 'number'
        ? attrHp.max
        : typeof topHp?.max === 'number'
          ? topHp.max
          : undefined;
  const temp =
    typeof attrHp?.temp === 'number'
      ? attrHp.temp
      : typeof topHp?.temp === 'number'
        ? topHp.temp
        : 0;

  if (value === undefined && max === undefined) return null;
  return { value, max, temp };
}

function readShieldHp(actor: ActorDocument | null): { current: number; max: number } | null {
  if (!actor) return null;
  const shield = actor.items.find((it) => {
    if (it.type !== 'shield') return false;
    const s = it.system as Record<string, unknown>;
    return s.equipped === true || s.carryType === 'held' || s.carryType === 'worn';
  });
  if (!shield) return null;
  const s = shield.system as Record<string, unknown>;
  const hp = s.hp as Record<string, unknown> | undefined;
  const max = typeof hp?.max === 'number' ? hp.max : typeof s.maxHp === 'number' ? s.maxHp : 0;
  if (max <= 0) return null;
  const current =
    typeof hp?.value === 'number' ? hp.value : typeof s.hpValue === 'number' ? s.hpValue : max;
  return { current, max };
}

/**
 * Resolves the authoritative HP/Temp/Shield state for a token:
 * - Linked token (`actorLink: true` + actor): reads directly from the actor's prepared/persisted HP.
 * - Unlinked token (`actorLink: false`, e.g. independent NPC): reads from `token.delta.system`
 *   falling back to the prototype actor's base HP.
 */
export function resolveTokenHpState(
  token: TokenDocument,
  actor: ActorDocument | null,
): TokenHpSnapshot {
  const actorRec = readHpRecord(actor?.system);
  const deltaSys = (token.delta?.system as Record<string, unknown> | undefined) ?? null;
  const deltaRec = readHpRecord(deltaSys);

  let max: number;
  let current: number;
  let temp: number;

  if (token.actorLink && actorRec) {
    max = Math.max(1, actorRec.max ?? actorRec.value ?? 20);
    current = Math.min(max, Math.max(0, actorRec.value ?? max));
    temp = Math.max(0, actorRec.temp ?? 0);
  } else {
    max = Math.max(1, deltaRec?.max ?? actorRec?.max ?? 20);
    current = Math.min(max, Math.max(0, deltaRec?.value ?? actorRec?.value ?? max));
    temp = Math.max(0, deltaRec?.temp ?? actorRec?.temp ?? 0);
  }

  const shield = readShieldHp(actor);
  return {
    current,
    max,
    temp,
    shieldCurrent: shield?.current ?? null,
    shieldMax: shield?.max ?? null,
  };
}

/**
 * Produces `TokenResourceValue[]` ready for `VttCanvasEngine.syncTokenResourceBars()` from
 * the resolved HP/Shield snapshot and the token's bar configuration.
 */
export function buildTokenResourceBars(
  token: TokenDocument,
  hp: TokenHpSnapshot,
): TokenResourceValue[] {
  const bar0 = token.bars[0];
  const bar1 = token.bars[1];
  const out: TokenResourceValue[] = [
    {
      attribute: bar0?.attribute ?? 'attributes.hp',
      value: hp.current,
      max: hp.max,
      temp: hp.temp > 0 ? hp.temp : undefined,
      shield: hp.shieldCurrent !== null && hp.shieldCurrent > 0 ? hp.shieldCurrent : undefined,
      color: bar0?.color ?? '#7fbf8e',
      visibility: bar0?.visibility ?? 'always',
      showValues: bar0?.showValues ?? 'all',
    },
  ];
  if (hp.shieldMax !== null && hp.shieldMax > 0 && hp.shieldCurrent !== null) {
    out.push({
      attribute: bar1?.attribute ?? 'attributes.shield.hp',
      value: hp.shieldCurrent,
      max: hp.shieldMax,
      color: bar1?.color ?? '#c9b07a',
      visibility: bar1?.visibility ?? 'owner',
      showValues: bar1?.showValues ?? 'owner',
    });
  }
  return out;
}

/**
 * Builds the 2-way persistence mutation when a token's HP changes from the Token HUD or chat card:
 * - Linked token: patches `actor.system.attributes.hp.value` AND `actor.system.hp.value`.
 * - Unlinked token: patches `token.delta.system.attributes.hp` & `token.delta.system.hp` independently.
 */
export function buildTokenHpMutation(
  token: TokenDocument,
  actor: ActorDocument | null,
  nextHp: number,
  maxHp: number,
):
  | { target: 'actor'; actorId: string; systemPatch: Record<string, unknown> }
  | { target: 'tokenDelta'; tokenId: string; delta: Record<string, unknown> } {
  const clamped = Math.max(0, Math.min(Math.max(1, maxHp), Math.round(nextHp)));

  if (token.actorLink && actor) {
    const prevSys = actor.system as Record<string, unknown>;
    const prevAttrs = (prevSys.attributes as Record<string, unknown> | undefined) ?? {};
    const prevAttrHp = (prevAttrs.hp as Record<string, unknown> | undefined) ?? {};
    const prevTopHp = (prevSys.hp as Record<string, unknown> | undefined) ?? {};
    return {
      target: 'actor',
      actorId: actor.id,
      systemPatch: {
        ...prevSys,
        hp: { ...prevTopHp, value: clamped, max: prevTopHp.max ?? maxHp },
        attributes: {
          ...prevAttrs,
          hp: { ...prevAttrHp, value: clamped, max: prevAttrHp.max ?? maxHp },
        },
      },
    };
  }

  const prevDelta = structuredClone(token.delta ?? {});
  const prevSys = (prevDelta.system as Record<string, unknown> | undefined) ?? {};
  const prevAttrs = (prevSys.attributes as Record<string, unknown> | undefined) ?? {};
  const prevAttrHp = (prevAttrs.hp as Record<string, unknown> | undefined) ?? {};
  const prevTopHp = (prevSys.hp as Record<string, unknown> | undefined) ?? {};

  prevDelta.system = {
    ...prevSys,
    hp: { ...prevTopHp, value: clamped, max: maxHp },
    attributes: {
      ...prevAttrs,
      hp: { ...prevAttrHp, value: clamped, max: maxHp },
    },
  };

  return {
    target: 'tokenDelta',
    tokenId: token.id,
    delta: prevDelta,
  };
}
