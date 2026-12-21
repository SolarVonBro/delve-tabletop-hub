import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  heraldicPortraitDataUrl,
  type PerformanceProfile,
  type TokenDocument,
} from '@delve/shared';
import { loadImageTexture } from '../assets/textureLoader.js';
import {
  clamp,
  parseHexColor,
  type Bounds,
  type Rect,
  boundsIntersectsRect,
} from '../math/index.js';
import type { DynamicRingController, EvaluatedTokenRing } from '../rings/index.js';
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

export type TokenNameVisibilityMode = 'always' | 'hover' | 'owner' | 'none';
export type TokenHealthDisplayMode = 'numbers' | 'bar' | 'estimate' | 'none';
export type TokenConditionsVisibilityMode = 'all' | 'owner' | 'gm';

export interface TokenDisplayPolicy {
  allyName: TokenNameVisibilityMode;
  enemyName: TokenNameVisibilityMode;
  allyHealth: TokenHealthDisplayMode;
  enemyHealth: TokenHealthDisplayMode;
  allyConditions: TokenConditionsVisibilityMode;
  enemyConditions: TokenConditionsVisibilityMode;
  locale: 'ru' | 'en';
}

export interface HealthEstimateTier {
  readonly label: string;
  readonly color: number;
  readonly colorHex: string;
  readonly key: 'uninjured' | 'barely' | 'injured' | 'badly' | 'nearDeath' | 'down';
}

/**
 * Computes Foundry Health Estimate style qualitative injury state from current/max HP.
 */
export function computeHealthEstimate(
  current: number,
  max: number,
  locale: 'ru' | 'en' = 'ru',
): HealthEstimateTier {
  const safeMax = Math.max(1, max);
  const ratio = clamp(current / safeMax, 0, 1);
  const isRu = locale === 'ru';

  if (current <= 0) {
    return {
      key: 'down',
      label: isRu ? 'Без сознания' : 'Down',
      color: 0x9b9ba6,
      colorHex: '#9b9ba6',
    };
  }
  if (ratio < 0.25) {
    return {
      key: 'nearDeath',
      label: isRu ? 'При смерти' : 'Near Death',
      color: 0xd9534f,
      colorHex: '#d9534f',
    };
  }
  if (ratio < 0.5) {
    return {
      key: 'badly',
      label: isRu ? 'Тяжело ранен' : 'Badly Injured',
      color: 0xe07a3c,
      colorHex: '#e07a3c',
    };
  }
  if (ratio < 0.75) {
    return {
      key: 'injured',
      label: isRu ? 'Ранен' : 'Injured',
      color: 0xe0b84c,
      colorHex: '#e0b84c',
    };
  }
  if (ratio < 1) {
    return {
      key: 'barely',
      label: isRu ? 'Слегка ранен' : 'Barely Injured',
      color: 0x9bc95f,
      colorHex: '#9bc95f',
    };
  }
  return {
    key: 'uninjured',
    label: isRu ? 'Невредим' : 'Uninjured',
    color: 0x5fb878,
    colorHex: '#5fb878',
  };
}

interface StatusBadgeVisual {
  sprite: Sprite;
  badgeText: Text;
  lastUrl: string;
}

interface TokenDisplayNode {
  root: Container;
  body: Graphics;
  spriteMask: Graphics;
  sprite: Sprite | null;
  videoEl: HTMLVideoElement | null;
  bars: Graphics;
  statuses: Graphics;
  statusContainer: Container;
  statusVisuals: Map<string, StatusBadgeVisual>;
  overlay: Graphics;
  nameText: Text;
  healthText: Text;
  elevationText: Text;
  lastSrc: string;
  lastTextResolution: number;
}

export interface TokenRendererSyncOptions {
  tokens: readonly TokenVisualState[];
  visibleBounds: Bounds;
  zoomIndependentScale: number;
  /** Current camera world scale (`camera.getState().scale`), used to keep text razor-sharp on zoom. */
  cameraScale?: number;
  /** Active renderer DPR (`app.renderer.resolution`), used for HiDPI text rasterization. */
  rendererResolution?: number;
  isGm: boolean;
  ownerTokenIds?: ReadonlySet<string>;
  statusLayout: StatusIconLayout;
  /** Optional SDK-supplied resolver mapping a condition slug (`frightened`, `prone`) to a color icon URL. */
  resolveStatusIcon?: (slug: string) => string | null;
  marqueeRect: Rect | null;
  ringController?: DynamicRingController;
  nowMs?: number;
  profile?: PerformanceProfile;
  /** World-level visibility matrix for ally/enemy names, HP/estimates, and conditions. */
  displayPolicy?: TokenDisplayPolicy | null;
  /** Highlighted token id when dragging an effect/item over the canvas. */
  dropTargetTokenId?: string | null;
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
  private readonly heraldryUrls = new Map<string, string>();

  /** `onTextureReady` asks for a redraw once an image finished loading. */
  constructor(private readonly onTextureReady: () => void = () => {}) {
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

      const dispColor = DISPOSITION_COLORS[state.document.disposition];
      const evaluatedRing = opts.ringController
        ? opts.ringController.evaluate(
            state.document,
            opts.nowMs ?? performance.now(),
            opts.profile ?? 'balanced',
            dispColor,
          )
        : null;

      this.syncVideoOrTexture(node, state, evaluatedRing);
      this.drawTokenBody(node, state, evaluatedRing);
      this.drawResourceBars(node, state, opts);
      this.drawStatusIcons(node, state, opts);
      this.drawSelectionAndTargets(node, state, opts);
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
    const spriteMask = new Graphics();
    spriteMask.label = `token-mask-${state.id}`;
    const bars = new Graphics();
    const statuses = new Graphics();
    const statusContainer = new Container();
    statusContainer.label = `token-statuses-${state.id}`;
    const overlay = new Graphics();

    const nameText = new Text({
      text: state.document.name,
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '600',
        fill: 0xe6e4e0,
        stroke: { color: 0x141416, width: 3.5, join: 'round' },
      },
    });
    nameText.anchor.set(0.5, 0);

    const healthText = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 11,
        fontWeight: '700',
        fill: 0x9bc95f,
        stroke: { color: 0x141416, width: 3, join: 'round' },
      },
    });
    healthText.anchor.set(0.5, 1);
    healthText.visible = false;

    const elevationText = new Text({
      text: '',
      resolution: 2,
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 11,
        fontWeight: '700',
        fill: 0xc9b07a,
        stroke: { color: 0x141416, width: 3, join: 'round' },
      },
    });
    elevationText.anchor.set(1, 0);

    root.addChild(
      body,
      spriteMask,
      bars,
      statuses,
      statusContainer,
      overlay,
      nameText,
      healthText,
      elevationText,
    );

    return {
      root,
      body,
      spriteMask,
      sprite: null,
      videoEl: null,
      bars,
      statuses,
      statusContainer,
      statusVisuals: new Map(),
      overlay,
      nameText,
      healthText,
      elevationText,
      lastSrc: '',
      lastTextResolution: 2,
    };
  }

  private syncVideoOrTexture(
    node: TokenDisplayNode,
    state: TokenVisualState,
    ring: EvaluatedTokenRing | null,
  ): void {
    const doc = state.document;
    const imageSrc = ring?.enabled && ring.subjectSrc ? ring.subjectSrc : doc.texture.src;
    // Tokens without an image get a heraldic portrait of their actor.
    const heraldryKey = `heraldry:${doc.actorId || doc.id}:${doc.name}`;
    const src = imageSrc || heraldryKey;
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
          const sprite = new Sprite(Texture.EMPTY);
          sprite.anchor.set(0.5);
          sprite.visible = false;
          node.sprite = sprite;
          node.root.addChildAt(sprite, 1);
          const url = imageSrc || this.heraldryUrl(heraldryKey, doc.actorId || doc.id, doc.name);
          void loadImageTexture(url).then((tex) => {
            if (!tex || sprite.destroyed || node.sprite !== sprite) return;
            sprite.texture = tex;
            sprite.visible = true;
            this.onTextureReady();
          });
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

    if (node.sprite && node.sprite.texture !== Texture.EMPTY) {
      const subjectScale = ring?.enabled ? ring.subjectScale * (ring.popOut ? 1.08 : 0.92) : 1;
      const boost = ring?.scaleBoost ?? 1;
      const texW = Math.max(1, node.sprite.texture.width);
      const texH = Math.max(1, node.sprite.texture.height);
      const baseDiameter = Math.min(w, h);
      const coverScale = baseDiameter / Math.min(texW, texH);

      node.sprite.x = w * 0.5;
      node.sprite.y = h * 0.5 - (ring?.popOut ? h * 0.06 : 0);
      node.sprite.scale.set(
        coverScale * state.document.texture.scaleX * subjectScale * boost,
        coverScale * state.document.texture.scaleY * subjectScale * boost,
      );
      node.sprite.angle = state.renderRotation;

      const useCircularMask = state.document.circularMask !== false && !ring?.popOut;
      const ringWidth = Math.max(2, baseDiameter * (ring?.enabled ? 0.055 : 0.036));
      const maskRadius = Math.max(2, baseDiameter * 0.5 * boost - ringWidth * 0.85);
      node.spriteMask.clear();
      if (useCircularMask) {
        node.spriteMask.circle(w * 0.5, h * 0.5, maskRadius);
        node.spriteMask.fill({ color: 0xffffff, alpha: 1 });
        node.sprite.mask = node.spriteMask;
      } else {
        node.sprite.mask = null;
      }
    }
  }

  private heraldryUrl(key: string, seed: string, name: string): string {
    let url = this.heraldryUrls.get(key);
    if (!url) {
      url = heraldicPortraitDataUrl({ seed, name, size: 512 });
      this.heraldryUrls.set(key, url);
    }
    return url;
  }

  private drawTokenBody(
    node: TokenDisplayNode,
    state: TokenVisualState,
    ring: EvaluatedTokenRing | null,
  ): void {
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const boost = ring?.scaleBoost ?? 1;
    const baseDiameter = Math.min(w, h);
    // Exact grid-square tangent circle: outer ring edge aligns cleanly with [0, w] and [0, h]
    const ringWidth = Math.max(2, baseDiameter * (ring?.enabled ? 0.055 : 0.036));
    const r = Math.max(4, baseDiameter * 0.5 * boost - ringWidth * 0.5);
    const dispColor = DISPOSITION_COLORS[state.document.disposition];
    const ringColor = ring
      ? ring.ringColor
      : state.document.ring.enabled
        ? parseHexColor(state.document.ring.ringColor, dispColor)
        : dispColor;
    const bgColor = ring
      ? ring.backgroundColor
      : state.document.ring.enabled
        ? parseHexColor(state.document.ring.backgroundColor, 0x242427)
        : 0x242427;

    const g = node.body;
    g.clear();

    // Base token disc
    g.circle(cx, cy, r);
    g.fill({ color: bgColor, alpha: 0.94 });

    // Background inner wave / radial gradient accent
    if (ring?.enabled && ring.hasBackgroundWave) {
      g.circle(cx, cy, r * 0.72);
      g.fill({ color: ringColor, alpha: 0.14 });
    }

    // Main outer ring stroke (drawn cleanly tangent to grid square borders)
    g.circle(cx, cy, r);
    g.stroke({ color: ringColor, width: ringWidth, alpha: 0.96 });

    // Dynamic Ring stylistic overlays (brass bevel, double ring, runic/ornate glyphs)
    if (ring?.enabled || state.document.ring.enabled) {
      const style = ring?.style ?? 'brass';
      if (style === 'brass' || style === 'double' || style === 'ornate') {
        g.circle(cx, cy, r * 0.84);
        g.stroke({ color: ringColor, width: 1.6, alpha: 0.58 });
      }
      if (style === 'runic' || style === 'ornate') {
        const ticks = style === 'ornate' ? 8 : 12;
        for (let i = 0; i < ticks; i++) {
          const ang = (i * Math.PI * 2) / ticks;
          const x1 = cx + Math.cos(ang) * (r * 0.86);
          const y1 = cy + Math.sin(ang) * (r * 0.86);
          const x2 = cx + Math.cos(ang) * (r * 1.03);
          const y2 = cy + Math.sin(ang) * (r * 1.03);
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
        }
        g.stroke({ color: ringColor, width: 1.8, alpha: 0.85 });
      }
    }

    // Active combat turn golden halo
    if (ring?.isActiveTurn && ring.turnPulseAlpha > 0) {
      g.circle(cx, cy, r + 5);
      g.stroke({ color: 0xe6c16a, width: 3, alpha: ring.turnPulseAlpha });
    }

    // Reactive damage / heal / status flash
    if (ring?.flashColor !== null && ring && ring.flashAlpha > 0) {
      g.circle(cx, cy, r + 2);
      g.fill({ color: ring.flashColor, alpha: ring.flashAlpha * 0.34 });
      g.stroke({ color: ring.flashColor, width: 4.5, alpha: ring.flashAlpha });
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
    const policy = opts.displayPolicy;
    const isAlly = state.document.disposition === 'friendly' || isOwner;
    const healthMode: TokenHealthDisplayMode | null = policy
      ? isAlly
        ? policy.allyHealth
        : policy.enemyHealth
      : null;

    // Non-GM players see no bar when world policy sets health display to `none` or `estimate`
    if (!opts.isGm && (healthMode === 'none' || healthMode === 'estimate')) {
      return;
    }

    let slot = 0;
    for (const res of state.resources.slice(0, 3)) {
      const visible =
        opts.isGm ||
        (healthMode === 'numbers' || healthMode === 'bar') ||
        resolveDisplayVisibility(res.visibility, {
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
    opts: TokenRendererSyncOptions,
  ): void {
    const g = node.statuses;
    g.clear();

    const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
    const policy = opts.displayPolicy;
    const isAlly = state.document.disposition === 'friendly' || isOwner;
    const condPolicy = policy
      ? isAlly
        ? policy.allyConditions
        : policy.enemyConditions
      : 'all';
    const showConditions =
      opts.isGm || condPolicy === 'all' || (condPolicy === 'owner' && isOwner);

    const activeEffects = showConditions ? state.document.statusEffects : [];
    if (activeEffects.length === 0) {
      for (const vis of node.statusVisuals.values()) {
        vis.sprite.visible = false;
        vis.badgeText.visible = false;
      }
      return;
    }

    const positions = computeStatusIconLayout(
      activeEffects,
      state.footprint.widthPx,
      state.footprint.heightPx,
      opts.statusLayout,
    );
    const resolveStatusIcon = opts.resolveStatusIcon;
    const seenKeys = new Set<string>();

    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i]!;
      const raw = activeEffects[i] ?? pos.status;
      const [slugRaw, valRaw] = raw.split(':');
      const slug = (slugRaw ?? '').trim().toLowerCase();
      const valStr = valRaw && valRaw.trim() !== '' ? valRaw.trim() : null;
      const visKey = `${i}:${slug}`;
      seenKeys.add(visKey);

      // Dark obsidian plate + subtle brass border behind each status icon
      g.roundRect(pos.x, pos.y, pos.size, pos.size, 4);
      g.fill({ color: 0x14151a, alpha: 0.92 });
      g.stroke({ color: 0xc9b07a, width: 1.25, alpha: 0.85 });

      let vis = node.statusVisuals.get(visKey);
      if (!vis) {
        const sprite = new Sprite(Texture.EMPTY);
        sprite.visible = false;
        const badgeText = new Text({
          text: '',
          style: {
            fontFamily: 'Inter, system-ui, sans-serif',
            fontSize: 10,
            fontWeight: '800',
            fill: 0xfff6e0,
            stroke: { color: 0x121216, width: 3 },
          },
        });
        badgeText.anchor.set(1, 1);
        badgeText.visible = false;
        node.statusContainer.addChild(sprite, badgeText);
        vis = { sprite, badgeText, lastUrl: '' };
        node.statusVisuals.set(visKey, vis);
      }

      const iconUrl = resolveStatusIcon?.(slug) ?? '';
      if (iconUrl && iconUrl !== vis.lastUrl && typeof document !== 'undefined') {
        vis.lastUrl = iconUrl;
        const targetSprite = vis.sprite;
        const expectedUrl = iconUrl;
        void loadImageTexture(iconUrl).then((tex) => {
          if (!tex || targetSprite.destroyed || vis.lastUrl !== expectedUrl) return;
          targetSprite.texture = tex;
          targetSprite.visible = true;
          this.onTextureReady();
        });
      }

      if (vis.sprite.texture !== Texture.EMPTY && iconUrl) {
        const inset = 1.5;
        vis.sprite.x = pos.x + inset;
        vis.sprite.y = pos.y + inset;
        vis.sprite.width = Math.max(4, pos.size - inset * 2);
        vis.sprite.height = Math.max(4, pos.size - inset * 2);
        vis.sprite.visible = true;
      } else {
        vis.sprite.visible = false;
      }

      if (valStr) {
        if (vis.badgeText.text !== valStr) vis.badgeText.text = valStr;
        vis.badgeText.x = pos.x + pos.size - 1;
        vis.badgeText.y = pos.y + pos.size;
        vis.badgeText.visible = true;
      } else {
        vis.badgeText.visible = false;
      }
    }

    // Hide/clean up unused status visual slots
    for (const [key, vis] of node.statusVisuals.entries()) {
      if (!seenKeys.has(key)) {
        vis.sprite.visible = false;
        vis.badgeText.visible = false;
      }
    }
  }

  private drawSelectionAndTargets(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
  ): void {
    const g = node.overlay;
    g.clear();

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const baseRadius = Math.min(w, h) * 0.5;
    const zoomIndependentScale = opts.zoomIndependentScale;
    const lineW = clamp(2.2 * zoomIndependentScale, 1.5, 5);
    const isDropTarget = opts.dropTargetTokenId === state.id;

    if (isDropTarget) {
      g.circle(cx, cy, baseRadius + lineW + 2);
      g.fill({ color: 0x5fb878, alpha: 0.22 });
      g.stroke({ color: 0x5fb878, width: lineW * 1.35, alpha: 0.98 });
    }

    if (state.selected || state.hovered) {
      const color = state.selected ? 0xc9b07a : 0xe6e4e0;
      const alpha = state.selected ? 0.96 : 0.48;
      if (state.document.selectionShape === 'square') {
        g.roundRect(-2, -2, w + 4, h + 4, 6);
        g.stroke({ color, width: lineW, alpha });
      } else {
        // Default circular selection ring hugging the round token boundary cleanly
        const outerR = baseRadius + lineW * 0.6 + 1;
        g.circle(cx, cy, outerR);
        g.stroke({ color, width: lineW, alpha });
        if (state.selected) {
          g.circle(cx, cy, outerR + lineW * 1.15);
          g.stroke({ color: 0xf4dca0, width: Math.max(1, lineW * 0.55), alpha: 0.45 });
        }
      }
    }

    // Multi-player colored target reticles around token perimeter
    if (state.targets.length > 0) {
      const arcSpan = Math.PI * 0.18;
      state.targets.forEach((target, idx) => {
        const rad = baseRadius + 6 + idx * 4;
        const color = parseHexColor(target.color, 0xd96b6b);
        for (let q = 0; q < 4; q++) {
          const mid = q * (Math.PI * 0.5) + Math.PI * 0.25;
          g.arc(cx, cy, rad, mid - arcSpan, mid + arcSpan);
          g.stroke({ color, width: lineW, alpha: 0.95 });
        }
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
    const policy = opts.displayPolicy;
    const isAlly = state.document.disposition === 'friendly' || isOwner;

    // Razor-sharp dynamic text rasterization: never stretches a 13px bitmap when zooming in!
    const cameraScale = Math.max(
      0.2,
      opts.cameraScale ?? 1 / Math.max(0.1, opts.zoomIndependentScale),
    );
    const dpr = Math.max(1, opts.rendererResolution ?? 1);
    const labelScale = clamp(opts.zoomIndependentScale, 0.2, 2.2);
    const targetRes = clamp(Math.ceil(dpr * cameraScale * labelScale * 2), 2, 4);

    if (Math.abs(node.lastTextResolution - targetRes) >= 1) {
      node.lastTextResolution = targetRes;
      node.nameText.resolution = targetRes;
      node.healthText.resolution = targetRes;
      node.elevationText.resolution = targetRes;
      for (const vis of node.statusVisuals.values()) {
        vis.badgeText.resolution = targetRes;
      }
    }

    // Nameplate visibility (world policy takes effect immediately for non-GM, or for all when configured)
    const effectiveNameMode: TokenDocument['displayName'] = policy
      ? isAlly
        ? policy.allyName
        : policy.enemyName
      : state.document.displayName;
    const showName =
      opts.isGm
        ? effectiveNameMode !== 'none' || state.hovered || state.selected
        : resolveDisplayVisibility(effectiveNameMode, {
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
      node.nameText.scale.set(labelScale);
    }

    // Health Estimate / HP Numbers overlay label
    const primaryRes = state.resources[0];
    const healthMode: TokenHealthDisplayMode | null = policy
      ? isAlly
        ? policy.allyHealth
        : policy.enemyHealth
      : null;
    if (primaryRes && primaryRes.max > 0 && (healthMode === 'estimate' || healthMode === 'numbers')) {
      const showHealthText =
        healthMode === 'estimate'
          ? state.hovered || state.selected || !opts.isGm
          : opts.isGm || isOwner || healthMode === 'numbers';

      if (showHealthText) {
        if (healthMode === 'estimate') {
          const tier = computeHealthEstimate(
            primaryRes.value,
            primaryRes.max,
            policy?.locale ?? 'ru',
          );
          if (node.healthText.text !== tier.label) node.healthText.text = tier.label;
          node.healthText.style.fill = tier.color;
        } else {
          const numStr =
            primaryRes.temp && primaryRes.temp > 0
              ? `${primaryRes.value}/${primaryRes.max} (+${primaryRes.temp})`
              : `${primaryRes.value}/${primaryRes.max}`;
          if (node.healthText.text !== numStr) node.healthText.text = numStr;
          node.healthText.style.fill = 0xe6e4e0;
        }
        node.healthText.x = w * 0.5;
        node.healthText.y = h - 10;
        node.healthText.scale.set(labelScale);
        node.healthText.visible = true;
      } else {
        node.healthText.visible = false;
      }
    } else {
      node.healthText.visible = false;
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
      node.elevationText.scale.set(labelScale);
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
