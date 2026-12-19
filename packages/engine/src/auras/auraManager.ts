import type { PerformanceProfile, TokenAura, TokenDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import type { WallBvh } from '../walls/bvh.js';
import { getEffectiveWallRestriction } from '../walls/presets.js';

export interface EvaluatedAura {
  key: string;
  sourceTokenId: string;
  aura: TokenAura;
  centerX: number;
  centerY: number;
  elevation: number;
  /** Visual radius in scene pixels (token half-size + aura radius in pixels). */
  radiusPx: number;
  visibleToViewer: boolean;
  affectedTokenIds: string[];
}

export interface AuraTransitionEvent {
  kind: 'enter' | 'exit';
  sourceTokenId: string;
  targetTokenId: string;
  aura: TokenAura;
}

export interface AuraEvaluateContext {
  tokens: readonly TokenDocument[];
  grid: GridConfig;
  wallBvh?: WallBvh | null;
  viewerIsGm: boolean;
  ownerTokenIds?: ReadonlySet<string>;
  hoveredTokenId?: string | null;
}

function tokenCenterAndHalf(
  token: TokenDocument,
  gridSize: number,
): { cx: number; cy: number; halfW: number; halfH: number; halfSpanPx: number } {
  const w = token.width * gridSize;
  const h = token.height * gridSize;
  return {
    cx: token.x + w * 0.5,
    cy: token.y + h * 0.5,
    halfW: w * 0.5,
    halfH: h * 0.5,
    halfSpanPx: Math.max(w, h) * 0.5,
  };
}

/**
 * Unified Visual + Mechanical Token Aura Engine:
 * Guarantees 100% parity between the rendered aura ring on the canvas and the mechanical set
 * of tokens affected inside the radius (with 3D elevation & optional WallBvh line-of-effect).
 */
export class AuraManager {
  private readonly membershipByKey = new Map<string, Set<string>>();
  private readonly listeners = new Set<(event: AuraTransitionEvent) => void>();
  private lastEvaluated: EvaluatedAura[] = [];

  onTransition(handler: (event: AuraTransitionEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  getLastEvaluated(): readonly EvaluatedAura[] {
    return this.lastEvaluated;
  }

  hasPulsingAura(profile: PerformanceProfile): boolean {
    if (profile === 'eco') return false;
    return this.lastEvaluated.some((a) => a.visibleToViewer && a.aura.borderStyle === 'pulse');
  }

  evaluate(ctx: AuraEvaluateContext): EvaluatedAura[] {
    const pxPerUnit = ctx.grid.size / Math.max(0.01, ctx.grid.distance);
    const activeKeys = new Set<string>();
    const results: EvaluatedAura[] = [];
    const transitions: AuraTransitionEvent[] = [];

    for (const source of ctx.tokens) {
      if (source.hidden && !ctx.viewerIsGm) continue;
      if (!source.auras || source.auras.length === 0) continue;

      const srcGeom = tokenCenterAndHalf(source, ctx.grid.size);

      for (const aura of source.auras) {
        if (aura.radius <= 0) continue;

        const key = `${source.id}:${aura.id}`;
        activeKeys.add(key);

        const isOwner = ctx.ownerTokenIds?.has(source.id) ?? false;
        const isHovered = ctx.hoveredTokenId === source.id;
        let visibleToViewer = false;
        switch (aura.visibility) {
          case 'all':
            visibleToViewer = !source.hidden || ctx.viewerIsGm;
            break;
          case 'gm':
            visibleToViewer = ctx.viewerIsGm;
            break;
          case 'owner':
            visibleToViewer = ctx.viewerIsGm || isOwner;
            break;
          case 'hover':
            visibleToViewer = (!source.hidden || ctx.viewerIsGm) && isHovered;
            break;
        }

        const auraPx = aura.radius * pxPerUnit;
        const radiusPx = srcGeom.halfSpanPx + auraPx;

        // Evaluate mechanical membership for every other token on the scene
        const nextMembers = new Set<string>();
        for (const target of ctx.tokens) {
          if (target.id === source.id) continue;
          const tgtGeom = tokenCenterAndHalf(target, ctx.grid.size);

          // Edge-to-edge 2D distance (matches PF2e Emanation / Aura rules for Large+ tokens!)
          const dxEdge = Math.max(
            0,
            Math.abs(tgtGeom.cx - srcGeom.cx) - srcGeom.halfW - tgtGeom.halfW,
          );
          const dyEdge = Math.max(
            0,
            Math.abs(tgtGeom.cy - srcGeom.cy) - srcGeom.halfH - tgtGeom.halfH,
          );
          const dist2dUnits = Math.hypot(dxEdge, dyEdge) / pxPerUnit;
          const dzUnits = Math.abs(target.elevation - source.elevation);
          const dist3dUnits = Math.hypot(dist2dUnits, dzUnits);

          if (dist3dUnits > aura.radius + 1e-4) continue;

          if (aura.wallsBlock && ctx.wallBvh) {
            const dx = tgtGeom.cx - srcGeom.cx;
            const dy = tgtGeom.cy - srcGeom.cy;
            const distPx = Math.hypot(dx, dy);
            if (distPx > 1e-4) {
              const avgElev = (source.elevation + target.elevation) * 0.5;
              const origin = { x: srcGeom.cx, y: srcGeom.cy };
              const hit = ctx.wallBvh.raycastClosest(
                origin,
                { x: dx / distPx, y: dy / distPx },
                distPx,
                (entry) =>
                  getEffectiveWallRestriction(entry.wall, 'sight', origin, avgElev) === 'normal',
              );
              if (hit) continue;
            }
          }

          nextMembers.add(target.id);
        }

        // Diff previous membership to emit auraEnter / auraExit
        const prevMembers = this.membershipByKey.get(key) ?? new Set<string>();
        for (const id of nextMembers) {
          if (!prevMembers.has(id)) {
            transitions.push({ kind: 'enter', sourceTokenId: source.id, targetTokenId: id, aura });
          }
        }
        for (const id of prevMembers) {
          if (!nextMembers.has(id)) {
            transitions.push({ kind: 'exit', sourceTokenId: source.id, targetTokenId: id, aura });
          }
        }
        this.membershipByKey.set(key, nextMembers);

        results.push({
          key,
          sourceTokenId: source.id,
          aura,
          centerX: srcGeom.cx,
          centerY: srcGeom.cy,
          elevation: source.elevation,
          radiusPx,
          visibleToViewer,
          affectedTokenIds: Array.from(nextMembers),
        });
      }
    }

    // Cleanup removed auras
    for (const key of this.membershipByKey.keys()) {
      if (!activeKeys.has(key)) {
        this.membershipByKey.delete(key);
      }
    }

    this.lastEvaluated = results;
    for (const ev of transitions) {
      for (const cb of this.listeners) cb(ev);
    }

    return results;
  }

  clear(): void {
    this.membershipByKey.clear();
    this.lastEvaluated = [];
  }
}
