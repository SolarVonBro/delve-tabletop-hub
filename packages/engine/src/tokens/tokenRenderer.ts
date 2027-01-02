import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  heraldicPortraitDataUrl,
  type PerformanceProfile,
  type TokenDocument,
} from '@delve/shared';
import { loadImageTexture } from '../assets/textureLoader.js';
import {
  DEFAULT_TURN_MARKER,
  TokenBackdropArt,
  resolveTurnMarker,
  type TurnMarkerSettings,
} from './turnMarker.js';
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

/** Canonical Foundry VTT disposition & control border colors (`CONFIG.Canvas.dispositionColors`). */
export const FOUNDRY_DISPOSITION_COLORS = {
  CONTROLLED: 0xff9829,
  PARTY: 0x33bc4e,
  FRIENDLY: 0x43dfdf,
  NEUTRAL: 0xf1d836,
  HOSTILE: 0xe72124,
  SECRET: 0xa612d4,
} as const;

const DISPOSITION_COLORS: Record<TokenDocument['disposition'], number> = {
  friendly: FOUNDRY_DISPOSITION_COLORS.FRIENDLY,
  neutral: FOUNDRY_DISPOSITION_COLORS.NEUTRAL,
  hostile: FOUNDRY_DISPOSITION_COLORS.HOSTILE,
  secret: FOUNDRY_DISPOSITION_COLORS.SECRET,
};

export type TokenNameVisibilityMode = 'always' | 'hover' | 'owner' | 'none';
export type TokenHealthDisplayMode = 'numbers' | 'bar' | 'estimate' | 'none';
export type TokenConditionsVisibilityMode = 'all' | 'owner' | 'gm';

export interface CustomHealthStatusEntry {
  readonly label: string;
  readonly marker: number;
}

export interface TokenDisplayPolicy {
  allyName: TokenNameVisibilityMode;
  enemyName: TokenNameVisibilityMode;
  allyHealth: TokenHealthDisplayMode;
  enemyHealth: TokenHealthDisplayMode;
  allyConditions: TokenConditionsVisibilityMode;
  enemyConditions: TokenConditionsVisibilityMode;
  /** When true, World Display Matrix overrides individual token `displayName` / `displayBars`. Default false (1-to-1 Foundry per-token authoritative). */
  globalOverride?: boolean;
  /** Optional custom `HealthStatusMenu` thresholds (Q12). */
  healthStatuses?: readonly CustomHealthStatusEntry[];
  locale: 'ru' | 'en';
}

export interface HealthEstimateTier {
  readonly label: string;
  readonly color: number;
  readonly colorHex: string;
  readonly key: 'uninjured' | 'barely' | 'injured' | 'badly' | 'nearDeath' | 'down';
}

function hslToHexNumber(hDeg: number, sPct: number, lPct: number): { color: number; hex: string } {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hDeg / 60) % 2) - 1));
  const m = l - c / 2;
  let r: number;
  let g: number;
  let b: number;
  if (hDeg < 60) [r, g, b] = [c, x, 0];
  else if (hDeg < 120) [r, g, b] = [x, c, 0];
  else if (hDeg < 180) [r, g, b] = [0, c, x];
  else if (hDeg < 240) [r, g, b] = [0, x, c];
  else if (hDeg < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const R = Math.round((r + m) * 255);
  const G = Math.round((g + m) * 255);
  const B = Math.round((b + m) * 255);
  const color = (R << 16) | (G << 8) | B;
  const hex = `#${color.toString(16).padStart(6, '0')}`;
  return { color, hex };
}

/**
 * Computes Foundry / `pf2e-hud` qualitative Health Status from current/max HP (+ optional SP & Temp HP
 * and optional custom `HealthStatusMenu` thresholds).
 */
export function computeHealthEstimate(
  current: number,
  max: number,
  locale: 'ru' | 'en' = 'ru',
  customStatuses?: readonly CustomHealthStatusEntry[] | null,
): HealthEstimateTier {
  const safeMax = Math.max(1, max);
  const ratio = clamp(current / safeMax, 0, 1);
  const isRu = locale === 'ru';

  if (customStatuses && customStatuses.length >= 2) {
    const sorted = [...customStatuses].sort((a, b) => a.marker - b.marker);
    const dead = sorted[0]!;
    const full = sorted[sorted.length - 1]!;
    if (current <= 0) {
      return { key: 'down', label: dead.label, color: 0x9b9ba6, colorHex: '#9b9ba6' };
    }
    if (current >= safeMax) {
      return { key: 'uninjured', label: full.label, color: 0x5fb878, colorHex: '#5fb878' };
    }
    // `pf2e-hud` getEntryFromHealthData: the highest marker the HP percent reaches.
    const percent = Math.max(ratio * 100, 1);
    const intermediates = sorted.slice(1, -1);
    let chosen = intermediates[0] ?? full;
    for (const entry of intermediates) {
      if (percent >= entry.marker) chosen = entry;
    }
    const { color, hex } = hslToHexNumber(clamp(ratio * 120, 0, 120), 68, 56);
    const key =
      ratio < 0.25 ? 'nearDeath' : ratio < 0.5 ? 'badly' : ratio < 0.75 ? 'injured' : 'barely';
    return { key, label: chosen.label, color, colorHex: hex };
  }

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

function rgbFloatToHex(r: number, g: number, b: number): number {
  const R = clamp(Math.round(r * 255), 0, 255);
  const G = clamp(Math.round(g * 255), 0, 255);
  const B = clamp(Math.round(b * 255), 0, 255);
  return (R << 16) | (G << 8) | B;
}

interface StatusBadgeVisual {
  sprite: Sprite;
  badgeText: Text;
  lastUrl: string;
}

interface TokenDisplayNode {
  /** Art, ring and turn marker. */
  root: Container;
  /** Bars, conditions and labels: drawn above the art and the marks of every token. */
  ui: Container;
  turnMarker: Graphics;
  /** The marker's own picture; without one it is drawn. */
  markerArt: TokenBackdropArt | null;
  body: Graphics;
  spriteMask: Graphics;
  sprite: Sprite | null;
  videoEl: HTMLVideoElement | null;
  overlayEffectSprite: Sprite;
  lastOverlayUrl: string;
  bars: Graphics;
  statuses: Graphics;
  statusContainer: Container;
  statusVisuals: Map<string, StatusBadgeVisual>;
  /** Border and target marks: above the art of every token, below all bars. */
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
  /** Scene grid size in pixels (used for canonical Foundry bar height = `max(grid/12, 8)`). */
  gridSize?: number;
  /** Scene grid units (e.g. `фт` / `ft`) appended to elevation badge. */
  gridUnits?: string;
  /** Current viewer userId (distinguishes own orange corner target triangles vs other players' pips). */
  viewerId?: string;
  isGm: boolean;
  /** True while `Alt` (Highlight Objects) is held — draws disposition borders on all visible tokens. */
  highlightObjects?: boolean;
  ownerTokenIds?: ReadonlySet<string>;
  /** Tokens detected only by an imprecise sense (hearing/tremorsense/scent) — rendered as blackout silhouette. */
  impreciseTokenIds?: ReadonlySet<string>;
  /** Tokens perceived via monochrome darkvision. */
  monochromeTokenIds?: ReadonlySet<string>;
  statusLayout: StatusIconLayout;
  turnMarker?: TurnMarkerSettings;
  /** Optional SDK-supplied resolver mapping a condition slug (`frightened`, `prone`, `dead`) to a color icon URL. */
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

/** A condition or an effect on a token. */
export interface ShownTokenEffect {
  readonly key: string;
  readonly slug: string;
  readonly name?: string;
  readonly valStr: string | null;
  readonly iconUrl: string;
}

/** What the viewer may see of the conditions and effects of a token. */
export function shownTokenEffects(
  state: Pick<TokenVisualState, 'id' | 'document' | 'extraEffectIcons'>,
  opts: Pick<
    TokenRendererSyncOptions,
    'isGm' | 'ownerTokenIds' | 'displayPolicy' | 'resolveStatusIcon'
  >,
): ShownTokenEffect[] {
  const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
  const isAlly = state.document.disposition === 'friendly' || isOwner;
  const policy =
    (isAlly ? opts.displayPolicy?.allyConditions : opts.displayPolicy?.enemyConditions) ?? 'all';
  if (!opts.isGm && policy !== 'all' && !(policy === 'owner' && isOwner)) return [];

  const shown: ShownTokenEffect[] = [];
  const covered = new Set((state.extraEffectIcons ?? []).map(({ status }) => status));
  for (const raw of state.document.statusEffects) {
    const [slugRaw, valRaw] = raw.split(':');
    const slug = (slugRaw ?? '').trim().toLowerCase();
    if (!slug || covered.has(slug)) continue;
    shown.push({
      key: `cond:${slug}`,
      slug,
      valStr: valRaw?.trim() || null,
      iconUrl: opts.resolveStatusIcon?.(slug) ?? '',
    });
  }
  for (const extra of state.extraEffectIcons ?? []) {
    if (!extra.slug) continue;
    shown.push({
      key: `fx:${extra.slug}`,
      slug: extra.slug,
      ...(extra.name ? { name: extra.name } : {}),
      valStr: extra.badge ?? null,
      iconUrl: extra.img || opts.resolveStatusIcon?.(extra.slug) || '',
    });
  }
  return shown;
}

/**
 * PixiJS v8 Token Layer Renderer (1-to-1 Foundry VTT v13 + `foundryvtt/pf2e`):
 * - Natural unclipped art by default (`circularMask: false`), Dynamic Ring opt-in, circular selection ring default (Q1)
 * - Foundry double-stroke disposition border shown ONLY on hover/control/`Alt`
 * - Full `texture.fit`, `anchorX/Y`, `offsetX/Y`, `texture.rotation`, `texture.tint`, `alpha` on sprite ONLY
 * - Imprecise-sense blackout silhouette + monochrome darkvision tint + Secret disposition non-owner privacy
 * - Foundry v13 Turn Marker (`mode`, `animation`, `disposition`, static in `eco`)
 * - PF2e `_drawBar` (Bar 1 bottom green→red ramp + Temp HP top-half cyan split, Bar 2 top blue ramp, `max(grid/12, 8)`)
 * - Column-major stable-key Status Icons + non-condition active Effect icons + 60% Overlay Effect (`dead` etc.)
 * - 4 orange corner target triangles for viewer + colored top pips for other players
 * - Zoom-sharp nameplates (per-token authoritative unless `globalOverride`) & centered-above elevation with units
 */
export class TokenLayerRenderer {
  public readonly tokensLayer: Container;
  /** Tokens that are sensed without being seen: neither the fog nor the darkness covers them. */
  public readonly sensedLayer: Container;
  /**
   * What Foundry draws in its interface group (`Token` itself, while `token.mesh` is in the primary group):
   * a neighbouring token, a roof or darkness never covers a bar or a name.
   */
  public readonly tokensInterface: Container;
  public readonly interfaceOverlay: Graphics;

  private readonly nodes = new Map<string, TokenDisplayNode>();
  private renderedVisibleCount = 0;
  private readonly heraldryUrls = new Map<string, string>();

  constructor(private readonly onTextureReady: () => void = () => {}) {
    this.tokensLayer = new Container();
    this.tokensLayer.label = 'delve-tokens-container';
    this.tokensLayer.sortableChildren = true;

    this.sensedLayer = new Container();
    this.sensedLayer.label = 'delve-tokens-sensed';
    this.sensedLayer.sortableChildren = true;

    this.tokensInterface = new Container();
    this.tokensInterface.label = 'delve-tokens-interface';
    this.tokensInterface.sortableChildren = true;

    this.interfaceOverlay = new Graphics();
    this.interfaceOverlay.label = 'delve-selection-marquee';
  }

  get visibleRenderedTokens(): number {
    return this.renderedVisibleCount;
  }

  sync(opts: TokenRendererSyncOptions): void {
    const activeIds = new Set<string>();
    let visibleCount = 0;

    // Tiles and drawings stand between the tokens by these numbers (`stackAmongTokens`)
    for (const [zIndex, state] of opts.tokens.entries()) {
      activeIds.add(state.id);
      let node = this.nodes.get(state.id);
      if (!node) {
        node = this.createNode(state);
        this.nodes.set(state.id, node);
        this.tokensInterface.addChild(node.overlay, node.ui);
      }

      const isImprecise = opts.impreciseTokenIds?.has(state.id) ?? false;
      const layer = isImprecise ? this.sensedLayer : this.tokensLayer;
      if (node.root.parent !== layer) layer.addChild(node.root);

      const inViewport = boundsIntersectsRect(opts.visibleBounds, state.footprint.boundingRect);
      node.root.visible = inViewport;
      node.overlay.visible = inViewport;
      node.ui.visible = inViewport;
      if (!inViewport) {
        if (node.videoEl && !node.videoEl.paused) {
          node.videoEl.pause();
        }
        continue;
      }

      visibleCount += 1;
      node.root.x = state.renderX;
      node.root.y = state.renderY;
      node.root.zIndex = zIndex;
      node.overlay.position.set(state.renderX, state.renderY);
      node.overlay.zIndex = zIndex;
      node.ui.position.set(state.renderX, state.renderY);
      node.ui.zIndex = opts.tokens.length + zIndex;

      const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
      const isSecretHidden = state.document.disposition === 'secret' && !opts.isGm && !isOwner;
      const isMonochrome = opts.monochromeTokenIds?.has(state.id) ?? false;

      const dispColor = this.resolveDispositionColor(state.document, isOwner);
      const evaluatedRing = opts.ringController
        ? opts.ringController.evaluate(
            state.document,
            opts.nowMs ?? performance.now(),
            opts.profile ?? 'balanced',
            dispColor,
          )
        : null;

      this.drawTurnMarker(node, state, evaluatedRing, dispColor, opts);
      this.syncVideoOrTexture(node, state, evaluatedRing, {
        isImprecise,
        isMonochrome,
      });
      this.drawTokenBody(node, state, evaluatedRing, dispColor, {
        isImprecise,
        isSecretHidden,
        opts,
      });
      this.drawOverlayEffect(node, state, opts, isImprecise || isSecretHidden);
      this.drawResourceBars(node, state, opts, isImprecise || isSecretHidden);
      this.drawStatusIcons(node, state, opts, isImprecise || isSecretHidden);
      this.drawSelectionAndTargets(node, state, opts, dispColor, isSecretHidden);
      this.syncLabels(node, state, opts, isImprecise || isSecretHidden);
    }

    for (const [id, node] of this.nodes.entries()) {
      if (!activeIds.has(id)) {
        this.destroyNode(node);
        this.nodes.delete(id);
      }
    }

    this.drawMarquee(opts.marqueeRect, opts.zoomIndependentScale);
    this.renderedVisibleCount = visibleCount;
  }

  private resolveDispositionColor(doc: TokenDocument, isOwner: boolean): number {
    if (doc.disposition === 'friendly' && isOwner && doc.actorLink) {
      return FOUNDRY_DISPOSITION_COLORS.PARTY;
    }
    return DISPOSITION_COLORS[doc.disposition];
  }

  private createNode(state: TokenVisualState): TokenDisplayNode {
    const root = new Container();
    root.label = `token-${state.id}`;

    const turnMarker = new Graphics();
    turnMarker.label = `token-turn-marker-${state.id}`;
    const body = new Graphics();
    const spriteMask = new Graphics();
    spriteMask.label = `token-mask-${state.id}`;
    const overlayEffectSprite = new Sprite(Texture.EMPTY);
    overlayEffectSprite.anchor.set(0.5);
    overlayEffectSprite.visible = false;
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
    // Canonical Foundry: centered ABOVE token!
    elevationText.anchor.set(0.5, 1);

    root.addChild(turnMarker, body, spriteMask);
    const ui = new Container();
    ui.label = `token-interface-${state.id}`;
    ui.addChild(
      overlayEffectSprite,
      bars,
      statuses,
      statusContainer,
      nameText,
      healthText,
      elevationText,
    );

    return {
      root,
      ui,
      turnMarker,
      markerArt: null,
      body,
      spriteMask,
      sprite: null,
      videoEl: null,
      overlayEffectSprite,
      lastOverlayUrl: '',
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

  private drawTurnMarker(
    node: TokenDisplayNode,
    state: TokenVisualState,
    ring: EvaluatedTokenRing | null,
    dispColor: number,
    opts: TokenRendererSyncOptions,
  ): void {
    const g = node.turnMarker;
    g.clear();
    const marker = ring?.isActiveTurn
      ? resolveTurnMarker(state.document.turnMarker, opts.turnMarker ?? DEFAULT_TURN_MARKER)
      : null;
    if (node.markerArt && node.markerArt.src !== marker?.src) {
      node.markerArt.destroy();
      node.markerArt = null;
    }
    if (!marker) return;

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.max(w, h) * 0.54;
    const color = marker.disposition ? dispColor : 0xe6c16a;
    const profile = opts.profile ?? 'balanced';
    const anim = marker.animation;
    const now = opts.nowMs ?? 0;

    const pulse =
      profile !== 'eco' && (anim === 'pulse' || anim === 'spinPulse')
        ? 0.94 + 0.08 * Math.sin(now * 0.005)
        : 1;
    const spinRad =
      profile !== 'eco' && (anim === 'spin' || anim === 'spinPulse')
        ? (now * 0.00085) % (Math.PI * 2)
        : 0;
    if (marker.src) {
      if (!node.markerArt) {
        node.markerArt = new TokenBackdropArt(marker.src, () => this.onTextureReady());
        node.root.addChildAt(node.markerArt.sprite, 0);
      }
      const tint = marker.disposition ? dispColor : 0xffffff;
      const size = Math.max(w, h) * 1.5 * pulse;
      node.markerArt.update({ x: cx, y: cy, size, angle: spinRad, tint }, profile !== 'eco');
      return;
    }
    const rr = r * pulse;

    g.circle(cx, cy, rr);
    g.fill({ color, alpha: 0.14 });
    g.stroke({ color, width: 2.5, alpha: 0.85 });

    // 4 ornate cardinal ticks rotating around active combatant (static in eco!)
    const tickCount = 4;
    for (let i = 0; i < tickCount; i++) {
      const ang = spinRad + (i * Math.PI * 2) / tickCount;
      const x1 = cx + Math.cos(ang) * (rr - 4);
      const y1 = cy + Math.sin(ang) * (rr - 4);
      const x2 = cx + Math.cos(ang) * (rr + 7);
      const y2 = cy + Math.sin(ang) * (rr + 7);
      g.moveTo(x1, y1).lineTo(x2, y2);
    }
    g.stroke({ color, width: 3.2, alpha: 0.96 });
  }

  private syncVideoOrTexture(
    node: TokenDisplayNode,
    state: TokenVisualState,
    ring: EvaluatedTokenRing | null,
    senseState: { isImprecise: boolean; isMonochrome: boolean },
  ): void {
    const doc = state.document;
    const imageSrc = ring?.enabled && ring.subjectSrc ? ring.subjectSrc : doc.texture.src;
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
        const spriteInsertIdx = Math.max(0, node.root.getChildIndex(node.spriteMask));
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
          node.root.addChildAt(sprite, spriteInsertIdx);
        } else {
          const sprite = new Sprite(Texture.EMPTY);
          sprite.anchor.set(0.5);
          sprite.visible = false;
          node.sprite = sprite;
          node.root.addChildAt(sprite, spriteInsertIdx);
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
      } else if (!node.videoEl.paused) {
        node.videoEl.pause();
      }
    }

    if (node.sprite && node.sprite.texture !== Texture.EMPTY) {
      const hasRing = Boolean(ring?.enabled || doc.ring.enabled);
      const useCircularMask = Boolean(doc.circularMask === true || (hasRing && !ring?.popOut));
      const subjectScale = ring?.enabled ? ring.subjectScale * (ring.popOut ? 1.08 : 0.92) : 1;
      const boost = ring?.scaleBoost ?? 1;
      const texW = Math.max(1, node.sprite.texture.width);
      const texH = Math.max(1, node.sprite.texture.height);
      const fit = doc.texture.fit ?? 'contain';

      let scaleBaseX: number;
      let scaleBaseY: number;
      if (useCircularMask || hasRing) {
        const baseDiameter = Math.min(w, h);
        const s = baseDiameter / Math.min(texW, texH);
        scaleBaseX = s;
        scaleBaseY = s;
      } else {
        // Canonical Foundry `texture.fit` modes respecting rectangular tokens (2x1, 1x2, etc.)
        switch (fit) {
          case 'cover': {
            const s = Math.max(w / texW, h / texH);
            scaleBaseX = s;
            scaleBaseY = s;
            break;
          }
          case 'fill': {
            scaleBaseX = w / texW;
            scaleBaseY = h / texH;
            break;
          }
          case 'width': {
            const s = w / texW;
            scaleBaseX = s;
            scaleBaseY = s;
            break;
          }
          case 'height': {
            const s = h / texH;
            scaleBaseX = s;
            scaleBaseY = s;
            break;
          }
          case 'contain':
          default: {
            const s = Math.min(w / texW, h / texH);
            scaleBaseX = s;
            scaleBaseY = s;
            break;
          }
        }
      }

      const anchorX = clamp(doc.texture.anchorX ?? 0.5, 0, 1);
      const anchorY = clamp(doc.texture.anchorY ?? 0.5, 0, 1);
      node.sprite.anchor.set(anchorX, anchorY);
      node.sprite.x = w * 0.5 + (doc.texture.offsetX ?? 0);
      node.sprite.y = h * 0.5 + (doc.texture.offsetY ?? 0) - (ring?.popOut ? h * 0.06 : 0);
      node.sprite.scale.set(
        scaleBaseX * doc.texture.scaleX * subjectScale * boost,
        scaleBaseY * doc.texture.scaleY * subjectScale * boost,
      );
      // Lock Rotation locks artwork angle while allowing vision/light cones to rotate freely!
      node.sprite.angle =
        (doc.lockRotation ? 0 : state.renderRotation) + (doc.texture.rotation ?? 0);

      // Token alpha applies to sprite ONLY (never dims bars, nameplates or status icons!)
      const spriteAlpha = doc.hidden ? doc.alpha * 0.45 : doc.alpha;
      node.sprite.alpha = senseState.isImprecise ? Math.min(0.82, spriteAlpha) : spriteAlpha;

      // Imprecise silhouette / Monochrome darkvision / Configured texture.tint
      if (senseState.isImprecise) {
        node.sprite.tint = 0x0b0b0f;
      } else if (senseState.isMonochrome) {
        node.sprite.tint = 0xb8bcc6;
      } else if (doc.texture.tint) {
        node.sprite.tint = parseHexColor(doc.texture.tint, 0xffffff);
      } else {
        node.sprite.tint = 0xffffff;
      }

      node.spriteMask.clear();
      if (useCircularMask) {
        const baseDiameter = Math.min(w, h);
        const ringWidth = Math.max(2, baseDiameter * (hasRing ? 0.055 : 0.036));
        const maskRadius = Math.max(2, baseDiameter * 0.5 * boost - ringWidth * 0.85);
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
    dispColor: number,
    ctx: { isImprecise: boolean; isSecretHidden: boolean; opts: TokenRendererSyncOptions },
  ): void {
    const doc = state.document;
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const boost = ring?.scaleBoost ?? 1;
    const baseDiameter = Math.min(w, h);
    const hasRing = Boolean(ring?.enabled || doc.ring.enabled);
    const useCircularFrame = hasRing || doc.circularMask === true;
    const ringWidth = Math.max(2, baseDiameter * (hasRing ? 0.055 : 0.036));
    const r = Math.max(4, baseDiameter * 0.5 * boost - ringWidth * 0.5);

    const g = node.body;
    g.clear();

    // Imprecise sense (hearing/tremorsense/scent): subtle sonar/pulse outline around silhouette
    if (ctx.isImprecise) {
      const profile = ctx.opts.profile ?? 'balanced';
      const now = ctx.opts.nowMs ?? 0;
      // Hearing senses somebody nearly all the time: only `ultra` spends animation frames on it
      const pulse = profile === 'ultra' ? 0.45 + 0.35 * Math.sin(now * 0.005) : 0.72;
      g.circle(cx, cy, r);
      g.stroke({ color: 0x8cc8ff, width: 2.5, alpha: pulse });
      return;
    }

    // Q1: Draw permanent disc + outer ring ONLY when Dynamic Ring or circularMask is explicitly enabled!
    if (useCircularFrame) {
      const ringColor = ring
        ? ring.ringColor
        : doc.ring.enabled
          ? parseHexColor(doc.ring.ringColor, dispColor)
          : dispColor;
      const bgColor = ring
        ? ring.backgroundColor
        : doc.ring.enabled
          ? parseHexColor(doc.ring.backgroundColor, 0x242427)
          : 0x242427;

      g.circle(cx, cy, r);
      g.fill({ color: bgColor, alpha: 0.94 });

      if (ring?.enabled && ring.hasBackgroundWave) {
        g.circle(cx, cy, r * 0.72);
        g.fill({ color: ringColor, alpha: 0.14 });
      }

      g.circle(cx, cy, r);
      g.stroke({ color: ringColor, width: ringWidth, alpha: 0.96 });

      if (hasRing) {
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
    }

    // Reactive damage / heal / status flash
    if (ring?.flashColor !== null && ring && ring.flashAlpha > 0) {
      g.circle(cx, cy, r + 2);
      g.fill({ color: ring.flashColor, alpha: ring.flashAlpha * 0.3 });
      g.stroke({ color: ring.flashColor, width: 4.5, alpha: ring.flashAlpha });
    }

    // Orientation pointer notch aligned to Foundry standard (0° = South / +Y!) when unlocked & hovered/selected
    if (
      !doc.lockRotation &&
      !ctx.isSecretHidden &&
      (state.selected || state.hovered || useCircularFrame)
    ) {
      const rad = ((state.renderRotation + 90) * Math.PI) / 180;
      const tipX = cx + Math.cos(rad) * (r + 5);
      const tipY = cy + Math.sin(rad) * (r + 5);
      const baseLeftX = cx + Math.cos(rad - 0.16) * (r - 2);
      const baseLeftY = cy + Math.sin(rad - 0.16) * (r - 2);
      const baseRightX = cx + Math.cos(rad + 0.16) * (r - 2);
      const baseRightY = cy + Math.sin(rad + 0.16) * (r - 2);
      g.poly([tipX, tipY, baseLeftX, baseLeftY, baseRightX, baseRightY]);
      g.fill({
        color: state.selected ? FOUNDRY_DISPOSITION_COLORS.CONTROLLED : dispColor,
        alpha: 0.9,
      });
    }
  }

  private drawOverlayEffect(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
    suppress: boolean,
  ): void {
    const slugOrUrl = suppress ? '' : (state.document.overlayEffect ?? '').trim();
    if (!slugOrUrl) {
      node.overlayEffectSprite.visible = false;
      return;
    }

    const resolved =
      slugOrUrl.includes('/') || slugOrUrl.startsWith('data:') || slugOrUrl.startsWith('http')
        ? slugOrUrl
        : (opts.resolveStatusIcon?.(slugOrUrl.toLowerCase()) ?? '');

    if (!resolved) {
      node.overlayEffectSprite.visible = false;
      return;
    }

    if (resolved !== node.lastOverlayUrl && typeof document !== 'undefined') {
      node.lastOverlayUrl = resolved;
      const expected = resolved;
      const targetSprite = node.overlayEffectSprite;
      void loadImageTexture(resolved).then((tex) => {
        if (!tex || targetSprite.destroyed || node.lastOverlayUrl !== expected) return;
        targetSprite.texture = tex;
        targetSprite.visible = true;
        this.onTextureReady();
      });
    }

    if (node.overlayEffectSprite.texture !== Texture.EMPTY) {
      const w = state.footprint.widthPx;
      const h = state.footprint.heightPx;
      const size = Math.min(w, h) * 0.6;
      node.overlayEffectSprite.x = w * 0.5;
      node.overlayEffectSprite.y = h * 0.5;
      node.overlayEffectSprite.width = size;
      node.overlayEffectSprite.height = size;
      node.overlayEffectSprite.alpha = 0.82;
      node.overlayEffectSprite.visible = true;
    } else {
      node.overlayEffectSprite.visible = false;
    }
  }

  private drawResourceBars(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
    suppress: boolean,
  ): void {
    const g = node.bars;
    g.clear();
    if (suppress || state.resources.length === 0) return;

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const gridSize = opts.gridSize ?? Math.min(w, h);
    // Exact Foundry Core + PF2e `_drawBar` height: `max(grid/12, 8)`, x1.6 for Large+ (`height >= 2`)
    let barH = Math.max(gridSize / 12, 8);
    if (state.document.height >= 2) barH *= 1.6;
    const bs = clamp(barH / 8, 1, 2);

    const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
    const policy = opts.displayPolicy;
    const isAlly = state.document.disposition === 'friendly' || isOwner;
    const healthMode: TokenHealthDisplayMode | null = policy
      ? isAlly
        ? policy.allyHealth
        : policy.enemyHealth
      : null;

    if (!opts.isGm && (healthMode === 'none' || healthMode === 'estimate')) {
      return;
    }

    const tokenDisplayBars = state.document.displayBars ?? 'owner';

    for (let slot = 0; slot < Math.min(2, state.resources.length); slot++) {
      const res = state.resources[slot]!;
      const mode = policy?.globalOverride
        ? healthMode === 'none'
          ? 'none'
          : 'always'
        : tokenDisplayBars;
      const visible = resolveDisplayVisibility(mode, {
        isGm: opts.isGm,
        isOwner,
        hovered: state.hovered,
        controlled: state.selected,
      });
      if (!visible) continue;

      const by = slot === 0 ? h - barH : 0;
      const pct = res.max > 0 ? clamp(res.value / res.max, 0, 1) : 0;
      const isHpBar = slot === 0 && res.attribute === 'attributes.hp';

      // Canonical Foundry color formula: Bar 1 green->yellow->red, Bar 2 cool blue ramp
      const fillColor = isHpBar
        ? rgbFloatToHex(1 - pct * 0.5, pct, 0)
        : slot === 1
          ? rgbFloatToHex(0.5 * pct, 0.7 * pct, 0.5 + pct * 0.5)
          : parseHexColor(res.color, 0x5fb878);

      // Dark translucent track background
      g.roundRect(0, by, w, barH, 3);
      g.fill({ color: 0x000000, alpha: 0.55 });

      const hasTemp = isHpBar && Boolean(res.temp && res.temp > 0 && res.max > 0);
      const subH = hasTemp ? barH * 0.5 : barH;

      // PF2e top-half cyan Temp HP split bar (`0x66CCFF`)
      if (hasTemp && res.temp) {
        const tempPct = clamp(res.temp / res.max, 0, 1);
        const tempW = Math.max(0, tempPct * w - 2 * Math.max(0, bs - 1));
        if (tempW > 0.5) {
          g.roundRect(0, by, tempW, subH, 2);
          g.fill({ color: 0x66ccff, alpha: 1 });
          g.stroke({ color: 0x000000, width: bs * 0.5, alpha: 0.9 });
        }
      }

      // Main health / resource bar fill
      if (pct > 0) {
        const hpY = hasTemp ? by + subH : by;
        g.roundRect(0, hpY, pct * w, subH, 2);
        g.fill({ color: fillColor, alpha: 1 });
        g.stroke({ color: 0x000000, width: bs * 0.5, alpha: 0.9 });
      }

      // Outer crisp border
      g.roundRect(0, by, w, barH, 3);
      g.stroke({ color: 0x000000, width: bs, alpha: 1 });
    }
  }

  private drawStatusIcons(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
    suppress: boolean,
  ): void {
    const g = node.statuses;
    g.clear();

    const unified = suppress ? [] : shownTokenEffects(state, opts);

    if (unified.length === 0) {
      for (const [key, vis] of node.statusVisuals.entries()) {
        node.statusContainer.removeChild(vis.sprite, vis.badgeText);
        vis.sprite.destroy({ texture: false });
        vis.badgeText.destroy();
        node.statusVisuals.delete(key);
      }
      return;
    }

    const positions = computeStatusIconLayout(
      unified.map((u) => (u.valStr ? `${u.slug}:${u.valStr}` : u.slug)),
      state.footprint.widthPx,
      state.footprint.heightPx,
      opts.statusLayout,
    );
    const seenKeys = new Set<string>();

    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i]!;
      const item = unified[i]!;
      seenKeys.add(item.key);

      g.roundRect(pos.x, pos.y, pos.size, pos.size, 3);
      g.fill({ color: 0x14151a, alpha: 0.92 });
      g.stroke({ color: 0xc9b07a, width: 1.1, alpha: 0.82 });

      let vis = node.statusVisuals.get(item.key);
      if (!vis) {
        const sprite = new Sprite(Texture.EMPTY);
        sprite.visible = false;
        const badgeText = new Text({
          text: '',
          resolution: node.lastTextResolution,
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
        node.statusVisuals.set(item.key, vis);
      }

      const iconUrl = item.iconUrl;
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
        const inset = 1.2;
        vis.sprite.x = pos.x + inset;
        vis.sprite.y = pos.y + inset;
        vis.sprite.width = Math.max(4, pos.size - inset * 2);
        vis.sprite.height = Math.max(4, pos.size - inset * 2);
        vis.sprite.visible = true;
      } else {
        vis.sprite.visible = false;
      }

      if (item.valStr) {
        if (vis.badgeText.text !== item.valStr) vis.badgeText.text = item.valStr;
        vis.badgeText.x = pos.x + pos.size - 1;
        vis.badgeText.y = pos.y + pos.size;
        vis.badgeText.visible = true;
      } else {
        vis.badgeText.visible = false;
      }
    }

    // Properly destroy & remove deleted status sprites (no flicker, zero memory leak!)
    for (const [key, vis] of node.statusVisuals.entries()) {
      if (!seenKeys.has(key)) {
        node.statusContainer.removeChild(vis.sprite, vis.badgeText);
        vis.sprite.destroy({ texture: false });
        vis.badgeText.destroy();
        node.statusVisuals.delete(key);
      }
    }
  }

  private drawSelectionAndTargets(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
    dispColor: number,
    isSecretHidden: boolean,
  ): void {
    const g = node.overlay;
    g.clear();

    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const baseRadius = Math.min(w, h) * 0.5;
    const zoomIndependentScale = opts.zoomIndependentScale;
    const lineW = clamp(2.4 * zoomIndependentScale, 1.8, 5);
    const isDropTarget = opts.dropTargetTokenId === state.id;

    if (isDropTarget) {
      g.circle(cx, cy, baseRadius + lineW + 2);
      g.fill({ color: 0x5fb878, alpha: 0.22 });
      g.stroke({ color: 0x5fb878, width: lineW * 1.35, alpha: 0.98 });
    }

    // Q1: Foundry double-stroke disposition border shown ONLY on hover / control / Alt-highlight,
    // respecting circular selection ring default (`selectionShape !== 'square'`).
    const showBorder =
      !isSecretHidden && (state.selected || state.hovered || Boolean(opts.highlightObjects));
    if (showBorder) {
      const borderColor = state.selected ? FOUNDRY_DISPOSITION_COLORS.CONTROLLED : dispColor;
      const borderAlpha = state.selected ? 0.98 : state.hovered ? 0.88 : 0.72;
      if (state.document.selectionShape === 'square') {
        g.roundRect(-2, -2, w + 4, h + 4, 6);
        g.stroke({ color: 0x000000, width: lineW + 2, alpha: borderAlpha * 0.8 });
        g.roundRect(-2, -2, w + 4, h + 4, 6);
        g.stroke({ color: borderColor, width: lineW, alpha: borderAlpha });
      } else {
        const outerR = baseRadius + lineW * 0.55;
        g.circle(cx, cy, outerR);
        g.stroke({ color: 0x000000, width: lineW + 2, alpha: borderAlpha * 0.8 });
        g.circle(cx, cy, outerR);
        g.stroke({ color: borderColor, width: lineW, alpha: borderAlpha });
        if (state.selected) {
          g.circle(cx, cy, outerR + lineW * 1.05);
          g.stroke({ color: 0xf4dca0, width: Math.max(1, lineW * 0.5), alpha: 0.42 });
        }
      }
    }

    // Canonical Foundry Target Markers:
    // - Current viewer's target -> 4 orange corner triangles (`0xFF6400`) pointing inward
    // - Other users targeting this token -> colored circular pips along top edge!
    if (state.targets.length > 0 && !isSecretHidden) {
      const viewerId = opts.viewerId;
      const selfTargeted = viewerId
        ? state.targets.some((t) => t.userId === viewerId)
        : state.targets.length > 0;
      const otherTargets = viewerId ? state.targets.filter((t) => t.userId !== viewerId) : [];

      if (selfTargeted) {
        const arrowLen = clamp(Math.min(w, h) * 0.17, 10, 22);
        const pad = 2;
        const color = 0xff6400;
        const corners: Array<[number, number, number, number, number, number]> = [
          // Top-left pointing SE
          [pad, pad, pad + arrowLen, pad, pad, pad + arrowLen],
          // Top-right pointing SW
          [w - pad, pad, w - pad - arrowLen, pad, w - pad, pad + arrowLen],
          // Bottom-left pointing NE
          [pad, h - pad, pad + arrowLen, h - pad, pad, h - pad - arrowLen],
          // Bottom-right pointing NW
          [w - pad, h - pad, w - pad - arrowLen, h - pad, w - pad, h - pad - arrowLen],
        ];
        for (const poly of corners) {
          g.poly(poly);
          g.fill({ color, alpha: 0.96 });
          g.stroke({ color: 0x000000, width: 1.5, alpha: 0.9 });
        }
      }

      if (otherTargets.length > 0) {
        const pipR = clamp(5 * zoomIndependentScale, 4, 8);
        const spacing = pipR * 2.6;
        const startX = cx - (otherTargets.length - 1) * spacing * 0.5;
        const pipY = -pipR - 3;
        otherTargets.forEach((target, idx) => {
          const px = startX + idx * spacing;
          g.circle(px, pipY, pipR);
          g.fill({ color: parseHexColor(target.color, 0x5cc8ff), alpha: 0.96 });
          g.stroke({ color: 0x000000, width: 1.4, alpha: 0.9 });
        });
      }
    }
  }

  private syncLabels(
    node: TokenDisplayNode,
    state: TokenVisualState,
    opts: TokenRendererSyncOptions,
    suppress: boolean,
  ): void {
    const w = state.footprint.widthPx;
    const h = state.footprint.heightPx;
    const isOwner = opts.ownerTokenIds?.has(state.id) ?? false;
    const policy = opts.displayPolicy;
    const isAlly = state.document.disposition === 'friendly' || isOwner;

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

    if (suppress) {
      node.nameText.visible = false;
      node.healthText.visible = false;
      node.elevationText.visible = false;
      return;
    }

    // Q2: Per-token `displayName` is authoritative (even for GM!), unless `policy.globalOverride === true`!
    const effectiveNameMode: TokenDocument['displayName'] = policy?.globalOverride
      ? isAlly
        ? policy.allyName
        : policy.enemyName
      : state.document.displayName;
    const showName = resolveDisplayVisibility(effectiveNameMode, {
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
    if (
      primaryRes &&
      primaryRes.max > 0 &&
      (healthMode === 'estimate' || healthMode === 'numbers')
    ) {
      // Numbers belong to the bars: a token whose bars are hidden does not show them either.
      const showHealthText =
        healthMode === 'estimate'
          ? state.hovered || state.selected || !opts.isGm
          : resolveDisplayVisibility(
              policy?.globalOverride ? 'always' : (state.document.displayBars ?? 'owner'),
              {
                isGm: opts.isGm,
                isOwner,
                hovered: state.hovered,
                controlled: state.selected,
              },
            );

      if (showHealthText) {
        if (healthMode === 'estimate') {
          const tier = computeHealthEstimate(
            primaryRes.value + (primaryRes.temp ?? 0),
            primaryRes.max,
            policy?.locale ?? 'ru',
            policy?.healthStatuses,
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

    // Canonical Foundry elevation: centered ABOVE token with scene units (`+10 фт`)!
    const showElevation = state.document.elevation !== 0;
    node.elevationText.visible = showElevation;
    if (showElevation) {
      const units = opts.gridUnits ? ` ${opts.gridUnits}` : '';
      const label = `${state.document.elevation > 0 ? '+' : ''}${state.document.elevation}${units}`;
      if (node.elevationText.text !== label) {
        node.elevationText.text = label;
      }
      node.elevationText.x = w * 0.5;
      node.elevationText.y = -4;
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
    node.markerArt?.destroy();
    this.tokensLayer.removeChild(node.root);
    node.root.destroy({ children: true });
    this.tokensInterface.removeChild(node.overlay, node.ui);
    node.overlay.destroy();
    node.ui.destroy({ children: true });
  }

  destroy(): void {
    for (const node of this.nodes.values()) {
      this.destroyNode(node);
    }
    this.nodes.clear();
    this.tokensLayer.destroy({ children: true });
    this.tokensInterface.destroy({ children: true });
    this.interfaceOverlay.destroy();
  }
}
