import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  applyDiff,
  cloneDefault,
  createDocument,
  type AclUser,
  type ActorDocument,
  type HostFilterContext,
  type JournalEntryDocument,
  type SceneDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine, HostStateEngine, computeFilteredOpsForUser } from './index.js';

function buildScene() {
  const owned: ActorDocument = createDocument('Actor', {
    name: 'Герой',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
  });
  const foe: ActorDocument = createDocument('Actor', {
    name: 'Враг',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const secretJournal: JournalEntryDocument = createDocument('JournalEntry', {
    name: 'Тайна',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const tokens = Array.from({ length: 30 }, (_, i) =>
    createDocument('Token', {
      name: `T${i}`,
      actorId: i % 2 ? owned.id : foe.id,
      x: i * 100,
      y: 0,
      hidden: i % 5 === 0,
      gmNotes: `заметка ${i}`,
      auras: [
        {
          id: `aura${i}`,
          radius: 10,
          color: '#fff',
          visibility: i % 3 === 0 ? 'gm' : i % 3 === 1 ? 'owner' : 'all',
        } as never,
      ],
    }),
  );
  const walls = Array.from({ length: 40 }, (_, i) =>
    createDocument('Wall', {
      c: [i * 10, 0, i * 10, 100],
      door: i % 7 === 0 ? 'secret' : i % 3 === 0 ? 'door' : 'none',
      ds: 'closed',
    }),
  );
  const notes = [
    createDocument('Note', { x: 1, y: 1, entryId: secretJournal.id }),
    createDocument('Note', { x: 2, y: 2, entryId: null }),
  ];
  const scene: SceneDocument = createDocument('Scene', {
    name: 'Подземелье',
    active: true,
    gmNotes: 'GM',
    tokens,
    walls,
    notes,
  });
  const context: HostFilterContext = {
    actorsById: new Map([
      [owned.id, owned],
      [foe.id, foe],
    ]),
    journalsById: new Map([[secretJournal.id, secretJournal]]),
  };
  return { scene, context };
}

const player: AclUser = { id: 'player-1', role: USER_ROLES.PLAYER };
const gm: AclUser = { id: 'gm', role: USER_ROLES.GM };

/** Structural update like the host's commands: only the changed items get new objects. */
function mutate(scene: SceneDocument, change: (s: SceneDocument) => SceneDocument): SceneDocument {
  return { ...change(scene), updatedAt: scene.updatedAt + 1 };
}

describe('structural sharing in delta sync (Phase 14 load test fix)', () => {
  const cases: Array<[string, (s: SceneDocument) => SceneDocument]> = [
    [
      'moves a visible token',
      (s) => ({ ...s, tokens: s.tokens.map((t, i) => (i === 1 ? { ...t, x: 999 } : t)) }),
    ],
    [
      'moves a hidden token',
      (s) => ({ ...s, tokens: s.tokens.map((t, i) => (i === 5 ? { ...t, x: 999 } : t)) }),
    ],
    [
      'reveals a hidden token',
      (s) => ({ ...s, tokens: s.tokens.map((t, i) => (i === 10 ? { ...t, hidden: false } : t)) }),
    ],
    [
      'hides a visible token',
      (s) => ({ ...s, tokens: s.tokens.map((t, i) => (i === 3 ? { ...t, hidden: true } : t)) }),
    ],
    [
      'opens a secret door',
      (s) => ({
        ...s,
        walls: s.walls.map((w, i) => (i === 7 ? { ...w, ds: 'open' as const } : w)),
      }),
    ],
    [
      'adds and removes items',
      (s) => ({ ...s, tokens: [...s.tokens.slice(2), createDocument('Token', { name: 'Новый' })] }),
    ],
    ['changes GM notes and darkness only', (s) => ({ ...s, gmNotes: 'новое', darkness: 0.7 })],
    ['deactivates the scene', (s) => ({ ...s, active: false })],
  ];

  for (const [name, change] of cases) {
    it(`emits exactly the full-filter ops when it ${name}`, () => {
      const { scene, context } = buildScene();
      const after = mutate(scene, change);
      for (const user of [player, gm]) {
        // Deep copies share nothing, so they take the full path: the reference result.
        const full = computeFilteredOpsForUser(
          'Scene',
          scene.id,
          cloneDefault(scene),
          cloneDefault(after),
          user,
          context,
        );
        const fast = computeFilteredOpsForUser('Scene', scene.id, scene, after, user, context);
        expect(fast).toEqual(full);
      }
    });
  }

  it('never sends hidden tokens or GM notes on the fast path', () => {
    const { scene, context } = buildScene();
    const after = mutate(scene, (s) => ({
      ...s,
      tokens: s.tokens.map((t, i) => (i === 5 ? { ...t, x: 1 } : t)),
    }));
    expect(computeFilteredOpsForUser('Scene', scene.id, scene, after, player, context)).toEqual([
      {
        kind: 'doc.patch',
        collection: 'Scene',
        id: scene.id,
        diff: { updatedAt: after.updatedAt },
      },
    ]);
    const json = JSON.stringify(
      computeFilteredOpsForUser(
        'Scene',
        scene.id,
        scene,
        mutate(scene, (s) => ({
          ...s,
          tokens: s.tokens.map((t, i) => (i === 1 ? { ...t, x: 5 } : t)),
        })),
        player,
        context,
      ),
    );
    expect(json).not.toContain('заметка');
  });

  it('applies diffs copy-on-write without touching the target', () => {
    const target = { a: { b: { c: 1 }, keep: { deep: [1, 2] } }, other: { z: 1 } };
    const snapshot = cloneDefault(target);
    const next = applyDiff(target, { 'a.b.c': 2, 'a.b.d': 3, x: { y: 1 } });
    expect(target).toEqual(snapshot);
    expect(next).toEqual({
      a: { b: { c: 2, d: 3 }, keep: { deep: [1, 2] } },
      other: { z: 1 },
      x: { y: 1 },
    });
    expect(next['other']).toBe(target.other);
    expect((next['a'] as typeof target.a).keep).toBe(target.a.keep);
    expect((next['a'] as typeof target.a).b).not.toBe(target.a.b);
  });

  it('keeps host and player documents independent and persists the latest version only', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const { scene } = buildScene();
    const owner = createDocument('Actor', {
      name: 'Игрок',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    scene.tokens[1]!.actorId = owner.id;
    const world = createDocument('World', { title: 'Мир', activeSceneId: scene.id });
    const host = new HostStateEngine({
      world,
      gmUser: createDocument('User', { name: 'Мастер', role: USER_ROLES.GM }),
      storage,
      batchWindowMs: 0,
    });
    host.upsertDocument('Actor', owner, { broadcast: false });
    host.upsertDocument('Scene', scene);
    scene.tokens[1]!.x = -1; // the caller's object is not the stored one
    expect(host.getDocument('Scene', scene.id)!.tokens[1]!.x).toBe(100);

    const pair = createMemoryTransportPair('p1');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Игрок', authMethod: 'guest' },
      pingIntervalMs: 0,
    });
    await client.connect(pair.clientLink);
    await new Promise((r) => setTimeout(r, 10));
    for (let i = 1; i <= 5; i++)
      await client.moveTokenOptimistic(scene.id, scene.tokens[1]!.id, 100 + i * 100, 0);

    const hostScene = host.getDocument('Scene', scene.id)!;
    const clientScene = client.getDocument('Scene', scene.id)!;
    expect(hostScene.tokens[1]!.x).toBe(600);
    expect(clientScene.tokens.find((t) => t.id === scene.tokens[1]!.id)!.x).toBe(600);
    expect(clientScene.tokens.some((t) => t.hidden)).toBe(false);
    clientScene.tokens[0]!.x = -5; // copies handed out never alias the store
    expect(client.getDocument('Scene', scene.id)!.tokens[0]!.x).not.toBe(-5);

    host.dispose();
    await new Promise((r) => setTimeout(r, 0));
    expect((await storage.getDocument(world.id, 'Scene', scene.id))!.tokens[1]!.x).toBe(600);
    client.dispose();
  });
});
