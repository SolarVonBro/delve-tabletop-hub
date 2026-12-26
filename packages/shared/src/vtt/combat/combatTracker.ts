import {
  createDocument,
  type CombatDocument,
  type CombatantDocument,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';
import { orderAfterDrop, sortCombatants, type InitiativeTieBreaker } from './turnOrder.js';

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
  tieBreaker?: InitiativeTieBreaker;
  /** Beaten by what the tracker itself does not know: the skull on the token. */
  isDefeated?: (combatant: CombatantDocument) => boolean;
}

export interface AddCombatantInput {
  id?: string;
  name: string;
  actorId?: string | null;
  tokenId?: string | null;
  sceneId?: string | null;
  tokenGroupId?: string | null;
  tokenGroupLinked?: boolean;
  img?: string;
  initiative?: number | null;
  hidden?: boolean;
  isNpc?: boolean;
  gmNotes?: string;
}

export type CombatantPatch = Partial<
  Pick<
    CombatantDocument,
    'name' | 'img' | 'ownName' | 'ownImg' | 'initiative' | 'hidden' | 'defeated' | 'delayed'
  >
>;

/** What a combatant takes from its token (a grouped combatant may also shift to a surviving segment). */
export type CombatantLook = Pick<CombatantDocument, 'name' | 'img' | 'isNpc'> & {
  tokenId?: string | null;
};

export interface InitiativeResult {
  readonly id: string;
  readonly value: number | null;
  /** What it was rolled with. */
  readonly statistic?: string | null;
}

export type TurnMove =
  | 'start'
  | 'nextTurn'
  | 'previousTurn'
  | 'nextRound'
  | 'previousRound'
  /** The turn passes to this combatant within the round. */
  | { readonly to: string };

/** A turn as its events see it. */
export interface TurnEvent {
  readonly combatant: CombatantDocument;
  readonly round: number;
}

/**
 * What a move of the turn has changed. `ended` and `started` are there only when the events of that turn have
 * not run in its round yet: a step back and forth does not repeat them.
 */
export interface TurnChange {
  readonly before: CombatDocument;
  readonly after: CombatDocument;
  /** Rounds that have passed; negative after a step back. */
  readonly rounds: number;
  readonly ended: TurnEvent | null;
  readonly started: TurnEvent | null;
  /** Turns that began and ended without an action: of the defeated, or of a round that was cut short. */
  readonly passed: readonly TurnEvent[];
  /** Everybody left is defeated. */
  readonly noneRemaining: boolean;
}

/** `doc` is `null` for an encounter that is gone. */
export type CombatChangeListener = (id: string, doc: CombatDocument | null) => void;

/**
 * Encounters of the world (Foundry `Combat` and `CombatEncounters`), without knowledge of the game system:
 * whose turn it is, in what order, and which events of a turn are due.
 */
export class CombatTrackerEngine {
  private tieBreaker: InitiativeTieBreaker;
  private skipDefeated = true;
  private viewedSceneId: string | null = null;
  private readonly isDefeatedElsewhere: (combatant: CombatantDocument) => boolean;

  private readonly combats = new Map<string, CombatDocument>();
  private readonly listeners = new Set<CombatChangeListener>();
  private changes = 0;
  private readonly hooks: Record<CombatHookEvent, Set<CombatHookHandler>> = {
    onCombatStart: new Set(),
    onRoundStart: new Set(),
    onTurnStart: new Set(),
    onTurnEnd: new Set(),
    onCombatEnd: new Set(),
  };

  constructor(options: CombatTrackerOptions = {}) {
    this.tieBreaker = options.tieBreaker ?? 'npc-first';
    this.isDefeatedElsewhere = options.isDefeated ?? (() => false);
  }

  /** Another number = some encounter, or which of them is on the screen, is not what it was. */
  get version(): number {
    return this.changes;
  }

  /** Order of equal initiatives (world setting); re-sorts every encounter. */
  setTieBreaker(tieBreaker: InitiativeTieBreaker): void {
    if (this.tieBreaker === tieBreaker) return;
    this.tieBreaker = tieBreaker;
    for (const combat of this.combats.values()) {
      const before = combat.combatants.map((c) => c.id).join();
      this.sort(combat);
      if (combat.combatants.map((c) => c.id).join() !== before) this.changed(combat);
    }
  }

  /** Whether "next turn" jumps over defeated combatants (world setting, on by default). */
  setSkipDefeated(skip: boolean): void {
    this.skipDefeated = skip;
  }

  /** An encounter linked to a scene is there only while that scene is on the screen. */
  setViewedScene(sceneId: string | null): void {
    if (this.viewedSceneId === sceneId) return;
    this.viewedSceneId = sceneId;
    this.changes++;
  }

  isDefeated(combatant: CombatantDocument): boolean {
    return combatant.defeated || this.isDefeatedElsewhere(combatant);
  }

  /** Every change made here, for the storage and the session; not what `applyRemote` brought. */
  onChange(listener: CombatChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  on(event: CombatHookEvent, handler: CombatHookHandler): () => void {
    this.hooks[event].add(handler);
    return () => this.hooks[event].delete(handler);
  }

  createCombat(options?: {
    id?: string;
    sceneId?: string | null;
    activate?: boolean;
  }): CombatDocument {
    const combat = createDocument(
      'Combat',
      { sceneId: options?.sceneId ?? null, active: false },
      options?.id ? { id: options.id } : undefined,
    );
    this.combats.set(combat.id, combat);
    if (options?.activate || this.combats.size === 1) this.setActiveCombat(combat.id);
    else this.changed(combat);
    return cloneDefault(combat);
  }

  /** An encounter saved by an older version gets the fields it does not have. */
  loadCombat(doc: CombatDocument): void {
    const { id, createdAt, updatedAt } = doc;
    this.combats.set(id, { ...createDocument('Combat', doc, { id }), createdAt, updatedAt });
    this.changes++;
  }

  /** The encounters as the host of the session has them. */
  applyRemote(docs: readonly CombatDocument[]): void {
    this.combats.clear();
    this.changes++;
    for (const doc of docs) this.loadCombat(doc);
  }

  deleteCombat(combatId: string): boolean {
    const existing = this.combats.get(combatId);
    if (!existing) return false;
    this.combats.delete(combatId);
    this.changes++;
    for (const listener of this.listeners) listener(combatId, null);
    if (existing.started) this.emit('onCombatEnd', existing, this.currentOf(existing));
    const [next] = this.combats.values();
    if (existing.active && next) this.setActiveCombat(next.id);
    return true;
  }

  setActiveCombat(combatId: string): CombatDocument | null {
    const chosen = this.combats.get(combatId);
    if (!chosen) return null;
    // An encounter of another scene stays the active one there
    for (const combat of new Set([chosen, ...this.combatsAt(this.viewedSceneId)])) {
      const active = combat === chosen;
      if (combat.active === active) continue;
      combat.active = active;
      this.changed(combat);
    }
    return cloneDefault(chosen);
  }

  /** The encounter of a scene, the viewed one by default: the active one, or any other that is there. */
  getActiveCombat(sceneId: string | null = this.viewedSceneId): CombatDocument | null {
    const here = this.combatsAt(sceneId);
    const combat = here.find((c) => c.active) ?? here[0];
    return combat ? cloneDefault(combat) : null;
  }

  getCombat(combatId: string): CombatDocument | null {
    const combat = this.combats.get(combatId);
    return combat ? cloneDefault(combat) : null;
  }

  /** Encounters of the viewed scene and those of no scene. */
  listCombats(): CombatDocument[] {
    return this.combatsAt(this.viewedSceneId).map((c) => cloneDefault(c));
  }

  listAllCombats(): CombatDocument[] {
    return [...this.combats.values()].map((c) => cloneDefault(c));
  }

  /** Links the encounter to a scene, or makes it one of the whole world. */
  linkToScene(combatId: string, sceneId: string | null): void {
    const combat = this.require(combatId);
    combat.sceneId = sceneId;
    this.changed(combat);
  }

  addCombatant(combatId: string, input: AddCombatantInput): CombatantDocument {
    const combat = this.require(combatId);
    const combatant = createDocument(
      'Combatant',
      {
        name: input.name,
        actorId: input.actorId ?? null,
        tokenId: input.tokenId ?? null,
        sceneId: input.sceneId ?? combat.sceneId,
        tokenGroupId: input.tokenGroupId ?? null,
        tokenGroupLinked: input.tokenGroupLinked ?? false,
        img: input.img ?? '',
        initiative: input.initiative ?? null,
        hidden: input.hidden ?? false,
        isNpc: input.isNpc ?? true,
        gmNotes: input.gmNotes ?? '',
      },
      input.id ? { id: input.id } : undefined,
    );
    combat.combatants.push(combatant);
    this.sort(combat);
    this.changed(combat);
    return cloneDefault(combatant);
  }

  updateCombatant(combatId: string, combatantId: string, patch: CombatantPatch): CombatantDocument {
    const combat = this.require(combatId);
    const combatant = this.requireCombatant(combat, combatantId);
    Object.assign(combatant, patch);
    this.sort(combat);
    this.changed(combat);
    return cloneDefault(combatant);
  }

  /** When it was the turn of the one who leaves, the turn passes on. */
  removeCombatant(combatId: string, combatantId: string): TurnChange | null {
    const combat = this.require(combatId);
    const index = combat.combatants.findIndex((c) => c.id === combatantId);
    if (index < 0) return null;
    const before = cloneDefault(combat);
    const isCurrent = combat.turn === index;
    combat.combatants.splice(index, 1);
    if (!isCurrent) {
      if (combat.turn !== null && combat.turn > index) combat.turn -= 1;
      this.changed(combat);
      return null;
    }
    combat.turn = this.standingFrom(combat, index);
    if (combat.turn === null && combat.combatants.length > 0) {
      combat.round += 1;
      combat.turn = this.standingFrom(combat, 0) ?? 0;
    }
    return this.finish(combat, before, { ended: false, started: true });
  }

  /**
   * Brings the combatants of every encounter in step with their tokens. `look` gives `null` for a token that
   * is gone: its combatant leaves; `undefined` = nothing is known about it.
   */
  followTokens(look: (combatant: CombatantDocument) => CombatantLook | null | undefined): TurnChange[] {
    const turns: TurnChange[] = [];
    for (const combat of [...this.combats.values()]) {
      let differs = false;
      for (const combatant of [...combat.combatants]) {
        const now = look(combatant);
        if (now === undefined) continue;
        if (now === null) {
          const turn = this.removeCombatant(combat.id, combatant.id);
          if (turn) turns.push(turn);
          continue;
        }
        const next: CombatantLook = {
          name: combatant.ownName ? combatant.name : now.name,
          img: combatant.ownImg ? combatant.img : now.img,
          isNpc: now.isNpc,
          ...(now.tokenId !== undefined ? { tokenId: now.tokenId } : {}),
        };
        if (
          next.name === combatant.name &&
          next.img === combatant.img &&
          next.isNpc === combatant.isNpc &&
          (next.tokenId === undefined || next.tokenId === combatant.tokenId)
        ) {
          continue;
        }
        Object.assign(combatant, next);
        differs = true;
      }
      if (!differs) continue;
      this.sort(combat);
      this.changed(combat);
    }
    return turns;
  }

  setInitiatives(combatId: string, results: readonly InitiativeResult[]): CombatDocument {
    const combat = this.require(combatId);
    for (const { id, value, statistic } of results) {
      const combatant = this.requireCombatant(combat, id);
      combatant.initiative = value;
      if (statistic !== undefined) combatant.initiativeStatistic = statistic;
    }
    this.sort(combat);
    this.changed(combat);
    return cloneDefault(combat);
  }

  setInitiative(
    combatId: string,
    combatantId: string,
    value: number | null,
    statistic?: string | null,
  ): CombatDocument {
    return this.setInitiatives(combatId, [{ id: combatantId, value, statistic }]);
  }

  /** Those who have not rolled yet: "Roll All" and "Roll NPCs" leave the others alone. */
  combatantsWithoutInitiative(combatId: string, target: 'all' | 'npcs' = 'all'): CombatantDocument[] {
    return this.require(combatId)
      .combatants.filter((c) => c.initiative === null && (target === 'all' || c.isNpc))
      .map((c) => cloneDefault(c));
  }

  /** Nobody has an initiative any more, and the round begins from the top. */
  resetInitiative(combatId: string): CombatDocument {
    const combat = this.require(combatId);
    for (const c of combat.combatants) c.initiative = null;
    this.sort(combat);
    if (combat.started) combat.turn = combat.combatants.length > 0 ? 0 : null;
    this.changed(combat);
    return cloneDefault(combat);
  }

  /** Drag and drop in the tracker: the new place gives a new initiative. `false` = nothing has moved. */
  dropCombatant(combatId: string, combatantId: string, toIndex: number): boolean {
    const combat = this.require(combatId);
    const order = orderAfterDrop(combat.combatants, combatantId, toIndex);
    if (!order) return false;
    for (const { id, initiative, priority } of order) {
      const combatant = this.requireCombatant(combat, id);
      combatant.initiative = initiative;
      if (priority !== null) {
        combatant.tiePriority = { ...combatant.tiePriority, [String(initiative)]: priority };
      }
    }
    this.sort(combat);
    this.changed(combat);
    return true;
  }

  getCurrentCombatant(combatId: string): CombatantDocument | null {
    const combat = this.combats.get(combatId);
    const combatant = combat ? this.currentOf(combat) : null;
    return combatant ? cloneDefault(combatant) : null;
  }

  /** Every change of the turn. `null` = there is nowhere to go. */
  move(combatId: string, move: TurnMove): TurnChange | null {
    const combat = this.require(combatId);
    const before = cloneDefault(combat);
    const last = combat.combatants.length - 1;
    if (move === 'start' || (!combat.started && (move === 'nextTurn' || move === 'nextRound'))) {
      if (combat.started || last < 0) return null;
      combat.started = true;
      combat.round = 1;
      combat.turn = 0;
      return this.finish(combat, before, { ended: false, started: true });
    }
    if (!combat.started) return null;

    if (typeof move === 'object') {
      const index = combat.combatants.findIndex((c) => c.id === move.to);
      if (index < 0 || index === combat.turn) return null;
      combat.turn = index;
      return this.finish(combat, before, { ended: true, started: true });
    }
    if (move === 'nextTurn' || move === 'nextRound') {
      const next = move === 'nextTurn' ? this.standingFrom(combat, (combat.turn ?? -1) + 1) : null;
      let noneRemaining = false;
      if (next === null) {
        const first = this.standingFrom(combat, 0);
        noneRemaining = first === null && last >= 0;
        combat.round += 1;
        combat.turn = last < 0 ? null : (first ?? 0);
      } else {
        combat.turn = next;
      }
      return this.finish(combat, before, { ended: true, started: true, noneRemaining });
    }
    if (move === 'previousTurn' && (combat.turn ?? last + 1) > 0) {
      combat.turn = (combat.turn ?? last + 1) - 1;
    } else {
      combat.round -= 1;
      combat.started = combat.round > 0;
      combat.turn = combat.started && last >= 0 ? last : null;
    }
    return this.finish(combat, before, { ended: false, started: false });
  }

  /** Delay: on its own turn the combatant also passes the turn on. */
  delay(combatId: string, combatantId: string): TurnChange | null {
    const combat = this.require(combatId);
    const combatant = this.requireCombatant(combat, combatantId);
    if (combatant.initiative === null || combatant.delayed) return null;
    combatant.delayed = true;
    const change =
      this.currentOf(combat) === combatant && combat.combatants.length > 1
        ? this.move(combatId, 'nextTurn')
        : null;
    if (!change) this.changed(combat);
    return change;
  }

  /** The one who has delayed comes in right after the current turn, and it is their turn. */
  join(combatId: string, combatantId: string): TurnChange | null {
    const combat = this.require(combatId);
    const combatant = this.requireCombatant(combat, combatantId);
    if (!combatant.delayed) return null;
    combatant.delayed = false;
    const current = this.currentOf(combat);
    if (!current || current === combatant) {
      this.changed(combat);
      return null;
    }
    const others = combat.combatants.filter((c) => c !== combatant);
    this.dropCombatant(combatId, combatantId, others.indexOf(current) + 1);
    // A turn that began in this round goes on: its events do not come again
    return this.move(combatId, { to: combatantId });
  }

  private combatsAt(sceneId: string | null): CombatDocument[] {
    return [...this.combats.values()].filter(
      (c) => c.sceneId === null || sceneId === null || c.sceneId === sceneId,
    );
  }

  private require(combatId: string): CombatDocument {
    const combat = this.combats.get(combatId);
    if (!combat) throw new Error(`Combat ${combatId} not found`);
    return combat;
  }

  private requireCombatant(combat: CombatDocument, combatantId: string): CombatantDocument {
    const combatant = combat.combatants.find((c) => c.id === combatantId);
    if (!combatant) throw new Error(`Combatant ${combatantId} not found`);
    return combatant;
  }

  private currentOf(combat: CombatDocument): CombatantDocument | null {
    return combat.turn === null ? null : (combat.combatants[combat.turn] ?? null);
  }

  /** The first combatant from here to the end of the round who can act. */
  private standingFrom(combat: CombatDocument, from: number): number | null {
    const index = combat.combatants.findIndex(
      (c, i) => i >= from && !(this.skipDefeated && this.isDefeated(c)),
    );
    return index < 0 ? null : index;
  }

  /** The turn stays with whoever has it. */
  private sort(combat: CombatDocument): void {
    const current = this.currentOf(combat);
    sortCombatants(combat.combatants, this.tieBreaker);
    if (current) combat.turn = combat.combatants.indexOf(current);
  }

  private changed(combat: CombatDocument): void {
    // Two changes within a millisecond are two versions
    combat.updatedAt = Math.max(Date.now(), combat.updatedAt + 1);
    const doc = cloneDefault(combat);
    this.changes++;
    for (const listener of this.listeners) listener(combat.id, doc);
  }

  /** Writes down which events of a turn are due now, so that they come once in a round. */
  private finish(
    combat: CombatDocument,
    before: CombatDocument,
    due: { ended: boolean; started: boolean; noneRemaining?: boolean },
  ): TurnChange {
    const previous = this.currentOf(before);
    const leaving = previous && combat.combatants.find((c) => c.id === previous.id);
    const current = this.currentOf(combat);

    let ended: TurnEvent | null = null;
    if (due.ended && leaving && leaving.roundOfLastTurnEnd !== before.round) {
      leaving.roundOfLastTurnEnd = before.round;
      ended = { combatant: cloneDefault(leaving), round: before.round };
    }
    const passed = due.ended ? this.passOver(combat, before) : [];
    let started: TurnEvent | null = null;
    if (due.started && current) {
      // Whoever has not come back by their next turn takes it as usual
      if (current !== leaving || combat.round !== before.round) current.delayed = false;
      if (current.roundOfLastTurn !== combat.round) {
        current.roundOfLastTurn = combat.round;
        started = { combatant: cloneDefault(current), round: combat.round };
      }
    }
    this.changed(combat);

    if (ended) this.emit('onTurnEnd', { ...before, combatants: combat.combatants }, ended.combatant);
    if (due.started && !before.started) this.emit('onCombatStart', combat, current);
    if (due.started && combat.round > before.round) {
      this.emit('onRoundStart', combat, current, previous);
    }
    if (started) this.emit('onTurnStart', combat, started.combatant, previous);
    return {
      before,
      after: cloneDefault(combat),
      rounds: before.started && combat.started ? combat.round - before.round : 0,
      ended,
      started,
      passed,
      noneRemaining: due.noneRemaining === true,
    };
  }

  /** Those between the turn that was and the one that is, once in a round each. */
  private passOver(combat: CombatDocument, before: CombatDocument): TurnEvent[] {
    const passed: TurnEvent[] = [];
    const count = combat.combatants.length;
    for (let round = before.round; round <= combat.round; round += 1) {
      const first = round === before.round ? (before.turn ?? -1) + 1 : 0;
      const end = round === combat.round ? (combat.turn ?? count) : count;
      for (const combatant of combat.combatants.slice(first, end)) {
        if (combatant.roundOfLastTurn === round) continue;
        combatant.roundOfLastTurn = round;
        passed.push({ combatant: cloneDefault(combatant), round });
      }
    }
    return passed;
  }

  private emit(
    event: CombatHookEvent,
    combat: CombatDocument,
    combatant: CombatantDocument | null,
    previousCombatant?: CombatantDocument | null,
  ): void {
    const payload: CombatLifecyclePayload = {
      combat: cloneDefault(combat),
      round: combat.round,
      turn: combat.turn,
      combatant: combatant && cloneDefault(combatant),
      ...(previousCombatant !== undefined
        ? { previousCombatant: previousCombatant && cloneDefault(previousCombatant) }
        : {}),
    };
    for (const handler of this.hooks[event]) handler(payload);
  }
}
