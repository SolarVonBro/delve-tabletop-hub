import { DelveMusicRoomController } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { DelveAuthClient } from '../auth/authClient.js';
import { normalizeRoomTrack } from '../delve/normalize.js';
import { DelveRepository } from '../delve/repository.js';
import { FirestoreRestClient } from '../firestore/restClient.js';
import { FakeDelveBackend } from '../testing/fakeDelveBackend.js';
import { DelveMusicRoomBridge, MUSIC_POLL_INTERVALS, roomSnapshot } from './musicRoomBridge.js';

const item = (id: string, title: string, duration = 180, extra: Record<string, unknown> = {}) => ({
  id,
  videoId: `yt-${id}`,
  title,
  duration,
  addedBy: 'gm',
  addedByName: 'Мастер',
  ...extra,
});

function seedRoom(b: FakeDelveBackend): void {
  b.seed('rooms/r1', {
    name: 'Таверна «Три огня»',
    ownerId: 'gm',
    memberUids: ['gm'],
    hostUids: ['gm'],
    updatedAt: 1,
  });
  b.seed('rooms/r1/tracks/main', {
    name: 'Музыка',
    kind: 'main',
    order: 0,
    queue: [item('q1', 'Лютня'), item('q2', 'Битва', 240)],
    current: 'q1',
    playing: true,
    position: 10,
    at: new Date(b.now() - 5000),
    volume: 80,
    loop: 'off',
    rev: 3,
    playlistId: null,
  });
  b.seed('rooms/r1/tracks/rain', {
    name: 'Дождь',
    kind: 'layer',
    order: 1,
    queue: [item('w1', 'Ливень', 600)],
    current: 'w1',
    playing: true,
    position: 0,
    at: new Date(b.now()),
    volume: 50,
    loop: 'one',
    rev: 1,
    playlistId: null,
  });
}

describe('DelveMusicRoomBridge', () => {
  it('mirrors a live Delve room into the VTT player and controls it like the site', async () => {
    const b = new FakeDelveBackend({ startTime: Date.now() });
    b.addAccount('gm', 'gm@example.test', 'pw', 'Мастер');
    seedRoom(b);
    const auth = new DelveAuthClient({ apiKey: b.apiKey, fetch: b.fetch });
    await auth.signInWithEmail('gm@example.test', 'pw');
    const fs = new FirestoreRestClient({
      projectId: b.projectId,
      fetch: b.fetch,
      getIdToken: (f) => auth.getIdToken(f),
    });
    const repo = new DelveRepository(fs, () => auth.currentUser?.uid ?? null);
    const controller = new DelveMusicRoomController();
    const pending: Array<{ fn: () => void; ms: number }> = [];
    const bridge = new DelveMusicRoomBridge({
      repo,
      roomId: 'r1',
      target: controller,
      now: () => b.now(),
      profile: 'eco',
      timers: { setTimeout: (fn, ms) => pending.push({ fn, ms }), clearTimeout: () => undefined },
    });
    await bridge.start();
    expect(pending[0]?.ms).toBe(MUSIC_POLL_INTERVALS.eco[0]);

    let state = controller.getState();
    expect(state).toMatchObject({
      roomId: 'r1',
      roomName: 'Таверна «Три огня»',
      connected: true,
      live: true,
      playing: true,
      volume: 0.8,
    });
    expect(state.currentTrack?.id).toBe('q1');
    expect(state.queue.map((t) => t.id)).toEqual(['q2']);
    expect(state.positionSec).toBeCloseTo(15, 0);
    expect(state.ambientLayers).toEqual([
      { id: 'rain', name: 'Дождь', icon: 'cloud-rain', volume: 0.5, enabled: true },
    ]);

    b.advance(3000);
    expect(controller.getSyncedPositionSec(b.now())).toBeCloseTo(18, 0);

    await bridge.pause();
    const paused = b.read('rooms/r1/tracks/main')!;
    expect(paused).toMatchObject({ playing: false, rev: 4 });
    expect(Number(paused.position)).toBeCloseTo(18, 0);
    expect(controller.getState().playing).toBe(false);

    await bridge.next();
    expect(b.read('rooms/r1/tracks/main')).toMatchObject({
      current: 'q2',
      playing: true,
      position: 0,
      rev: 5,
    });
    await bridge.setVolume(0.25);
    expect(b.read('rooms/r1/tracks/main')?.volume).toBe(25);
    await bridge.setLayerPlaying('rain', false);
    expect(b.read('rooms/r1/tracks/rain')?.playing).toBe(false);

    // Somebody on the site switches the track: the next poll picks it up.
    b.patch('rooms/r1/tracks/main', {
      current: 'q1',
      position: 30,
      playing: true,
      at: new Date(b.now()),
    });
    await bridge.poll();
    state = controller.getState();
    expect(state.currentTrack?.id).toBe('q1');
    expect(state.positionSec).toBeCloseTo(30, 0);
    bridge.stop();
  });

  it('walks a saved playlist and honours item start offsets and playback rate', () => {
    const track = normalizeRoomTrack('main', {
      kind: 'main',
      queue: [],
      playlistId: 'p1',
      current: 'b',
      playing: true,
      position: 4,
      at: 1_000,
      volume: 100,
    });
    const snap = roomSnapshot(
      { id: 'r', name: 'R' },
      [track],
      [
        {
          id: 'p1',
          name: 'Бой',
          order: 0,
          items: [item('a', 'A'), item('b', 'B', 300, { start: 60, rate: 1.5 }), item('c', 'C')],
        },
      ],
      11_000,
      0,
    );
    expect(snap.currentTrack).toMatchObject({ id: 'b', startSec: 60, rate: 1.5 });
    expect(snap.queue.map((t) => t.id)).toEqual(['c']);
    expect(snap.positionSec).toBeCloseTo(60 + 4 + 10 * 1.5, 5);
  });
});
