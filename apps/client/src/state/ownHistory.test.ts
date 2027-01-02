import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { OwnHistory, type PlacedLists } from './ownHistory';

const drawing = (x: number) => createDocument('Drawing', { author: 'mira', x });
const lists = (...drawings: PlacedLists['drawings']): PlacedLists => ({
  regions: [],
  drawings,
  notes: [],
});

describe('history of a player', () => {
  it('takes back the own drawing and leaves what the others have drawn meanwhile', () => {
    const history = new OwnHistory();
    const [own, other] = [drawing(10), drawing(500)];
    history.reset(lists());
    history.commit(lists(own), 'creation');
    expect(history.undo(lists(own, other))).toEqual({ lists: lists(other), label: 'creation' });
    expect(
      history
        .redo(lists(other))
        ?.lists.drawings.map(({ id }) => id)
        .sort(),
    ).toEqual([own.id, other.id].sort());
    expect(history.state.value).toEqual({ undoCount: 1, redoCount: 0 });
  });

  it('goes back through moves and drawings in the order they were made', () => {
    const history = new OwnHistory();
    const own = drawing(10);
    history.reset(lists());
    history.moved();
    history.commit(lists(own), 'creation');
    expect(history.isMoveNext).toBe(false);
    history.moved();
    expect(history.isMoveNext).toBe(true);
    expect(history.undo(lists(own))).toBe('move');
    expect(history.undo(lists(own))).toMatchObject({ lists: lists() });
    expect(history.undo(lists())).toBe('move');
    // Moves made before this page was opened are known to the host
    expect(history.undo(lists())).toBe('move');
  });

  it('passes by a drawing that the host did not take, and one that got no text', () => {
    const history = new OwnHistory();
    const [kept, refused, empty] = [drawing(1), drawing(2), drawing(3)];
    history.reset(lists());
    history.commit(lists(kept), 'creation');
    history.commit(lists(kept, refused), 'creation');
    history.absorb(lists(kept));
    history.commit(lists(kept, empty), 'creation');
    history.commit(lists(kept), 'removal');
    history.forgetDrawing(empty.id);
    expect(history.undo(lists(kept))).toMatchObject({ lists: lists() });
  });
});
