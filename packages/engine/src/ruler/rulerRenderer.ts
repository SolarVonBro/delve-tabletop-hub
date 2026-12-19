import { Container, Graphics, Text } from 'pixi.js';
import { clamp, parseHexColor } from '../math/index.js';
import type { MeasuredRulerPath, RulerBroadcastPayload } from './smartRuler.js';

/**
 * PixiJS v8 Smart Drag Ruler Renderer on Layer 14 (`interface`).
 * Draws PF2e action-color segmented paths, waypoint markers, remote players' rulers,
 * and a crisp zoom-independent distance + action cost pill!
 */
export class RulerLayerRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly labelText: Text;

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-smart-ruler';

    this.graphics = new Graphics();
    this.labelText = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '700',
        fill: 0xe6e4e0,
        stroke: { color: 0x141416, width: 3.5 },
      },
    });
    this.labelText.anchor.set(0.5, 1);
    this.view.addChild(this.graphics, this.labelText);
  }

  render(
    measured: MeasuredRulerPath | null,
    remoteRulers: readonly RulerBroadcastPayload[],
    zoomIndependentScale: number,
  ): void {
    this.graphics.clear();
    const uiScale = clamp(zoomIndependentScale, 0.6, 2.5);
    const lineW = 4 * uiScale;
    const dotR = 5.5 * uiScale;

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
      return;
    }

    for (const seg of measured.segments) {
      const color = parseHexColor(seg.color, 0xc9b07a);
      this.graphics.moveTo(seg.from.x, seg.from.y).lineTo(seg.to.x, seg.to.y);
      this.graphics.stroke({ color, width: lineW, alpha: 0.95 });

      this.graphics.circle(seg.to.x, seg.to.y, dotR);
      this.graphics.fill({ color: 0x1c1c1e, alpha: 0.95 });
      this.graphics.stroke({ color, width: 2 * uiScale, alpha: 0.95 });
    }

    const start = measured.segments[0]!.from;
    this.graphics.circle(start.x, start.y, dotR * 0.9);
    this.graphics.fill({ color: 0xc9b07a, alpha: 0.95 });

    const end = measured.segments[measured.segments.length - 1]!.to;
    const terrainSuffix = measured.hasDifficultTerrain ? ' · Трудн.' : '';
    const actionSuffix =
      measured.actionsRequired > 0
        ? measured.finalBand === 'unreachable'
          ? ` · >3 д.`
          : ` · ${measured.actionsRequired} д.`
        : '';
    this.labelText.text = `${measured.totalDistance} ${measured.units}${actionSuffix}${terrainSuffix}`;
    this.labelText.x = end.x;
    this.labelText.y = end.y - 12 * uiScale;
    this.labelText.scale.set(uiScale);
    this.labelText.visible = true;
  }

  destroy(): void {
    this.view.destroy({ children: true });
  }
}
