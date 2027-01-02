import { createDocument, type MacroDocument } from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export type VisualMacroStep =
  | { kind: 'chat'; text: string }
  | { kind: 'roll'; formula: string; flavor?: string }
  | { kind: 'notify'; message: string }
  | { kind: 'drawTable'; tableId: string }
  | { kind: 'togglePause'; paused?: boolean };

export interface MacroExecutionApi {
  userId: string;
  actorId?: string | null;
  tokenId?: string | null;
  sceneId?: string | null;
  chat: (text: string) => void | Promise<void>;
  roll: (formula: string, flavor?: string) => number | Promise<number>;
  notify: (message: string) => void;
  drawTable?: (tableId: string) => void | Promise<void>;
  togglePause?: (paused?: boolean) => void;
  /** What has started it, when that was not a click: an event of a region. */
  event?: Readonly<Record<string, unknown>>;
}

export interface MacroExecutionResult {
  ok: boolean;
  macroId: string;
  macroName: string;
  output?: unknown;
  error?: string;
}

const DISALLOWED_SCRIPT_PATTERNS = [
  /\b(?:import|require|eval|Function|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB)\b/,
  /\bconstructor\s*\.\s*constructor\b/,
  /__proto__|prototype\s*\[/,
];

/**
 * Executes chat, visual (no-code JSON steps), and sandboxed JS script macros.
 */
export class MacroController {
  private readonly macros = new Map<string, MacroDocument>();

  loadMacro(doc: MacroDocument): void {
    this.macros.set(doc.id, cloneDefault(doc));
  }

  createMacro(input: {
    id?: string;
    name: string;
    type: MacroDocument['type'];
    command: string;
    img?: string;
    scope?: MacroDocument['scope'];
    author?: string | null;
    folder?: string | null;
  }): MacroDocument {
    const doc = createDocument(
      'Macro',
      {
        name: input.name,
        type: input.type,
        command: input.command,
        img: input.img ?? '',
        scope: input.scope ?? 'global',
        author: input.author ?? null,
        folder: input.folder ?? null,
      },
      input.id ? { id: input.id } : undefined,
    );
    this.macros.set(doc.id, doc);
    return cloneDefault(doc);
  }

  createVisualMacro(input: {
    id?: string;
    name: string;
    steps: VisualMacroStep[];
    img?: string;
    author?: string | null;
  }): MacroDocument {
    return this.createMacro({
      id: input.id,
      name: input.name,
      type: 'visual',
      command: JSON.stringify(input.steps),
      img: input.img,
      author: input.author,
    });
  }

  getMacro(id: string): MacroDocument | null {
    const m = this.macros.get(id);
    return m ? cloneDefault(m) : null;
  }

  findByName(name: string): MacroDocument | null {
    const lower = name.trim().toLowerCase();
    for (const m of this.macros.values()) {
      if (m.name.toLowerCase() === lower) return cloneDefault(m);
    }
    return null;
  }

  listMacros(): MacroDocument[] {
    return Array.from(this.macros.values())
      .map((m) => cloneDefault(m))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  deleteMacro(id: string): boolean {
    return this.macros.delete(id);
  }

  updateMacro(
    id: string,
    patch: Partial<
      Pick<MacroDocument, 'name' | 'type' | 'command' | 'img' | 'scope' | 'folder' | 'ownership'>
    >,
  ): MacroDocument | null {
    const doc = this.macros.get(id);
    if (!doc) return null;
    if (patch.name !== undefined) doc.name = patch.name;
    if (patch.type !== undefined) doc.type = patch.type;
    if (patch.command !== undefined) doc.command = patch.command;
    if (patch.img !== undefined) doc.img = patch.img;
    if (patch.scope !== undefined) doc.scope = patch.scope;
    if (patch.folder !== undefined) doc.folder = patch.folder;
    if (patch.ownership !== undefined) doc.ownership = cloneDefault(patch.ownership);
    doc.updatedAt = Date.now();
    return cloneDefault(doc);
  }

  async execute(macroId: string, api: MacroExecutionApi): Promise<MacroExecutionResult> {
    const macro = this.macros.get(macroId);
    if (!macro) {
      return { ok: false, macroId, macroName: '', error: `Macro ${macroId} not found.` };
    }
    return this.run(macro, api);
  }

  /** Runs a macro that may not be in the list: the script of a region. */
  async run(
    macro: Pick<MacroDocument, 'id' | 'name' | 'type' | 'command'>,
    api: MacroExecutionApi,
  ): Promise<MacroExecutionResult> {
    try {
      if (macro.type === 'chat') {
        const lines = macro.command
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        for (const line of lines) {
          await api.chat(line);
        }
        return { ok: true, macroId: macro.id, macroName: macro.name, output: lines.length };
      }

      if (macro.type === 'visual') {
        const steps = JSON.parse(macro.command) as VisualMacroStep[];
        const results: unknown[] = [];
        for (const step of steps) {
          switch (step.kind) {
            case 'chat':
              await api.chat(step.text);
              results.push({ kind: 'chat', ok: true });
              break;
            case 'roll': {
              const total = await api.roll(step.formula, step.flavor);
              results.push({ kind: 'roll', total });
              break;
            }
            case 'notify':
              api.notify(step.message);
              results.push({ kind: 'notify', ok: true });
              break;
            case 'drawTable':
              await api.drawTable?.(step.tableId);
              results.push({ kind: 'drawTable', tableId: step.tableId });
              break;
            case 'togglePause':
              api.togglePause?.(step.paused);
              results.push({ kind: 'togglePause', paused: step.paused });
              break;
          }
        }
        return { ok: true, macroId: macro.id, macroName: macro.name, output: results };
      }

      // Sandboxed JS script macro
      for (const pattern of DISALLOWED_SCRIPT_PATTERNS) {
        if (pattern.test(macro.command)) {
          return {
            ok: false,
            macroId: macro.id,
            macroName: macro.name,
            error: 'Скрипт содержит запрещённую конструкцию безопасности песочницы.',
          };
        }
      }

      const frozenApi = Object.freeze({
        userId: api.userId,
        actorId: api.actorId ?? null,
        tokenId: api.tokenId ?? null,
        sceneId: api.sceneId ?? null,
        event: api.event ? Object.freeze({ ...api.event }) : null,
        chat: api.chat,
        roll: api.roll,
        notify: api.notify,
        drawTable: api.drawTable ?? (() => {}),
        togglePause: api.togglePause ?? (() => {}),
      });

      const AsyncFn = Object.getPrototypeOf(async function () {}).constructor as new (
        ...args: string[]
      ) => (...values: unknown[]) => Promise<unknown>;

      // Shadow dangerous globals explicitly inside strict async function scope
      const runner = new AsyncFn(
        'api',
        'window',
        'document',
        'globalThis',
        'self',
        'fetch',
        'process',
        `"use strict";\n${macro.command}`,
      );

      const output = await runner(
        frozenApi,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      );
      return { ok: true, macroId: macro.id, macroName: macro.name, output };
    } catch (err) {
      return {
        ok: false,
        macroId: macro.id,
        macroName: macro.name,
        error: err instanceof Error ? err.message : 'Ошибка выполнения макроса.',
      };
    }
  }
}

export const HOTBAR_PAGES = 5;
export const HOTBAR_SLOTS_PER_PAGE = 10;
export const HOTBAR_TOTAL_SLOTS = HOTBAR_PAGES * HOTBAR_SLOTS_PER_PAGE;

/**
 * Pointer to a card of the actor's HUD menus. Slots store no numbers: what is shown and rolled is read
 * from the live actor.
 */
export interface HudShortcutSource {
  readonly type: 'item' | 'macro';
  /** Id of the sidebar card, or of the macro. */
  readonly ref: string;
  /** Shown while the card does not exist (item sold, weapon lost). */
  readonly name: string;
  readonly img?: string | null;
  readonly custom?: { readonly name?: string; readonly img?: string };
  /** One way to do the action, dragged by its own chip (Create a Diversion: gesture). */
  readonly variant?: { readonly id: string; readonly label: string };
  /** Answers of the "Action Variants" window. */
  readonly override?: {
    readonly actionId: string;
    readonly note?: string;
    /** Multiple attack penalties to choose from, e.g. `[0, -4, -8]`. */
    readonly map?: readonly number[];
  };
}

export interface HotbarSlotBinding {
  slot: number; // 1..50
  kind:
    | 'hud'
    | 'condition'
    | 'effect'
    | 'macro'
    | 'rollTable'
    | 'item'
    | 'action'
    | 'journal'
    | 'actor'
    | 'scene'
    | 'playlist';
  targetId: string;
  label: string;
  img?: string;
  actorId?: string;
  itemId?: string;
  actionKind?: 'strike' | 'spell' | 'skill' | 'save' | 'item' | 'action';
  subtitle?: string;
  /** `hud`: the card this slot uses, and the unlinked token it was dragged from. */
  hud?: HudShortcutSource;
  tokenId?: string;
  /** `effect`: the item that is put on the selected tokens and taken off again. */
  rawDocument?: Record<string, unknown>;
}

/** What is kept between visits. */
export interface HotbarData {
  readonly page: number;
  readonly locked: boolean;
  readonly slots: readonly HotbarSlotBinding[];
}

/**
 * 5x10 Macro & Action Hotbar supporting drag-and-drop binding and `1..9, 0` hotkeys.
 */
export class HotbarManager {
  private page = 1; // 1..5
  private readonly slots = new Map<number, HotbarSlotBinding>();

  getPage(): number {
    return this.page;
  }

  setPage(nextPage: number): number {
    this.page = ((Math.floor(nextPage) - 1 + HOTBAR_PAGES) % HOTBAR_PAGES) + 1;
    return this.page;
  }

  nextPage(): number {
    return this.setPage(this.page + 1);
  }

  prevPage(): number {
    return this.setPage(this.page - 1);
  }

  bindSlot(slot: number, binding: Omit<HotbarSlotBinding, 'slot'>): HotbarSlotBinding {
    const safeSlot = Math.max(1, Math.min(HOTBAR_TOTAL_SLOTS, Math.floor(slot)));
    const record: HotbarSlotBinding = { ...binding, slot: safeSlot };
    this.slots.set(safeSlot, record);
    return { ...record };
  }

  clearSlot(slot: number): boolean {
    return this.slots.delete(slot);
  }

  moveSlot(fromSlot: number, toSlot: number): void {
    if (fromSlot === toSlot) return;
    const a = this.slots.get(fromSlot);
    const b = this.slots.get(toSlot);
    if (a) this.slots.set(toSlot, { ...a, slot: toSlot });
    else this.slots.delete(toSlot);
    if (b) this.slots.set(fromSlot, { ...b, slot: fromSlot });
    else this.slots.delete(fromSlot);
  }

  getSlot(slot: number): HotbarSlotBinding | null {
    const s = this.slots.get(slot);
    return s ? { ...s } : null;
  }

  /**
   * Returns the 10 slots of the current page (`1..10` for page 1, ..., `41..50` for page 5).
   */
  getCurrentPageSlots(): Array<{
    slot: number;
    hotkey: string;
    binding: HotbarSlotBinding | null;
  }> {
    const base = (this.page - 1) * HOTBAR_SLOTS_PER_PAGE;
    const out: Array<{ slot: number; hotkey: string; binding: HotbarSlotBinding | null }> = [];
    for (let i = 1; i <= HOTBAR_SLOTS_PER_PAGE; i++) {
      const slot = base + i;
      out.push({
        slot,
        hotkey: i === 10 ? '0' : String(i),
        binding: this.getSlot(slot),
      });
    }
    return out;
  }

  /**
   * Resolves a digit key (`'1'..'9'`, `'0'`) to the corresponding absolute slot on the active page.
   */
  resolveHotkey(key: string): HotbarSlotBinding | null {
    const offset = key === '0' ? 10 : Number.parseInt(key, 10);
    if (!Number.isFinite(offset) || offset < 1 || offset > 10) return null;
    const slot = (this.page - 1) * HOTBAR_SLOTS_PER_PAGE + offset;
    return this.getSlot(slot);
  }

  getBindings(): HotbarSlotBinding[] {
    return [...this.slots.values()].map((binding) => ({ ...binding }));
  }

  /** Replaces everything; slots out of range are dropped. */
  load(bindings: readonly HotbarSlotBinding[], page = 1): void {
    this.slots.clear();
    for (const binding of bindings) {
      const { slot } = binding;
      if (Number.isInteger(slot) && slot >= 1 && slot <= HOTBAR_TOTAL_SLOTS) {
        this.slots.set(slot, { ...binding });
      }
    }
    this.setPage(page);
  }

  exportToRecord(): Record<string, string | null> {
    const rec: Record<string, string | null> = {};
    for (const [slot, binding] of this.slots.entries()) {
      rec[String(slot)] = binding.targetId;
    }
    return rec;
  }
}
