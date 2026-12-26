import {
  generateId,
  tokenGroupOf,
  withTokenGroup,
  type CombatantDocument,
  type DocumentFlags,
  type TokenDocument,
  type TokenGroupRef,
} from '@delve/shared';
import type { MultiTokenSpawnSpec } from '@delve/sdk';
import { deepMergePlain } from './tokenActorSync';

const rec = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * Extracts only the actor system fields shared across sibling segments of a multi-token creature
 * (Foundry `NPCPF2e#_preUpdate`: `attributes.hp` and Elite/Weak `adjustment`).
 * Per-segment conditions, effects, and items stay local to each segment.
 */
export function extractSharedGroupSystemPatch(
  system: Record<string, unknown> | undefined | null,
): Record<string, unknown> | null {
  if (!system) return null;
  const out: Record<string, unknown> = {};
  const attrs = rec(system.attributes);
  if (attrs && attrs.hp !== undefined) {
    out.attributes = { hp: structuredClone(attrs.hp) };
  }
  if (system.hp !== undefined) {
    out.hp = structuredClone(system.hp);
  }
  const details = rec(system.details);
  if (details && 'adjustment' in details && details.adjustment !== undefined) {
    out.details = { adjustment: details.adjustment };
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Merges shared group fields (`attributes.hp`, `hp`, `details.adjustment`) into a sibling token's delta. */
export function mergeSharedGroupSystemIntoDelta(
  delta: Record<string, unknown> | undefined,
  sharedSystem: Record<string, unknown>,
): Record<string, unknown> {
  const prevDelta = delta ? (structuredClone(delta) as Record<string, unknown>) : {};
  const prevSys = rec(prevDelta.system) ?? {};
  prevDelta.system = deepMergePlain(prevSys, sharedSystem);
  return prevDelta;
}

/**
 * Deduplicates damage targets by multi-token group id (`chat-message/helpers.ts`: `uniqueBy(troop.id)`),
 * so an area effect hitting several segments of one troop only applies damage once.
 */
export function dedupeTokenIdsByGroup(
  tokenIds: readonly string[],
  lookupToken: (id: string) => Pick<TokenDocument, 'id' | 'flags'> | null | undefined,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of tokenIds) {
    const tok = lookupToken(id);
    const key = (tok ? tokenGroupOf(tok)?.id : null) ?? id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }
  return out;
}

/** Whether `combatant` represents `token` (directly or through a shared `tokenGroupId`). */
export function combatantMatchesToken(
  combatant: Pick<CombatantDocument, 'tokenId' | 'sceneId' | 'tokenGroupId' | 'tokenGroupLinked'>,
  token: Pick<TokenDocument, 'id' | 'flags'>,
  sceneId?: string | null,
): boolean {
  if (combatant.tokenId === token.id) return true;
  const group = tokenGroupOf(token);
  if (!group || combatant.tokenGroupId !== group.id) return false;
  return Boolean(
    group.linked ||
      combatant.tokenGroupLinked ||
      !sceneId ||
      !combatant.sceneId ||
      combatant.sceneId === sceneId,
  );
}

/** All tokens in `sceneTokens` represented by `combatant` (1 for normal tokens, 1..4 for troops). */
export function tokensOfCombatant<T extends Pick<TokenDocument, 'id' | 'flags'>>(
  combatant: Pick<CombatantDocument, 'tokenId' | 'sceneId' | 'tokenGroupId' | 'tokenGroupLinked'>,
  sceneTokens: readonly T[],
  sceneId?: string | null,
): T[] {
  if (combatant.tokenGroupId) {
    const matchesScene =
      combatant.tokenGroupLinked || !sceneId || !combatant.sceneId || combatant.sceneId === sceneId;
    if (!matchesScene) return [];
    const members = sceneTokens.filter((tok) => tokenGroupOf(tok)?.id === combatant.tokenGroupId);
    if (members.length > 0) return members;
  }
  if (!combatant.tokenId) return [];
  const found = sceneTokens.find((tok) => tok.id === combatant.tokenId);
  return found ? [found] : [];
}

/**
 * Mirrors Foundry `TokenLayerPF2e#_confirmDeleteKey`:
 * warns before deleting combatant tokens, EXCEPT for grouped troop tokens unless every remaining
 * segment of the troop is included in `selectedIds`.
 */
export function shouldConfirmCombatantDelete(
  selectedIds: readonly string[],
  combatants: readonly Pick<
    CombatantDocument,
    'tokenId' | 'sceneId' | 'tokenGroupId' | 'tokenGroupLinked'
  >[],
  sceneTokens: readonly Pick<TokenDocument, 'id' | 'flags'>[],
  sceneId?: string | null,
): boolean {
  if (selectedIds.length === 0 || combatants.length === 0) return false;
  const selected = new Set(selectedIds);
  for (const combatant of combatants) {
    const represented = tokensOfCombatant(combatant, sceneTokens, sceneId);
    if (represented.length > 0) {
      if (represented.every((tok) => selected.has(tok.id))) return true;
    } else if (combatant.tokenId && selected.has(combatant.tokenId)) {
      return true;
    }
  }
  return false;
}

export interface MultiTokenSpawnPlan {
  readonly group: TokenGroupRef;
  readonly firstPatch: Partial<TokenDocument>;
  readonly extraTokens: ReadonlyArray<Partial<TokenDocument> & { x: number; y: number }>;
}

function mergeFlags(base: DocumentFlags | undefined, extra: DocumentFlags | undefined): DocumentFlags {
  if (!extra) return { ...(base ?? {}) };
  const out: DocumentFlags = { ...(base ?? {}) };
  for (const [ns, data] of Object.entries(extra)) {
    out[ns] = { ...(rec(out[ns]) ?? {}), ...data };
  }
  return out;
}

/**
 * Builds the Foundry-canonical contiguous segment layout for a multi-token spawn (`TokenDocumentPF2e#_preCreate`):
 * segment 0 stays at `(first.x, first.y)`, segments `1..count-1` offset by `[dx * widthPx, dy * heightPx]`,
 * and every segment carries `flags.core.tokenGroup` + optional system flags (e.g. `flags.pf2e.troop`).
 */
export function buildMultiTokenSpawnPlan(
  first: TokenDocument,
  spec: MultiTokenSpawnSpec,
  gridSize: number,
  options: { readonly groupId?: string } = {},
): MultiTokenSpawnPlan {
  const linked = Boolean(first.actorLink);
  const group: TokenGroupRef = {
    id: options.groupId ?? (linked && first.actorId ? first.actorId : generateId()),
    linked,
  };
  const groupFlags = mergeFlags(withTokenGroup(first.flags, group), spec.buildFlags?.(group));
  const actorLink = spec.forceUnlinked ? false : first.actorLink;
  const widthPx = (first.width || 1) * gridSize;
  const heightPx = (first.height || 1) * gridSize;
  const total = Math.max(1, Math.min(spec.count, spec.offsets.length + 1));

  const extraTokens: Array<Partial<TokenDocument> & { x: number; y: number }> = [];
  for (let i = 0; i < total - 1; i++) {
    const [dx, dy] = spec.offsets[i]!;
    const clone = structuredClone(first) as Partial<TokenDocument>;
    delete clone.id;
    extraTokens.push({
      ...clone,
      actorLink,
      x: first.x + dx * widthPx,
      y: first.y + dy * heightPx,
      flags: structuredClone(groupFlags),
    });
  }

  return {
    group,
    firstPatch: {
      actorLink,
      flags: groupFlags,
    },
    extraTokens,
  };
}
