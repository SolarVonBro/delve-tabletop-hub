import type { SceneDocument } from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

// ---------------------------------------------------------------------------
// Scene Navigation (GM independent view vs Player active scene + Preload)
// ---------------------------------------------------------------------------
export interface SceneNavItem {
  id: string;
  name: string;
  active: boolean;
  viewed: boolean;
  navigation: boolean;
  navOrder: number;
  preloaded: boolean;
}

/**
 * Manages top-bar scene navigation with independent GM viewing vs active player scene
 * and background preloading queue.
 */
export class SceneNavController {
  private readonly scenes = new Map<string, SceneDocument>();
  private activeSceneId: string | null = null;
  private viewedSceneId: string | null = null;
  private readonly preloadedIds = new Set<string>();
  private readonly listeners = new Set<() => void>();

  onChange(handler: () => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  registerScene(scene: SceneDocument): void {
    this.scenes.set(scene.id, cloneDefault(scene));
    if (scene.active) {
      this.activeSceneId = scene.id;
      if (!this.viewedSceneId) this.viewedSceneId = scene.id;
    } else if (!this.viewedSceneId) {
      this.viewedSceneId = scene.id;
    }
    this.emit();
  }

  removeScene(sceneId: string): boolean {
    const ok = this.scenes.delete(sceneId);
    this.preloadedIds.delete(sceneId);
    if (this.activeSceneId === sceneId) {
      this.activeSceneId = this.scenes.keys().next().value ?? null;
    }
    if (this.viewedSceneId === sceneId) {
      this.viewedSceneId = this.activeSceneId;
    }
    if (ok) this.emit();
    return ok;
  }

  /**
   * Activates a scene for ALL players (GM action) and also switches GM view to it.
   */
  activateScene(sceneId: string): SceneDocument | null {
    const target = this.scenes.get(sceneId);
    if (!target) return null;
    for (const s of this.scenes.values()) {
      s.active = s.id === sceneId;
    }
    this.activeSceneId = sceneId;
    this.viewedSceneId = sceneId;
    this.preloadedIds.add(sceneId);
    this.emit();
    return cloneDefault(target);
  }

  /**
   * Switches ONLY the GM's local viewport to inspect/prepare another scene without pulling players.
   */
  viewScene(sceneId: string): SceneDocument | null {
    const target = this.scenes.get(sceneId);
    if (!target) return null;
    this.viewedSceneId = sceneId;
    this.emit();
    return cloneDefault(target);
  }

  markPreloaded(sceneId: string): boolean {
    if (!this.scenes.has(sceneId)) return false;
    this.preloadedIds.add(sceneId);
    this.emit();
    return true;
  }

  getActiveSceneId(): string | null {
    return this.activeSceneId;
  }

  getViewedSceneId(): string | null {
    return this.viewedSceneId;
  }

  getScene(id: string): SceneDocument | null {
    const s = this.scenes.get(id);
    return s ? cloneDefault(s) : null;
  }

  getNavBarItems(viewerIsGm: boolean): SceneNavItem[] {
    const list: SceneNavItem[] = [];
    for (const s of this.scenes.values()) {
      if (!viewerIsGm && !s.active && !s.navigation) continue;
      list.push({
        id: s.id,
        name: s.name,
        active: s.id === this.activeSceneId,
        viewed: s.id === this.viewedSceneId,
        navigation: s.navigation,
        navOrder: s.navOrder,
        preloaded: this.preloadedIds.has(s.id),
      });
    }
    list.sort((a, b) => a.navOrder - b.navOrder || a.name.localeCompare(b.name, 'ru'));
    return list;
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}

// ---------------------------------------------------------------------------
// Synchronized Game Pause Controller (`Space` hotkey)
// ---------------------------------------------------------------------------
export class GamePauseController {
  private paused: boolean;
  private pausedBy: string | null = null;
  private readonly listeners = new Set<(paused: boolean, by: string | null) => void>();

  constructor(initialPaused = false) {
    this.paused = initialPaused;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getPausedBy(): string | null {
    return this.pausedBy;
  }

  setPaused(paused: boolean, userId: string, isGm: boolean): boolean {
    if (!isGm) return this.paused;
    if (this.paused === paused) return this.paused;
    this.paused = paused;
    this.pausedBy = paused ? userId : null;
    for (const cb of this.listeners) cb(this.paused, this.pausedBy);
    return this.paused;
  }

  toggle(userId: string, isGm: boolean): boolean {
    return this.setPaused(!this.paused, userId, isGm);
  }

  onChange(handler: (paused: boolean, by: string | null) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }
}

// ---------------------------------------------------------------------------
// Smart Floating / Collapsible / Dockable Window Manager with Position Memory
// ---------------------------------------------------------------------------
export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ManagedWindowState extends WindowBounds {
  id: string;
  title: string;
  kind: 'journal' | 'handout' | 'macro' | 'table' | 'cards' | 'sheet' | 'custom';
  payloadId?: string;
  minimized: boolean;
  docked: 'none' | 'left' | 'right';
  zIndex: number;
}

export class WindowManager {
  private readonly windows = new Map<string, ManagedWindowState>();
  private readonly rememberedPositions = new Map<string, WindowBounds>();
  private topZ = 30;
  private readonly listeners = new Set<(windows: ManagedWindowState[]) => void>();

  onChange(handler: (windows: ManagedWindowState[]) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  open(input: {
    id: string;
    title: string;
    kind: ManagedWindowState['kind'];
    payloadId?: string;
    defaultBounds?: Partial<WindowBounds>;
    docked?: ManagedWindowState['docked'];
  }): ManagedWindowState {
    const existing = this.windows.get(input.id);
    if (existing) {
      existing.title = input.title;
      existing.minimized = false;
      existing.zIndex = ++this.topZ;
      this.emit();
      return { ...existing };
    }

    const remembered = this.rememberedPositions.get(input.id);
    const offset = (this.windows.size % 6) * 26;
    const win: ManagedWindowState = {
      id: input.id,
      title: input.title,
      kind: input.kind,
      payloadId: input.payloadId,
      x: remembered?.x ?? input.defaultBounds?.x ?? 96 + offset,
      y: remembered?.y ?? input.defaultBounds?.y ?? 92 + offset,
      width: remembered?.width ?? input.defaultBounds?.width ?? 540,
      height: remembered?.height ?? input.defaultBounds?.height ?? 420,
      minimized: false,
      docked: input.docked ?? 'none',
      zIndex: ++this.topZ,
    };
    this.windows.set(win.id, win);
    this.emit();
    return { ...win };
  }

  focus(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.zIndex = ++this.topZ;
    this.emit();
  }

  move(id: string, x: number, y: number): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.x = Math.max(8, Math.round(x));
    win.y = Math.max(48, Math.round(y));
    win.docked = 'none';
    this.rememberBounds(win);
    this.emit();
  }

  resize(id: string, width: number, height: number): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.width = Math.max(260, Math.round(width));
    win.height = Math.max(180, Math.round(height));
    this.rememberBounds(win);
    this.emit();
  }

  toggleMinimize(id: string): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.minimized = !win.minimized;
    this.emit();
  }

  setDocked(id: string, docked: ManagedWindowState['docked']): void {
    const win = this.windows.get(id);
    if (!win) return;
    win.docked = docked;
    this.emit();
  }

  close(id: string): boolean {
    const win = this.windows.get(id);
    if (!win) return false;
    this.rememberBounds(win);
    this.windows.delete(id);
    this.emit();
    return true;
  }

  listWindows(): ManagedWindowState[] {
    return Array.from(this.windows.values())
      .map((w) => ({ ...w }))
      .sort((a, b) => a.zIndex - b.zIndex);
  }

  exportRememberedPositions(): Record<string, WindowBounds> {
    const out: Record<string, WindowBounds> = {};
    for (const [id, b] of this.rememberedPositions.entries()) {
      out[id] = { ...b };
    }
    return out;
  }

  importRememberedPositions(map: Record<string, WindowBounds>): void {
    for (const [id, b] of Object.entries(map)) {
      this.rememberedPositions.set(id, { ...b });
    }
  }

  private rememberBounds(win: ManagedWindowState): void {
    this.rememberedPositions.set(win.id, {
      x: win.x,
      y: win.y,
      width: win.width,
      height: win.height,
    });
  }

  private emit(): void {
    const list = this.listWindows();
    for (const cb of this.listeners) cb(list);
  }
}

// ---------------------------------------------------------------------------
// Rebindable Hotkey Manager
// ---------------------------------------------------------------------------
export interface HotkeyBinding {
  actionId: string;
  label: string;
  combo: string; // e.g., "Space", "Ctrl+K", "Alt+C"
}

export const DEFAULT_HOTKEYS: readonly HotkeyBinding[] = [
  { actionId: 'game.pause', label: 'Пауза игры', combo: 'Space' },
  { actionId: 'search.quickInsert', label: 'Глобальный поиск (Quick Insert)', combo: 'Ctrl+K' },
  { actionId: 'sidebar.chat', label: 'Открыть Чат', combo: 'Alt+1' },
  { actionId: 'sidebar.combat', label: 'Открыть Трекер боя', combo: 'Alt+2' },
  { actionId: 'sidebar.journals', label: 'Открыть Журналы', combo: 'Alt+3' },
  { actionId: 'sidebar.tables', label: 'Открыть Таблицы бросков', combo: 'Alt+4' },
  { actionId: 'sidebar.cards', label: 'Открыть Колоды карт', combo: 'Alt+5' },
  { actionId: 'sidebar.audio', label: 'Открыть Аудио и Комнаты Delve', combo: 'Alt+6' },
  { actionId: 'combat.nextTurn', label: 'Следующий ход боя', combo: 'Alt+Right' },
];

export function normalizeKeyCombo(ev: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): string {
  const parts: string[] = [];
  if (ev.ctrlKey || ev.metaKey) parts.push('Ctrl');
  if (ev.altKey) parts.push('Alt');
  if (ev.shiftKey) parts.push('Shift');

  let key = ev.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  else if (key.startsWith('Arrow')) key = key.slice(5);

  parts.push(key);
  return parts.join('+');
}

export class HotkeyManager {
  private readonly bindings = new Map<string, HotkeyBinding>();

  constructor(defaults: readonly HotkeyBinding[] = DEFAULT_HOTKEYS) {
    for (const b of defaults) {
      this.bindings.set(b.actionId, { ...b });
    }
  }

  rebind(actionId: string, combo: string): HotkeyBinding {
    const existing = this.bindings.get(actionId);
    const updated: HotkeyBinding = {
      actionId,
      label: existing?.label ?? actionId,
      combo: combo.trim(),
    };
    this.bindings.set(actionId, updated);
    return { ...updated };
  }

  resolveAction(ev: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  }): string | null {
    const combo = normalizeKeyCombo(ev);
    for (const b of this.bindings.values()) {
      if (b.combo.toLowerCase() === combo.toLowerCase()) {
        return b.actionId;
      }
    }
    return null;
  }

  listBindings(): HotkeyBinding[] {
    return Array.from(this.bindings.values()).map((b) => ({ ...b }));
  }

  exportOverrides(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, b] of this.bindings.entries()) {
      out[id] = b.combo;
    }
    return out;
  }
}
