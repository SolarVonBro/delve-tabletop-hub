import {
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import type { ActorChangeEffects } from '@delve/sdk';

export type ConditionRecord = Record<string, number | boolean>;

/**
 * Parses `token.statusEffects` entries (`['frightened:2', 'encumbered', 'hidden']`)
 * into a clean condition map (`{ frightened: 2, encumbered: true, hidden: true }`).
 */
export function statusEffectsToConditionRecord(
  statusEffects: readonly string[] | undefined | null,
): ConditionRecord {
  const out: ConditionRecord = {};
  for (const raw of statusEffects ?? []) {
    const [rawSlug, rawVal] = raw.split(':');
    const slug = (rawSlug ?? '').trim().toLowerCase();
    if (!slug) continue;
    const parsed = rawVal !== undefined && rawVal.trim() !== '' ? Number(rawVal) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      out[slug] = Math.trunc(parsed);
    } else if (!out[slug]) {
      out[slug] = true;
    }
  }
  return out;
}

/**
 * Serializes active conditions from `actor.system.conditions` + embedded active `condition` items
 * back into canonical `token.statusEffects` strings (`slug` or `slug:N`).
 */
export function conditionRecordToStatusEffects(
  conditions: Readonly<Record<string, unknown>> | undefined | null,
  items?: readonly ItemDocument[] | null,
): string[] {
  const merged: ConditionRecord = {};
  if (conditions && typeof conditions === 'object') {
    for (const [rawSlug, val] of Object.entries(conditions)) {
      const slug = rawSlug.trim().toLowerCase();
      if (!slug) continue;
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        merged[slug] = Math.trunc(val);
      } else if (val === true) {
        merged[slug] = true;
      }
    }
  }
  for (const item of items ?? []) {
    if (item.type !== 'condition') continue;
    const sys = item.system as Record<string, unknown>;
    if (sys.active === false) continue;
    const rawSlug =
      typeof sys.slug === 'string' && sys.slug.trim() ? sys.slug : item.name.toLowerCase();
    const slug = rawSlug.trim().toLowerCase().replace(/\s+/g, '-');
    if (!slug) continue;
    const valObj = sys.value as { isValued?: boolean; value?: number | null } | undefined;
    if (valObj?.isValued && typeof valObj.value === 'number' && valObj.value > 0) {
      const prev = merged[slug];
      merged[slug] =
        typeof prev === 'number'
          ? Math.max(prev, Math.trunc(valObj.value))
          : Math.trunc(valObj.value);
    } else if (!merged[slug]) {
      merged[slug] = true;
    }
  }

  return Object.entries(merged)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slug, val]) => (typeof val === 'number' ? `${slug}:${val}` : slug));
}

export function deepMergePlain(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, val] of Object.entries(patch)) {
    if (
      val !== null &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      out[key] !== null &&
      typeof out[key] === 'object' &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMergePlain(
        out[key] as Record<string, unknown>,
        val as Record<string, unknown>,
      );
    } else {
      out[key] = val;
    }
  }
  return out;
}

/**
 * A new list of items as the delta of an unlinked token keeps it: what the actor has and the token no
 * longer has is named, or it would come back.
 */
export function deltaOfItems(
  baseActor: ActorDocument | null | undefined,
  items: readonly ItemDocument[],
): { items: ItemDocument[]; deletedItemIds: string[] } {
  const kept = new Set(items.map((it) => it.id));
  return {
    items: [...items],
    deletedItemIds: (baseActor?.items ?? []).map((it) => it.id).filter((id) => !kept.has(id)),
  };
}

/**
 * Resolves the authoritative effective Actor for any Token (100% Foundry VTT parity):
 * - Linked token (`actorLink: true`, e.g. PC): prepares and returns `baseActor` directly.
 * - Unlinked token (`actorLink: false`, e.g. independent NPC copy): builds a **Synthetic Token Actor**
 *   inheriting `baseActor`'s statblock/attacks/items while overlaying `token.delta` (per-token HP,
 *   conditions, embedded effects, custom name) AND `token.statusEffects`, then runs `prepareActor`
 *   so PF2e conditions (`encumbered`, `frightened`, `off-guard`, `clumsy`, `hidden`, etc.) apply
 *   mechanically to that specific NPC copy without affecting sibling copies on the map!
 */
export function resolveEffectiveTokenActor(
  token: TokenDocument,
  baseActor: ActorDocument | null,
  prepareActor: (actor: ActorDocument, tokenId?: string) => ActorDocument,
): ActorDocument | null {
  if (!baseActor) return null;

  if (token.actorLink) {
    // Ensure any status effects placed on a linked token also reflect in derived stats if out of sync
    const sysConds = (baseActor.system?.conditions as Record<string, unknown> | undefined) ?? {};
    const statusConds = statusEffectsToConditionRecord(token.statusEffects);
    const hasMissing = Object.entries(statusConds).some(([k, v]) => sysConds[k] !== v);
    if (!hasMissing) {
      return prepareActor(baseActor, token.id);
    }
    const mergedActor: ActorDocument = {
      ...baseActor,
      system: {
        ...baseActor.system,
        conditions: { ...sysConds, ...statusConds },
      },
    };
    return prepareActor(mergedActor, token.id);
  }

  // Unlinked NPC synthetic actor: merge baseActor + token.delta + token.statusEffects
  const delta = (token.delta ?? {}) as Record<string, unknown>;
  const deltaSystem = (delta.system as Record<string, unknown> | undefined) ?? {};
  const deltaItems = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
  const deletedItemIds = new Set(
    Array.isArray(delta.deletedItemIds) ? (delta.deletedItemIds as string[]) : [],
  );

  // Merge base items with token-local delta overrides/additions
  const overrideMap = new Map(deltaItems.map((it) => [it.id, it]));
  const mergedItems: ItemDocument[] = [];
  for (const baseItem of baseActor.items) {
    if (deletedItemIds.has(baseItem.id)) continue;
    mergedItems.push(overrideMap.get(baseItem.id) ?? baseItem);
    overrideMap.delete(baseItem.id);
  }
  for (const extraItem of overrideMap.values()) {
    mergedItems.push(extraItem);
  }

  // Merge system: baseActor.system + delta.system, ensuring conditions reflect token.statusEffects
  const mergedSystem = deepMergePlain(
    JSON.parse(JSON.stringify(baseActor.system ?? {})) as Record<string, unknown>,
    JSON.parse(JSON.stringify(deltaSystem)) as Record<string, unknown>,
  );
  // Drop stale cached derived data before re-preparing
  delete mergedSystem.derived;

  const baseConds =
    deltaSystem.conditions !== undefined
      ? ((deltaSystem.conditions as Record<string, unknown>) ?? {})
      : ((baseActor.system?.conditions as Record<string, unknown> | undefined) ?? {});
  const tokenConds = statusEffectsToConditionRecord(token.statusEffects);
  mergedSystem.conditions =
    token.statusEffects.length > 0 || deltaSystem.conditions !== undefined
      ? { ...baseConds, ...tokenConds }
      : { ...baseConds };

  const synthetic: ActorDocument = {
    ...baseActor,
    name:
      typeof delta.name === 'string' && delta.name.trim()
        ? delta.name
        : token.name || baseActor.name,
    img: typeof delta.img === 'string' && delta.img.trim() ? delta.img : baseActor.img,
    system: mergedSystem,
    items: mergedItems,
    flags: { ...baseActor.flags, ...(delta.flags as ActorDocument['flags'] | undefined) },
  };

  return prepareActor(synthetic, token.id);
}

/** Everything the game system adds to an edit: what of the actor it changes, and to what. */
export interface ActorAdditions {
  /** Merged into the system data. */
  readonly systemPatch: Record<string, unknown>;
  /** All conditions of the creature, if any of them changed. */
  readonly conditions: Record<string, unknown> | null;
  /** New versions of its items by their ids. */
  readonly items: ReadonlyMap<string, ItemDocument>;
}

export function additionsOf(
  after: ActorDocument,
  effects: readonly ActorChangeEffects[],
): ActorAdditions {
  const conditions = Object.assign({}, ...effects.map((it) => it.conditions)) as Record<
    string,
    unknown
  >;
  const own = after.system.conditions as Record<string, unknown> | undefined;
  return {
    systemPatch: effects.reduce<Record<string, unknown>>(
      (all, it) => deepMergePlain(all, it.systemPatch),
      {},
    ),
    conditions:
      Object.keys(conditions).length === 0
        ? null
        : Object.fromEntries(
            Object.entries({ ...own, ...conditions }).filter(([, value]) => value !== null),
          ),
    items: new Map(effects.flatMap((it) => it.items ?? []).map((it) => [it.id, it])),
  };
}

const newVersions = (
  items: readonly ItemDocument[],
  { items: changed }: ActorAdditions,
): ItemDocument[] => items.map((it) => changed.get(it.id) ?? it);

/** The edit of an actor with what the system adds to it. */
export function actorWithAdditions(
  after: ActorDocument,
  additions: ActorAdditions,
): Pick<ActorDocument, 'system' | 'items'> {
  const { systemPatch, conditions } = additions;
  return {
    system: {
      ...deepMergePlain(after.system, systemPatch),
      ...(conditions ? { conditions } : {}),
    },
    items: newVersions(after.items, additions),
  };
}

/** The same for an unlinked token: its delta keeps only what differs from the actor. */
export function tokenWithAdditions(
  token: TokenDocument,
  after: ActorDocument,
  additions: ActorAdditions,
): Pick<TokenDocument, 'delta'> & Partial<Pick<TokenDocument, 'statusEffects'>> {
  const { systemPatch, conditions, items: changed } = additions;
  const delta = token.delta ?? {};
  const own = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
  const known = new Set(own.map((it) => it.id));
  const items = [
    ...newVersions(own, additions),
    ...[...changed.values()].filter((it) => !known.has(it.id)),
  ];
  return {
    delta: {
      ...delta,
      system: {
        ...deepMergePlain((delta.system as Record<string, unknown> | undefined) ?? {}, systemPatch),
        ...(conditions ? { conditions } : {}),
      },
      ...(changed.size > 0 ? { items } : {}),
    },
    ...(conditions
      ? {
          statusEffects: conditionRecordToStatusEffects(
            conditions,
            newVersions(after.items, additions),
          ),
        }
      : {}),
  };
}

export type ConditionMutationTarget =
  | {
      target: 'actor';
      actorId: string;
      systemPatch: Record<string, unknown>;
      itemsPatch: ItemDocument[];
      statusEffects: string[];
    }
  | {
      target: 'tokenDelta';
      tokenId: string;
      delta: Record<string, unknown>;
      statusEffects: string[];
    };

/**
 * Builds an atomic bidirectional mutation when adding/incrementing/decrementing/removing a condition
 * on a token:
 * - Linked token (`actorLink: true`): mutates `actor.system.conditions` (+ embedded matching condition item)
 *   AND returns canonical `statusEffects` to sync across every token of that actor.
 * - Unlinked NPC token: mutates `token.delta.system.conditions` AND returns canonical `statusEffects`.
 */
export function buildConditionSyncMutation(
  token: TokenDocument,
  baseActor: ActorDocument | null,
  slugRaw: string,
  nextValue: number | boolean | null,
): ConditionMutationTarget {
  const slug = slugRaw.trim().toLowerCase();
  const isRemove =
    nextValue === null ||
    nextValue === false ||
    (typeof nextValue === 'number' && (!Number.isFinite(nextValue) || nextValue <= 0));

  if (token.actorLink && baseActor) {
    const prevSys = JSON.parse(JSON.stringify(baseActor.system ?? {})) as Record<string, unknown>;
    const nextConds: ConditionRecord = {
      ...statusEffectsToConditionRecord(token.statusEffects),
      ...((prevSys.conditions as ConditionRecord | undefined) ?? {}),
    };
    if (isRemove) {
      delete nextConds[slug];
    } else {
      nextConds[slug] = typeof nextValue === 'number' ? Math.trunc(nextValue) : true;
    }
    prevSys.conditions = nextConds;
    delete prevSys.derived;

    // Keep embedded condition items with matching slug in sync too
    const nextItems = baseActor.items
      .filter((it) => {
        if (it.type !== 'condition') return true;
        const itSlug = String((it.system as Record<string, unknown>).slug ?? it.name)
          .trim()
          .toLowerCase();
        return !(isRemove && itSlug === slug);
      })
      .map((it) => {
        if (it.type !== 'condition') return it;
        const itSlug = String((it.system as Record<string, unknown>).slug ?? it.name)
          .trim()
          .toLowerCase();
        if (itSlug !== slug || isRemove) return it;
        const itSys = JSON.parse(JSON.stringify(it.system ?? {})) as Record<string, unknown>;
        if (typeof nextValue === 'number') {
          itSys.value = { isValued: true, value: Math.trunc(nextValue) };
        }
        return { ...it, system: itSys };
      });

    return {
      target: 'actor',
      actorId: baseActor.id,
      systemPatch: prevSys,
      itemsPatch: nextItems,
      statusEffects: conditionRecordToStatusEffects(nextConds, nextItems),
    };
  }

  // Unlinked synthetic NPC token
  const prevDelta = JSON.parse(JSON.stringify(token.delta ?? {})) as Record<string, unknown>;
  const prevDeltaSys = (prevDelta.system as Record<string, unknown> | undefined) ?? {};
  const nextConds: ConditionRecord = {
    ...((prevDeltaSys.conditions as ConditionRecord | undefined) ?? {}),
    ...statusEffectsToConditionRecord(token.statusEffects),
  };
  if (isRemove) {
    delete nextConds[slug];
  } else {
    nextConds[slug] = typeof nextValue === 'number' ? Math.trunc(nextValue) : true;
  }
  prevDelta.system = { ...prevDeltaSys, conditions: nextConds };

  const deltaItems = Array.isArray(prevDelta.items) ? (prevDelta.items as ItemDocument[]) : [];
  if (isRemove && deltaItems.length > 0) {
    prevDelta.items = deltaItems.filter((it) => {
      if (it.type !== 'condition') return true;
      const itSlug = String((it.system as Record<string, unknown>).slug ?? it.name)
        .trim()
        .toLowerCase();
      return itSlug !== slug;
    });
  }

  return {
    target: 'tokenDelta',
    tokenId: token.id,
    delta: prevDelta,
    statusEffects: conditionRecordToStatusEffects(
      nextConds,
      Array.isArray(prevDelta.items) ? (prevDelta.items as ItemDocument[]) : [],
    ),
  };
}

/**
 * Clears all active conditions on a token + its linked actor or synthetic delta.
 */
export function buildClearConditionsMutation(
  token: TokenDocument,
  baseActor: ActorDocument | null,
): ConditionMutationTarget {
  if (token.actorLink && baseActor) {
    const prevSys = JSON.parse(JSON.stringify(baseActor.system ?? {})) as Record<string, unknown>;
    prevSys.conditions = {};
    delete prevSys.derived;
    const nextItems = baseActor.items.filter((it) => it.type !== 'condition');
    return {
      target: 'actor',
      actorId: baseActor.id,
      systemPatch: prevSys,
      itemsPatch: nextItems,
      statusEffects: [],
    };
  }

  const prevDelta = JSON.parse(JSON.stringify(token.delta ?? {})) as Record<string, unknown>;
  const prevDeltaSys = (prevDelta.system as Record<string, unknown> | undefined) ?? {};
  prevDelta.system = { ...prevDeltaSys, conditions: {} };
  if (Array.isArray(prevDelta.items)) {
    prevDelta.items = (prevDelta.items as ItemDocument[]).filter((it) => it.type !== 'condition');
  }
  return {
    target: 'tokenDelta',
    tokenId: token.id,
    delta: prevDelta,
    statusEffects: [],
  };
}

/**
 * Embeds a dropped `effect` / `condition` / `affliction` / `Item` onto a token's linked actor
 * or synthetic NPC token delta, returning the persistence mutation + synced `statusEffects`.
 */
export function buildEmbedItemOnTokenMutation(
  token: TokenDocument,
  baseActor: ActorDocument | null,
  rawItem: ItemDocument,
): ConditionMutationTarget {
  // A dropped PF2e condition stays the canonical condition value of the creature.
  if (rawItem.type === 'condition') {
    const sys = rawItem.system as Record<string, unknown>;
    const slug = String(sys.slug ?? rawItem.name)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-');
    const valObj = sys.value as { isValued?: boolean; value?: number | null } | undefined;
    const val = valObj?.isValued && typeof valObj.value === 'number' ? valObj.value : true;
    return buildConditionSyncMutation(token, baseActor, slug, val);
  }
  const cloned = createDocument('Item', {
    ...(JSON.parse(JSON.stringify(rawItem)) as Record<string, unknown>),
    id: undefined,
  });

  if (token.actorLink && baseActor) {
    const prevSys = JSON.parse(JSON.stringify(baseActor.system ?? {})) as Record<string, unknown>;
    delete prevSys.derived;
    const nextItems = [...baseActor.items, cloned];
    return {
      target: 'actor',
      actorId: baseActor.id,
      systemPatch: prevSys,
      itemsPatch: nextItems,
      statusEffects: conditionRecordToStatusEffects(
        prevSys.conditions as Record<string, unknown> | undefined,
        nextItems,
      ),
    };
  }

  const prevDelta = JSON.parse(JSON.stringify(token.delta ?? {})) as Record<string, unknown>;
  const deltaItems = Array.isArray(prevDelta.items) ? [...(prevDelta.items as ItemDocument[])] : [];
  deltaItems.push(cloned);
  prevDelta.items = deltaItems;
  const prevDeltaSys = (prevDelta.system as Record<string, unknown> | undefined) ?? {};
  return {
    target: 'tokenDelta',
    tokenId: token.id,
    delta: prevDelta,
    statusEffects: conditionRecordToStatusEffects(
      prevDeltaSys.conditions as Record<string, unknown> | undefined,
      deltaItems,
    ),
  };
}
