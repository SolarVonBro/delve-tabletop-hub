import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WORLD_PERMISSIONS,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  decodeFogRleBase64,
  fogDocumentId,
  settingDocumentId,
  type DrawingDocument,
  type RegionDocument,
  type NoteDocument,
  type SceneDocument,
  type TokenDocument,
  type WallDocument,
  type WorldPermissionMatrix,
} from '@delve/shared';
import { PingSystem, type ActivePing } from '@delve/engine';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import { JUMP_FLAG } from '../state/regionRuntime';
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
    this.setRegions(scene.regions);
    this.setDrawings(scene.drawings);
    this.setNotes(scene.notes);
    this.sceneId = scene.id;
    this.fog = [];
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
    getAllTokens: () => [...this.docs.values()].map((doc) => structuredClone(doc)),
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
    getTargetsForUser: (userId: string) => this.targets.get(userId) ?? [],
    setRemoteTargets: (userId: string, color: string, ids: readonly string[]) => {
      this.targets.set(
        userId,
        ids.filter((id) => this.docs.has(id)),
      );
      this.colors.set(userId, color);
    },
    on: ((event: string, handler: Handler) =>
      this.on(event, handler)) as BridgeCanvas['tokens']['on'],
  };
  readonly targets = new Map<string, string[]>();
  readonly colors = new Map<string, string>();

  /** The person at this canvas picks targets (key T, target tool). */
  target(userId: string, ids: string[]): void {
    this.targets.set(userId, ids);
    this.emit('tokens:targetsChanged', { userId, targetIds: ids });
  }

  readonly doors = {
    on: ((event: string, handler: Handler) =>
      this.on(event, handler)) as BridgeCanvas['doors']['on'],
  };

  areas: RegionDocument[] = [];
  getRegions(): readonly RegionDocument[] {
    return this.areas;
  }
  setRegions(regions: readonly RegionDocument[]): void {
    this.areas = structuredClone([...regions]);
  }

  drawings: DrawingDocument[] = [];
  getDrawings = (): readonly DrawingDocument[] => this.drawings;
  setDrawings = (docs: readonly DrawingDocument[]): void => {
    this.drawings = structuredClone([...docs]);
  };
  notes: NoteDocument[] = [];
  getNotes = (): readonly NoteDocument[] => this.notes;
  setNotes = (docs: readonly NoteDocument[]): void => {
    this.notes = structuredClone([...docs]);
  };

  setWalls(walls: readonly WallDocument[]): void {
    this.walls.clear();
    for (const wall of walls) this.walls.set(wall.id, wall.ds);
    this.log.push(`walls:${walls.length}`);
  }
  followScene(prev: Readonly<SceneDocument>, next: Readonly<SceneDocument>): void {
    this.log.push(`follow:${prev.darkness}>${next.darkness}`);
  }

  sceneId = '';
  /** Explored cells, by their index. */
  fog: number[] = [];
  getFogGrid = () => ({ sceneId: this.sceneId, cols: 125, rows: 94 });
  setExploredFog(cells: Uint8Array): void {
    this.fog = [...cells].flatMap((cell, index) => (cell ? [index] : []));
  }

  readonly pings = new PingSystem();
  readonly shownPings: string[] = [];
  showPing({
    x,
    y,
    style,
    userId,
  }: Pick<ActivePing, 'x' | 'y' | 'style' | 'userId' | 'color'>): void {
    this.shownPings.push(`${style} ${x},${y}`);
    this.pings.triggerPing({ x, y, style, userId, isGm: true });
  }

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

  /** A drag with a movement action chosen on the way: in place before the move is announced. */
  dragWith(id: string, x: number, y: number, change: Partial<TokenDocument>): void {
    Object.assign(this.docs.get(id)!, change);
    this.tokens.moveToken(id, x, y);
    this.emit('tokens:changed', { reason: 'elevation' });
  }

  useDoor(wallId: string, ds: WallDocument['ds'], sound?: string): void {
    this.walls.set(wallId, ds);
    this.emit('door:stateChanged', { wallId, previousState: 'closed', nextState: ds });
    if (sound) this.emit('door:sound', { wallId, kind: sound });
  }

  /** A player clicks a door: nothing moves until the host answers. */
  askDoor(wallId: string, state: 'open' | 'closed'): void {
    this.emit('door:requested', { wallId, state });
  }

  /** An edit from the token HUD or its window. */
  edit(id: string, patch: Partial<TokenDocument>): void {
    this.tokens.upsertToken({ ...this.docs.get(id)!, ...patch });
  }

  setElevation(id: string, elevation: number): void {
    this.docs.get(id)!.elevation = elevation;
    this.emit('tokens:changed', { reason: 'elevation' });
  }

  setHidden(id: string, hidden: boolean): void {
    this.docs.get(id)!.hidden = hidden;
    this.emit('tokens:changed', { reason: 'hidden' });
  }
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function setup(permissions?: Partial<WorldPermissionMatrix>) {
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
  const door = createDocument('Wall', {
    c: [300, 0, 300, 200],
    door: 'door',
    ds: 'closed',
    doorSound: 'jail',
  });
  const wall = createDocument('Wall', { c: [0, 0, 0, 200] });
  const scene = createDocument('Scene', {
    name: 'Склеп',
    active: true,
    tokens: [heroToken, foe, ambush],
    walls: [door, wall],
  });

  /** Doors no creature of the player reaches. */
  const farFrom = new Set<string>();
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Мир', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'Мастер', role: USER_ROLES.GM, color: '#c9b07a' }),
    storage,
    batchWindowMs: 0,
    doorUseValidator: ({ wall }) => !farFrom.has(wall.id),
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  host.upsertDocument('Actor', foeActor, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });

  if (permissions) {
    host.upsertDocument(
      'Setting',
      createDocument('Setting', {
        id: settingDocumentId('core', 'permissions'),
        namespace: 'core',
        key: 'permissions',
        scope: 'world',
        value: { ...DEFAULT_WORLD_PERMISSIONS, ...permissions },
      }),
      { broadcast: false },
    );
  }

  const gmCanvas = new FakeCanvas();
  gmCanvas.load(scene);
  const gmTouched: string[] = [];
  const otherScenes: string[] = [];
  const gmHeard: string[] = [];
  const hostBridge = bindHostToCanvas({
    host,
    canvas: gmCanvas,
    getSceneId: () => scene.id,
    getViewerId: () => 'gm-here',
    onTokensChanged: (ids) => gmTouched.push(...ids),
    onOtherScene: (doc) => otherScenes.push(doc.name),
    onDoorSound: ({ kind, wallId }) => gmHeard.push(`${kind}:${wallId}`),
  });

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
  const texts: unknown[] = [];
  const followed: number[] = [];
  const heard: unknown[] = [];
  const clientBridge = bindClientToCanvas({
    client,
    canvas: playerCanvas,
    getViewerId: () => client.getUserId()!,
    showScene: (s) => {
      shown.push(s.id);
      playerCanvas.load(s);
    },
    showTokenTexts: (tokenId, entries) => texts.push([tokenId, ...entries]),
    onSceneFollowed: (_before, after) => followed.push(after.darkness),
    onDoorSound: ({ kind, wallId, sound, volume }) =>
      heard.push([kind, wallId, sound, Math.round(volume * 100) / 100]),
    onDoorRefused: (refused, code) => heard.push([code, refused.id]),
    exploreEveryMs: 20,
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
    texts,
    followed,
    heard,
    gmHeard,
    farFrom,
    scene,
    hero,
    foeActor,
    hostBridge,
    clientBridge,
    gmTouched,
    otherScenes,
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

  it('a player drag carries its movement action and stack order in the same command', async () => {
    const { host, client, scene, heroToken, foe, gmCanvas, playerCanvas, dispose } = await setup();
    const sent = vi.spyOn(client, 'updateTokenOptimistic');
    const change = { movementAction: 'fly', sort: 5 } as const;
    playerCanvas.dragWith(heroToken.id, 200, 100, change);
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({ x: 200, ...change });
    expect(gmCanvas.docs.get(heroToken.id)).toMatchObject({ x: 200, ...change });
    expect(sent).not.toHaveBeenCalled();

    // Refused: position and fields go back together
    host.setPausedAsHost(true);
    playerCanvas.dragWith(heroToken.id, 300, 100, { movementAction: 'swim', sort: 9 });
    await tick(20);
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({ x: 200, ...change });
    expect(playerCanvas.docs.get(heroToken.id)).toMatchObject({ x: 200, ...change });

    host.setPausedAsHost(false);
    playerCanvas.dragWith(foe.id, 700, 100, { movementAction: 'swim', sort: 9 });
    await tick(20);
    expect(tokenOnHost(host, scene.id, foe.id)).toMatchObject({
      x: 500,
      movementAction: 'walk',
      sort: 0,
    });
    dispose();
  });

  it('a player takes back their own moves, one gesture at a time', async () => {
    const { host, client, clientBridge, scene, heroToken, foe, gmCanvas, playerCanvas, dispose } =
      await setup();
    const place = () => tokenOnHost(host, scene.id, heroToken.id)!.x;
    expect(await clientBridge.undoMove()).toBeNull();

    playerCanvas.drag(heroToken.id, 200, 100);
    await tick();
    // A region carries the token on: that is the same step. The one the host refuses is none
    playerCanvas.drag(heroToken.id, 300, 100);
    playerCanvas.drag(heroToken.id, 800, 100);
    await tick();
    playerCanvas.drag(foe.id, 700, 100);
    await tick(20);
    expect(place()).toBe(800);

    expect(await clientBridge.undoMove()).toBe(true);
    await tick();
    expect(place()).toBe(200);
    expect(playerCanvas.docs.get(heroToken.id)!.x).toBe(200);
    expect(gmCanvas.docs.get(heroToken.id)!.x).toBe(200);

    gmCanvas.drag(heroToken.id, 500, 100);
    await tick();
    expect(await clientBridge.undoMove()).toBe(false);
    expect(place()).toBe(500);
    expect(await clientBridge.undoMove()).toBeNull();

    // The new height goes with the move
    const edits = vi.spyOn(client, 'updateTokenOptimistic');
    playerCanvas.dragWith(heroToken.id, 600, 100, { elevation: 15 });
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({ x: 600, elevation: 15 });
    expect(edits).not.toHaveBeenCalled();
    expect(await clientBridge.undoMove()).toBe(true);
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({ x: 500, elevation: 0 });
    dispose();
  });

  it('a token put elsewhere by a region stands there at once, for everybody', async () => {
    const { host, scene, heroToken, gmCanvas, playerCanvas, dispose } = await setup();
    const flags = { ...heroToken.flags, delve: { [JUMP_FLAG]: 1 } };
    host.patchTokensAsHost(scene.id, [{ id: heroToken.id, patch: { x: 900, y: 300, flags } }]);
    await tick();
    for (const canvas of [gmCanvas, playerCanvas]) {
      expect(canvas.docs.get(heroToken.id)).toMatchObject({ x: 900, y: 300 });
      expect(canvas.log.filter((line) => line.startsWith('move:hero'))).toEqual([]);
    }

    // The next step is a walk again
    host.patchTokensAsHost(scene.id, [{ id: heroToken.id, patch: { x: 1000 } }]);
    await tick();
    expect(playerCanvas.log).toContain('move:hero:1000,300:animated');
    dispose();
  });

  it('tells the host by which way the GM has led a token', async () => {
    const { host, foe, gmCanvas, dispose } = await setup();
    const sent = vi.spyOn(host, 'patchTokensAsHost');
    gmCanvas.drag(foe.id, 600, 100);
    await tick();
    expect([...sent.mock.calls[0]![2]!.keys()]).toEqual([foe.id]);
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

  it('a player opens a door through the host, which may refuse', async () => {
    const { host, scene, door, gmCanvas, playerCanvas, shown, heard, gmHeard, farFrom, dispose } =
      await setup();
    playerCanvas.askDoor(door.id, 'open');
    await tick();
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('open');
    expect(gmCanvas.walls.get(door.id)).toBe('open');
    expect(playerCanvas.walls.get(door.id)).toBe('open');
    expect(shown).toEqual([scene.id]); // a door is not a reason to reload the scene
    expect(gmHeard).toEqual([`open:${door.id}`]);
    expect(heard.splice(0)).toEqual([['open', door.id, 'jail', 0.96]]);

    // For the player a locked door looks closed until they try it
    gmCanvas.useDoor(door.id, 'locked', 'lock');
    await tick();
    expect(playerCanvas.walls.get(door.id)).toBe('closed');
    playerCanvas.askDoor(door.id, 'open');
    await tick(20);
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('locked');
    expect(playerCanvas.walls.get(door.id)).toBe('closed');
    expect(heard.splice(0)).toEqual([
      ['lock', door.id, 'jail', 0.96],
      ['LOCKED', door.id],
    ]);
    farFrom.add(door.id);
    playerCanvas.askDoor(door.id, 'open');
    await tick(20);
    expect(heard).toEqual([['OUT_OF_REACH', door.id]]);
    expect(gmHeard).toHaveLength(1);
    dispose();
  });

  it('a secret door is heard, but does not tell where it is', async () => {
    const { host, client, scene, door, gmCanvas, playerCanvas, heard, dispose } = await setup();
    const walls = scene.walls.map((w) =>
      w.id === door.id ? { ...w, door: 'secret' as const } : w,
    );
    host.upsertDocument('Scene', { ...scene, walls });
    await tick();
    gmCanvas.useDoor(door.id, 'open', 'open');
    await tick();
    expect(heard.splice(0)).toEqual([['open', null, 'jail', 0.96]]);
    expect(client.peekActiveScene()!.walls[0]).toMatchObject({ door: 'none', sight: 'none' });

    // Nobody but the GM makes sounds, and a door far away is not heard
    client.sendEphemeral({
      type: 'door.sound',
      userId: 'x',
      sceneId: scene.id,
      wallId: door.id,
      kind: 'lock',
      sound: null,
      volume: 1,
    });
    const far = walls.map((w) => ({
      ...w,
      c: [3000, 0, 3000, 200] as [number, number, number, number],
    }));
    host.upsertDocument('Scene', { ...scene, walls: far });
    host.soundDoorAsHost(scene.id, door.id, 'close');
    await tick();
    expect(heard).toEqual([]);
    expect(playerCanvas.walls.get(door.id)).toBe('closed');
    dispose();
  });

  it('applies the edits of the GM in place and loads only another scene', async () => {
    const { host, scene, shown, playerCanvas, followed, dispose } = await setup();
    const edit = (patch: Partial<SceneDocument>) =>
      host.upsertDocument('Scene', { ...host.getDocument('Scene', scene.id)!, ...patch });
    const wall = createDocument('Wall', { c: [10, 10, 20, 20] });
    edit({ walls: [...scene.walls, wall] });
    await tick();
    expect(playerCanvas.log.slice(1)).toEqual(['walls:3']);

    edit({ darkness: 0.5 });
    edit({ lights: [createDocument('AmbientLight', { x: 5, y: 5 })] });
    await tick();
    expect(playerCanvas.log.slice(2)).toEqual(['follow:0>0.5', 'follow:0.5>0.5']);
    expect(followed).toEqual([0.5, 0.5]);
    expect(shown).toEqual([scene.id]);

    const next = createDocument('Scene', { name: 'Башня', active: true });
    edit({ active: false });
    host.upsertDocument('Scene', next);
    await tick();
    expect(shown.at(-1)).toBe(next.id);
    dispose();
  });

  const tokenOnHost = (host: HostStateEngine, sceneId: string, id: string) =>
    host.getDocument('Scene', sceneId)!.tokens.find((t) => t.id === id);

  it("sends a player's conditions, HP, rotation and elevation to the host and the GM canvas", async () => {
    const { host, scene, heroToken, gmCanvas, gmTouched, playerCanvas, dispose } = await setup();
    const delta = { system: { attributes: { hp: { value: 3, max: 20 } } } };
    playerCanvas.edit(heroToken.id, { statusEffects: ['prone'], delta, rotation: 90 });
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({
      statusEffects: ['prone'],
      delta,
      rotation: 90,
    });
    expect(gmCanvas.docs.get(heroToken.id)).toMatchObject({ statusEffects: ['prone'], delta });
    expect(gmTouched).toEqual([heroToken.id]);

    // The canvas sets the elevation of a drag after it announced the move.
    playerCanvas.drag(heroToken.id, 200, 100);
    playerCanvas.setElevation(heroToken.id, 15);
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({ x: 200, elevation: 15 });
    expect(gmCanvas.docs.get(heroToken.id)).toMatchObject({ x: 200, elevation: 15 });
    dispose();
  });

  it("the GM's next edit keeps what the player changed", async () => {
    const { host, scene, heroToken, foe, gmCanvas, playerCanvas, dispose } = await setup();
    playerCanvas.edit(heroToken.id, { statusEffects: ['prone'] });
    await tick();
    gmCanvas.edit(foe.id, { statusEffects: ['blinded'], shape: 'rectangle1' });
    gmCanvas.edit(heroToken.id, { alpha: 0.5 });
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({
      statusEffects: ['prone'],
      alpha: 0.5,
    });
    expect(tokenOnHost(host, scene.id, foe.id)!.shape).toBe('rectangle1');
    expect(playerCanvas.docs.get(foe.id)!.shape).toBe('rectangle1');
    dispose();
  });

  it('without tokenConfigure the look of a token stays with the GM', async () => {
    const { host, scene, heroToken, playerCanvas, dispose } = await setup();
    playerCanvas.edit(heroToken.id, { name: 'Renamed', width: 4, statusEffects: ['prone'] });
    await tick();
    expect(tokenOnHost(host, scene.id, heroToken.id)).toMatchObject({
      name: 'hero',
      width: 1,
      statusEffects: ['prone'],
    });
    dispose();
  });

  it('a deleted token leaves everywhere, or comes back when the player may not delete it', async () => {
    const strict = await setup();
    strict.playerCanvas.tokens.removeToken(strict.heroToken.id);
    await tick();
    expect(tokenOnHost(strict.host, strict.scene.id, strict.heroToken.id)).toBeDefined();
    expect(strict.playerCanvas.docs.has(strict.heroToken.id)).toBe(true);
    strict.dispose();

    const open = await setup({ tokenDelete: [USER_ROLES.PLAYER] });
    open.playerCanvas.tokens.removeToken(open.heroToken.id);
    await tick();
    expect(tokenOnHost(open.host, open.scene.id, open.heroToken.id)).toBeUndefined();
    expect(open.gmCanvas.docs.has(open.heroToken.id)).toBe(false);
    open.dispose();
  });

  it('a token the player places reaches everyone, or goes away without the permission', async () => {
    const open = await setup({ tokenCreate: [USER_ROLES.PLAYER] });
    const placed = createDocument('Token', { name: 'second', actorId: open.hero.id, x: 300 });
    open.playerCanvas.tokens.upsertToken(placed);
    await tick();
    expect(tokenOnHost(open.host, open.scene.id, placed.id)).toMatchObject({ x: 300 });
    expect(open.gmCanvas.docs.get(placed.id)?.name).toBe('second');
    open.dispose();

    const strict = await setup();
    strict.playerCanvas.tokens.upsertToken(placed);
    await tick();
    expect(tokenOnHost(strict.host, strict.scene.id, placed.id)).toBeUndefined();
    expect(strict.playerCanvas.docs.has(placed.id)).toBe(false);
    strict.dispose();
  });

  it('undo on the GM canvas is published to players', async () => {
    const { host, scene, foe, gmCanvas, playerCanvas, hostBridge, dispose } = await setup();
    const before = host.getDocument('Scene', scene.id)!;
    gmCanvas.drag(foe.id, 600, 100);
    await tick();
    expect(playerCanvas.docs.get(foe.id)!.x).toBe(600);

    gmCanvas.load(before);
    hostBridge.publishScene({ ...before, active: true });
    await tick();
    expect(tokenOnHost(host, scene.id, foe.id)!.x).toBe(500);
    expect(playerCanvas.docs.get(foe.id)!.x).toBe(500);
    // The bridge still follows the canvas afterwards.
    gmCanvas.drag(foe.id, 700, 100);
    await tick();
    expect(playerCanvas.docs.get(foe.id)!.x).toBe(700);
    dispose();
  });

  it('a player who receives an actor mid-session can edit its token', async () => {
    const { host, scene, foe, foeActor, playerCanvas, dispose } = await setup();
    playerCanvas.edit(foe.id, { statusEffects: ['prone'] });
    await tick();
    expect(tokenOnHost(host, scene.id, foe.id)!.statusEffects).toEqual([]);

    host.upsertDocument('Actor', {
      ...foeActor,
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    playerCanvas.edit(foe.id, { statusEffects: ['blinded'] });
    await tick();
    expect(tokenOnHost(host, scene.id, foe.id)!.statusEffects).toEqual(['blinded']);
    dispose();
  });

  it('a ping reaches everybody on the same scene, once', async () => {
    const { host, client, gmCanvas, playerCanvas, dispose } = await setup();
    const ping = { x: 10, y: 20, style: 'pulse' as const, isGm: true };
    playerCanvas.pings.triggerPing({ ...ping, userId: client.getUserId()! });
    await tick();
    expect(gmCanvas.shownPings).toEqual(['pulse 10,20']);
    gmCanvas.pings.triggerPing({ ...ping, x: 30, style: 'pull', userId: 'gm-here' });
    await tick();
    expect(playerCanvas.shownPings).toEqual(['pull 30,20']);
    expect(gmCanvas.shownPings).toHaveLength(1);

    client.onEphemeral(() => playerCanvas.log.push('heard'));
    host.pingAsHost({ sceneId: 'elsewhere', x: 1, y: 1, style: 'pulse', color: '#fff' });
    await tick();
    expect(playerCanvas.log).toContain('heard');
    expect(playerCanvas.shownPings).toHaveLength(1);
    dispose();
  });

  it('everybody sees the targets of the others; the host knows them for rolls', async () => {
    const { host, client, foe, heroToken, ambush, gmCanvas, playerCanvas, dispose } = await setup();
    const player = client.getUserId()!;
    playerCanvas.target(player, [foe.id]);
    await tick();
    expect(host.getTargetsOf(player)).toEqual([foe.id]);
    expect(gmCanvas.targets.get(player)).toEqual([foe.id]);
    expect(gmCanvas.colors.get(player)).toMatch(/^#/);
    expect(playerCanvas.targets.size).toBe(1);

    // A hidden token the GM aims at is not given away
    gmCanvas.target('gm-here', [heroToken.id, ambush.id]);
    await tick();
    expect(client.getUserTargets()).toMatchObject([
      { userId: host.gmUserId, tokenIds: [heroToken.id] },
    ]);
    expect(playerCanvas.targets.get(host.gmUserId)).toEqual([heroToken.id]);

    // Nor can a player aim at one by its id
    playerCanvas.target(player, [ambush.id]);
    await tick();
    expect(host.getTargetsOf(player)).toEqual([]);
    expect(gmCanvas.targets.get(player)).toEqual([]);

    gmCanvas.target('gm-here', []);
    await tick();
    expect(playerCanvas.targets.get(host.gmUserId)).toEqual([]);
    dispose();
  });

  it('a player who joins later sees the targets, and those of one who left are gone', async () => {
    const { host, client, foe, gmCanvas, playerCanvas, dispose } = await setup();
    const player = client.getUserId()!;
    playerCanvas.target(player, [foe.id]);
    await tick();
    const pair = createMemoryTransportPair('late');
    host.attachPeer(pair.hostLink);
    const late = new ClientStateEngine({
      auth: { displayName: 'Опоздавший', authMethod: 'guest' },
      pingIntervalMs: 0,
    });
    await late.connect(pair.clientLink);
    await tick();
    expect(late.getUserTargets()).toMatchObject([{ userId: player, tokenIds: [foe.id] }]);
    // Targets are told apart by the color of their owner
    const colors = host.getLobbyPlayers().map((p) => p.color.toLowerCase());
    expect(new Set(colors).size).toBe(3);

    host.detachPeer(host.getLobbyPlayers().find((p) => p.userId === player)!.peerId);
    await tick();
    expect(host.getTargetsOf(player)).toEqual([]);
    expect(late.getUserTargets()).toEqual([]);
    expect(gmCanvas.targets.get(player)).toEqual([]);
    late.dispose();
    dispose();
  });

  it('texts over tokens reach the players, except over a hidden token', async () => {
    const { host, foe, ambush, shown, texts, dispose } = await setup();
    const sceneId = shown.at(-1)!;
    const hit = { kind: 'hp', amount: -8, share: 0.5 } as const;
    host.announceTokenTexts({ sceneId, tokenId: foe.id, entries: [hit] });
    host.announceTokenTexts({ sceneId, tokenId: ambush.id, entries: [hit] });
    host.announceTokenTexts({ sceneId, tokenId: foe.id, entries: [] });
    await tick();
    expect(texts).toEqual([[foe.id, hit]]);
    dispose();
  });

  it('an area placed by a player appears for the GM and goes when the player removes it', async () => {
    const {
      host,
      client,
      scene,
      gmCanvas,
      playerCanvas,
      hostBridge,
      clientBridge,
      shown,
      dispose,
    } = await setup();
    const own = { default: 0, users: { [client.getUserId()!]: 3 } } as const;
    const area = createDocument('Region', {
      visibility: 'always',
      ownership: own,
      shapes: [{ type: 'cone', x: 0, y: 0, radius: 300, angle: 90, rotation: 0 }],
      flags: { delve: { messageId: 'spell-card' } },
    });
    playerCanvas.areas.push(area);
    clientBridge.sendPlaced();
    clientBridge.sendPlaced();
    await tick();
    expect(host.peekDocument('Scene', scene.id)!.regions).toHaveLength(1);
    expect(gmCanvas.areas).toMatchObject([
      { id: area.id, ownership: own, flags: { delve: { messageId: 'spell-card' } } },
    ]);
    // The scene is not loaded anew because of an area
    expect(shown).toEqual([scene.id]);

    // An area of the GM comes to the player, who may not remove it
    const wall = createDocument('Region', { visibility: 'always', shapes: area.shapes });
    gmCanvas.areas.push(wall);
    hostBridge.publishScene({
      ...host.getDocument('Scene', scene.id)!,
      regions: [...gmCanvas.areas],
    });
    await tick();
    expect(playerCanvas.areas.map(({ id }) => id)).toEqual([area.id, wall.id]);
    playerCanvas.areas = [];
    clientBridge.sendPlaced();
    await tick();
    expect(gmCanvas.areas.map(({ id }) => id)).toEqual([wall.id]);
    expect(playerCanvas.areas.map(({ id }) => id)).toEqual([wall.id]);
    dispose();
  });

  it('an area the host refuses disappears from the canvas of the player', async () => {
    const { client, gmCanvas, playerCanvas, clientBridge, dispose } = await setup({
      regionCreate: [],
    });
    playerCanvas.areas.push(
      createDocument('Region', {
        visibility: 'always',
        ownership: { default: 0, users: { [client.getUserId()!]: 3 } },
        shapes: [{ type: 'circle', x: 0, y: 0, radius: 200 }],
      }),
    );
    clientBridge.sendPlaced();
    await tick();
    expect(gmCanvas.areas).toEqual([]);
    expect(playerCanvas.areas).toEqual([]);
    dispose();
  });

  it('a drawing of a player reaches the GM, survives edits of the GM and stays editable', async () => {
    const { host, client, scene, gmCanvas, playerCanvas, hostBridge, clientBridge, dispose } =
      await setup();
    const author = client.getUserId()!;
    const drawing = createDocument('Drawing', { author, x: 10, y: 20 });
    playerCanvas.drawings.push(drawing);
    clientBridge.sendPlaced();
    // Moved on before the host has answered: it does not jump back, and the last place is sent too
    playerCanvas.drawings[0]!.x = 30;
    clientBridge.sendPlaced();
    await tick();
    expect(playerCanvas.drawings).toMatchObject([{ id: drawing.id, x: 30 }]);
    expect(gmCanvas.drawings).toMatchObject([{ id: drawing.id, author, x: 30, y: 20 }]);

    // The GM publishes the scene from their canvas: the drawing is on it
    hostBridge.publishScene({
      ...host.getDocument('Scene', scene.id)!,
      darkness: 0.4,
      drawings: [...gmCanvas.drawings],
    });
    await tick();
    expect(playerCanvas.drawings).toMatchObject([{ id: drawing.id, x: 30 }]);

    // What belongs to the GM goes back to where it was
    const plan = createDocument('Drawing', { author: 'gm-here', x: 1 });
    host.upsertDocument('Scene', {
      ...host.getDocument('Scene', scene.id)!,
      drawings: [...gmCanvas.drawings, plan],
    });
    await tick();
    expect(gmCanvas.drawings).toHaveLength(2);
    playerCanvas.drawings.find((doc) => doc.id === plan.id)!.x = 99;
    clientBridge.sendPlaced();
    await tick();
    expect(playerCanvas.drawings.find((doc) => doc.id === plan.id)!.x).toBe(1);

    playerCanvas.drawings = playerCanvas.drawings.filter((doc) => doc.id === plan.id);
    clientBridge.sendPlaced();
    await tick();
    expect(gmCanvas.drawings.map((doc) => doc.id)).toEqual([plan.id]);
    dispose();
  });

  it('a player places a map pin when the GM lets them', async () => {
    const { gmCanvas, playerCanvas, clientBridge, dispose } = await setup({
      noteCreate: [USER_ROLES.PLAYER],
    });
    playerCanvas.notes.push(createDocument('Note', { x: 5, y: 5, text: 'Здесь клад' }));
    clientBridge.sendPlaced();
    await tick();
    expect(gmCanvas.notes).toMatchObject([{ text: 'Здесь клад' }]);
    dispose();
  });

  it('tells the GM about changes of a scene they do not look at', async () => {
    const { host, otherScenes, dispose } = await setup();
    host.upsertDocument('Scene', createDocument('Scene', { name: 'Башня' }));
    expect(otherScenes).toEqual(['Башня']);
    dispose();
  });

  it('keeps what a player explores with the host and forgets it when the GM resets the fog', async () => {
    const { host, client, scene, playerCanvas, clientBridge, dispose } = await setup();
    const id = fogDocumentId(scene.id, client.getUserId()!);
    const seen = (...indexes: number[]): Uint8Array => {
      const cells = new Uint8Array(125 * 94);
      for (const index of indexes) cells[index] = 1;
      return cells;
    };
    const stored = (): number[] =>
      [
        ...decodeFogRleBase64(host.peekDocument('FogExploration', id)?.explored ?? '', 125 * 94),
      ].flatMap((cell, index) => (cell ? [index] : []));

    clientBridge.exploreFog(seen(1));
    clientBridge.exploreFog(seen(2));
    expect(stored()).toEqual([]);
    await tick(40);
    expect(stored()).toEqual([1, 2]);
    expect(playerCanvas.fog).toEqual([1, 2]);

    // The GM opens a part for everybody and closes another
    host.upsertDocument(
      'FogExploration',
      createDocument('FogExploration', {
        ...host.getDocument('FogExploration', id)!,
        id: fogDocumentId(scene.id, null),
        userId: null,
        shared: true,
        explored: host.peekDocument('FogExploration', id)!.explored,
      }),
    );
    clientBridge.exploreFog(seen(7));
    await tick(40);
    expect(playerCanvas.fog).toEqual([1, 2, 7]);

    host.deleteDocument('FogExploration', id);
    host.deleteDocument('FogExploration', fogDocumentId(scene.id, null));
    await tick(40);
    expect(playerCanvas.fog).toEqual([]);
    expect(stored()).toEqual([]);
    clientBridge.exploreFog(seen(3));
    await tick(40);
    expect(stored()).toEqual([3]);
    dispose();
  });

  it('targets need the permission to target', async () => {
    const { host, client, foe, playerCanvas, dispose } = await setup({ targetSet: [] });
    playerCanvas.target(client.getUserId()!, [foe.id]);
    await tick();
    expect(host.getTargetsOf(client.getUserId()!)).toEqual([]);
    dispose();
  });
});
