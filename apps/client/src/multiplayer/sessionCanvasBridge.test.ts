import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import { bindClientToCanvas, bindHostToCanvas, type BridgeCanvas } from './sessionCanvasBridge';

type Handler = (payload: never) => void;

/** Canvas double with the real engine's event behaviour (every move emits `tokens:moved`). */
class FakeCanvas implements BridgeCanvas {
  readonly docs = new Map<string, TokenDocument>();
  readonly walls = new Map<string, WallDocument['ds']>();
  readonly log: string[] = [];
  private readonly handlers = new Map<string, Set<Handler>>();

  load(scene: SceneDocument): void {
    this.docs.clear();
    for (const t of scene.tokens) this.docs.set(t.id, structuredClone(t));
    this.walls.clear();
    for (const w of scene.walls) this.walls.set(w.id, w.ds);
    this.log.push(`load:${scene.id}`);
  }

  private emit(event: string, payload: unknown): void {
    for (const h of this.handlers.get(event) ?? []) (h as (p: unknown) => void)(payload);
  }

  private on(event: string, handler: Handler): () => void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
    return () => this.handlers.get(event)!.delete(handler);
  }

  readonly tokens = {
    getToken: (id: string) => {
      const doc = this.docs.get(id);
      return doc ? structuredClone(doc) : null;
    },
    upsertToken: (doc: TokenDocument) => {
      this.docs.set(doc.id, structuredClone(doc));
      this.log.push(`upsert:${doc.name}`);
      this.emit('tokens:changed', { reason: 'upsert' });
    },
    removeToken: (id: string) => {
      const had = this.docs.delete(id);
      if (had) this.log.push(`remove:${id}`);
      this.emit('tokens:changed', { reason: 'remove' });
      return had;
    },
    moveToken: (id: string, x: number, y: number, opts?: { animate?: boolean }) => {
      const doc = this.docs.get(id);
      if (!doc) return false;
      const from = { x: doc.x, y: doc.y };
      doc.x = x;
      doc.y = y;
      this.log.push(`move:${doc.name}:${x},${y}${opts?.animate ? ':animated' : ''}`);
      this.emit('tokens:moved', { moves: [{ id, fromX: from.x, fromY: from.y, toX: x, toY: y }] });
      return true;
    },
    on: ((event: string, handler: Handler) =>
      this.on(event, handler)) as BridgeCanvas['tokens']['on'],
  };

  readonly doors = {
    on: ((event: string, handler: Handler) =>
      this.on(event, handler)) as BridgeCanvas['doors']['on'],
  };

  async setDoorState(wallId: string, ds: WallDocument['ds']): Promise<boolean> {
    if (this.walls.get(wallId) === ds) return false;
    this.walls.set(wallId, ds);
    this.log.push(`door:${wallId}:${ds}`);
    return true;
  }

  /** What a person does with the mouse: the engine changes its state and announces it. */
  drag(id: string, x: number, y: number): void {
    this.tokens.moveToken(id, x, y);
  }

  useDoor(wallId: string, ds: WallDocument['ds']): void {
    this.walls.set(wallId, ds);
    this.emit('door:stateChanged', { wallId, previousState: 'closed', nextState: ds });
  }

  setHidden(id: string, hidden: boolean): void {
    this.docs.get(id)!.hidden = hidden;
    this.emit('tokens:changed', { reason: 'hidden' });
  }
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const hero = createDocument('Actor', {
    name: 'Герой',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
  });
  const foeActor = createDocument('Actor', {
    name: 'Враг',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const heroToken = createDocument('Token', { name: 'hero', actorId: hero.id, x: 100, y: 100 });
  const foe = createDocument('Token', { name: 'foe', actorId: foeActor.id, x: 500, y: 100 });
  const ambush = createDocument('Token', {
    name: 'ambush',
    actorId: foeActor.id,
    x: 900,
    y: 100,
    hidden: true,
  });
  const door = createDocument('Wall', { c: [300, 0, 300, 200], door: 'door', ds: 'closed' });
  const wall = createDocument('Wall', { c: [0, 0, 0, 200] });
  const scene = createDocument('Scene', {
    name: 'Склеп',
    active: true,
    tokens: [heroToken, foe, ambush],
    walls: [door, wall],
  });

  const storage = new MemoryStorageAdapter();
  await storage.open();
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Мир', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'Мастер', role: USER_ROLES.GM }),
    storage,
    batchWindowMs: 0,
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  host.upsertDocument('Actor', foeActor, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });

  const gmCanvas = new FakeCanvas();
  gmCanvas.load(scene);
  const hostBridge = bindHostToCanvas({ host, canvas: gmCanvas, getSceneId: () => scene.id });

  const pair = createMemoryTransportPair('player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({
    auth: { displayName: 'Игрок', authMethod: 'guest' },
    pingIntervalMs: 0,
  });
  await client.connect(pair.clientLink);
  await tick();

  const playerCanvas = new FakeCanvas();
  const shown: string[] = [];
  const clientBridge = bindClientToCanvas({
    client,
    canvas: playerCanvas,
    showScene: (s) => {
      shown.push(s.id);
      playerCanvas.load(s);
    },
  });

  const dispose = () => {
    hostBridge.dispose();
    clientBridge.dispose();
    client.dispose();
    host.dispose();
  };
  return {
    host,
    client,
    scene,
    heroToken,
    foe,
    ambush,
    door,
    gmCanvas,
    playerCanvas,
    shown,
    dispose,
  };
}

describe('session ↔ canvas bridge', () => {
  it('shows the GM scene to a player without GM secrets', async () => {
    const { playerCanvas, shown, scene, ambush, dispose } = await setup();
    expect(shown).toEqual([scene.id]);
    expect([...playerCanvas.docs.values()].map((t) => t.name).sort()).toEqual(['foe', 'hero']);
    expect(playerCanvas.docs.has(ambush.id)).toBe(false);
    dispose();
  });

  it('a player drag reaches the host and the GM canvas, without echoing back', async () => {
    const { host, scene, heroToken, gmCanvas, playerCanvas, shown, dispose } = await setup();
    playerCanvas.drag(heroToken.id, 200, 100);
    await tick();
    expect(host.getDocument('Scene', scene.id)!.tokens[0]!.x).toBe(200);
    expect(gmCanvas.log).toContain('move:hero:200,100:animated');
    // The mover's own canvas is not moved again by the host's echo.
    expect(playerCanvas.log.filter((l) => l.startsWith('move:hero'))).toEqual([
      'move:hero:200,100',
    ]);
    // Moves are applied as moves: no scene reloads and no token rebuilds on either side.
    expect(shown).toEqual([scene.id]);
    expect(playerCanvas.log.filter((l) => !l.startsWith('move:'))).toEqual([`load:${scene.id}`]);
    expect(gmCanvas.log.filter((l) => !l.startsWith('move:'))).toEqual([`load:${scene.id}`]);
    dispose();
  });

  it('a GM drag reaches the player, a refused player drag snaps back', async () => {
    const { host, scene, foe, gmCanvas, playerCanvas, dispose } = await setup();
    gmCanvas.drag(foe.id, 600, 100);
    await tick();
    expect(host.getDocument('Scene', scene.id)!.tokens[1]!.x).toBe(600);
    expect(playerCanvas.docs.get(foe.id)!.x).toBe(600);
    expect(gmCanvas.log.filter((l) => l.startsWith('move:foe'))).toEqual(['move:foe:600,100']);

    playerCanvas.drag(foe.id, 700, 100); // not the player's token
    await tick(20);
    expect(host.getDocument('Scene', scene.id)!.tokens[1]!.x).toBe(600);
    expect(playerCanvas.docs.get(foe.id)!.x).toBe(600);
    dispose();
  });

  it('revealing and hiding tokens on the GM canvas adds and removes them for players', async () => {
    const { ambush, foe, gmCanvas, playerCanvas, dispose } = await setup();
    gmCanvas.setHidden(ambush.id, false);
    await tick();
    expect(playerCanvas.docs.get(ambush.id)?.name).toBe('ambush');

    gmCanvas.setHidden(foe.id, true);
    await tick();
    expect(playerCanvas.docs.has(foe.id)).toBe(false);
    dispose();
  });

  it('doors used on either side open for everyone; GM locks are respected', async () => {
    const { host, scene, door, gmCanvas, playerCanvas, shown, dispose } = await setup();
    playerCanvas.useDoor(door.id, 'open');
    await tick();
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('open');
    expect(gmCanvas.walls.get(door.id)).toBe('open');
    expect(shown).toEqual([scene.id]); // a door is not a reason to reload the scene

    gmCanvas.useDoor(door.id, 'locked');
    await tick();
    expect(playerCanvas.walls.get(door.id)).toBe('locked');

    playerCanvas.useDoor(door.id, 'open'); // locked: the host refuses
    await tick(20);
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('locked');
    expect(playerCanvas.walls.get(door.id)).toBe('locked');
    dispose();
  });

  it('reloads the player scene when the GM edits walls or shows another scene', async () => {
    const { host, scene, shown, dispose } = await setup();
    const current = host.getDocument('Scene', scene.id)!;
    host.upsertDocument('Scene', {
      ...current,
      walls: [...current.walls, createDocument('Wall', { c: [10, 10, 20, 20] })],
    });
    await tick();
    expect(shown).toEqual([scene.id, scene.id]);

    const next = createDocument('Scene', { name: 'Башня', active: true });
    host.upsertDocument('Scene', { ...host.getDocument('Scene', scene.id)!, active: false });
    host.upsertDocument('Scene', next);
    await tick();
    expect(shown.at(-1)).toBe(next.id);
    dispose();
  });
});
