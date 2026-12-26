import { WallBvh, getEffectiveWallRestriction, type Point } from '@delve/engine';
import type { ActorDocument, SceneDocument, TokenDocument } from '@delve/shared';

/**
 * Pure placement/retrieval helper for a Party token (`PartyClownCar` of `foundryvtt/pf2e`).
 * Retrieves linked member tokens into the party token, or deposits them on nearby wall-reachable
 * grid cells sorted by distance from the party token.
 */

export interface PartyDepositMember {
  readonly actor: ActorDocument;
  readonly width: number;
  readonly height: number;
}

export interface PartyDepositPlacement {
  readonly actor: ActorDocument;
  readonly x: number;
  readonly y: number;
  readonly elevation: number;
}

/** Linked tokens on the active scene that belong to any member of this party. */
export function findPartyMemberTokens(
  tokens: readonly TokenDocument[],
  memberIds: readonly string[],
): TokenDocument[] {
  if (memberIds.length === 0) return [];
  const members = new Set(memberIds);
  return tokens.filter((tok) => tok.actorLink && tok.actorId !== null && members.has(tok.actorId));
}

/**
 * Computes non-overlapping, wall-reachable grid coordinates around `partyToken` for depositing
 * every member of the party (`PartyClownCar##deposit` / `#getDepositSpaces`).
 */
export function computePartyDepositPositions(
  partyToken: Pick<TokenDocument, 'x' | 'y' | 'width' | 'height' | 'elevation'>,
  members: readonly PartyDepositMember[],
  scene: Pick<SceneDocument, 'width' | 'height' | 'grid' | 'walls'>,
): PartyDepositPlacement[] {
  if (members.length === 0) return [];
  const gridSize = Math.max(10, scene.grid.size || 100);
  const partyW = Math.max(1, partyToken.width) * gridSize;
  const partyH = Math.max(1, partyToken.height) * gridSize;
  const center: Point = {
    x: partyToken.x + partyW * 0.5,
    y: partyToken.y + partyH * 0.5,
  };

  const bvh = new WallBvh(scene.walls);
  const reachCells = Math.max(3, Math.ceil(Math.max(partyToken.width, partyToken.height) * 3.5));
  const originCol = Math.round(partyToken.x / gridSize);
  const originRow = Math.round(partyToken.y / gridSize);

  interface CandidateCell {
    x: number;
    y: number;
    cx: number;
    cy: number;
    distSq: number;
  }

  const candidates: CandidateCell[] = [];
  for (let dr = -reachCells; dr <= reachCells; dr += 1) {
    for (let dc = -reachCells; dc <= reachCells; dc += 1) {
      if (dc === 0 && dr === 0) continue;
      if (dc * dc + dr * dr > reachCells * reachCells + 1) continue;
      const x = (originCol + dc) * gridSize;
      const y = (originRow + dr) * gridSize;
      if (x < 0 || y < 0 || x + gridSize > scene.width || y + gridSize > scene.height) continue;
      // Skip cells overlapping the party token footprint itself
      if (
        x < partyToken.x + partyW &&
        x + gridSize > partyToken.x &&
        y < partyToken.y + partyH &&
        y + gridSize > partyToken.y
      ) {
        continue;
      }
      const cx = x + gridSize * 0.5;
      const cy = y + gridSize * 0.5;
      if (bvh.size > 0) {
        const hit = bvh.checkMovementCollision(
          center,
          { x: cx, y: cy },
          (entry) =>
            getEffectiveWallRestriction(entry.wall, 'move', center, partyToken.elevation) !==
            'none',
        );
        if (hit.blocked) continue;
      }
      const dx = cx - center.x;
      const dy = cy - center.y;
      candidates.push({ x, y, cx, cy, distSq: dx * dx + dy * dy });
    }
  }

  // Sort closest first; on equal distance favor positions to the right (+x) matching Foundry
  candidates.sort((a, b) => a.distSq - b.distSq || b.cx - a.cx || a.cy - b.cy);

  // Place largest tokens first so large creatures claim multi-cell space cleanly
  const ordered = [...members].sort(
    (a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height),
  );

  interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
  }
  const occupied: Rect[] = [{ x: partyToken.x, y: partyToken.y, w: partyW, h: partyH }];
  const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  const placements: PartyDepositPlacement[] = [];
  for (const m of ordered) {
    const w = Math.max(0.5, m.width) * gridSize;
    const h = Math.max(0.5, m.height) * gridSize;
    let chosen: { x: number; y: number } | null = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i]!;
      const rect: Rect = { x: c.x, y: c.y, w, h };
      if (rect.x + rect.w > scene.width || rect.y + rect.h > scene.height) continue;
      if (occupied.some((o) => overlaps(o, rect))) continue;
      // For multi-cell tokens, also ensure the token's own center isn't behind a wall
      if (bvh.size > 0 && (w > gridSize || h > gridSize)) {
        const tokCenter: Point = { x: rect.x + w * 0.5, y: rect.y + h * 0.5 };
        const hit = bvh.checkMovementCollision(
          center,
          tokCenter,
          (entry) =>
            getEffectiveWallRestriction(entry.wall, 'move', center, partyToken.elevation) !==
            'none',
        );
        if (hit.blocked) continue;
      }
      chosen = { x: c.x, y: c.y };
      occupied.push(rect);
      candidates.splice(i, 1);
      break;
    }
    placements.push({
      actor: m.actor,
      x: chosen ? chosen.x : partyToken.x,
      y: chosen ? chosen.y : partyToken.y,
      elevation: partyToken.elevation,
    });
  }

  return placements;
}
