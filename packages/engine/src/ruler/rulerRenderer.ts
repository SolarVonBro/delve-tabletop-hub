import { Container, Graphics, Text } from 'pixi.js';
import { clamp, parseHexColor } from '../math/index.js';
import type { MeasuredRulerPath, RulerBroadcastPayload } from './smartRuler.js';

export interface RulerRenderExtras {
  movementActionLabel?: string | null;
  hiddenRuler?: boolean;
  /** Translated suffixes: difficult terrain on the path, ruler hidden from the others. */
  difficultTerrainLabel?: string;
  hiddenLabel?: string;
}

/**
 * PixiJS v8 Smart Drag Ruler Renderer on Layer 14 (`interface`).
 * Draws Foundry v13 + PF2e Drag Ruler paths:
 * - PF2e action-color segmented paths with `1A`/`2A`/`3A` action markers at speed boundary transitions
 * - Waypoint circles & elevation delta labels (`+10 фт`)
 * - Movement Action tag (`Шаг`/`Полёт`/`Лазание` etc.) & `Alt`-hidden stealth styling
 * - Remote players' live rulers
 */
export class RulerLayerRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly labelText: Text;
  private readonly badgePool: Text[] = [];

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-smart-ruler';

    this.graphics = new Graphics();
    this.labelText = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '700',
        fill: 0xe6e4e0,
        stroke: { color: 0x141416, width: 3.5, join: 'round' },
      },
    });
    this.labelText.anchor.set(0.5, 1);
    this.view.addChild(this.graphics, this.labelText);
  }

  private getPooledBadge(index: number): Text {
    let badge = this.badgePool[index];
    if (!badge) {
      badge = new Text({
        text: '',
        resolution: 2,
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 11,
          fontWeight: '800',
          fill: 0xf4eee0,
          stroke: { color: 0x111216, width: 3, join: 'round' },
        },
      });
      badge.anchor.set(0.5, 0.5);
      this.badgePool.push(badge);
      this.view.addChild(badge);
    }
    return badge;
  }

  render(
    measured: MeasuredRulerPath | null,
    remoteRulers: readonly RulerBroadcastPayload[],
    zoomIndependentScale: number,
    extras: RulerRenderExtras = {},
  ): void {
    this.graphics.clear();
    const uiScale = clamp(zoomIndependentScale, 0.6, 2.5);
    const lineW = 4 * uiScale;
    const dotR = 5.5 * uiScale;
    let usedBadges = 0;

    // 1. Render remote players' live rulers
    for (const remote of remoteRulers) {
      if (!remote.active || remote.waypoints.length < 2) continue;
      const color = parseHexColor(remote.userColor, 0x5cc8ff);
      this.graphics.moveTo(remote.waypoints[0]!.x, remote.waypoints[0]!.y);
      for (let i = 1; i < remote.waypoints.length; i++) {
        this.graphics.lineTo(remote.waypoints[i]!.x, remote.waypoints[i]!.y);
      }
      this.graphics.stroke({ color, width: lineW * 0.8, alpha: 0.7 });
    }

    // 2. Render local color-coded PF2e action-band ruler
    if (!measured || measured.segments.length === 0) {
      this.labelText.visible = false;
      for (const b of this.badgePool) b.visible = false;
      return;
    }

    const fullAlpha = extras.hiddenRuler ? 0.5 : 0.95;
    let prevActions = 0;

    for (let sIdx = 0; sIdx < measured.segments.length; sIdx++) {
      const seg = measured.segments[sIdx]!;
      const color = parseHexColor(seg.color, 0xc9b07a);
      // What was walked before stays in the background
      const alphaScale = seg.passed ? fullAlpha * 0.5 : fullAlpha;
      if (seg.free) {
        this.graphics.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
        this.graphics.stroke({ color: 0xe6e4e0, width: lineW * 0.35, alpha: alphaScale * 0.6 });
        continue;
      }

      // Dark outer casing for crisp visibility over bright maps
      this.graphics.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      this.graphics.stroke({ color: 0x0b0b0e, width: lineW + 2 * uiScale, alpha: alphaScale * 0.65 });

      this.graphics.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      this.graphics.stroke({ color, width: lineW, alpha: alphaScale });

      this.graphics.circle(seg.to.x, seg.to.y, dotR);
      this.graphics.fill({ color: 0x1c1c1e, alpha: alphaScale });
      this.graphics.stroke({ color, width: 2 * uiScale, alpha: alphaScale });

      // Action-cost transition badge (1A / 2A / 3A / >3A) when crossing a Stride speed boundary
      if (seg.actionCount > prevActions && seg.actionCount > 0) {
        const badgeR = 11 * uiScale;
        const bx = (seg.from.x + seg.to.x) * 0.5;
        const by = (seg.from.y + seg.to.y) * 0.5;
        this.graphics.circle(bx, by, badgeR);
        this.graphics.fill({ color: 0x14151a, alpha: 0.92 });
        this.graphics.stroke({ color, width: 1.8 * uiScale, alpha: 0.95 });

        const badge = this.getPooledBadge(usedBadges++);
        badge.text = seg.actionCount <= 3 ? `${seg.actionCount}A` : '3+';
        badge.style.fill = color;
        badge.x = bx;
        badge.y = by;
        badge.scale.set(uiScale);
        badge.visible = true;
        prevActions = seg.actionCount;
      }

      // Waypoint elevation badge when vertical elevation changes
      if (seg.to.elevation !== seg.from.elevation || (sIdx === measured.segments.length - 1 && seg.to.elevation !== 0)) {
        const elevBadge = this.getPooledBadge(usedBadges++);
        const sign = seg.to.elevation > 0 ? '+' : '';
        elevBadge.text = `${sign}${seg.to.elevation} ${measured.units}`;
        elevBadge.style.fill = 0xc9b07a;
        elevBadge.x = seg.to.x;
        elevBadge.y = seg.to.y + 15 * uiScale;
        elevBadge.scale.set(uiScale);
        elevBadge.visible = true;
      }
    }

    for (let i = usedBadges; i < this.badgePool.length; i++) {
      this.badgePool[i]!.visible = false;
    }

    const start = measured.segments[0]!.from;
    this.graphics.circle(start.x, start.y, dotR * 0.9);
    this.graphics.fill({ color: 0xc9b07a, alpha: fullAlpha });

    const end = measured.segments[measured.segments.length - 1]!.to;
    const terrainSuffix = 
      measured.hasDifficultTerrain && extras.difficultTerrainLabel
        ? ` · ${extras.difficultTerrainLabel}`
        : '';
    const actionSuffix =
      measured.actionsRequired > 0
        ? measured.finalBand === 'unreachable'
          ? ` · >3A`
          : ` · ${measured.actionsRequired}A`
        : '';
    const modePrefix = extras.movementActionLabel ? `${extras.movementActionLabel} · ` : '';
    const stealthSuffix = 
      extras.hiddenRuler && extras.hiddenLabel ? ` (${extras.hiddenLabel})` : '';
    // The part after the last waypoint, as on the ruler of Foundry v13
    const { totalDistance, legDistance } = measured;
    const legSuffix = legDistance > 0 && legDistance !== totalDistance ? ` (+${legDistance})` : '';
    this.labelText.text = `${modePrefix}${totalDistance} ${measured.units}${legSuffix}${actionSuffix}${terrainSuffix}${stealthSuffix}`;
    this.labelText.x = end.x;
    this.labelText.y = end.y - 14 * uiScale;
    this.labelText.scale.set(uiScale);
    this.labelText.alpha = extras.hiddenRuler ? 0.72 : 1;
    this.labelText.visible = true;
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
