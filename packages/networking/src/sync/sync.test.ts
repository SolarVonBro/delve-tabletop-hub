import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type ActorDocument,
  type SceneDocument,
} from '@delve/shared';
import type { EphemeralWireMessage } from '../protocol/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine, HostStateEngine } from './index.js';

async function setupWorld() {
  const storage = new MemoryStorageAdapter();
  await storage.open();

  const world = createDocument('World', { title: 'Таверна Полуночи' });
  const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });

  const heroActor: ActorDocument = createDocument('Actor', {
    name: 'Элара',
    type: 'character',
    gmNotes: 'Секрет мастера: наследница короны',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
  });

  const enemyActor: ActorDocument = createDocument('Actor', {
    name: 'Тёмный Ассасин',
    type: 'npc',
    gmNotes: 'Готовит засаду',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });

  const heroToken = createDocument('Token', {
    name: 'Элара',
    actorId: heroActor.id,
    x: 100,
    y: 100,
    hidden: false,
  });

  const ambushToken = createDocument('Token', {
    name: 'Ассасин в тени',
    actorId: enemyActor.id,
    x: 400,
    y: 400,
    hidden: true,
    gmNotes: 'Прячется за колонной',
  });

  const secretDoor = createDocument('Wall', {
    c: [200, 100, 200, 200],
    door: 'secret',
    ds: 'closed',
  });

  const scene: SceneDocument = createDocument('Scene', {
    name: 'Зал таверны',
    active: true,
    tokens: [heroToken, ambushToken],
    walls: [secretDoor],
  });

  const journal = createDocument('JournalEntry', {
    name: 'Записи трактирщика',
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: [
      createDocument('JournalPage', {
        type: 'text',
        name: 'Слухи',
        content: '<p>Обычные слухи</p><section class="secret">В подвале культисты!</section>',
        secretHtml: 'Тайный код: 42',
      }),
    ],
  });

  const host = new HostStateEngine({
    world: { ...world, activeSceneId: scene.id },
    gmUser: gm,
    storage,
    password: 'dragon-password',
    batchWindowMs: 0,
    tokenMoveValidator: ({ x, y }) => {
      // Simulate wall boundary at x >= 800
      if (x >= 800) {
        return { allowed: false, reason: 'Blocked by stone wall' };
      }
      return { allowed: true, x, y };
    },
  });

  host.upsertDocument('Actor', heroActor, { broadcast: false });
  host.upsertDocument('Actor', enemyActor, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });
  host.upsertDocument('JournalEntry', journal, { broadcast: false });

  return {
    storage,
    host,
    scene,
    heroActor,
    enemyActor,
    heroToken,
    ambushToken,
    secretDoor,
    journal,
  };
}

describe('@delve/networking — Host-Authoritative Delta Sync, ACL & Reconnect', () => {
  it('enforces session password, isolates GM secrets, and dynamically reveals/hides tokens', async () => {
    const { host, scene, heroActor, ambushToken, secretDoor, journal } = await setupWorld();

    // 1. Wrong password is rejected
    const badPair = createMemoryTransportPair('peer_bad');
    host.attachPeer(badPair.hostLink);
    const badClient = new ClientStateEngine({
      auth: { displayName: 'Злоумышленник', authMethod: 'guest', password: 'wrong' },
    });
    await expect(badClient.connect(badPair.clientLink)).rejects.toThrow(/BAD_PASSWORD/);

    // 2. Valid guest joins
    const pair = createMemoryTransportPair('peer_p1');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Брана', authMethod: 'guest', password: 'dragon-password' },
    });
    const welcome = await client.connect(pair.clientLink);
    expect(welcome.worldTitle).toBe('Таверна Полуночи');
    expect(welcome.availableCharacters.some((c) => c.actorId === heroActor.id)).toBe(true);

    // Select character in lobby
    await client.selectCharacter(heroActor.id);
    expect(host.getLobbyPlayers().find((p) => p.name === 'Брана')?.characterId).toBe(heroActor.id);

    // Verify strict host-side secret filtering on initial snapshot
    const clientScene = client.getDocument('Scene', scene.id)!;
    expect(clientScene.tokens.map((t) => t.id)).toEqual([scene.tokens[0]!.id]);
    expect(clientScene.tokens.some((t) => t.id === ambushToken.id)).toBe(false);

    // Secret door disguised as regular wall
    const clientWall = clientScene.walls.find((w) => w.id === secretDoor.id)!;
    expect(clientWall.door).toBe('none');
    await expect(
      client.sendCommand({ type: 'door.toggle', sceneId: scene.id, wallId: secretDoor.id }),
    ).rejects.toThrow(/VALIDATION_FAILED/);

    // Journal secrets stripped
    const clientJournal = client.getDocument('JournalEntry', journal.id)!;
    expect(clientJournal.pages[0]?.content).toBe('<p>Обычные слухи</p>');
    expect(clientJournal.pages[0]?.secretHtml).toBe('');

    // GM moves hidden ambush token -> player receives ZERO visibility of it
    const movedAmbushScene: SceneDocument = {
      ...host.getDocument('Scene', scene.id)!,
      tokens: host
        .getDocument('Scene', scene.id)!
        .tokens.map((t) => (t.id === ambushToken.id ? { ...t, x: 250, y: 250 } : t)),
    };
    host.upsertDocument('Scene', movedAmbushScene);
    expect(client.getDocument('Scene', scene.id)!.tokens.some((t) => t.id === ambushToken.id)).toBe(
      false,
    );

    // GM unhides ambush token -> automatically synthesized as embedded.put to player!
    const revealedScene: SceneDocument = {
      ...host.getDocument('Scene', scene.id)!,
      tokens: host
        .getDocument('Scene', scene.id)!
        .tokens.map((t) => (t.id === ambushToken.id ? { ...t, hidden: false } : t)),
    };
    host.upsertDocument('Scene', revealedScene);
    const revealedToken = client
      .getDocument('Scene', scene.id)!
      .tokens.find((t) => t.id === ambushToken.id);
    expect(revealedToken).toBeDefined();
    expect(revealedToken?.x).toBe(250);
    expect(revealedToken?.gmNotes).toBe(''); // GM notes still stripped!

    // GM hides ambush token again -> vanishes cleanly from player client!
    const rehiddenScene: SceneDocument = {
      ...host.getDocument('Scene', scene.id)!,
      tokens: host
        .getDocument('Scene', scene.id)!
        .tokens.map((t) => (t.id === ambushToken.id ? { ...t, hidden: true } : t)),
    };
    host.upsertDocument('Scene', rehiddenScene);
    expect(client.getDocument('Scene', scene.id)!.tokens.some((t) => t.id === ambushToken.id)).toBe(
      false,
    );

    client.dispose();
    host.dispose();
  });

  it('supports optimistic token moves with instant prediction and host rollback reconciliation', async () => {
    const { host, scene, heroToken } = await setupWorld();
    const pair = createMemoryTransportPair('peer_opt', { oneWayLatencyMs: 5 });
    host.attachPeer(pair.hostLink);

    const client = new ClientStateEngine({
      auth: { displayName: 'Рейн', authMethod: 'guest', password: 'dragon-password' },
    });
    await client.connect(pair.clientLink);
    // Allow initial snapshot to arrive across 5 ms link
    await new Promise((r) => setTimeout(r, 25));

    // 1. Valid optimistic move updates locally immediately before network RTT finishes
    const movePromise = client.moveTokenOptimistic(scene.id, heroToken.id, 300, 250);
    expect(client.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(300);
    await movePromise;
    expect(host.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(300);

    // 2. Move into blocked wall (x = 900) -> optimistic locally, rejected by host & rolled back to 300!
    const reconciles: string[] = [];
    client.onReconcile((ev) => reconciles.push(ev.code));
    const blockedPromise = client.moveTokenOptimistic(scene.id, heroToken.id, 900, 250);
    expect(client.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(900);
    await expect(blockedPromise).rejects.toThrow(/COLLISION_BLOCKED/);
    expect(client.getDocument('Scene', scene.id)!.tokens[0]?.x).toBe(300);
    expect(reconciles).toEqual(['COLLISION_BLOCKED']);

    client.dispose();
    host.dispose();
  });

  it('recovers seamlessly from mid-session disconnect via sync.resume(lastSeq) without snapshot reload', async () => {
    const { host, scene, heroToken, ambushToken } = await setupWorld();
    const pair = createMemoryTransportPair('peer_4g');
    host.attachPeer(pair.hostLink);

    const client = new ClientStateEngine({
      auth: { displayName: 'Странник 4G', authMethod: 'guest', password: 'dragon-password' },
    });
    await client.connect(pair.clientLink);

    let snapshotCount = 0;
    client.onSnapshot(() => {
      snapshotCount += 1;
    });

    const seqBeforeDrop = client.getLastSeq();
    expect(seqBeforeDrop).toBeGreaterThan(0);

    // Abrupt 4G drop!
    pair.clientLink.simulateNetworkDrop('4G tunnel lost');

    // While player is offline, GM moves hero token twice, sends a public chat, AND moves hidden token
    for (const nextX of [150, 220, 310]) {
      const cur = host.getDocument('Scene', scene.id)!;
      host.upsertDocument('Scene', {
        ...cur,
        tokens: cur.tokens.map((t) =>
          t.id === heroToken.id
            ? { ...t, x: nextX }
            : t.id === ambushToken.id
              ? { ...t, y: nextX }
              : t,
        ),
      });
    }
    const chatDoc = createDocument('ChatMessage', {
      author: host.getLobbyPlayers()[0]!.userId,
      content: 'Дракон приземляется во дворе!',
      rollMode: 'public',
    });
    host.upsertDocument('ChatMessage', chatDoc);

    // 4G comes back -> client automatically resumes from `seqBeforeDrop`!
    pair.clientLink.simulateNetworkRestore();
    await new Promise((r) => setTimeout(r, 20));

    expect(client.didResumeLastReconnect()).toBe(true);
    expect(snapshotCount).toBe(0); // NO full snapshot reload needed!
    expect(client.getLastSeq()).toBe(host.getSeq());
    expect(
      client.getDocument('Scene', scene.id)!.tokens.find((t) => t.id === heroToken.id)?.x,
    ).toBe(310);
    expect(client.getDocument('ChatMessage', chatDoc.id)?.content).toBe(
      'Дракон приземляется во дворе!',
    );
    // Hidden ambush token STILL never leaked during delta replay!
    expect(client.getDocument('Scene', scene.id)!.tokens.some((t) => t.id === ambushToken.id)).toBe(
      false,
    );

    client.dispose();
    host.dispose();
  });

  it('evaluates dice cryptographically on host, downgrades non-GM camera pull, and throttles ephemeral stream', async () => {
    const { host, scene } = await setupWorld();
    const p1 = createMemoryTransportPair('peer_a');
    const p2 = createMemoryTransportPair('peer_b');
    host.attachPeer(p1.hostLink);
    host.attachPeer(p2.hostLink);

    const c1 = new ClientStateEngine({
      auth: { displayName: 'Игрок 1', authMethod: 'guest', password: 'dragon-password' },
      ephemeralThrottleMs: 50,
    });
    const c2 = new ClientStateEngine({
      auth: { displayName: 'Игрок 2', authMethod: 'guest', password: 'dragon-password' },
    });

    await c1.connect(p1.clientLink);
    await c2.connect(p2.clientLink);

    // Host rolls blind roll -> Player 1 gets redacted ack, Player 2 gets nothing, Host sees real roll!
    await c1.sendCommand({
      type: 'chat.roll',
      formula: '1d20+7',
      rollMode: 'blindroll',
      flavor: 'Вспоминание знаний',
    });
    const hostMsgs = host.listDocuments('ChatMessage');
    expect(hostMsgs).toHaveLength(1);
    expect(hostMsgs[0]!.rolls[0]!.total).toBeGreaterThanOrEqual(8);

    const c1Msg = c1.listDocuments('ChatMessage')[0]!;
    expect(c1Msg.blindRedacted).toBe(true);
    expect(c1Msg.rolls).toHaveLength(0);
    expect(c2.listDocuments('ChatMessage')).toHaveLength(0);

    // Non-GM camera pull downgraded to pulse
    const c2Ephemeral: EphemeralWireMessage[] = [];
    c2.onEphemeral((m) => c2Ephemeral.push(m));
    c1.sendEphemeral({
      type: 'ping.map',
      userId: 'spoofed',
      sceneId: scene.id,
      x: 500,
      y: 500,
      style: 'pull',
      color: '#c9b07a',
    });
    expect(c2Ephemeral).toHaveLength(1);
    expect(c2Ephemeral[0]?.type === 'ping.map' && c2Ephemeral[0].style).toBe('pulse');
    expect(c2Ephemeral[0]?.userId).toBe(c1.getUserId());

    // Ephemeral cursor 30 Hz throttle drops bursts within throttle window
    const sent1 = c1.sendEphemeral({
      type: 'cursor',
      userId: c1.getUserId()!,
      sceneId: scene.id,
      x: 10,
      y: 10,
      color: '#fff',
    });
    const sent2 = c1.sendEphemeral({
      type: 'cursor',
      userId: c1.getUserId()!,
      sceneId: scene.id,
      x: 15,
      y: 15,
      color: '#fff',
    });
    expect(sent1).toBe(true);
    expect(sent2).toBe(false);

    c1.dispose();
    c2.dispose();
    host.dispose();
  });

  it('shows a picture to every player who has joined', async () => {
    const { host } = await setupWorld();
    const image = { src: 'asset:portrait', title: 'Ronan' };
    expect(host.showImage(image)).toBe(0);
    const pair = createMemoryTransportPair('peer_image');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Mira', authMethod: 'guest', password: 'dragon-password' },
    });
    await client.connect(pair.clientLink);
    const shown: unknown[] = [];
    client.onImageShown((it) => shown.push(it));
    expect(host.showImage(image)).toBe(1);
    expect(shown).toEqual([image]);
    client.dispose();
    host.dispose();
  });

  it('shows a document sheet only to players with at least LIMITED ownership', async () => {
    const { host } = await setupWorld();
    const openParty = createDocument('Actor', {
      name: 'The Party',
      type: 'party',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    });
    const secretNpc = createDocument('Actor', {
      name: 'Secret Boss',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    host.upsertDocument('Actor', openParty, { broadcast: false });
    host.upsertDocument('Actor', secretNpc, { broadcast: false });

    const pair = createMemoryTransportPair('peer_sheet');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Mira', authMethod: 'guest', password: 'dragon-password' },
    });
    await client.connect(pair.clientLink);

    const shown: unknown[] = [];
    client.onSheetShown((it) => shown.push(it));

    expect(
      host.showSheet({ documentType: 'Actor', documentId: secretNpc.id, tab: 'overview' }),
    ).toBe(0);
    expect(
      host.showSheet({ documentType: 'Actor', documentId: openParty.id, tab: 'exploration' }),
    ).toBe(1);
    expect(shown).toEqual([
      { documentType: 'Actor', documentId: openParty.id, tab: 'exploration' },
    ]);

    client.dispose();
    host.dispose();
  });
});
