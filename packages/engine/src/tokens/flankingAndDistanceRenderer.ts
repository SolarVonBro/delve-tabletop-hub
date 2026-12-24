import { Container, Graphics, Text } from 'pixi.js';
import {
  measureCuboidDistance,
  mechanicalTokenBounds,
  type CuboidBounds,
  type GridConfig,
} from '../grid/index.js';
import { clamp, type Point } from '../math/index.js';
import type { TokenVisualState } from './tokenManager.js';

export interface FlankingLineSegment {
  from: Point;
  to: Point;
  label: string;
}

export interface HoverDistanceRenderInput {
  fromToken: TokenVisualState;
  toToken: TokenVisualState;
  grid: GridConfig;
  distanceUnits: number;
  lineWidth?: number;
  showLine?: boolean;
  showLabel?: boolean;
}

function tokenSpace(state: TokenVisualState, grid: GridConfig): CuboidBounds {
  const doc = state.document;
  return {
    ...mechanicalTokenBounds(state.renderX, state.renderY, doc.width, doc.height, grid),
    elevation: doc.elevation,
    depth: doc.depth,
  };
}

/**
 * PF2e edge-to-edge distance between two tokens in 3D (`measureDistanceCuboid`, tiny tokens take a whole square).
 * With `reach`, the result is meant to be compared with that reach (10 feet covers 2 squares diagonally).
 */
export function computeTokenDistanceUnits(
  a: TokenVisualState,
  b: TokenVisualState,
  grid: GridConfig,
  reach?: number,
): number {
  return measureCuboidDistance(tokenSpace(a, grid), tokenSpace(b, grid), grid, reach);
}

/** Foundry `lineSegmentIntersects`: touching an end point counts, a collinear segment does not. */
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const orient = (p: Point, q: Point, r: Point): number =>
    (p.y - r.y) * (q.x - r.x) - (p.x - r.x) * (q.y - r.y);
  const abc = orient(a, b, c);
  const abd = orient(a, b, d);
  if (abc === 0 && abd === 0) return false;
  return abc * abd <= 0 && orient(c, d, a) * orient(c, d, b) <= 0;
}

/**
 * PF2e `onOppositeSides`: the line between the flankers' centers crosses opposite sides (or corners) of the target.
 */
export function areTokensOnOppositeSides(
  flankerA: TokenVisualState,
  flankerB: TokenVisualState,
  target: TokenVisualState,
  grid: GridConfig,
): boolean {
  const centerOf = (t: TokenVisualState): Point => {
    const s = tokenSpace(t, grid);
    return { x: s.x + s.w * 0.5, y: s.y + s.h * 0.5 };
  };
  const a = centerOf(flankerA);
  const b = centerOf(flankerB);
  const t = tokenSpace(target, grid);
  const nw = { x: t.x, y: t.y };
  const ne = { x: t.x + t.w, y: t.y };
  const sw = { x: t.x, y: t.y + t.h };
  const se = { x: t.x + t.w, y: t.y + t.h };
  const crosses = (c: Point, d: Point): boolean => segmentsIntersect(a, b, c, d);
  return (crosses(nw, sw) && crosses(ne, se)) || (crosses(nw, ne) && crosses(sw, se));
}

export interface FlankingPairOptions {
  tokens: readonly TokenVisualState[];
  grid: GridConfig;
  targetIds: readonly string[];
  /** Tokens the highlight is drawn for (selected or own). */
  isActor: (token: TokenVisualState) => boolean;
  /** Attack reach in scene units; `null` = cannot flank. */
  reachOf: (token: TokenVisualState) => number | null;
}

/** Pairs of tokens flanking a target (`buddiesFlanking`); every pair is listed once per target. */
export function findFlankingPairs(
  options: FlankingPairOptions,
): Array<{ from: TokenVisualState; to: TokenVisualState; targetId: string }> {
  const { tokens, grid, targetIds, isActor, reachOf } = options;
  const pairs: Array<{ from: TokenVisualState; to: TokenVisualState; targetId: string }> = [];
  for (const targetId of targetIds) {
    const target = tokens.find((t) => t.id === targetId);
    if (!target || target.document.hidden) continue;
    const flankers = tokens.filter((t) => {
      if (t.id === targetId || t.document.hidden || t.document.disposition === 'secret')
        return false;
      if (t.document.disposition === target.document.disposition) return false;
      const reach = reachOf(t);
      return reach !== null && computeTokenDistanceUnits(t, target, grid, reach) <= reach;
    });
    for (let i = 0; i < flankers.length; i++) {
      for (let j = i + 1; j < flankers.length; j++) {
        const a = flankers[i]!;
        const b = flankers[j]!;
        if (a.document.disposition !== b.document.disposition) continue;
        if (!isActor(a) && !isActor(b)) continue;
        if (!areTokensOnOppositeSides(a, b, target, grid)) continue;
        pairs.push(isActor(a) ? { from: a, to: b, targetId } : { from: b, to: a, targetId });
      }
    }
  }
  return pairs;
}

/**
 * PixiJS v8 Renderer mounted on Layer 14 (`interface`) for:
 * 1. Canonical PF2e `FlankingHighlightRenderer` (`Alt` held + targeted enemy -> orange double-stroke buddy lines + rotated label)
 * 2. Canonical PF2e Hover Distance Line + 3D 5-10-5 pill (`pf2e-hud` `tooltip.distance` & `tooltip.draw` thickness)
 * Strictly on-demand (zero idle GPU cost!).
 */
export class FlankingAndDistanceRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly distancePillBg: Graphics;
  private readonly distanceText: Text;
  private readonly flankLabels: Text[] = [];

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-flank-distance-overlay';

    this.graphics = new Graphics();
    this.distancePillBg = new Graphics();
    this.distanceText = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 12,
        fontWeight: '700',
        fill: 0xf4eee0,
        stroke: { color: 0x0e0f12, width: 3 },
      },
    });
    this.distanceText.anchor.set(0.5, 0.5);
    this.distanceText.visible = false;

    this.view.addChild(this.graphics, this.distancePillBg, this.distanceText);
  }

  render(opts: {
    flankingLines: readonly FlankingLineSegment[];
    hoverDistance: HoverDistanceRenderInput | null;
    zoomIndependentScale: number;
    /** Unit shown when the grid of the scene names none. */
    defaultUnits?: string;
  }): void {
    const g = this.graphics;
    g.clear();
    this.distancePillBg.clear();
    this.distanceText.visible = false;

    const uiScale = clamp(opts.zoomIndependentScale, 0.6, 2.2);

    // 1. PF2e Flanking Highlight lines (`0xFF9829` Controlled Orange, black casing, endpoint circles, rotated label)
    const lineColor = 0xff9829;
    const thick = clamp(3 * uiScale, 2, 6);
    const outer = Math.round(thick * 1.6);
    const dotR = Math.round(thick * 2);

    for (let i = 0; i < opts.flankingLines.length; i++) {
      const seg = opts.flankingLines[i]!;
      g.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      g.stroke({ color: 0x000000, width: outer, alpha: 0.55 });

      g.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      g.stroke({ color: lineColor, width: thick, alpha: 0.72 });

      g.circle(seg.from.x, seg.from.y, dotR);
      g.fill({ color: lineColor, alpha: 0.95 });
      g.stroke({ color: 0x000000, width: 1.5 * uiScale, alpha: 0.9 });

      g.circle(seg.to.x, seg.to.y, dotR);
      g.fill({ color: lineColor, alpha: 0.95 });
      g.stroke({ color: 0x000000, width: 1.5 * uiScale, alpha: 0.9 });

      let labelObj = this.flankLabels[i];
      if (!labelObj) {
        labelObj = new Text({
          text: seg.label,
          resolution: 2,
          style: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 18,
            fontWeight: '800',
            fill: lineColor,
            stroke: { color: 0x000000, width: 4, join: 'round' },
          },
        });
        labelObj.anchor.set(0.5, 0.5);
        this.flankLabels.push(labelObj);
        this.view.addChild(labelObj);
      }

      const vx = seg.to.x - seg.from.x;
      const vy = seg.to.y - seg.from.y;
      const len = Math.max(1, Math.hypot(vx, vy));
      const px = vx <= -vx ? -vy : vy;
      const py = vx <= -vx ? vx : -vx;
      const offset = 20 * uiScale;
      labelObj.text = seg.label;
      labelObj.x = (seg.from.x + seg.to.x) * 0.5 + (px / len) * offset;
      labelObj.y = (seg.from.y + seg.to.y) * 0.5 + (py / len) * offset;
      let rot = Math.atan2(vy, vx);
      if (rot > Math.PI * 0.5) rot -= Math.PI;
      else if (rot < -Math.PI * 0.5) rot += Math.PI;
      labelObj.rotation = rot;
      labelObj.scale.set(uiScale);
      labelObj.visible = true;
    }

    for (let i = opts.flankingLines.length; i < this.flankLabels.length; i++) {
      this.flankLabels[i]!.visible = false;
    }

    // 2. PF2e Hover Distance Line + Pill
    const hd = opts.hoverDistance;
    if (hd && hd.distanceUnits > 0) {
      const ax = hd.fromToken.renderX + hd.fromToken.footprint.widthPx * 0.5;
      const ay = hd.fromToken.renderY + hd.fromToken.footprint.heightPx * 0.5;
      const bx = hd.toToken.renderX + hd.toToken.footprint.widthPx * 0.5;
      const by = hd.toToken.renderY + hd.toToken.footprint.heightPx * 0.5;
      const w = (hd.lineWidth ?? 2) * uiScale;

      if (hd.showLine !== false && w > 0) {
        const dx = bx - ax;
        const dy = by - ay;
        const totalLen = Math.hypot(dx, dy);
        if (totalLen > 8) {
          const dashLen = 10 * uiScale;
          const gapLen = 6 * uiScale;
          const ux = dx / totalLen;
          const uy = dy / totalLen;
          for (let d = 0; d < totalLen; d += dashLen + gapLen) {
            const dEnd = Math.min(totalLen, d + dashLen);
            g.moveTo(ax + ux * d, ay + uy * d).lineTo(ax + ux * dEnd, ay + uy * dEnd);
          }
          g.stroke({ color: 0x0b0b0e, width: w + 2 * uiScale, alpha: 0.55 });
          for (let d = 0; d < totalLen; d += dashLen + gapLen) {
            const dEnd = Math.min(totalLen, d + dashLen);
            g.moveTo(ax + ux * d, ay + uy * d).lineTo(ax + ux * dEnd, ay + uy * dEnd);
          }
          g.stroke({ color: 0xc9b07a, width: w, alpha: 0.9 });
        }
      }

      if (hd.showLabel !== false) {
        const units = hd.grid.units || opts.defaultUnits || '';
        const label = `${hd.distanceUnits} ${units}`.trimEnd();
        this.distanceText.text = label;
        this.distanceText.scale.set(uiScale);
        const px = bx;
        const py = hd.toToken.renderY - 18 * uiScale;
        this.distanceText.x = px;
        this.distanceText.y = py;
        this.distanceText.visible = true;

        const padX = 7 * uiScale;
        const padY = 3 * uiScale;
        const bw = Math.max(38 * uiScale, this.distanceText.width + padX * 2);
        const bh = Math.max(18 * uiScale, this.distanceText.height + padY * 2);
        this.distancePillBg.roundRect(px - bw * 0.5, py - bh * 0.5, bw, bh, 5 * uiScale);
        this.distancePillBg.fill({ color: 0x14151a, alpha: 0.92 });
        this.distancePillBg.stroke({ color: 0xc9b07a, width: 1.2 * uiScale, alpha: 0.85 });
      }
    }
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
