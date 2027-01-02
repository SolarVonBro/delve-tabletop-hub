import { shallowRef } from 'vue';
import type { SceneDocument } from '@delve/shared';
import { SceneHistoryManager } from './sceneHistory';

/** What players, too, put on the map. */
export type PlacedLists = Pick<SceneDocument, 'regions' | 'drawings' | 'notes'>;

/** What Ctrl+Z takes back: a move of a token, or a change whose lists go back on the canvas. */
export type OwnStep = 'move' | { lists: PlacedLists; label: string };

const isSame = (a: PlacedLists, b: PlacedLists): boolean =>
  (['regions', 'drawings', 'notes'] as const).every(
    (list) => JSON.stringify(a[list]) === JSON.stringify(b[list]),
  );

/**
 * The history of a player at the table of somebody else: their own areas, drawings and pins, and the moves
 * of their tokens, in the order they were made. The host remembers the moves and may refuse to undo one.
 */
export class OwnHistory {
  private readonly placed = new SceneHistoryManager<PlacedLists>();
  private steps: ('move' | 'placed')[] = [];
  readonly state = shallowRef({ undoCount: 0, redoCount: 0 });

  /** Another scene is on the canvas; `own` is what the player has there. */
  reset(own: PlacedLists): void {
    this.placed.reset(own);
    this.steps = [];
    this.count();
  }

  moved(): void {
    this.steps.push('move');
    this.count();
  }

  commit(own: PlacedLists, label: string, options: { coalesceKey?: string } = {}): void {
    const before = this.placed.state.value.undoCount;
    this.placed.commit(own, label, options);
    if (this.placed.state.value.undoCount > before) this.steps.push('placed');
    this.count();
  }

  /** What the player has on the map was changed by others, or the host did not take a change. */
  absorb(own: PlacedLists): void {
    this.placed.absorb(own);
  }

  /** Whether the host is to be asked to undo a move next; also when nothing is known of here. */
  get isMoveNext(): boolean {
    return this.steps.at(-1) !== 'placed';
  }

  /** The last step taken back, applied to all the lists of the scene; what others own stays as it is. */
  undo(all: PlacedLists): OwnStep {
    let step = this.steps.pop();
    while (step === 'placed') {
      const res = this.placed.undo(all);
      this.count();
      // One the host has refused left nothing to take back
      if (res && !isSame(res.scene, all)) return { lists: res.scene, label: res.label };
      step = this.steps.pop();
    }
    this.count();
    return 'move';
  }

  redo(all: PlacedLists): Exclude<OwnStep, 'move'> | null {
    const res = this.placed.redo(all);
    if (!res) return null;
    this.steps.push('placed');
    this.count();
    return { lists: res.scene, label: res.label };
  }

  /** Forgets the steps about nothing but this drawing: it was given up before it had a text. */
  forgetDrawing(id: string): void {
    const before = this.placed.state.value.undoCount;
    this.placed.forgetObject('drawings', id);
    for (let n = before - this.placed.state.value.undoCount; n > 0; n -= 1) {
      const at = this.steps.lastIndexOf('placed');
      if (at >= 0) this.steps.splice(at, 1);
    }
    this.count();
  }

  private count(): void {
    this.state.value = {
      undoCount: this.steps.length,
      redoCount: this.placed.state.value.redoCount,
    };
  }
}
