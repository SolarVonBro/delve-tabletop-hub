import { DiceEngine } from '../../dice/index.js';
import {
  createDocument,
  type CombatDocument,
  type CombatantDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export type InitiativeTieBreaker = 'npc-first' | 'pc-first' | 'alphabetical';

export interface CombatLifecyclePayload {
  combat: CombatDocument;
  round: number;
  turn: number | null;
  combatant: CombatantDocument | null;
  previousCombatant?: CombatantDocument | null;
}

export type CombatHookEvent =
  'onCombatStart' | 'onRoundStart' | 'onTurnStart' | 'onTurnEnd' | 'onCombatEnd';

export type CombatHookHandler = (payload: CombatLifecyclePayload) => void;

export interface CombatTrackerOptions {
  diceEngine?: DiceEngine;
  tieBreaker?: InitiativeTieBreaker;
  defaultInitiativeFormula?: string;
}

export interface AddCombatantInput {
  id?: string;
  name: string;
  actorId?: string | null;
  tokenId?: string | null;
  sceneId?: string | null;
  img?: string;
  initiative?: number | null;
  hidden?: boolean;
  isNpc?: boolean;
  gmNotes?: string;
}

/**
 * System-agnostic multi-encounter Combat Tracker engine with:
 * - Multiple concurrent encounters (scene-bound or global).
 * - Auto initiative rolling & tie-breakers (PF2e-compatible NPC-first default, configurable).
 * - Drag-and-drop manual turn reordering, `Delay` / `Resume` turn flow, hidden & defeated toggles.
 * - Full lifecycle hooks (`onCombatStart`, `onRoundStart`, `onTurnStart`, `onTurnEnd`, `onCombatEnd`).
 */
export class CombatTrackerEngine {
  private readonly diceEngine: DiceEngine;
  private tieBreaker: InitiativeTieBreaker;
  private skipDefeated = true;
  private readonly defaultFormula: string;

  private readonly combats = new Map<string, CombatDocument>();
  private activeCombatId: string | null = null;
  private readonly hooks: Record<CombatHookEvent, Set<CombatHookHandler>> = {
    onCombatStart: new Set(),
    onRoundStart: new Set(),
    onTurnStart: new Set(),
    onTurnEnd: new Set(),
    onCombatEnd: new Set(),
  };

  constructor(options: CombatTrackerOptions = {}) {
    this.diceEngine = options.diceEngine ?? new DiceEngine();
    this.tieBreaker = options.tieBreaker ?? 'npc-first';
    this.defaultFormula = options.defaultInitiativeFormula ?? '1d20';
  }

  /** Order of equal initiatives (world setting); re-sorts every combat. */
  setTieBreaker(tieBreaker: InitiativeTieBreaker): void {
    if (this.tieBreaker === tieBreaker) return;
    this.tieBreaker = tieBreaker;
    for (const combat of this.combats.values()) {
      const activeId = this.getCurrentCombatantId(combat);
      this.sortCombatantsInPlace(combat);
      this.restoreTurnPointer(combat, activeId);
    }
  }

  /** Whether "next turn" jumps over defeated combatants (world setting, on by default). */
  setSkipDefeated(skip: boolean): void {
    this.skipDefeated = skip;
  }

  on(event: CombatHookEvent, handler: CombatHookHandler): () => void {
    this.hooks[event].add(handler);
    return () => this.hooks[event].delete(handler);
  }

  private emit(event: CombatHookEvent, payload: CombatLifecyclePayload): void {
    const snap: CombatLifecyclePayload = {
      ...payload,
      combat: cloneDefault(payload.combat),
      combatant: payload.combatant ? cloneDefault(payload.combatant) : null,
      previousCombatant: payload.previousCombatant
        ? cloneDefault(payload.previousCombatant)
        : undefined,
    };
    for (const cb of this.hooks[event]) {
      cb(snap);
    }
  }

  createCombat(options?: {
    id?: string;
    sceneId?: string | null;
    activate?: boolean;
  }): CombatDocument {
    const combat = createDocument(
      'Combat',
      {
        sceneId: options?.sceneId ?? null,
        active: options?.activate ?? this.combats.size === 0,
        started: false,
        round: 0,
        turn: null,
        combatants: [],
      },
      options?.id ? { id: options.id } : undefined,
    );
    this.combats.set(combat.id, combat);
    if (combat.active || this.activeCombatId === null) {
      this.setActiveCombat(combat.id);
    }
    return cloneDefault(this.combats.get(combat.id)!);
  }

  loadCombat(doc: CombatDocument): void {
    this.combats.set(doc.id, cloneDefault(doc));
    if (doc.active || this.activeCombatId === null) {
      this.activeCombatId = doc.id;
    }
  }

  deleteCombat(combatId: string): boolean {
    const existing = this.combats.get(combatId);
    if (!existing) return false;
    if (existing.started) {
      this.emit('onCombatEnd', {
        combat: existing,
        round: existing.round,
        turn: existing.turn,
        combatant: this.getCurrentCombatant(combatId),
      });
    }
    this.combats.delete(combatId);
    if (this.activeCombatId === combatId) {
      const next = this.combats.keys().next().value ?? null;
      this.activeCombatId = next;
      if (next) this.setActiveCombat(next);
    }
    return true;
  }

  setActiveCombat(combatId: string): CombatDocument | null {
    if (!this.combats.has(combatId)) return null;
    this.activeCombatId = combatId;
    for (const [id, c] of this.combats.entries()) {
      c.active = id === combatId;
    }
    return cloneDefault(this.combats.get(combatId)!);
  }

  getActiveCombat(): CombatDocument | null {
    if (!this.activeCombatId) return null;
    const c = this.combats.get(this.activeCombatId);
    return c ? cloneDefault(c) : null;
  }

  getCombat(combatId: string): CombatDocument | null {
    const c = this.combats.get(combatId);
    return c ? cloneDefault(c) : null;
  }

  listCombats(sceneId?: string | null): CombatDocument[] {
    const out: CombatDocument[] = [];
    for (const c of this.combats.values()) {
      if (sceneId !== undefined && c.sceneId !== null && c.sceneId !== sceneId) continue;
      out.push(cloneDefault(c));
    }
    return out;
  }

  addCombatant(combatId: string, input: AddCombatantInput): CombatantDocument {
    const combat = this.requireCombat(combatId);
    const combatant = createDocument(
      'Combatant',
      {
        name: input.name,
        actorId: input.actorId ?? null,
        tokenId: input.tokenId ?? null,
        sceneId: input.sceneId ?? combat.sceneId,
        img: input.img ?? '',
        initiative: input.initiative ?? null,
        hidden: input.hidden ?? false,
        isNpc: input.isNpc ?? true,
        gmNotes: input.gmNotes ?? '',
        sort: combat.combatants.length * 10,
      },
      input.id ? { id: input.id } : undefined,
    );

    const activeId = this.getCurrentCombatantId(combat);
    combat.combatants.push(combatant);
    this.sortCombatantsInPlace(combat);
    this.restoreTurnPointer(combat, activeId);
    combat.updatedAt = Date.now();
    return cloneDefault(combatant);
  }

  removeCombatant(combatId: string, combatantId: string): boolean {
    const combat = this.requireCombat(combatId);
    const idx = combat.combatants.findIndex((c) => c.id === combatantId);
    if (idx < 0) return false;

    const wasCurrent = combat.turn === idx;
    const activeId = wasCurrent ? null : this.getCurrentCombatantId(combat);
    combat.combatants.splice(idx, 1);

    if (combat.combatants.length === 0) {
      combat.turn = null;
    } else if (wasCurrent && combat.started) {
      combat.turn = idx % combat.combatants.length;
    } else if (activeId) {
      this.restoreTurnPointer(combat, activeId);
    }

    combat.updatedAt = Date.now();
    return true;
  }

  setInitiative(combatId: string, combatantId: string, initiative: number | null): CombatDocument {
    const combat = this.requireCombat(combatId);
    const target = combat.combatants.find((c) => c.id === combatantId);
    if (!target) throw new Error(`Combatant ${combatantId} not found`);

    const activeId = this.getCurrentCombatantId(combat);
    target.initiative = initiative;
    this.sortCombatantsInPlace(combat);
    this.restoreTurnPointer(combat, activeId);
    combat.updatedAt = Date.now();
    return cloneDefault(combat);
  }

  rollInitiative(
    combatId: string,
    target: 'all' | 'npcs' | 'pcs' | readonly string[] = 'all',
    formulaResolver?: (combatant: CombatantDocument) => string,
  ): CombatDocument {
    const combat = this.requireCombat(combatId);
    const activeId = this.getCurrentCombatantId(combat);
    const idFilter = Array.isArray(target) ? new Set(target) : null;

    for (const c of combat.combatants) {
      if (target === 'npcs' && !c.isNpc) continue;
      if (target === 'pcs' && c.isNpc) continue;
      if (idFilter && !idFilter.has(c.id)) continue;

      const formula = formulaResolver ? formulaResolver(c) : this.defaultFormula;
      const result = this.diceEngine.roll(formula);
      c.initiative = result.total;
    }

    this.sortCombatantsInPlace(combat);
    this.restoreTurnPointer(combat, activeId);
    combat.updatedAt = Date.now();
    return cloneDefault(combat);
  }

  toggleHidden(combatId: string, combatantId: string, hidden?: boolean): CombatantDocument {
    const combat = this.requireCombat(combatId);
    const c = combat.combatants.find((item) => item.id === combatantId);
    if (!c) throw new Error(`Combatant ${combatantId} not found`);
    c.hidden = hidden ?? !c.hidden;
    combat.updatedAt = Date.now();
    return cloneDefault(c);
  }

  toggleDefeated(combatId: string, combatantId: string, defeated?: boolean): CombatantDocument {
    const combat = this.requireCombat(combatId);
    const c = combat.combatants.find((item) => item.id === combatantId);
    if (!c) throw new Error(`Combatant ${combatantId} not found`);
    c.defeated = defeated ?? !c.defeated;
    combat.updatedAt = Date.now();
    return cloneDefault(c);
  }

  /**
   * Drag-and-drop manual reordering inside the turn tracker.
   * Adjusts `sort` indices and keeps the active turn pointer tracking the active combatant.
   */
  reorderCombatant(combatId: string, combatantId: string, toIndex: number): CombatDocument {
    const combat = this.requireCombat(combatId);
    const fromIdx = combat.combatants.findIndex((c) => c.id === combatantId);
    if (fromIdx < 0) throw new Error(`Combatant ${combatantId} not found`);

    const activeId = this.getCurrentCombatantId(combat);
    const clampedTarget = Math.max(0, Math.min(combat.combatants.length - 1, toIndex));
    const [moved] = combat.combatants.splice(fromIdx, 1);
    combat.combatants.splice(clampedTarget, 0, moved!);

    // Sync initiative to neighbor band if dragged across slots so order stays explicit
    combat.combatants.forEach((c, idx) => {
      c.sort = idx * 10;
    });
    this.restoreTurnPointer(combat, activeId);
    combat.updatedAt = Date.now();
    return cloneDefault(combat);
  }

  getCurrentCombatant(combatId: string): CombatantDocument | null {
    const combat = this.combats.get(combatId);
    if (!combat || combat.turn === null) return null;
    const c = combat.combatants[combat.turn];
    return c ? cloneDefault(c) : null;
  }

  startCombat(combatId: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    if (combat.combatants.length === 0) {
      throw new Error('Cannot start combat with no combatants.');
    }

    this.sortCombatantsInPlace(combat);
    combat.started = true;
    combat.round = 1;
    combat.turn = 0;
    combat.updatedAt = Date.now();

    const first = combat.combatants[0] ?? null;
    this.emit('onCombatStart', { combat, round: 1, turn: 0, combatant: first });
    this.emit('onRoundStart', { combat, round: 1, turn: 0, combatant: first });
    this.emit('onTurnStart', { combat, round: 1, turn: 0, combatant: first });
    return cloneDefault(combat);
  }

  nextTurn(combatId: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    if (!combat.started) {
      return this.startCombat(combatId);
    }
    if (combat.combatants.length === 0) return cloneDefault(combat);

    const prevTurn = combat.turn ?? 0;
    const prevCombatant = combat.combatants[prevTurn] ?? null;
    this.emit('onTurnEnd', {
      combat,
      round: combat.round,
      turn: prevTurn,
      combatant: prevCombatant,
    });

    let nextIndex = prevTurn + 1;
    let wrapped = false;

    // Skip defeated combatants automatically if non-defeated combatants exist
    const hasStanding = this.skipDefeated && combat.combatants.some((c) => !c.defeated);
    for (let guard = 0; guard < combat.combatants.length; guard++) {
      if (nextIndex >= combat.combatants.length) {
        nextIndex = 0;
        wrapped = true;
      }
      if (!hasStanding || !combat.combatants[nextIndex]!.defeated) {
        break;
      }
      nextIndex += 1;
    }

    if (wrapped) {
      combat.round += 1;
    }
    combat.turn = nextIndex;
    combat.updatedAt = Date.now();

    const nextCombatant = combat.combatants[nextIndex] ?? null;
    if (wrapped) {
      this.emit('onRoundStart', {
        combat,
        round: combat.round,
        turn: nextIndex,
        combatant: nextCombatant,
        previousCombatant: prevCombatant,
      });
    }
    this.emit('onTurnStart', {
      combat,
      round: combat.round,
      turn: nextIndex,
      combatant: nextCombatant,
      previousCombatant: prevCombatant,
    });

    return cloneDefault(combat);
  }

  previousTurn(combatId: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    if (!combat.started || combat.combatants.length === 0) return cloneDefault(combat);

    const current = combat.turn ?? 0;
    let prevIndex = current - 1;
    if (prevIndex < 0) {
      if (combat.round <= 1) {
        return cloneDefault(combat);
      }
      combat.round -= 1;
      prevIndex = combat.combatants.length - 1;
    }
    combat.turn = prevIndex;
    combat.updatedAt = Date.now();
    this.emit('onTurnStart', {
      combat,
      round: combat.round,
      turn: prevIndex,
      combatant: combat.combatants[prevIndex] ?? null,
    });
    return cloneDefault(combat);
  }

  nextRound(combatId: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    if (!combat.started) return this.startCombat(combatId);

    const prevCombatant = combat.turn !== null ? (combat.combatants[combat.turn] ?? null) : null;
    this.emit('onTurnEnd', {
      combat,
      round: combat.round,
      turn: combat.turn,
      combatant: prevCombatant,
    });

    combat.round += 1;
    combat.turn = combat.combatants.length > 0 ? 0 : null;
    combat.updatedAt = Date.now();

    const first = combat.combatants[0] ?? null;
    this.emit('onRoundStart', {
      combat,
      round: combat.round,
      turn: combat.turn,
      combatant: first,
      previousCombatant: prevCombatant,
    });
    this.emit('onTurnStart', {
      combat,
      round: combat.round,
      turn: combat.turn,
      combatant: first,
      previousCombatant: prevCombatant,
    });
    return cloneDefault(combat);
  }

  /**
   * PF2e / Foundry Delay action: marks the active (or given) combatant as `delayed`
   * and immediately passes the turn to the next combatant.
   */
  delayTurn(combatId: string, combatantId?: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    const targetId = combatantId ?? this.getCurrentCombatantId(combat);
    if (!targetId) return cloneDefault(combat);

    const idx = combat.combatants.findIndex((c) => c.id === targetId);
    if (idx < 0) throw new Error(`Combatant ${targetId} not found`);

    combat.combatants[idx]!.delayed = true;
    combat.updatedAt = Date.now();

    if (combat.started && combat.turn === idx) {
      return this.nextTurn(combatId);
    }
    return cloneDefault(combat);
  }

  /**
   * Resumes a delayed combatant, moving them immediately into the active turn slot
   * (or specified `insertAtIndex`) and adopting the matching initiative band.
   */
  resumeDelayedTurn(combatId: string, combatantId: string, insertAtIndex?: number): CombatDocument {
    const combat = this.requireCombat(combatId);
    const fromIdx = combat.combatants.findIndex((c) => c.id === combatantId);
    if (fromIdx < 0) throw new Error(`Combatant ${combatantId} not found`);

    const combatant = combat.combatants[fromIdx]!;
    combatant.delayed = false;

    const targetIndex =
      insertAtIndex !== undefined
        ? Math.max(0, Math.min(combat.combatants.length - 1, insertAtIndex))
        : (combat.turn ?? 0);

    // Adopt initiative of the slot we are jumping into (matching PF2e Delay initiative shift)
    const reference = combat.combatants[targetIndex];
    if (reference && reference.id !== combatant.id && reference.initiative !== null) {
      combatant.initiative = reference.initiative;
    }

    combat.combatants.splice(fromIdx, 1);
    const adjustedTarget = Math.max(0, Math.min(combat.combatants.length, targetIndex));
    combat.combatants.splice(adjustedTarget, 0, combatant);
    combat.combatants.forEach((c, i) => {
      c.sort = i * 10;
    });

    if (combat.started) {
      combat.turn = adjustedTarget;
      this.emit('onTurnStart', {
        combat,
        round: combat.round,
        turn: adjustedTarget,
        combatant,
      });
    }
    combat.updatedAt = Date.now();
    return cloneDefault(combat);
  }

  endCombat(combatId: string): CombatDocument {
    const combat = this.requireCombat(combatId);
    const current = this.getCurrentCombatant(combatId);
    combat.started = false;
    combat.round = 0;
    combat.turn = null;
    for (const c of combat.combatants) {
      c.delayed = false;
    }
    combat.updatedAt = Date.now();
    this.emit('onCombatEnd', { combat, round: 0, turn: null, combatant: current });
    return cloneDefault(combat);
  }

  private requireCombat(combatId: string): CombatDocument {
    const c = this.combats.get(combatId);
    if (!c) throw new Error(`Combat ${combatId} not found`);
    return c;
  }

  private getCurrentCombatantId(combat: CombatDocument): string | null {
    if (combat.turn === null) return null;
    return combat.combatants[combat.turn]?.id ?? null;
  }

  private restoreTurnPointer(combat: CombatDocument, activeId: string | null): void {
    if (!combat.started || !activeId) return;
    const newIdx = combat.combatants.findIndex((c) => c.id === activeId);
    combat.turn = newIdx >= 0 ? newIdx : combat.combatants.length > 0 ? 0 : null;
  }

  private sortCombatantsInPlace(combat: CombatDocument): void {
    combat.combatants.sort((a, b) => {
      const aInit = a.initiative ?? Number.NEGATIVE_INFINITY;
      const bInit = b.initiative ?? Number.NEGATIVE_INFINITY;
      if (aInit !== bInit) return bInit - aInit;

      if (this.tieBreaker === 'npc-first' && a.isNpc !== b.isNpc) {
        return a.isNpc ? -1 : 1;
      }
      if (this.tieBreaker === 'pc-first' && a.isNpc !== b.isNpc) {
        return a.isNpc ? 1 : -1;
      }
      if (a.sort !== b.sort) return a.sort - b.sort;
      return a.name.localeCompare(b.name, 'ru');
    });
    combat.combatants.forEach((c, idx) => {
      c.sort = idx * 10;
    });
  }
}
