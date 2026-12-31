import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EphemeralWireMessage, PresenceMessage } from '@delve/networking';
import { Presence, type RemoteCursor } from './presence';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(allowed = true) {
  const sent: PresenceMessage[] = [];
  const rulers: [string, string | null][] = [];
  let cursors: RemoteCursor[] = [];
  let sceneId = 'hall';
  let heard: (msg: EphemeralWireMessage) => void = () => {};
  const presence = new Presence({
    canvas: { setRemoteRuler: (userId, ruler) => rulers.push([userId, ruler?.label ?? null]) },
    getViewer: () => ({ id: 'ann', color: '#00f' }),
    getSceneId: () => sceneId,
    may: () => allowed,
    listen: (callback) => {
      heard = callback;
      return () => (heard = () => {});
    },
    send: (msg) => sent.push(msg),
    onCursors: (next) => (cursors = next),
  });
  const look = (id: string): void => {
    sceneId = id;
    presence.sceneChanged();
  };
  const cursor = (userId: string, at: string, x = 1): EphemeralWireMessage => ({
    type: 'cursor',
    userId,
    sceneId: at,
    x,
    y: 2,
    color: '#0f0',
  });
  const ruler = (at: string, points = 2): EphemeralWireMessage => ({
    type: 'ruler.preview',
    userId: 'bob',
    sceneId: at,
    waypoints: Array.from({ length: points }, (_, i) => ({ x: i, y: 0 })),
    color: '#0f0',
    label: '10',
  });
  return {
    presence,
    sent,
    rulers,
    look,
    cursor,
    ruler,
    hear: (msg: EphemeralWireMessage) => heard(msg),
    cursors: () => cursors.map(({ userId, x }) => [userId, x]),
  };
}

const line = {
  waypoints: [
    { x: 0, y: 0 },
    { x: 9, y: 0 },
  ],
  label: '5',
  tokenId: null,
};

describe('cursors and rulers of the people at the table', () => {
  it('sends the pointer in steps and never loses the last place', () => {
    const { presence, sent } = setup();
    for (let x = 0; x < 5; x++) presence.pointerMoved({ x, y: 0.4 });
    expect(sent).toMatchObject([{ type: 'cursor', sceneId: 'hall', x: 0, y: 0 }]);
    vi.advanceTimersByTime(1000);
    expect(sent.map((msg) => msg.type === 'cursor' && msg.x)).toEqual([0, 4]);
  });

  it('repeats a ruler that stands still and says when it is put away', () => {
    const { presence, sent } = setup();
    presence.rulerChanged(line);
    vi.advanceTimersByTime(3100);
    presence.rulerChanged(null);
    vi.advanceTimersByTime(10_000);
    expect(sent.map((msg) => msg.type === 'ruler.preview' && msg.waypoints.length)).toEqual([
      2, 2, 0,
    ]);
  });

  it('sends nothing without the right', () => {
    const { presence, sent } = setup(false);
    presence.pointerMoved({ x: 1, y: 1 });
    presence.rulerChanged(line);
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);
  });

  it('shows the others who look at the same scene', () => {
    const { hear, cursor, cursors, look } = setup();
    hear(cursor('ann', 'hall'));
    hear(cursor('bob', 'hall'));
    hear(cursor('eve', 'cellar'));
    expect(cursors()).toEqual([['bob', 1]]);
    look('cellar');
    expect(cursors()).toEqual([['eve', 1]]);
    look('hall');
    hear(cursor('bob', 'hall', 5));
    expect(cursors()).toEqual([['bob', 5]]);
    // Gone from the table
    hear(cursor('bob', ''));
    expect(cursors()).toEqual([]);
  });

  it('drops a ruler that is put away, lost or on another scene', () => {
    const { hear, ruler, rulers, look, presence } = setup();
    hear(ruler('cellar'));
    expect(rulers).toEqual([]);
    hear(ruler('hall'));
    hear(ruler('hall', 0));
    expect(rulers).toEqual([
      ['bob', '10'],
      ['bob', null],
    ]);
    hear(ruler('hall'));
    vi.advanceTimersByTime(9000);
    expect(rulers.slice(2)).toEqual([
      ['bob', '10'],
      ['bob', null],
    ]);
    hear(ruler('hall'));
    look('cellar');
    hear(ruler('cellar'));
    presence.dispose();
    expect(rulers.slice(4)).toEqual([
      ['bob', '10'],
      ['bob', null],
      ['bob', '10'],
      ['bob', null],
    ]);
  });
});
