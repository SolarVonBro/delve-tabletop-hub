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
 * - Exact override: `"=12"` -> `12`
 * - Percentage of max: `"50%"` -> `50% * max`, `"-25%"` -> `current - 25% * max`, `"+25%"` -> `current + 25% * max`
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

  // Exact assignment `=12`
  if (trimmed.startsWith('=')) {
    const num = Number(trimmed.slice(1).trim());
    if (!Number.isFinite(num)) return null;
    return Math.min(Math.max(min, max), Math.max(min, Math.round(num)));
  }

  // Percentage expression `50%`, `-25%`, `+10%`
  if (trimmed.endsWith('%') && Number.isFinite(max) && max < Number.MAX_SAFE_INTEGER) {
    const body = trimmed.slice(0, -1).trim();
    const isDelta = body.startsWith('+') || body.startsWith('-');
    const pct = Number(body);
    if (!Number.isFinite(pct)) return null;
    const amount = (pct / 100) * max;
    const next = isDelta ? current + amount : amount;
    return Math.min(Math.max(min, max), Math.max(min, Math.round(next)));
  }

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
    return s.equipped === true || s.carryType === 'held';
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
 * the token's Bar 1 / Bar 2 attribute configuration (Foundry Core + PF2e) and HP/Shield snapshot.
 */
export function buildTokenResourceBars(
  token: TokenDocument,
  hp: TokenHpSnapshot,
  actor?: ActorDocument | null,
  readBarAttribute?: (
    actor: ActorDocument,
    attribute: string,
  ) => { value: number; max: number; temp?: number; shield?: number } | null,
): TokenResourceValue[] {
  const bar0 = token.bars[0];
  const bar1 = token.bars[1];
  const vis = token.displayBars ?? bar0?.visibility ?? 'owner';
  const out: TokenResourceValue[] = [];

  // Bar 1 (Foundry bottom bar — defaults to `attributes.hp`)
  const attr1 =
    token.bar1?.attribute !== undefined
      ? token.bar1.attribute
      : (bar0?.attribute ?? 'attributes.hp');
  if (attr1) {
    const custom1 = actor && readBarAttribute ? readBarAttribute(actor, attr1) : null;
    if (custom1 && custom1.max > 0) {
      out.push({
        attribute: attr1,
        value: custom1.value,
        max: custom1.max,
        temp: custom1.temp && custom1.temp > 0 ? custom1.temp : undefined,
        shield: custom1.shield && custom1.shield > 0 ? custom1.shield : undefined,
        color: bar0?.color ?? '#7fbf8e',
        visibility: bar0?.visibility ?? vis,
        showValues: bar0?.showValues ?? 'owner',
      });
    } else if (attr1 === 'attributes.hp') {
      out.push({
        attribute: 'attributes.hp',
        value: hp.current,
        max: hp.max,
        temp: hp.temp > 0 ? hp.temp : undefined,
        shield: hp.shieldCurrent !== null && hp.shieldCurrent > 0 ? hp.shieldCurrent : undefined,
        color: bar0?.color ?? '#7fbf8e',
        visibility: bar0?.visibility ?? vis,
        showValues: bar0?.showValues ?? 'owner',
      });
    }
  }

  // Bar 2 (Foundry top bar — configured attribute, or shield fallback when unset default `null`)
  const explicitBar2 = token.bar2?.attribute;
  const attr2 = explicitBar2 === '' ? null : (explicitBar2 ?? bar1?.attribute ?? null);
  if (attr2) {
    const custom2 = actor && readBarAttribute ? readBarAttribute(actor, attr2) : null;
    if (custom2 && custom2.max > 0) {
      out.push({
        attribute: attr2,
        value: custom2.value,
        max: custom2.max,
        color: bar1?.color ?? '#6aa8e8',
        visibility: bar1?.visibility ?? vis,
        showValues: bar1?.showValues ?? 'owner',
      });
    } else if (
      attr2 === 'attributes.shield.hp' &&
      hp.shieldMax !== null &&
      hp.shieldMax > 0 &&
      hp.shieldCurrent !== null
    ) {
      out.push({
        attribute: 'attributes.shield.hp',
        value: hp.shieldCurrent,
        max: hp.shieldMax,
        color: bar1?.color ?? '#6aa8e8',
        visibility: bar1?.visibility ?? vis,
        showValues: bar1?.showValues ?? 'owner',
      });
    }
  } else if (
    explicitBar2 !== '' &&
    hp.shieldMax !== null &&
    hp.shieldMax > 0 &&
    hp.shieldCurrent !== null
  ) {
    out.push({
      attribute: 'attributes.shield.hp',
      value: hp.shieldCurrent,
      max: hp.shieldMax,
      color: bar1?.color ?? '#6aa8e8',
      visibility: bar1?.visibility ?? vis,
      showValues: bar1?.showValues ?? 'owner',
    });
  }

  return out;
}

/** One of the two resource bars in the Token HUD. */
export interface TokenHudBar {
  attribute: string;
  value: number;
  max: number;
  temp: number;
  editable: boolean;
}

/**
 * The attributes chosen for Bar 1 and Bar 2 of a token with their current values; `null` = no bar.
 * An unset Bar 2 falls back to the shield, exactly like the bars drawn on the canvas.
 */
export function resolveTokenHudBars(
  token: TokenDocument,
  hp: TokenHpSnapshot,
  actor: ActorDocument | null,
  readBarAttribute?: (
    actor: ActorDocument,
    attribute: string,
  ) => { value: number; max: number; temp?: number; editable?: boolean } | null,
): [TokenHudBar | null, TokenHudBar | null] {
  const read = (attribute: string | null): TokenHudBar | null => {
    if (!attribute) return null;
    // HP and shield come from the same snapshot the HP commit uses (unlinked tokens keep their own).
    if (attribute === 'attributes.hp') {
      return { attribute, value: hp.current, max: hp.max, temp: hp.temp, editable: true };
    }
    if (attribute === 'attributes.shield.hp') {
      if (hp.shieldCurrent === null || hp.shieldMax === null) return null;
      return { attribute, value: hp.shieldCurrent, max: hp.shieldMax, temp: 0, editable: true };
    }
    const bar = actor ? readBarAttribute?.(actor, attribute) : null;
    if (!bar || bar.max <= 0) return null;
    return {
      attribute,
      value: bar.value,
      max: bar.max,
      temp: bar.temp ?? 0,
      editable: bar.editable === true,
    };
  };
  const first =
    token.bar1?.attribute !== undefined
      ? token.bar1.attribute
      : (token.bars[0]?.attribute ?? 'attributes.hp');
  const second = token.bar2?.attribute ?? token.bars[1]?.attribute ?? 'attributes.shield.hp';
  return [read(first), read(second)];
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
