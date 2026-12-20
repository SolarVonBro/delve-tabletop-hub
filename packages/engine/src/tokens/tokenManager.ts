import {
  EventBus,
  type PerformanceProfile,
  type TokenDocument,
  type Unsubscribe,
} from '@delve/shared';
import {
  getTokenFootprint,
  snapTokenPosition,
  type GridConfig,
  type TokenFootprint,
} from '../grid/index.js';
import {
  clamp,
  easeOutCubic,
  lerp,
  normalizeRect,
  pointInRect,
  rectIntersects,
  type Point,
  type Rect,
} from '../math/index.js';

export type StatusIconLayout = 'grid' | 'radial';
export type TokenVideoPolicy = 'play' | 'freeze-frame';

export interface TokenResourceValue {
  attribute: string;
  value: number;
  max: number;
  temp?: number;
  shield?: number;
  color: string;
  visibility: TokenDocument['displayName'];
  showValues: 'none' | 'owner' | 'all';
}

export interface TokenTargetIndicator {
  userId: string;
  color: string;
}

export interface TokenVisualState {
  id: string;
  document: TokenDocument;
  /** Current interpolated world X (equals document.x when idle). */
  renderX: number;
  /** Current interpolated world Y (equals document.y when idle). */
  renderY: number;
  /** Current interpolated rotation in degrees. */
  renderRotation: number;
  footprint: TokenFootprint;
  selected: boolean;
  hovered: boolean;
  isDragging: boolean;
  isVideo: boolean;
  videoPolicy: TokenVideoPolicy;
  targets: TokenTargetIndicator[];
  resources: TokenResourceValue[];
}

export interface TokenMoveOptions {
  animate?: boolean;
  durationMs?: number;
  snap?: boolean;
  freeMove?: boolean;
}

export interface ActiveTokenTween {
  tokenId: string;
  originX: number;
  originY: number;
  originRotation: number;
  startX: number;
  startY: number;
  startRotation: number;
  targetX: number;
  targetY: number;
  targetRotation: number;
  elapsedMs: number;
  durationMs: number;
}

export interface ActiveGroupDrag {
  pointerStartWorld: Point;
  currentPointerWorld: Point;
  freeMove: boolean;
  entries: Map<
    string,
    {
      originX: number;
      originY: number;
      previewX: number;
      previewY: number;
    }
  >;
}

export interface TokenCommittedMove {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface TokenManagerEvents {
  'tokens:changed': { reason: string };
  'tokens:selectionChanged': { selectedIds: string[] };
  'tokens:targetsChanged': { userId: string; targetIds: string[] };
  'tokens:moved': { moves: TokenCommittedMove[] };
  'tokens:moveCancelled': { tokenIds: string[] };
  [key: string]: unknown;
}

const VIDEO_EXT_REGEX = /\.(?:webm|mp4|ogv|m4v)(?:\?.*)?$/i;

export function isVideoTokenSource(src: string | null | undefined): boolean {
  return typeof src === 'string' && VIDEO_EXT_REGEX.test(src.trim());
}

export function resolveTokenVideoPolicy(profile: PerformanceProfile): TokenVideoPolicy {
  return profile === 'eco' ? 'freeze-frame' : 'play';
}

export function resolveDisplayVisibility(
  mode: TokenDocument['displayName'],
  opts: { isGm: boolean; isOwner: boolean; hovered: boolean; controlled: boolean },
): boolean {
  switch (mode) {
    case 'none':
      return false;
    case 'always':
      return true;
    case 'hover':
      return opts.hovered || opts.controlled;
    case 'control':
      return opts.controlled;
    case 'owner':
      return opts.isGm || opts.isOwner;
    case 'ownerHover':
      return (opts.isGm || opts.isOwner) && (opts.hovered || opts.controlled);
  }
}

export interface StatusIconPosition {
  status: string;
  label: string;
  count: number | null;
  x: number;
  y: number;
  size: number;
}

/**
 * Computes positions for status effect icons around/on a token in either compact 'grid'
 * or 'radial' arc mode. Supports numeric stacks like "frightened:2" or "dying:1".
 */
export function computeStatusIconLayout(
  statuses: readonly string[],
  widthPx: number,
  heightPx: number,
  layout: StatusIconLayout = 'grid',
): StatusIconPosition[] {
  if (statuses.length === 0) return [];

  const parsed = statuses.map((raw) => {
    const [name, rawCount] = raw.split(':');
    const countNum = rawCount !== undefined ? Number.parseInt(rawCount, 10) : Number.NaN;
    return {
      status: raw,
      label: (name ?? raw).slice(0, 3).toUpperCase(),
      count: Number.isFinite(countNum) ? countNum : null,
    };
  });

  if (layout === 'radial') {
    const cx = widthPx * 0.5;
    const cy = heightPx * 0.5;
    const radius = Math.max(widthPx, heightPx) * 0.52;
    const iconSize = clamp(Math.min(widthPx, heightPx) * 0.22, 14, 24);
    const stepRad = Math.min((Math.PI * 2) / Math.max(1, parsed.length), 0.55);
    const startAngle = -Math.PI * 0.75;

    return parsed.map((item, idx) => {
      const angle = startAngle + idx * stepRad;
      return {
        ...item,
        x: cx + Math.cos(angle) * radius - iconSize * 0.5,
        y: cy + Math.sin(angle) * radius - iconSize * 0.5,
        size: iconSize,
      };
    });
  }

  // Adaptive compact grid in top-left/top edge of token
  const iconSize = clamp(Math.min(widthPx, heightPx) * 0.22, 14, 24);
  const gap = 2;
  const cols = Math.max(1, Math.floor((widthPx - 4) / (iconSize + gap)));
  return parsed.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      ...item,
      x: 2 + col * (iconSize + gap),
      y: 2 + row * (iconSize + gap),
      size: iconSize,
    };
  });
}

export interface TokenManagerOptions {
  grid: GridConfig;
  profile?: PerformanceProfile;
  isGm?: boolean;
  statusIconLayout?: StatusIconLayout;
}

/**
 * Headless Token state, sizing, multi-selection, group drag, Esc cancel,
 * multi-user targeting, resource bars, and smooth tween interpolation engine.
 */
export class TokenManager {
  private grid: GridConfig;
  private profile: PerformanceProfile;
  private isGm: boolean;
  private statusIconLayout: StatusIconLayout;

  private readonly tokens = new Map<string, TokenDocument>();
  private readonly renderPositions = new Map<string, { x: number; y: number; rotation: number }>();
  private readonly resourceOverrides = new Map<string, TokenResourceValue[]>();
  private readonly selectedIds = new Set<string>();
  private readonly targetsByUser = new Map<string, { color: string; tokenIds: Set<string> }>();
  private readonly tweens = new Map<string, ActiveTokenTween>();
  private hoveredId: string | null = null;
  private activeDrag: ActiveGroupDrag | null = null;
  private marqueeRect: Rect | null = null;
  private marqueeStart: Point | null = null;

  private readonly bus = new EventBus<TokenManagerEvents>();

  constructor(options: TokenManagerOptions) {
    this.grid = { ...options.grid };
    this.profile = options.profile ?? 'balanced';
    this.isGm = options.isGm ?? true;
    this.statusIconLayout = options.statusIconLayout ?? 'grid';
  }

  on<K extends keyof TokenManagerEvents & string>(
    event: K,
    handler: (payload: TokenManagerEvents[K]) => void,
  ): Unsubscribe {
    return this.bus.on(event, handler);
  }

  get tokenCount(): number {
    return this.tokens.size;
  }

  get hasActiveTweens(): boolean {
    return this.tweens.size > 0;
  }

  get isDragging(): boolean {
    return this.activeDrag !== null;
  }

  get currentMarquee(): Rect | null {
    return this.marqueeRect ? { ...this.marqueeRect } : null;
  }

  get iconLayout(): StatusIconLayout {
    return this.statusIconLayout;
  }

  setGrid(grid: GridConfig): void {
    this.grid = { ...grid };
    this.bus.emit('tokens:changed', { reason: 'grid' });
  }

  setProfile(profile: PerformanceProfile): void {
    if (this.profile === profile) return;
    this.profile = profile;
    this.bus.emit('tokens:changed', { reason: 'profile' });
  }

  setViewerIsGm(isGm: boolean): void {
    if (this.isGm === isGm) return;
    this.isGm = isGm;
    this.bus.emit('tokens:changed', { reason: 'role' });
  }

  setStatusIconLayout(layout: StatusIconLayout): void {
    this.statusIconLayout = layout;
    this.bus.emit('tokens:changed', { reason: 'status-layout' });
  }

  setTokens(docs: readonly TokenDocument[]): void {
    this.tokens.clear();
    this.renderPositions.clear();
    this.selectedIds.clear();
    this.tweens.clear();
    this.activeDrag = null;
    this.hoveredId = null;

    for (const doc of docs) {
      this.tokens.set(doc.id, structuredClone(doc));
      this.renderPositions.set(doc.id, { x: doc.x, y: doc.y, rotation: doc.rotation });
    }
    this.bus.emit('tokens:changed', { reason: 'setTokens' });
  }

  upsertToken(doc: TokenDocument): void {
    this.tokens.set(doc.id, structuredClone(doc));
    if (!this.tweens.has(doc.id)) {
      this.renderPositions.set(doc.id, { x: doc.x, y: doc.y, rotation: doc.rotation });
    }
    this.bus.emit('tokens:changed', { reason: 'upsert' });
  }

  removeToken(id: string): boolean {
    if (!this.tokens.delete(id)) return false;
    this.renderPositions.delete(id);
    this.resourceOverrides.delete(id);
    this.selectedIds.delete(id);
    this.tweens.delete(id);
    if (this.hoveredId === id) this.hoveredId = null;
    for (const entry of this.targetsByUser.values()) {
      entry.tokenIds.delete(id);
    }
    this.bus.emit('tokens:changed', { reason: 'remove' });
    return true;
  }

  getToken(id: string): TokenDocument | null {
    const doc = this.tokens.get(id);
    return doc ? structuredClone(doc) : null;
  }

  getAllTokens(): TokenDocument[] {
    return Array.from(this.tokens.values(), (doc) => structuredClone(doc));
  }

  setTokenResources(tokenId: string, resources: TokenResourceValue[]): void {
    this.resourceOverrides.set(
      tokenId,
      resources.map((r) => ({ ...r })),
    );
    this.bus.emit('tokens:changed', { reason: 'resources' });
  }

  setHoveredToken(tokenId: string | null): void {
    if (this.hoveredId === tokenId) return;
    this.hoveredId = tokenId;
    this.bus.emit('tokens:changed', { reason: 'hover' });
  }

  hasPlayingVideoTokens(): boolean {
    if (resolveTokenVideoPolicy(this.profile) !== 'play') return false;
    for (const doc of this.tokens.values()) {
      if (!this.isGm && doc.hidden) continue;
      if (isVideoTokenSource(doc.texture.src)) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Token Transformations (Flip, Rotate, Elevation, Hidden, Disposition)
  // -------------------------------------------------------------------------
  flipToken(tokenId: string, axis: 'x' | 'y'): TokenDocument | null {
    const doc = this.tokens.get(tokenId);
    if (!doc) return null;
    if (axis === 'x') {
      doc.texture.scaleX = -doc.texture.scaleX;
    } else {
      doc.texture.scaleY = -doc.texture.scaleY;
    }
    this.bus.emit('tokens:changed', { reason: 'flip' });
    return structuredClone(doc);
  }

  rotateToken(tokenId: string, degrees: number, animate = false): TokenDocument | null {
    const doc = this.tokens.get(tokenId);
    if (!doc || doc.lockRotation) return null;
    const normalized = ((degrees % 360) + 360) % 360;
    if (!animate) {
      doc.rotation = normalized;
      const pos = this.renderPositions.get(tokenId) ?? { x: doc.x, y: doc.y, rotation: normalized };
      pos.rotation = normalized;
      this.renderPositions.set(tokenId, pos);
    } else {
      const pos = this.renderPositions.get(tokenId) ?? {
        x: doc.x,
        y: doc.y,
        rotation: doc.rotation,
      };
      const originRotation = doc.rotation;
      doc.rotation = normalized;
      this.tweens.set(tokenId, {
        tokenId,
        originX: doc.x,
        originY: doc.y,
        originRotation,
        startX: pos.x,
        startY: pos.y,
        startRotation: pos.rotation,
        targetX: doc.x,
        targetY: doc.y,
        targetRotation: normalized,
        elapsedMs: 0,
        durationMs: 180,
      });
    }
    this.bus.emit('tokens:changed', { reason: 'rotate' });
    return structuredClone(doc);
  }

  setTokenElevation(tokenId: string, elevation: number): TokenDocument | null {
    const doc = this.tokens.get(tokenId);
    if (!doc) return null;
    doc.elevation = elevation;
    this.bus.emit('tokens:changed', { reason: 'elevation' });
    return structuredClone(doc);
  }

  setTokenHidden(tokenId: string, hidden: boolean): TokenDocument | null {
    const doc = this.tokens.get(tokenId);
    if (!doc) return null;
    doc.hidden = hidden;
    if (hidden && !this.isGm) {
      this.selectedIds.delete(tokenId);
    }
    this.bus.emit('tokens:changed', { reason: 'hidden' });
    return structuredClone(doc);
  }

  // -------------------------------------------------------------------------
  // Hit Testing & Marquee Multi-Selection
  // -------------------------------------------------------------------------
  hitTestToken(worldPoint: Point): TokenDocument | null {
    const candidates = this.getVisibleTokensSorted();
    // Iterate top-most first (reverse elevation / order)
    for (let i = candidates.length - 1; i >= 0; i--) {
      const state = candidates[i]!;
      if (pointInRect(worldPoint, state.footprint.boundingRect)) {
        return state.document;
      }
    }
    return null;
  }

  selectToken(tokenId: string, additive = false): string[] {
    const doc = this.tokens.get(tokenId);
    if (!doc || (!this.isGm && doc.hidden)) {
      return this.getSelectedIds();
    }
    if (!additive) {
      this.selectedIds.clear();
      this.selectedIds.add(tokenId);
    } else if (this.selectedIds.has(tokenId)) {
      this.selectedIds.delete(tokenId);
    } else {
      this.selectedIds.add(tokenId);
    }
    const ids = this.getSelectedIds();
    this.bus.emit('tokens:selectionChanged', { selectedIds: ids });
    this.bus.emit('tokens:changed', { reason: 'select' });
    return ids;
  }

  clearSelection(): void {
    if (this.selectedIds.size === 0) return;
    this.selectedIds.clear();
    this.bus.emit('tokens:selectionChanged', { selectedIds: [] });
    this.bus.emit('tokens:changed', { reason: 'clearSelection' });
  }

  getSelectedIds(): string[] {
    return Array.from(this.selectedIds);
  }

  beginMarquee(startWorld: Point): void {
    this.marqueeStart = { ...startWorld };
    this.marqueeRect = { x: startWorld.x, y: startWorld.y, width: 0, height: 0 };
    this.bus.emit('tokens:changed', { reason: 'marquee' });
  }

  updateMarquee(currentWorld: Point): Rect | null {
    if (!this.marqueeStart) return null;
    this.marqueeRect = normalizeRect(this.marqueeStart, currentWorld);
    this.bus.emit('tokens:changed', { reason: 'marquee' });
    return { ...this.marqueeRect };
  }

  commitMarquee(additive = false): string[] {
    const rect = this.marqueeRect;
    this.marqueeStart = null;
    this.marqueeRect = null;

    if (!rect) return this.getSelectedIds();
    if (!additive) {
      this.selectedIds.clear();
    }
    for (const state of this.getVisibleTokensSorted()) {
      if (rectIntersects(rect, state.footprint.boundingRect)) {
        this.selectedIds.add(state.id);
      }
    }
    const ids = this.getSelectedIds();
    this.bus.emit('tokens:selectionChanged', { selectedIds: ids });
    this.bus.emit('tokens:changed', { reason: 'marqueeCommit' });
    return ids;
  }

  cancelMarquee(): void {
    if (!this.marqueeStart && !this.marqueeRect) return;
    this.marqueeStart = null;
    this.marqueeRect = null;
    this.bus.emit('tokens:changed', { reason: 'marqueeCancel' });
  }

  // -------------------------------------------------------------------------
  // Targeting (multi-target per user, multi-user color reticles)
  // -------------------------------------------------------------------------
  toggleTarget(tokenId: string, userId: string, userColor = '#c9b07a', additive = true): string[] {
    const doc = this.tokens.get(tokenId);
    if (!doc || (!this.isGm && doc.hidden)) {
      return this.getTargetsForUser(userId);
    }

    let entry = this.targetsByUser.get(userId);
    if (!entry) {
      entry = { color: userColor, tokenIds: new Set() };
      this.targetsByUser.set(userId, entry);
    }
    entry.color = userColor;

    if (!additive) {
      const alreadyOnly = entry.tokenIds.size === 1 && entry.tokenIds.has(tokenId);
      entry.tokenIds.clear();
      if (!alreadyOnly) {
        entry.tokenIds.add(tokenId);
      }
    } else if (entry.tokenIds.has(tokenId)) {
      entry.tokenIds.delete(tokenId);
    } else {
      entry.tokenIds.add(tokenId);
    }

    const ids = Array.from(entry.tokenIds);
    this.bus.emit('tokens:targetsChanged', { userId, targetIds: ids });
    this.bus.emit('tokens:changed', { reason: 'target' });
    return ids;
  }

  clearTargets(userId: string): void {
    const entry = this.targetsByUser.get(userId);
    if (!entry || entry.tokenIds.size === 0) return;
    entry.tokenIds.clear();
    this.bus.emit('tokens:targetsChanged', { userId, targetIds: [] });
    this.bus.emit('tokens:changed', { reason: 'clearTargets' });
  }

  getTargetsForUser(userId: string): string[] {
    return Array.from(this.targetsByUser.get(userId)?.tokenIds ?? []);
  }

  getTotalTargetedCount(): number {
    const unique = new Set<string>();
    for (const entry of this.targetsByUser.values()) {
      for (const id of entry.tokenIds) {
        unique.add(id);
      }
    }
    return unique.size;
  }

  // -------------------------------------------------------------------------
  // Group Dragging, Smooth Movement Interpolation & Esc Cancel
  // -------------------------------------------------------------------------
  beginDrag(anchorTokenId: string, pointerStartWorld: Point, freeMove = false): boolean {
    const anchor = this.tokens.get(anchorTokenId);
    if (!anchor || anchor.locked || (!this.isGm && anchor.hidden)) {
      return false;
    }

    if (!this.selectedIds.has(anchorTokenId)) {
      this.selectToken(anchorTokenId, false);
    }

    const entries = new Map<
      string,
      { originX: number; originY: number; previewX: number; previewY: number }
    >();
    for (const id of this.selectedIds) {
      const doc = this.tokens.get(id);
      if (!doc || doc.locked) continue;
      // Stop any running tween on dragged token
      this.tweens.delete(id);
      entries.set(id, {
        originX: doc.x,
        originY: doc.y,
        previewX: doc.x,
        previewY: doc.y,
      });
    }
    if (entries.size === 0) return false;

    this.activeDrag = {
      pointerStartWorld: { ...pointerStartWorld },
      currentPointerWorld: { ...pointerStartWorld },
      freeMove,
      entries,
    };
    this.bus.emit('tokens:changed', { reason: 'dragStart' });
    return true;
  }

  updateDrag(pointerWorld: Point, freeMove = false): void {
    if (!this.activeDrag) return;
    this.activeDrag.currentPointerWorld = { ...pointerWorld };
    this.activeDrag.freeMove = freeMove;

    const dx = pointerWorld.x - this.activeDrag.pointerStartWorld.x;
    const dy = pointerWorld.y - this.activeDrag.pointerStartWorld.y;

    for (const [id, entry] of this.activeDrag.entries.entries()) {
      const doc = this.tokens.get(id);
      if (!doc) continue;
      const rawX = entry.originX + dx;
      const rawY = entry.originY + dy;
      const snapped = snapTokenPosition(rawX, rawY, doc.width, doc.height, this.grid, freeMove);
      entry.previewX = snapped.x;
      entry.previewY = snapped.y;
      this.renderPositions.set(id, { x: snapped.x, y: snapped.y, rotation: doc.rotation });
    }
    this.bus.emit('tokens:changed', { reason: 'dragMove' });
  }

  commitDrag(animate = false): TokenCommittedMove[] {
    if (!this.activeDrag) return [];
    const drag = this.activeDrag;
    this.activeDrag = null;

    const moves: TokenCommittedMove[] = [];
    for (const [id, entry] of drag.entries.entries()) {
      const doc = this.tokens.get(id);
      if (!doc) continue;
      if (entry.previewX === entry.originX && entry.previewY === entry.originY) continue;
      doc.x = entry.previewX;
      doc.y = entry.previewY;
      if (animate) {
        this.tweens.set(id, {
          tokenId: id,
          originX: entry.originX,
          originY: entry.originY,
          originRotation: doc.rotation,
          startX: entry.originX,
          startY: entry.originY,
          startRotation: doc.rotation,
          targetX: entry.previewX,
          targetY: entry.previewY,
          targetRotation: doc.rotation,
          elapsedMs: 0,
          durationMs: 180,
        });
      } else {
        this.renderPositions.set(id, { x: doc.x, y: doc.y, rotation: doc.rotation });
      }
      moves.push({
        id,
        fromX: entry.originX,
        fromY: entry.originY,
        toX: entry.previewX,
        toY: entry.previewY,
      });
    }

    if (moves.length > 0) {
      this.bus.emit('tokens:moved', { moves });
    }
    this.bus.emit('tokens:changed', { reason: 'dragCommit' });
    return moves;
  }

  /**
   * Moves a token programmatically with optional smooth cubic interpolation.
   */
  moveToken(
    tokenId: string,
    targetX: number,
    targetY: number,
    opts: TokenMoveOptions = {},
  ): boolean {
    const doc = this.tokens.get(tokenId);
    if (!doc || doc.locked) return false;

    const snapped =
      opts.snap === false
        ? { x: targetX, y: targetY }
        : snapTokenPosition(
            targetX,
            targetY,
            doc.width,
            doc.height,
            this.grid,
            opts.freeMove ?? false,
          );

    const originX = doc.x;
    const originY = doc.y;
    const pos = this.renderPositions.get(tokenId) ?? {
      x: originX,
      y: originY,
      rotation: doc.rotation,
    };
    doc.x = snapped.x;
    doc.y = snapped.y;

    const animate = opts.animate ?? true;
    const durationMs = opts.durationMs ?? 240;

    if (animate && durationMs > 0) {
      this.tweens.set(tokenId, {
        tokenId,
        originX,
        originY,
        originRotation: doc.rotation,
        startX: pos.x,
        startY: pos.y,
        startRotation: pos.rotation,
        targetX: snapped.x,
        targetY: snapped.y,
        targetRotation: doc.rotation,
        elapsedMs: 0,
        durationMs,
      });
    } else {
      this.tweens.delete(tokenId);
      this.renderPositions.set(tokenId, { x: snapped.x, y: snapped.y, rotation: doc.rotation });
    }

    this.bus.emit('tokens:moved', {
      moves: [{ id: tokenId, fromX: originX, fromY: originY, toX: snapped.x, toY: snapped.y }],
    });
    this.bus.emit('tokens:changed', { reason: 'moveToken' });
    return true;
  }

  /**
   * Cancels any active drag OR active mid-flight movement tweens (bound to Escape key),
   * reverting affected tokens back to their exact pre-movement origin coordinates.
   */
  cancelMovement(): string[] {
    const cancelled: string[] = [];

    if (this.activeDrag) {
      for (const [id, entry] of this.activeDrag.entries.entries()) {
        const doc = this.tokens.get(id);
        if (!doc) continue;
        doc.x = entry.originX;
        doc.y = entry.originY;
        this.renderPositions.set(id, {
          x: entry.originX,
          y: entry.originY,
          rotation: doc.rotation,
        });
        cancelled.push(id);
      }
      this.activeDrag = null;
    }

    if (this.tweens.size > 0) {
      for (const [id, tween] of this.tweens.entries()) {
        const doc = this.tokens.get(id);
        if (!doc) continue;
        doc.x = tween.originX;
        doc.y = tween.originY;
        doc.rotation = tween.originRotation;
        this.renderPositions.set(id, {
          x: tween.originX,
          y: tween.originY,
          rotation: tween.originRotation,
        });
        cancelled.push(id);
      }
      this.tweens.clear();
    }

    if (cancelled.length > 0) {
      this.bus.emit('tokens:moveCancelled', { tokenIds: cancelled });
      this.bus.emit('tokens:changed', { reason: 'cancelMovement' });
    }
    return cancelled;
  }

  /**
   * Advances smooth token movement/rotation tweens. Returns true while any tween remains active.
   */
  updateTweens(deltaMs: number): boolean {
    if (this.tweens.size === 0) return false;
    const dt = Math.max(0, deltaMs);

    for (const [id, tween] of Array.from(this.tweens.entries())) {
      tween.elapsedMs += dt;
      const t = clamp(tween.elapsedMs / tween.durationMs, 0, 1);
      const eased = easeOutCubic(t);
      this.renderPositions.set(id, {
        x: lerp(tween.startX, tween.targetX, eased),
        y: lerp(tween.startY, tween.targetY, eased),
        rotation: lerp(tween.startRotation, tween.targetRotation, eased),
      });
      if (t >= 1) {
        this.tweens.delete(id);
      }
    }

    return this.tweens.size > 0;
  }

  // -------------------------------------------------------------------------
  // Render Snapshot
  // -------------------------------------------------------------------------
  getVisualState(id: string): TokenVisualState | null {
    const doc = this.tokens.get(id);
    if (!doc) return null;
    if (!this.isGm && doc.hidden) return null;
    const pos = this.renderPositions.get(doc.id) ?? {
      x: doc.x,
      y: doc.y,
      rotation: doc.rotation,
    };
    const footprint = getTokenFootprint(pos.x, pos.y, doc.width, doc.height, this.grid);
    const targets: TokenTargetIndicator[] = [];
    for (const [userId, entry] of this.targetsByUser.entries()) {
      if (entry.tokenIds.has(doc.id)) {
        targets.push({ userId, color: entry.color });
      }
    }
    return {
      id: doc.id,
      document: doc,
      renderX: pos.x,
      renderY: pos.y,
      renderRotation: pos.rotation,
      footprint,
      selected: this.selectedIds.has(doc.id),
      hovered: this.hoveredId === doc.id,
      isDragging: this.activeDrag?.entries.has(doc.id) ?? false,
      isVideo: isVideoTokenSource(doc.texture.src),
      videoPolicy: resolveTokenVideoPolicy(this.profile),
      resources: this.resourceOverrides.get(doc.id) ?? [],
      targets,
    };
  }

  getVisibleTokensSorted(): TokenVisualState[] {
    const videoPolicy = resolveTokenVideoPolicy(this.profile);
    const list: TokenVisualState[] = [];

    for (const doc of this.tokens.values()) {
      if (!this.isGm && doc.hidden) continue;
      const pos = this.renderPositions.get(doc.id) ?? {
        x: doc.x,
        y: doc.y,
        rotation: doc.rotation,
      };
      const footprint = getTokenFootprint(pos.x, pos.y, doc.width, doc.height, this.grid);

      const targets: TokenTargetIndicator[] = [];
      for (const [userId, entry] of this.targetsByUser.entries()) {
        if (entry.tokenIds.has(doc.id)) {
          targets.push({ userId, color: entry.color });
        }
      }

      list.push({
        id: doc.id,
        document: doc,
        renderX: pos.x,
        renderY: pos.y,
        renderRotation: pos.rotation,
        footprint,
        selected: this.selectedIds.has(doc.id),
        hovered: this.hoveredId === doc.id,
        isDragging: this.activeDrag?.entries.has(doc.id) ?? false,
        isVideo: isVideoTokenSource(doc.texture.src),
        videoPolicy,
        targets,
        resources: this.resourceOverrides.get(doc.id) ?? [],
      });
    }

    // Sort by elevation ascending, then selected/dragging tokens slightly above peers
    list.sort((a, b) => {
      if (a.document.elevation !== b.document.elevation) {
        return a.document.elevation - b.document.elevation;
      }
      return Number(a.isDragging) - Number(b.isDragging);
    });

    return list;
  }
}
