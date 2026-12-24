import type { MeasuredTemplateDocument, TokenDocument } from '@delve/shared';
import {
  cellToWorldCenter,
  getTokenFootprint,
  getVisibleGridCells,
  type GridCell,
  type GridConfig,
} from '../grid/index.js';
import { clamp, type Bounds, type Point, type Rect } from '../math/index.js';
import { hasLineOfSense } from '../vision/index.js';
import type { WallBvh } from '../walls/bvh.js';

export function templateDirectionToMathRad(directionDeg: number): number {
  let a = (((directionDeg - 90) * Math.PI) / 180) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a;
}

export interface TemplateEvaluationOptions {
  /** Optional WallBvh to clip line-of-effect (solid walls block blasts/cones). */
  bvh?: WallBvh;
  /** Optional emanation source token footprint (expands outward from token perimeter). */
  emanationOriginRect?: Rect;
  /** When true on emanations, excludes the caster's own occupied squares. */
  excludeOriginRect?: boolean;
}

export interface EvaluatedTemplateArea {
  template: MeasuredTemplateDocument;
  origin: Point;
  radiusPx: number;
  bounds: Bounds;
  affectedCells: GridCell[];
}

function unitsToPx(units: number, grid: GridConfig): number {
  return (Math.max(0, units) / Math.max(0.1, grid.distance)) * grid.size;
}

/**
 * Snaps a template placement origin to exact PF2e rules:
 * - Bursts & Cones snap to grid intersections (`col * size`, `row * size`).
 * - Rays/Lines snap to grid intersections or cell centers.
 * - Optional PF2e cone direction snaps to 45° increments (orthogonal & diagonal cones).
 */
export function snapTemplatePlacement(
  point: Point,
  type: MeasuredTemplateDocument['t'],
  directionDeg: number,
  grid: GridConfig,
  pf2eSnap = true,
): { x: number; y: number; direction: number } {
  if (!pf2eSnap || grid.type === 'gridless') {
    return { x: point.x, y: point.y, direction: ((directionDeg % 360) + 360) % 360 };
  }

  const step = type === 'ray' ? grid.size * 0.5 : grid.size;
  const x = grid.offsetX + Math.round((point.x - grid.offsetX) / step) * step;
  const y = grid.offsetY + Math.round((point.y - grid.offsetY) / step) * step;

  let direction = ((directionDeg % 360) + 360) % 360;
  if (type === 'cone') {
    // PF2e cones align strictly to 45° orthogonal/diagonal axes
    direction = (Math.round(direction / 45) * 45) % 360;
  }

  return { x, y, direction };
}

/**
 * Tests whether a world point falls inside a MeasuredTemplate's exact geometric shape
 * (circle/burst, emanation, cone, ray/line, or rect/square).
 */
export function pointInTemplate(
  point: Point,
  template: MeasuredTemplateDocument,
  grid: GridConfig,
  options: TemplateEvaluationOptions = {},
): boolean {
  const radiusPx = unitsToPx(template.distance, grid);
  if (radiusPx <= 0) return false;

  // Emanation around a token's perimeter
  if (options.emanationOriginRect && template.t === 'circle') {
    const r = options.emanationOriginRect;
    const insideOrigin =
      point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height;
    if (insideOrigin) {
      return !options.excludeOriginRect;
    }
    const cx = clamp(point.x, r.x, r.x + r.width);
    const cy = clamp(point.y, r.y, r.y + r.height);
    return Math.hypot(point.x - cx, point.y - cy) <= radiusPx + 1e-3;
  }

  const dx = point.x - template.x;
  const dy = point.y - template.y;

  switch (template.t) {
    case 'circle': {
      return Math.hypot(dx, dy) <= radiusPx + 1e-3;
    }

    case 'cone': {
      const dist = Math.hypot(dx, dy);
      if (dist > radiusPx + 1e-3) return false;
      if (dist < 1e-3) return true;
      const centerRad = templateDirectionToMathRad(template.direction);
      const ptRad = Math.atan2(dy, dx);
      let diff = ptRad - centerRad;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const halfAngleRad = (template.angle * 0.5 * Math.PI) / 180;
      return Math.abs(diff) <= halfAngleRad + 1e-4;
    }

    case 'ray': {
      const widthPx = Math.max(grid.size * 0.5, unitsToPx(template.width || grid.distance, grid));
      const rad = templateDirectionToMathRad(template.direction);
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const along = dx * cos + dy * sin;
      const perp = Math.abs(-dx * sin + dy * cos);
      return along >= -1e-3 && along <= radiusPx + 1e-3 && perp <= widthPx * 0.5 + 1e-3;
    }

    case 'rect': {
      const rad = -templateDirectionToMathRad(template.direction + 90);
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      return lx >= -1e-3 && lx <= radiusPx + 1e-3 && ly >= -1e-3 && ly <= radiusPx + 1e-3;
    }
  }
}

export function getTemplateBounds(
  template: MeasuredTemplateDocument,
  grid: GridConfig,
  options: TemplateEvaluationOptions = {},
): Bounds {
  const radiusPx = unitsToPx(template.distance, grid);
  if (options.emanationOriginRect && template.t === 'circle') {
    const r = options.emanationOriginRect;
    return {
      minX: r.x - radiusPx - grid.size,
      minY: r.y - radiusPx - grid.size,
      maxX: r.x + r.width + radiusPx + grid.size,
      maxY: r.y + r.height + radiusPx + grid.size,
    };
  }
  const pad = Math.max(radiusPx, unitsToPx(template.width, grid)) + grid.size;
  return {
    minX: template.x - pad,
    minY: template.y - pad,
    maxX: template.x + pad,
    maxY: template.y + pad,
  };
}

/**
 * Computes all grid cells affected by a MeasuredTemplate (exact PF2e bursts, cones, lines, squares, emanations),
 * optionally clipped by wall Line of Effect via BVH.
 */
export function evaluateTemplateArea(
  template: MeasuredTemplateDocument,
  grid: GridConfig,
  options: TemplateEvaluationOptions = {},
): EvaluatedTemplateArea {
  const radiusPx = unitsToPx(template.distance, grid);
  const bounds = getTemplateBounds(template, grid, options);
  const origin: Point = { x: template.x, y: template.y };

  if (grid.type === 'gridless') {
    return { template, origin, radiusPx, bounds, affectedCells: [] };
  }

  const candidates = getVisibleGridCells(bounds, grid);
  const affectedCells: GridCell[] = [];

  for (const cell of candidates) {
    const center = cellToWorldCenter(cell, grid);
    if (!pointInTemplate(center, template, grid, options)) continue;
    if (options.bvh && !hasLineOfSense(options.bvh, origin, center, 'sight', template.elevation)) {
      continue;
    }
    affectedCells.push(cell);
  }

  return { template, origin, radiusPx, bounds, affectedCells };
}

/**
 * Finds all tokens hit by a MeasuredTemplate (checking every occupied grid cell of Large/Huge/Gargantuan
 * tokens, or exact center on gridless scenes) — powers instant target preview & 1-click Auto-Target!
 */
export function getTokensAffectedByTemplate(
  template: MeasuredTemplateDocument,
  tokens: readonly TokenDocument[],
  grid: GridConfig,
  options: TemplateEvaluationOptions & { isGm?: boolean; maxElevationDiff?: number } = {},
): TokenDocument[] {
  const isGm = options.isGm ?? true;
  const maxElevDiff = options.maxElevationDiff ?? 15;
  const area = evaluateTemplateArea(template, grid, options);
  const cellKeys = new Set(area.affectedCells.map((c) => `${c.col},${c.row}`));

  const affected: TokenDocument[] = [];
  for (const token of tokens) {
    if (!isGm && token.hidden) continue;
    if (Math.abs(token.elevation - template.elevation) > maxElevDiff) continue;

    const footprint = getTokenFootprint(token.x, token.y, token.width, token.height, grid);

    if (grid.type === 'gridless') {
      const center = {
        x: footprint.boundingRect.x + footprint.widthPx * 0.5,
        y: footprint.boundingRect.y + footprint.heightPx * 0.5,
      };
      if (pointInTemplate(center, template, grid, options)) {
        if (
          !options.bvh ||
          hasLineOfSense(options.bvh, area.origin, center, 'sight', template.elevation)
        ) {
          affected.push(token);
        }
      }
      continue;
    }

    const hitsAnyCell = footprint.occupiedCells.some((c) => cellKeys.has(`${c.col},${c.row}`));
    if (hitsAnyCell) {
      affected.push(token);
    }
  }

  return affected;
}
