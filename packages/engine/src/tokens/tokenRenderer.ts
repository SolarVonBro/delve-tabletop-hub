import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { TokenDocument } from '@delve/shared';
import {
  clamp,
  parseHexColor,
  type Bounds,
  type Rect,
  boundsIntersectsRect,
} from '../math/index.js';
import {
  computeStatusIconLayout,
  resolveDisplayVisibility,
  type StatusIconLayout,
  type TokenVisualState,
} from './tokenManager.js';

const DISPOSITION_COLORS: Record<TokenDocument['disposition'], number> = {
  friendly: 0x5fb878,
  neutral: 0xc9b07a,
  hostile: 0xd96b6b,
  secret: 0x9b82d6,
};

interface TokenDisplayNode {
  root: Container;
  body: Graphics;
  sprite: Sprite | null;
  videoEl: HTMLVideoElement | null;
  bars: Graphics;
  statuses: Graphics;
  overlay: Graphics;
  nameText: Text;
  elevationText: Text;
  lastSrc: string;
}

export interface TokenRendererSyncOptions {
  tokens: readonly TokenVisualState[];
  visibleBounds: Bounds;
  zoomIndependentScale: number;
  isGm: boolean;
  ownerTokenIds?: ReadonlySet<string>;
  statusLayout: StatusIconLayout;
  marqueeRect: Rect | null;
}

/**
 * PixiJS v8 Token Layer Renderer:
 * - Viewport-culled token display objects (off-screen tokens stay hidden, saving GPU draw calls)
 * - Disposition borders & dynamic ring styling
 * - Resource bars (up to 3 bars + Temp HP + Shield overlay segments)
 * - Zoom-independent nameplates & elevation badges
 * - Status icon grid or radial arc rendering
 * - Multi-user colored targeting reticles & box marquee selection overlay
 * - WebM video token playback in ultra/balanced and static freeze-frame in eco!
 */
export class TokenLayerRenderer {
  public readonly tokensLayer: Container;
  public readonly interfaceOverlay: Graphics;

  private readonly nodes = new Map<string, TokenDisplayNode>();
  private renderedVisibleCount = 0;

  constructor() {
    this.tokensLayer = new Container();
    this.tokensLayer.label = 'delve-tokens-container';
    this.tokensLayer.sortableChildren = true;

    this.interfaceOverlay = new Graphics();
    this.interfaceOverlay.label = 'delve-selection-marquee';
  }

  get visibleRenderedTokens(): number {
    return this.renderedVisibleCount;
  }

  sync(opts: TokenRendererSyncOptions): void {
    const activeIds = new Set<string>();
    let visibleCount = 0;
    let zIndex = 0;

    for (const state of opts.tokens) {
      activeIds.add(state.id);
      let node = this.nodes.get(state.id);
      if (!node) {
        node = this.createNode(state);
        this.nodes.set(state.id, node);
        this.tokensLayer.addChild(node.root);
      }

      const inViewport = boundsIntersectsRect(opts.visibleBounds, state.footprint.boundingRect);
      node.root.visible = inViewport;
      if (!inViewport) {
        // Pause video decode for off-screen video tokens too!
        if (node.videoEl && !node.videoEl.paused) {
          node.videoEl.pause();
        }
        continue;
      }

      visibleCount += 1;
      node.root.x = state.renderX;
      node.root.y = state.renderY;
      node.root.zIndex = zIndex++;
      node.root.alpha = state.document.hidden ? state.document.alpha * 0.45 : state.document.alpha;

      this.syncVideoOrTexture(node, state);
      this.drawTokenBody(node, state);
      this.drawResourceBars(node, state, opts);
      this.drawStatusIcons(node, state, opts.statusLayout);
      this.drawSelectionAndTargets(node, state, opts.zoomIndependentScale);
      this.syncLabels(node, state, opts);
    }

    // Destroy display objects for removed tokens
    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        this.destroyNode(node);
        this.nodes.delete(id);
      }
    }

    this.drawMarquee(opts.marqueeRect, opts.zoomIndependentScale);
    this.renderedVisibleCount = visibleCount;
  }

  private createNode(state: TokenVisualState): TokenDisplayNode {
    const root = new Container();
    root.label = `token-${state.id}`;

    const body = new Graphics();
    const bars = new Graphics();
    const statuses = new Graphics();
    const overlay = new Graphics();

    const nameText = new Text({
      text: state.document.name,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '600',
        fill: 0xe6e4e0,
        stroke: { color: 0x141416, width: 3 },
      },
    });
    nameText.anchor.set(0.5, 0);

    const elevationText = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 11,
        fontWeight: '700',
        fill: 0xc9b07a,
        stroke: { color: 0x141416, width: 3 },
      },
    });
    elevationText.anchor.set(1, 0);

    root.addChild(body, bars, statuses, overlay, nameText, elevationText);

    return {
      root,
      body,
      sprite: null,
      videoEl: null,
      bars,
      statuses,
      overlay,
      nameText,
      elevationText,
      lastSrc: '',
    };
  }

  private syncVideoOrTexture(node: TokenDisplayNode, state: TokenVisualState): void {
    const src = state.document.texture.src;
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;

    if (src !== node.lastSrc) {
      node.lastSrc = src;
      if (node.videoEl) {
        node.videoEl.pause();
        node.videoEl.removeAttribute('src');
        node.videoEl = null;
      }
      if (node.sprite) {
        node.root.removeChild(node.sprite);
        node.sprite.destroy({ texture: false });
        node.sprite = null;
      }

      if (src && typeof document !== 'undefined') {
        if (state.isVideo) {
          const video = document.createElement('video');
          video.src = src;
          video.loop = true;
          video.muted = true;
          video.playsInline = true;
          video.crossOrigin = 'anonymous';
          node.videoEl = video;
          const tex = Texture.from(video);
          const sprite = new Sprite(tex);
          sprite.anchor.set(0.5);
          node.sprite = sprite;
          node.root.addChildAt(sprite, 1);
        } else {
          const sprite = Sprite.from(src);
          sprite.anchor.set(0.5);
          node.sprite = sprite;
          node.root.addChildAt(sprite, 1);
        }
      }
    }

    if (node.videoEl) {
      if (state.videoPolicy === 'play') {
        if (node.videoEl.paused) {
          void node.videoEl.play().catch(() => {});
        }
      } else {
        // Eco preset: freeze WebM video tokens on frame 0 to save GPU/CPU decode
        if (!node.videoEl.paused) {
          node.videoEl.pause();
        }
      }
    }

    if (node.sprite) {
      node.sprite.x = w * 0.5;
      node.sprite.y = h * 0.5;
      node.sprite.width = w * Math.abs(state.document.texture.scaleX);
      node.sprite.height = h * Math.abs(state.document.texture.scaleY);
      node.sprite.scale.x =
        Math.abs(node.sprite.scale.x) * (state.document.texture.scaleX < 0 ? -1 : 1);
      node.sprite.scale.y =
        Math.abs(node.sprite.scale.y) * (state.document.texture.scaleY < 0 ? -1 : 1);
      node.sprite.angle = state.renderRotation;
    }
  }

  private drawTokenBody(node: TokenDisplayNode, state: TokenVisualState): void {
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.45;
    const dispColor = DISPOSITION_COLORS[state.document.disposition];
    const ringColor = state.document.ring.enabled
      ? parseHexColor(state.document.ring.ringColor, dispColor)
      : dispColor;
    const bgColor = state.document.ring.enabled
      ? parseHexColor(state.document.ring.backgroundColor, 0x242427)
      : 0x242427;

    const g = node.body;
    g.clear();

    // Base token disc / ring
    g.circle(cx, cy, r);
    g.fill({ color: bgColor, alpha: 0.92 });
    g.stroke({ color: ringColor, width: Math.max(2.5, r * 0.09), alpha: 0.95 });

    // Subtle brass inner bevel when dynamic ring is enabled
    if (state.document.ring.enabled) {
      g.circle(cx, cy, r * 0.84);
      g.stroke({ color: 0xc9b07a, width: 1.5, alpha: 0.5 });
    }

    // Orientation pointer notch showing facing angle when rotated or unlocked
    if (!state.document.lockRotation) {
      const rad = ((state.renderRotation - 90) * Math.PI) / 180;
      const tipX = cx + Math.cos(rad) * (r + 5);
      const tipY = cy + Math.sin(rad) * (r + 5);
      const baseLeftX = cx + Math.cos(rad - 0.16) * (r - 2);
      const baseLeftY = cy + Math.sin(rad - 0.16) * (r - 2);
      const baseRightX = cx + Math.cos(rad + 0.16) * (r - 2);
      const baseRightY = cy + Math.sin(rad + 0.16) * (r - 2);
      g.poly([tipX, tipY, baseLeftX, baseLeftY, baseRightX, baseRightY]);
      g.fill({ color: ringColor, alpha: 0.9 });
    }
  }

  private drawResourceBars(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
  ): void {
    const g = node.bars;
    g.clear();
    if (state.resources.length === 0) return;

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const barW = Math.max(28, w - 8);
    const barH = 6;
    const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;

    let slot = 0;
    for (const res of state.resources.slice(0, 3)) {
      const visible = resolveDisplayVisibility(res.visibility, {
        isGm: opts.isGm,
        isOwner,
        hovered: state.hovered,
        controlled: state.selected,
      });
      if (!visible) continue;

      const bx = (w - barW) * 0.5;
      const by = slot === 0 ? h - barH - 2 : slot === 1 ? 2 : h - (barH + 2) * 2;
      const pct = res.max > 0 ? clamp(res.value / res.max, 0, 1) : 0;

      // Track background
      g.roundRect(bx, by, barW, barH, 2);
      g.fill({ color: 0x121214, alpha: 0.85 });

      // Primary bar fill
      if (pct > 0) {
        g.roundRect(bx + 1, by + 1, (barW - 2) * pct, barH - 2, 1.5);
        g.fill({ color: parseHexColor(res.color, 0x5fb878), alpha: 0.95 });
      }

      // Temp HP cyan segment overlay
      if (res.temp && res.temp > 0 && res.max > 0) {
        const tempPct = clamp(res.temp / res.max, 0, 1);
        g.roundRect(bx + 1, by + 1, (barW - 2) * tempPct, 2, 1);
        g.fill({ color: 0x5cc8ff, alpha: 0.95 });
      }

      // Shield brass segment overlay
      if (res.shield && res.shield > 0 && res.max > 0) {
        const shieldPct = clamp(res.shield / res.max, 0, 1);
        g.roundRect(bx + 1, by + barH - 3, (barW - 2) * shieldPct, 2, 1);
        g.fill({ color: 0xc9b07a, alpha: 0.95 });
      }

      g.roundRect(bx, by, barW, barH, 2);
      g.stroke({ color: 0x000000, width: 1, alpha: 0.7 });
      slot += 1;
    }
  }

  private drawStatusIcons(
    node: TokenDisplayNode,
    state: TokenVisualState,
    layout: StatusIconLayout,
  ): void {
    const g = node.statuses;
    g.clear();
    if (state.document.statusEffects.length === 0) return;

    const positions = computeStatusIconLayout(
      state.document.statusEffects,
      state.footprint.widthPx,
      state.footprint.heightPx,
      layout,
    );
    for (const pos of positions) {
      g.roundRect(pos.x, pos.y, pos.size, pos.size, 4);
      g.fill({ color: 0x1c1c1e, alpha: 0.9 });
      g.stroke({ color: 0xc9b07a, width: 1.5, alpha: 0.9 });
    }
  }

  private drawSelectionAndTargets(
    node: TokenDisplayNode,
    state: TokenVisualState,
    zoomIndependentScale: number,
  ): void {
    const g = node.overlay;
    g.clear();

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const lineW = clamp(2 * zoomIndependentScale, 1.5, 5);

    if (state.selected || state.hovered) {
      const color = state.selected ? 0xc9b07a : 0xe6e4e0;
      const alpha = state.selected ? 0.95 : 0.45;
      g.roundRect(-2, -2, w + 4, h + 4, 6);
      g.stroke({ color, width: lineW, alpha });
    }

    // Multi-player colored target reticles around token corners
    if (state.targets.length > 0) {
      const cornerLen = Math.min(w, h) * 0.22;
      state.targets.forEach((target, idx) => {
        const pad = 6 + idx * 4;
        const color = parseHexColor(target.color, 0xd96b6b);
        // 4 corner target brackets
        g.moveTo(-pad, -pad + cornerLen)
          .lineTo(-pad, -pad)
          .lineTo(-pad + cornerLen, -pad);
        g.moveTo(w + pad - cornerLen, -pad)
          .lineTo(w + pad, -pad)
          .lineTo(w + pad, -pad + cornerLen);
        g.moveTo(w + pad, h + pad - cornerLen)
          .lineTo(w + pad, h + pad)
          .lineTo(w + pad - cornerLen, h + pad);
        g.moveTo(-pad + cornerLen, h + pad)
          .lineTo(-pad, h + pad)
          .lineTo(-pad, h + pad - cornerLen);
        g.stroke({ color, width: lineW, alpha: 0.95 });
      });
    }
  }

  private syncLabels(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
  ): void {
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
    const showName = resolveDisplayVisibility(state.document.displayName, {
      isGm: opts.isGm,
      isOwner,
      hovered: state.hovered,
      controlled: state.selected,
    });

    node.nameText.visible = showName && state.document.name.length > 0;
    if (node.nameText.visible) {
      if (node.nameText.text !== state.document.name) {
        node.nameText.text = state.document.name;
      }
      node.nameText.x = w * 0.5;
      node.nameText.y = h + 4;
      node.nameText.scale.set(clamp(opts.zoomIndependentScale, 0.65, 2.2));
    }

    const showElevation = state.document.elevation !== 0;
    node.elevationText.visible = showElevation;
    if (showElevation) {
      const label = `${state.document.elevation > 0 ? '+' : ''}${state.document.elevation}`;
      if (node.elevationText.text !== label) {
        node.elevationText.text = label;
      }
      node.elevationText.x = w - 3;
      node.elevationText.y = 3;
      node.elevationText.scale.set(clamp(opts.zoomIndependentScale, 0.7, 2.0));
    }
  }

  private drawMarquee(rect: Rect | null, zoomIndependentScale: number): void {
    this.interfaceOverlay.clear();
    if (!rect || (rect.width < 1 && rect.height < 1)) return;
    this.interfaceOverlay.rect(rect.x, rect.y, rect.width, rect.height);
    this.interfaceOverlay.fill({ color: 0xc9b07a, alpha: 0.14 });
    this.interfaceOverlay.stroke({
      color: 0xc9b07a,
      width: clamp(1.5 * zoomIndependentScale, 1, 4),
      alpha: 0.9,
    });
  }

  private destroyNode(node: TokenDisplayNode): void {
    if (node.videoEl) {
      node.videoEl.pause();
      node.videoEl.removeAttribute('src');
      node.videoEl = null;
    }
    this.tokensLayer.removeChild(node.root);
    node.root.destroy({ children: true });
  }

  destroy(): void {
    for (const node of this.nodes.values()) {
      this.destroyNode(node);
    }
    this.nodes.clear();
    this.tokensLayer.destroy({ children: true });
    this.interfaceOverlay.destroy();
  }
}
