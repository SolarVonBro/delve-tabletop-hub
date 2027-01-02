import { Container, Graphics, Text } from 'pixi.js';
import type { AmbientSoundDocument } from '@delve/shared';
import type { GridConfig } from '../grid/index.js';
import { clamp, type Point } from '../math/index.js';

/**
 * PixiJS v8 Positional AmbientSound Layer Renderer (GM-only control pins + radius preview).
 */
export class SoundLayerRenderer {
  public readonly view: Container;
  private readonly graphics: Graphics;
  private readonly labels = new Map<string, Text>();

  constructor() {
    this.view = new Container();
    this.view.label = 'delve-ambient-sounds';
    this.graphics = new Graphics();
    this.view.addChild(this.graphics);
  }

  hitTestSound(
    sounds: readonly AmbientSoundDocument[],
    worldPoint: Point,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): AmbientSoundDocument | null {
    if (!options.isGm) return null;
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const hitRadius = 18 * scale;
    for (let i = sounds.length - 1; i >= 0; i--) {
      const snd = sounds[i]!;
      if (Math.hypot(worldPoint.x - snd.x, worldPoint.y - snd.y) <= hitRadius) {
        return snd;
      }
    }
    return null;
  }

  /**
   * Hit-tests the draggable East-rim radius handle of the selected AmbientSound on the Sounds layer.
   */
  hitTestSoundRadiusHandle(
    sounds: readonly AmbientSoundDocument[],
    selectedSoundId: string | null,
    worldPoint: Point,
    grid: GridConfig,
    options: { isGm: boolean; zoomIndependentScale: number },
  ): AmbientSoundDocument | null {
    if (!options.isGm || !selectedSoundId) return null;
    const snd = sounds.find((s) => s.id === selectedSoundId);
    if (!snd) return null;
    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const pxPerUnit = grid.size / Math.max(0.1, grid.distance);
    const radiusPx = Math.max(24, snd.radius * pxPerUnit);
    const hx = snd.x + radiusPx;
    const hy = snd.y;
    return Math.hypot(worldPoint.x - hx, worldPoint.y - hy) <= 13 * scale ? snd : null;
  }

  render(
    sounds: readonly AmbientSoundDocument[],
    grid: GridConfig,
    options: {
      isGm: boolean;
      showSoundControls: boolean;
      selectedIds: ReadonlySet<string>;
      activeElevation?: number | null;
      /** How far the sounds that walls hold back reach. */
      fields: ReadonlyMap<string, Float32Array>;
      isOn: (sound: AmbientSoundDocument) => boolean;
      zoomIndependentScale: number;
    },
  ): void {
    this.graphics.clear();
    const activeIds = new Set<string>();

    if (!options.isGm || !options.showSoundControls) {
      for (const lbl of this.labels.values()) lbl.visible = false;
      return;
    }

    const scale = clamp(options.zoomIndependentScale, 0.5, 2.5);
    const pxPerUnit = grid.size / Math.max(0.1, grid.distance);

    for (const snd of sounds) {
      if (
        options.activeElevation !== undefined &&
        options.activeElevation !== null &&
        Math.abs(snd.elevation - options.activeElevation) > 10
      ) {
        continue;
      }
      activeIds.add(snd.id);
      const selected = options.selectedIds.has(snd.id);
      const radiusPx = Math.max(12, snd.radius * pxPerUnit);
      // Switched off, or with nothing to play
      const silent = snd.hidden || !snd.path;
      const color = silent ? 0xd0685c : 0x82aee0;

      const field = snd.walls ? options.fields.get(snd.id) : undefined;
      if (field) this.graphics.poly([...field], true);
      else this.graphics.circle(snd.x, snd.y, radiusPx);
      this.graphics.fill({ color, alpha: selected ? 0.14 : 0.07 });
      this.graphics.stroke({
        color,
        width: (selected ? 2.5 : 1.5) * scale,
        alpha: selected ? 0.9 : 0.55,
      });

      // Draggable East-rim radius handle on selected sound
      if (selected) {
        const handleX = snd.x + Math.max(24, radiusPx);
        this.graphics.circle(handleX, snd.y, 6.5 * scale);
        this.graphics.fill({ color: 0x1c1c1e, alpha: 0.95 });
        this.graphics.stroke({ color: 0xc9b07a, width: 2 * scale, alpha: 0.98 });
      }

      // Center speaker badge
      const pinR = 12 * scale;
      this.graphics.circle(snd.x, snd.y, pinR);
      this.graphics.fill({ color: 0x1c1c1e, alpha: snd.hidden ? 0.6 : 0.92 });
      this.graphics.stroke({
        color: selected ? 0xc9b07a : color,
        width: (selected ? 3 : 2) * scale,
        alpha: 0.95,
      });

      this.drawSpeaker(snd, pinR, selected && !silent ? 0xc9b07a : color, options.isOn(snd));

      const caption = snd.path ? snd.path.split('/').pop() || `${snd.radius}` : `${snd.radius}`;
      let label = this.labels.get(snd.id);
      if (!label) {
        label = new Text({
          text: caption,
          style: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 11,
            fontWeight: '600',
            fill: 0xe6e4e0,
            stroke: { color: 0x141416, width: 3 },
          },
        });
        label.anchor.set(0.5, 1);
        this.labels.set(snd.id, label);
        this.view.addChild(label);
      }
      label.text = caption;
      label.x = snd.x;
      label.y = snd.y - pinR - 4 * scale;
      label.scale.set(scale);
      label.visible = true;
    }

    for (const [id, label] of this.labels.entries()) {
      if (!activeIds.has(id)) {
        this.view.removeChild(label);
        label.destroy();
        this.labels.delete(id);
      }
    }
  }

  /** A loudspeaker; crossed out while the sound does not play. */
  private drawSpeaker({ x, y }: Point, pinR: number, color: number, on: boolean): void {
    const at = (dx: number, dy: number): [number, number] => [x + dx * pinR, y + dy * pinR];
    const line = { color, width: pinR * 0.14, cap: 'round' as const };
    this.graphics
      .poly(
        [
          ...at(-0.62, -0.2),
          ...at(-0.36, -0.2),
          ...at(-0.02, -0.5),
          ...at(-0.02, 0.5),
          ...at(-0.36, 0.2),
          ...at(-0.62, 0.2),
        ],
        true,
      )
      .fill({ color });
    if (on) {
      for (const radius of [0.3, 0.58]) {
        this.graphics
          .moveTo(...at(0.06 + radius * Math.cos(0.8), -radius * Math.sin(0.8)))
          .arc(...at(0.06, 0), radius * pinR, -0.8, 0.8)
          .stroke(line);
      }
    } else {
      this.graphics
        .moveTo(...at(0.22, -0.2))
        .lineTo(...at(0.62, 0.2))
        .moveTo(...at(0.62, -0.2))
        .lineTo(...at(0.22, 0.2))
        .stroke(line);
    }
  }

  destroy(): void {
    for (const label of this.labels.values()) {
      this.view.removeChild(label);
      label.destroy();
    }
    this.labels.clear();
    this.view.destroy({ children: true });
  }
}
