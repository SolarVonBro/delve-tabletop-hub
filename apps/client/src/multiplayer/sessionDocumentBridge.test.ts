import { describe, expect, it } from 'vitest';
import {
  ChatController,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type ActorDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import {
  actorUpdateCommand,
  bindClientDocuments,
  bindHostDocuments,
  chatInputCommand,
  sheetRollCommand,
  type SessionDocumentSink,
} from './sessionDocumentBridge';

function makeSink(initialActors: ActorDocument[] = []) {
  const state = { actors: initialActors, changes: 0, actorIds: [] as string[], paused: false };
  const chat = new ChatController();
  const sink: SessionDocumentSink = {
    getActors: () => state.actors,
    setActors: (next) => {
      state.actors = next;
    },
    chat,
    onChanged: ({ actorIds }) => {
      state.changes += 1;
      state.actorIds.push(...actorIds);
    },
    pause: {
      isPaused: () => state.paused,
      applyRemote: (paused) => {
        state.paused = paused;
      },
    },
  };
  return { state, chat, sink };
}

async function setup() {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const hero = createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    system: { hp: 20 },
  });
  const villain = createDocument('Actor', {
    name: 'Hidden villain',
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Bridge' }),
    gmUser: gm,
    storage,
    batchWindowMs: 0,
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  host.upsertDocument('Actor', villain, { broadcast: false });

  const gmSide = makeSink([hero, villain]);
  gmSide.chat.postInput('Welcome to the table', {
    author: { id: gm.id, name: 'GM', role: USER_ROLES.GM },
  });
  const hostBridge = bindHostDocuments(host, gmSide.sink);

  const pair = createMemoryTransportPair('peer_player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  const playerSide = makeSink();
  const clientBridge = bindClientDocuments(client, playerSide.sink);
  return { host, client, gm, hero, villain, gmSide, playerSide, hostBridge, clientBridge };
}

describe('session document bridge (phase 19)', () => {
  it('gives the player the actors and chat the host allows, never hidden ones', async () => {
    const { playerSide, hero } = await setup();
    expect(playerSide.state.actors.map((a) => a.id)).toEqual([hero.id]);
    expect(playerSide.chat.getAllMessages().map((m) => m.content)).toEqual([
      'Welcome to the table',
    ]);
  });

  it('publishes GM messages to players, but GM-only rolls stay with the GM', async () => {
    const { gm, gmSide, playerSide } = await setup();
    const author = { id: gm.id, name: 'GM', role: USER_ROLES.GM };
    gmSide.chat.postInput('Roll initiative!', { author });
    gmSide.chat.postInput('/gmroll 1d20+3 # Secret stealth', { author });
    const contents = playerSide.chat.getAllMessages().map((m) => m.content);
    expect(contents).toContain('Roll initiative!');
    expect(playerSide.chat.getAllMessages()).toHaveLength(2);
  });

  it("brings a player's sheet roll and edit to the GM through host commands", async () => {
    const { client, hero, gmSide, playerSide } = await setup();

    await client.sendCommand(
      sheetRollCommand({
        formula: '1d20+7',
        flavor: 'Perception',
        rollMode: 'public',
        card: { kind: 'check', modifiers: [{ label: 'Wisdom', value: 2 }], dc: 15 },
        speaker: { actorId: hero.id },
      }),
    );
    const gmRoll = gmSide.chat.getAllMessages().at(-1)!;
    expect(gmRoll.flavor).toBe('Perception');
    expect((gmRoll.rolls[0] as Record<string, unknown>)['modifiers']).toEqual([
      { label: 'Wisdom', modifier: 2, type: 'untyped', enabled: true, suppressed: false },
    ]);
    expect(playerSide.chat.getAllMessages().at(-1)!.id).toBe(gmRoll.id);
    // Not echoed back into the session as a second message.
    expect(gmSide.chat.getAllMessages().filter((m) => m.id === gmRoll.id)).toHaveLength(1);

    await client.sendCommand(actorUpdateCommand(hero.id, { system: { hp: 12 } }));
    expect(gmSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 12 });
    expect(playerSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 12 });
  });

  it('names the actors that somebody else changed or shared', async () => {
    const { host, client, hero, villain, gmSide, playerSide } = await setup();
    gmSide.state.actorIds.length = 0;
    playerSide.state.actorIds.length = 0;

    await client.sendCommand(actorUpdateCommand(hero.id, { system: { hp: 5 } }));
    expect(gmSide.state.actorIds).toEqual([hero.id]);

    playerSide.state.actorIds.length = 0;
    host.upsertDocument('Actor', {
      ...villain,
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    expect(playerSide.state.actorIds).toEqual([villain.id]);
    expect(playerSide.state.actors.map((a) => a.id)).toContain(villain.id);
  });

  it('pauses the game for players and stops their moves', async () => {
    const { host, playerSide } = await setup();
    expect(playerSide.state.paused).toBe(false);
    expect(host.setPausedAsHost(true)).toBe(true);
    expect(playerSide.state.paused).toBe(true);
    expect(host.getWorld().paused).toBe(true);
    host.setPausedAsHost(false);
    expect(playerSide.state.paused).toBe(false);
  });

  it('a session started while paused is paused for everyone who joins', async () => {
    const { host, gmSide, hostBridge } = await setup();
    hostBridge.dispose();
    gmSide.state.paused = true;
    bindHostDocuments(host, gmSide.sink);
    const pair = createMemoryTransportPair('peer_late');
    host.attachPeer(pair.hostLink);
    const late = new ClientStateEngine({ auth: { displayName: 'Bob', authMethod: 'guest' } });
    await late.connect(pair.clientLink);
    const lateSide = makeSink();
    bindClientDocuments(late, lateSide.sink);
    expect(lateSide.state.paused).toBe(true);
  });

  it('stops mirroring after dispose', async () => {
    const { client, hero, gmSide, hostBridge } = await setup();
    hostBridge.dispose();
    await client.sendCommand(actorUpdateCommand(hero.id, { system: { hp: 1 } }));
    expect(gmSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 20 });
  });

  it('turns chat input into host commands', () => {
    const speaker = { actorId: 'a1' };
    const resolve = (names: readonly string[]) => names.map((n) => `id:${n}`);
    expect(chatInputCommand('/r 1d20+5 # Perception', 'public', speaker, resolve)).toMatchObject({
      type: 'chat.roll',
      formula: '1d20+5',
      flavor: 'Perception',
      rollMode: 'public',
    });
    expect(chatInputCommand('/gmroll 2d6', 'public', speaker, resolve)).toMatchObject({
      type: 'chat.roll',
      rollMode: 'gmroll',
    });
    expect(chatInputCommand('Hello', 'public', speaker, resolve)).toMatchObject({
      type: 'chat.send',
      content: 'Hello',
      whisper: [],
    });
    expect(chatInputCommand('/w gm a secret', 'public', speaker, resolve)).toMatchObject({
      type: 'chat.send',
      whisper: ['id:gm'],
    });
    expect(chatInputCommand('/help', 'public', speaker, resolve)).toBeNull();
    expect(actorUpdateCommand('a1', { system: { hp: 1 }, ownership: undefined })).toEqual({
      type: 'doc.update',
      collection: 'Actor',
      id: 'a1',
      patch: { system: { hp: 1 } },
      replace: ['system'],
    });
  });
});
