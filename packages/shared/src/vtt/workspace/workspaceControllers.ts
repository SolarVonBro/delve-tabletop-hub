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
export type HotkeyGroup = 'general' | 'canvas' | 'layers' | 'hotbar' | 'combat' | 'sidebar';

export interface HotkeyBinding {
  actionId: string;
  /** Fallback label; the interface shows the i18n key `settings.controls.actions.<actionId>`. */
  label: string;
  /** Normalized combo such as `Space`, `Ctrl+K`, `Alt+Right`; an empty string means unbound. */
  combo: string;
  group?: HotkeyGroup;
  /** Works while it is held; a modifier alone will do. */
  hold?: boolean;
}

const LAYER_HOTKEYS: HotkeyBinding[] = Array.from({ length: 8 }, (_, i) => ({
  actionId: `layer.${i + 1}`,
  label: `Слой ${i + 1}`,
  combo: `Alt+${i + 1}`,
  group: 'layers' as const,
}));

const HOTBAR_HOTKEYS: HotkeyBinding[] = Array.from({ length: 10 }, (_, i) => ({
  actionId: `hotbar.${i + 1}`,
  label: `Ячейка хотбара ${i + 1}`,
  combo: String((i + 1) % 10),
  group: 'hotbar' as const,
}));

/** Sidebar tabs have no default keys: `Alt+digit` belongs to scene layers. */
const SIDEBAR_HOTKEYS: HotkeyBinding[] = [
  'chat',
  'combat',
  'scenes',
  'actors',
  'items',
  'journals',
  'compendiums',
  'playlists',
  'macros',
  'settings',
].map((tab) => ({ actionId: `sidebar.${tab}`, label: tab, combo: '', group: 'sidebar' as const }));

export const DEFAULT_HOTKEYS: readonly HotkeyBinding[] = [
  { actionId: 'game.pause', label: 'Пауза игры', combo: 'Space', group: 'general' },
  { actionId: 'search.quickInsert', label: 'Быстрый поиск', combo: 'Ctrl+K', group: 'general' },
  { actionId: 'chat.focus', label: 'Написать в чат', combo: 'Shift+C', group: 'general' },
  { actionId: 'edit.undo', label: 'Отменить', combo: 'Ctrl+Z', group: 'general' },
  { actionId: 'edit.redo', label: 'Повторить', combo: 'Ctrl+Y', group: 'general' },
  { actionId: 'canvas.fit', label: 'Вписать сцену', combo: 'F', group: 'canvas' },
  { actionId: 'canvas.gmVision', label: 'Зрение мастера', combo: 'Ctrl+G', group: 'canvas' },
  { actionId: 'token.target', label: 'Выбрать цель', combo: 'T', group: 'canvas' },
  { actionId: 'object.delete', label: 'Удалить выделенное', combo: 'Delete', group: 'canvas' },
  { actionId: 'hud.setActor', label: 'HUD: назначить персонажа', combo: '', group: 'canvas' },
  { actionId: 'hud.filter', label: 'HUD: фильтр панели', combo: 'Ctrl+F', group: 'canvas' },
  ...LAYER_HOTKEYS,
  ...HOTBAR_HOTKEYS,
  { actionId: 'combat.nextTurn', label: 'Следующий ход', combo: 'Alt+Right', group: 'combat' },
  { actionId: 'combat.prevTurn', label: 'Предыдущий ход', combo: 'Alt+Left', group: 'combat' },
  {
    actionId: 'combat.alternate',
    label: 'Панель боя: другие кнопки',
    combo: 'Ctrl',
    group: 'combat',
    hold: true,
  },
  ...SIDEBAR_HOTKEYS,
];

export interface HotkeyEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS']);

/**
 * Combo string of a key event. Letters and digits come from the physical key (`event.code`), so `F`
 * and `T` work in the Russian layout too.
 */
export function normalizeKeyCombo(ev: HotkeyEventLike): string {
  const parts: string[] = [];
  if (ev.ctrlKey || ev.metaKey) parts.push('Ctrl');
  if (ev.altKey) parts.push('Alt');
  if (ev.shiftKey) parts.push('Shift');

  let key = ev.key;
  const letter = /^Key([A-Z])$/.exec(ev.code ?? '');
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(ev.code ?? '');
  if (letter) key = letter[1]!;
  else if (digit) key = digit[1]!;
  else if (key === ' ' || ev.code === 'Space') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  else if (key.startsWith('Arrow')) key = key.slice(5);

  parts.push(key);
  return parts.join('+');
}

/** The key itself, without the modifiers held with it: what a held binding is compared with. */
export function heldKey(ev: HotkeyEventLike): string {
  if (ev.key === 'Control' || ev.key === 'Meta') return 'Ctrl';
  if (isModifierOnlyKey(ev)) return ev.key;
  const { key, code } = ev;
  return normalizeKeyCombo({ key, code });
}

/** Whether the event is only a modifier press (nothing to bind yet). */
export function isModifierOnlyKey(ev: Pick<HotkeyEventLike, 'key'>): boolean {
  return MODIFIER_KEYS.has(ev.key);
}

/** Canonical spelling of a typed combo: `ctrl + k` -> `Ctrl+K`, `alt+arrowright` -> `Alt+Right`. */
export function normalizeComboString(combo: string): string {
  const raw = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (raw.length === 0) return '';
  const mods = new Set<string>();
  let key = '';
  for (const part of raw) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'meta' || lower === 'cmd')
      mods.add('Ctrl');
    else if (lower === 'alt' || lower === 'option') mods.add('Alt');
    else if (lower === 'shift') mods.add('Shift');
    else key = part;
  }
  if (!key) return mods.size === 1 ? [...mods][0]! : '';
  if (key.length === 1) key = key.toUpperCase();
  else if (/^arrow/i.test(key)) key = key.slice(5);
  else if (key.toLowerCase() === 'space') key = 'Space';
  else key = key.charAt(0).toUpperCase() + key.slice(1);
  if (/^(left|right|up|down)$/i.test(key))
    key = key.charAt(0).toUpperCase() + key.slice(1).toLowerCase();
  return [...['Ctrl', 'Alt', 'Shift'].filter((m) => mods.has(m)), key].join('+');
}

export interface HotkeyConflict {
  combo: string;
  actionIds: string[];
}

export class HotkeyManager {
  private readonly bindings = new Map<string, HotkeyBinding>();
  private readonly defaults = new Map<string, HotkeyBinding>();
  private readonly listeners = new Set<() => void>();

  constructor(defaults: readonly HotkeyBinding[] = DEFAULT_HOTKEYS) {
    for (const b of defaults) {
      const clean = { ...b, combo: normalizeComboString(b.combo) };
      this.defaults.set(b.actionId, clean);
      this.bindings.set(b.actionId, { ...clean });
    }
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  rebind(actionId: string, combo: string): HotkeyBinding {
    const existing = this.bindings.get(actionId) ?? this.defaults.get(actionId);
    const updated: HotkeyBinding = {
      actionId,
      label: existing?.label ?? actionId,
      combo: normalizeComboString(combo),
      group: existing?.group,
      ...(existing?.hold ? { hold: true } : {}),
    };
    this.bindings.set(actionId, updated);
    this.emit();
    return { ...updated };
  }

  unbind(actionId: string): void {
    this.rebind(actionId, '');
  }

  reset(actionId: string): void {
    const def = this.defaults.get(actionId);
    if (!def) return;
    this.bindings.set(actionId, { ...def });
    this.emit();
  }

  resetAll(): void {
    for (const def of this.defaults.values()) this.bindings.set(def.actionId, { ...def });
    this.emit();
  }

  defaultCombo(actionId: string): string {
    return this.defaults.get(actionId)?.combo ?? '';
  }

  comboOf(actionId: string): string {
    return this.bindings.get(actionId)?.combo ?? '';
  }

  /** First action bound to the event's combo (unbound actions never match). */
  resolveAction(ev: HotkeyEventLike): string | null {
    return this.resolveActions(ev)[0] ?? null;
  }

  /** Every action bound to the event's combo, in definition order. */
  resolveActions(ev: HotkeyEventLike): string[] {
    const combo = normalizeKeyCombo(ev).toLowerCase();
    const out: string[] = [];
    for (const b of this.bindings.values()) {
      if (b.combo && !b.hold && b.combo.toLowerCase() === combo) out.push(b.actionId);
    }
    return out;
  }

  /** Whether this key is the one that `actionId` works with while it is held. */
  isHeldBy(actionId: string, ev: HotkeyEventLike): boolean {
    const combo = this.comboOf(actionId);
    return combo !== '' && combo.toLowerCase() === heldKey(ev).toLowerCase();
  }

  listBindings(): HotkeyBinding[] {
    return Array.from(this.bindings.values()).map((b) => ({ ...b }));
  }

  /** Combos used by more than one action. */
  findConflicts(): HotkeyConflict[] {
    const byCombo = new Map<string, string[]>();
    for (const b of this.bindings.values()) {
      if (!b.combo) continue;
      const k = b.combo.toLowerCase();
      byCombo.set(k, [...(byCombo.get(k) ?? []), b.actionId]);
    }
    const out: HotkeyConflict[] = [];
    for (const ids of byCombo.values()) {
      if (ids.length > 1) out.push({ combo: this.bindings.get(ids[0]!)!.combo, actionIds: ids });
    }
    return out;
  }

  /** Actions other than `actionId` that already use `combo`. */
  conflictsWith(actionId: string, combo: string): string[] {
    const k = normalizeComboString(combo).toLowerCase();
    if (!k) return [];
    return Array.from(this.bindings.values())
      .filter((b) => b.actionId !== actionId && b.combo.toLowerCase() === k)
      .map((b) => b.actionId);
  }

  /** Only the bindings that differ from the defaults (what the client stores). */
  exportOverrides(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [id, b] of this.bindings.entries()) {
      if (b.combo !== (this.defaults.get(id)?.combo ?? '')) out[id] = b.combo;
    }
    return out;
  }

  /** Restores stored overrides on top of the defaults; unknown actions are ignored. */
  applyOverrides(overrides: Readonly<Record<string, unknown>>): void {
    for (const def of this.defaults.values()) this.bindings.set(def.actionId, { ...def });
    for (const [id, combo] of Object.entries(overrides)) {
      const def = this.defaults.get(id);
      if (!def || typeof combo !== 'string') continue;
      this.bindings.set(id, { ...def, combo: normalizeComboString(combo) });
    }
    this.emit();
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }
}
