import { Container, Graphics, Text } from 'pixi.js';
import { clamp, parseHexColor, type Point } from '../math/index.js';
import { rulerLabel, type MeasuredRulerPath, type RemoteRuler } from './smartRuler.js';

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
  private readonly remoteLabels: Text[] = [];

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-smart-ruler';

    this.graphics = new Graphics();
    this.labelText = this.makeLabel();
    this.view.addChild(this.graphics, this.labelText);
  }

  private makeLabel(): Text {
    const label = new Text({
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
    label.anchor.set(0.5, 1);
    return label;
  }

  private placeLabel(label: Text, text: string, at: Point, uiScale: number): void {
    label.text = text;
    label.position.set(at.x, at.y - 14 * uiScale);
    label.scale.set(uiScale);
    label.visible = true;
  }

  /** Rulers of the others, in the colours of their users. */
  private renderRemote(rulers: readonly RemoteRuler[], uiScale: number): void {
    const lineW = 4 * uiScale;
    let used = 0;
    for (const { waypoints, color: userColor, label: text } of rulers) {
      const [start, ...rest] = waypoints;
      const end = rest.at(-1);
      if (!start || !end) continue;
      const color = parseHexColor(userColor, 0x5cc8ff);
      for (const [width, tint, alpha] of [
        [lineW + 2 * uiScale, 0x0b0b0e, 0.55],
        [lineW * 0.8, color, 0.85],
      ] as const) {
        this.graphics.moveTo(start.x, start.y);
        for (const point of rest) this.graphics.lineTo(point.x, point.y);
        this.graphics.stroke({ color: tint, width, alpha });
      }
      for (const point of waypoints) {
        this.graphics.circle(point.x, point.y, 4.5 * uiScale);
        this.graphics.fill({ color: 0x1c1c1e, alpha: 0.85 });
        this.graphics.stroke({ color, width: 2 * uiScale, alpha: 0.85 });
      }
      let label = this.remoteLabels[used];
      if (!label) {
        label = this.makeLabel();
        this.remoteLabels.push(label);
        this.view.addChild(label);
      }
      used += 1;
      this.placeLabel(label, text, end, uiScale);
    }
    for (const label of this.remoteLabels.slice(used)) label.visible = false;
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
    remoteRulers: readonly RemoteRuler[],
    zoomIndependentScale: number,
    extras: RulerRenderExtras = {},
  ): void {
    this.graphics.clear();
    const uiScale = clamp(zoomIndependentScale, 0.6, 2.5);
    const lineW = 4 * uiScale;
    const dotR = 5.5 * uiScale;
    let usedBadges = 0;

    // 1. Rulers of the others
    this.renderRemote(remoteRulers, uiScale);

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
      this.graphics.stroke({
        color: 0x0b0b0e,
        width: lineW + 2 * uiScale,
        alpha: alphaScale * 0.65,
      });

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
      if (
        seg.to.elevation !== seg.from.elevation ||
        (sIdx === measured.segments.length - 1 && seg.to.elevation !== 0)
      ) {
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
    const modePrefix = extras.movementActionLabel ? `${extras.movementActionLabel} · ` : '';
    const stealthSuffix =
      extras.hiddenRuler && extras.hiddenLabel ? ` (${extras.hiddenLabel})` : '';
    const text = `${modePrefix}${rulerLabel(measured)}${terrainSuffix}${stealthSuffix}`;
    this.placeLabel(this.labelText, text, end, uiScale);
    this.labelText.alpha = extras.hiddenRuler ? 0.72 : 1;
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
