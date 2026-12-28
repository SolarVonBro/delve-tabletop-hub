import type { PerformanceProfile, TokenAura, TokenDocument } from '@delve/shared';
import {
  measureCuboidDistance,
  mechanicalTokenBounds,
  type CuboidBounds,
  type GridConfig,
} from '../grid/index.js';
import { boundsIntersectsRect, type Bounds } from '../math/index.js';
import type { WallBvh } from '../walls/bvh.js';
import { getEffectiveWallRestriction, type SenseChannel } from '../walls/presets.js';

export interface AuraHighlightedSquare {
  x: number;
  y: number;
  size: number;
}

/** What of an aura the viewer sees now. */
export interface AuraParts {
  readonly border: boolean;
  readonly squares: boolean;
  readonly label: boolean;
  readonly texture: boolean;
}

const ALL_PARTS: AuraParts = { border: true, squares: true, label: true, texture: false };
const NO_PARTS: AuraParts = { border: false, squares: false, label: false, texture: false };

export interface EvaluatedAura {
  key: string;
  sourceTokenId: string;
  aura: TokenAura;
  centerX: number;
  centerY: number;
  elevation: number;
  /** Visual radius in scene pixels (token mechanical half-size + aura radius in pixels). */
  radiusPx: number;
  /** Grid unit label for radius badge (e.g. `15 фт`). */
  radiusLabel: string;
  /** PF2e square-grid emanation cells covered by this aura (line-of-effect clipped!). */
  squares: AuraHighlightedSquare[];
  /** Squares in reach behind a wall, for the auras of rules. */
  blockedSquares: AuraHighlightedSquare[];
  parts: AuraParts;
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
  /** Tokens the viewer has selected. */
  controlledTokenIds?: ReadonlySet<string>;
  /** Tokens that fight in the active encounter. */
  combatantTokenIds?: ReadonlySet<string>;
  /** Everything on the canvas is highlighted (Alt). */
  highlightObjects?: boolean;
  /** Without token vision the scene is not meant for play: borders of rule auras are not drawn. */
  tokenVision?: boolean;
  /** Unit shown when the scene's grid names none (`CanvasLabels.distanceUnit`). */
  defaultUnits?: string;
  /** Tokens the viewer does not perceive: their auras are not drawn. */
  undetectedTokenIds?: ReadonlySet<string>;
}

interface AuraSourceSpace extends CuboidBounds {
  cx: number;
  cy: number;
  halfSpanPx: number;
}

function auraSpaceOf(token: TokenDocument, grid: GridConfig): AuraSourceSpace {
  const b = mechanicalTokenBounds(token.x, token.y, token.width, token.height, grid);
  return {
    ...b,
    elevation: token.elevation,
    depth: token.depth,
    cx: b.x + b.w * 0.5,
    cy: b.y + b.h * 0.5,
    halfSpanPx: Math.max(b.w, b.h) * 0.5,
  };
}

/**
 * Chooses PF2e aura wall-collision channel from aura traits (`util.ts` 1-to-1):
 * - `visual` (without `auditory`) -> `'sight'`
 * - `auditory` (without `visual`) -> `'sound'`
 * - otherwise -> `'move'`
 */
function resolveAuraCollisionChannel(aura: Pick<TokenAura, 'traits'>): SenseChannel {
  const traits = (aura.traits ?? []).map((t) => t.toLowerCase());
  const hasVisual = traits.includes('visual');
  const hasAuditory = traits.includes('auditory');
  if (hasVisual && !hasAuditory) return 'sight';
  if (hasAuditory && !hasVisual) return 'sound';
  return 'move';
}

/**
 * 5-point corner offset line-of-effect check matching `foundryvtt/pf2e` `aura/util.ts` (`tokenCenters`).
 * A target point has line of effect if ANY of the 5 origin sample points (center + 4 cardinal ±w/8 offsets)
 * reaches it unobstructed along the aura's collision channel.
 */
function hasAuraLineOfEffect(
  src: AuraSourceSpace,
  targetX: number,
  targetY: number,
  elevation: number,
  channel: SenseChannel,
  wallBvh: WallBvh,
): boolean {
  const oxStep = Math.round(src.w / 8);
  const oyStep = Math.round(src.h / 8);
  const origins = [
    { x: src.cx, y: src.cy },
    { x: src.cx, y: src.cy + oyStep },
    { x: src.cx + oxStep, y: src.cy },
    { x: src.cx, y: src.cy - oyStep },
    { x: src.cx - oxStep, y: src.cy },
  ];

  for (const origin of origins) {
    const dx = targetX - origin.x;
    const dy = targetY - origin.y;
    const distPx = Math.hypot(dx, dy);
    if (distPx <= 1e-4) return true;
    const hit = wallBvh.raycastClosest(
      origin,
      { x: dx / distPx, y: dy / distPx },
      distPx,
      (entry) => getEffectiveWallRestriction(entry.wall, channel, origin, elevation) === 'normal',
    );
    if (!hit) return true;
  }
  return false;
}

/** Distance from the aura's token to one grid square; adjacent squares are one square away (`measureDistanceCuboid`). */
function squareDistance(src: CuboidBounds, sx: number, sy: number, grid: GridConfig): number {
  const gs = Math.max(1, grid.size);
  return measureCuboidDistance(
    { x: src.x, y: src.y, w: src.w, h: src.h },
    { x: sx, y: sy, w: gs, h: gs },
    grid,
  );
}

/**
 * PF2e `TokenAura.containsToken`: within the radius, and at least one square of the token's space is both
 * covered by the aura and in line of effect.
 */
function auraContainsToken(
  src: AuraSourceSpace,
  target: AuraSourceSpace,
  aura: Pick<TokenAura, 'radius' | 'wallsBlock'>,
  channel: SenseChannel,
  grid: GridConfig,
  wallBvh: WallBvh | null | undefined,
): boolean {
  if (measureCuboidDistance(src, target, grid) > aura.radius + 1e-4) return false;
  if (!aura.wallsBlock || !wallBvh || wallBvh.size === 0) return true;

  const elevation = src.elevation ?? 0;
  if (grid.type !== 'square') {
    return hasAuraLineOfEffect(src, target.cx, target.cy, elevation, channel, wallBvh);
  }
  const gs = Math.max(1, grid.size);
  const eps = 1;
  const minCol = Math.floor((target.x + eps - grid.offsetX) / gs);
  const maxCol = Math.floor((target.x + target.w - eps - grid.offsetX) / gs);
  const minRow = Math.floor((target.y + eps - grid.offsetY) / gs);
  const maxRow = Math.floor((target.y + target.h - eps - grid.offsetY) / gs);
  for (let col = minCol; col <= maxCol; col++) {
    for (let row = minRow; row <= maxRow; row++) {
      const sx = grid.offsetX + col * gs;
      const sy = grid.offsetY + row * gs;
      if (squareDistance(src, sx, sy, grid) > aura.radius + 1e-4) continue;
      if (hasAuraLineOfEffect(src, sx + gs * 0.5, sy + gs * 0.5, elevation, channel, wallBvh)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * `AuraRenderers#showBordersHighlights`: the border shows while the token is selected, under the pointer,
 * highlighted or in the encounter; the label only while one looks at it, the squares also need the encounter.
 */
function partsOf(source: TokenDocument, aura: TokenAura, ctx: AuraEvaluateContext): AuraParts {
  if (!aura.look) return ALL_PARTS;
  const allowed = ctx.tokenVision !== false && (ctx.viewerIsGm || aura.visibility === 'all');
  const looksAt = ctx.hoveredTokenId === source.id || ctx.highlightObjects === true;
  const fights = ctx.combatantTokenIds?.has(source.id) ?? false;
  const shown = allowed && (looksAt || fights || (ctx.controlledTokenIds?.has(source.id) ?? false));
  return {
    border: shown && aura.look.border !== null,
    label: shown && looksAt,
    squares: shown && looksAt && fights,
    texture: aura.look.texture !== null,
  };
}

/** Whether `target` stands in an aura of `source`, whatever part of the scene is on screen. */
export function isTokenInsideAura(
  source: TokenDocument,
  target: TokenDocument,
  aura: Pick<TokenAura, 'radius' | 'wallsBlock' | 'traits'>,
  grid: GridConfig,
  wallBvh?: WallBvh | null,
): boolean {
  if (source.hidden || target.hidden) return false;
  if (source.id === target.id) return true;
  return auraContainsToken(
    auraSpaceOf(source, grid),
    auraSpaceOf(target, grid),
    aura,
    resolveAuraCollisionChannel(aura),
    grid,
    wallBvh,
  );
}

/**
 * Unified Visual + Mechanical Token Aura Engine (`foundryvtt/pf2e` 1-to-1):
 * - Tiny `mechanicalBounds` expansion
 * - Trait-aware 5-point line-of-effect wall collision (`sight`/`sound`/`move`)
 * - Cached PF2e square-grid emanation highlights (`EffectAreaSquare`)
 * - Guarantees 100% parity between rendered aura & mechanical membership transitions.
 */
export class AuraManager {
  private readonly membershipByKey = new Map<string, Set<string>>();
  private readonly squareCache = new Map<
    string,
    { sig: string; squares: AuraHighlightedSquare[]; blocked: AuraHighlightedSquare[] }
  >();
  private readonly listeners = new Set<(event: AuraTransitionEvent) => void>();
  private lastEvaluated: EvaluatedAura[] = [];

  onTransition(handler: (event: AuraTransitionEvent) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  getLastEvaluated(): readonly EvaluatedAura[] {
    return this.lastEvaluated;
  }

  /** A pulsing aura is drawn inside `visibleBounds` (needs animation frames; never in `eco`). */
  hasPulsingAura(profile: PerformanceProfile, visibleBounds?: Bounds): boolean {
    if (profile === 'eco') return false;
    return this.lastEvaluated.some(
      (a) =>
        a.visibleToViewer &&
        a.aura.borderStyle === 'pulse' &&
        (!visibleBounds ||
          boundsIntersectsRect(visibleBounds, {
            x: a.centerX - a.radiusPx,
            y: a.centerY - a.radiusPx,
            width: a.radiusPx * 2,
            height: a.radiusPx * 2,
          })),
    );
  }

  evaluate(ctx: AuraEvaluateContext): EvaluatedAura[] {
    const pxPerUnit = ctx.grid.size / Math.max(0.01, ctx.grid.distance);
    const activeKeys = new Set<string>();
    const results: EvaluatedAura[] = [];
    const transitions: AuraTransitionEvent[] = [];
    const units = ctx.grid.units || ctx.defaultUnits || '';

    for (const source of ctx.tokens) {
      if (source.hidden && !ctx.viewerIsGm) continue;
      if (!source.auras || source.auras.length === 0) continue;

      const srcGeom = auraSpaceOf(source, ctx.grid);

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
        let parts = partsOf(source, aura, ctx);
        if (aura.look) {
          visibleToViewer =
            (!source.hidden || ctx.viewerIsGm) && Object.values(parts).some((part) => part);
        }
        if (ctx.undetectedTokenIds?.has(source.id)) visibleToViewer = false;
        if (!visibleToViewer) parts = NO_PARTS;

        const auraPx = aura.radius * pxPerUnit;
        const radiusPx = srcGeom.halfSpanPx + auraPx;
        const channel = resolveAuraCollisionChannel(aura);

        // Compute / fetch cached PF2e square-grid emanation cells when square grid & visible
        let squares: AuraHighlightedSquare[] = [];
        let blockedSquares: AuraHighlightedSquare[] = [];
        if (parts.squares && ctx.grid.type === 'square') {
          const wallRevision = ctx.wallBvh?.revision ?? 0;
          const sig = `${Math.round(srcGeom.x)}:${Math.round(srcGeom.y)}:${Math.round(srcGeom.w)}:${Math.round(srcGeom.h)}:${aura.radius}:${aura.wallsBlock ? 1 : 0}:${channel}:${ctx.grid.size}:${ctx.grid.distance}:${ctx.grid.diagonals}:${ctx.grid.offsetX}:${ctx.grid.offsetY}:${wallRevision}:${source.elevation}`;
          const cached = this.squareCache.get(key);
          if (cached && cached.sig === sig) {
            squares = cached.squares;
            blockedSquares = cached.blocked;
          } else {
            const gs = Math.max(1, ctx.grid.size);
            const padCells = Math.ceil(aura.radius / Math.max(0.1, ctx.grid.distance)) + 1;
            const minCol = Math.floor((srcGeom.x - ctx.grid.offsetX) / gs) - padCells;
            const maxCol = Math.ceil((srcGeom.x + srcGeom.w - ctx.grid.offsetX) / gs) + padCells;
            const minRow = Math.floor((srcGeom.y - ctx.grid.offsetY) / gs) - padCells;
            const maxRow = Math.ceil((srcGeom.y + srcGeom.h - ctx.grid.offsetY) / gs) + padCells;
            const built: AuraHighlightedSquare[] = [];
            const blocked: AuraHighlightedSquare[] = [];

            for (let col = minCol; col < maxCol; col++) {
              for (let row = minRow; row < maxRow; row++) {
                const sx = ctx.grid.offsetX + col * gs;
                const sy = ctx.grid.offsetY + row * gs;
                const distU = squareDistance(srcGeom, sx, sy, ctx.grid);
                if (distU > aura.radius + 1e-4) continue;
                if (aura.wallsBlock && ctx.wallBvh && ctx.wallBvh.size > 0) {
                  if (
                    !hasAuraLineOfEffect(
                      srcGeom,
                      sx + gs * 0.5,
                      sy + gs * 0.5,
                      source.elevation,
                      channel,
                      ctx.wallBvh,
                    )
                  ) {
                    blocked.push({ x: sx, y: sy, size: gs });
                    continue;
                  }
                }
                built.push({ x: sx, y: sy, size: gs });
              }
            }
            squares = built;
            blockedSquares = blocked;
            this.squareCache.set(key, { sig, squares, blocked });
          }
        }

        // Hidden tokens neither emit nor receive auras (PF2e `containsToken`)
        const nextMembers = new Set<string>();
        if (!source.hidden) {
          for (const target of ctx.tokens) {
            if (target.id === source.id || target.hidden) continue;
            if (
              auraContainsToken(
                srcGeom,
                auraSpaceOf(target, ctx.grid),
                aura,
                channel,
                ctx.grid,
                ctx.wallBvh,
              )
            ) {
              nextMembers.add(target.id);
            }
          }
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
          radiusLabel: `${aura.radius} ${units}`,
          squares,
          blockedSquares: aura.look ? blockedSquares : [],
          parts,
          visibleToViewer,
          affectedTokenIds: Array.from(nextMembers),
        });
      }
    }

    // Cleanup removed auras
    for (const key of this.membershipByKey.keys()) {
      if (!activeKeys.has(key)) {
        this.membershipByKey.delete(key);
        this.squareCache.delete(key);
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
    this.squareCache.clear();
    this.lastEvaluated = [];
  }
}
