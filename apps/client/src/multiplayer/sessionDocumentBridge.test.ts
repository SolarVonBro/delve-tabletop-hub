import { describe, expect, it } from 'vitest';
import {
  ChatController,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  filterDocumentForUser,
  type ActorDocument,
  type UserDocument,
  type ChatMessageDocument,
} from '@delve/shared';
import {
  ClientStateEngine,
  HostStateEngine,
  createMemoryTransportPair,
  type PlayerRollResolver,
} from '@delve/networking';
import {
  actorUpdateCommand,
  bindClientDocuments,
  bindHostDocuments,
  chatInputCommand,
  sheetRollCommand,
  type SessionDocumentSink,
} from './sessionDocumentBridge';

function makeSink(initialActors: ActorDocument[] = []) {
  const state = {
    actors: initialActors,
    users: [] as UserDocument[],
    changes: 0,
    actorIds: [] as string[],
    paused: false,
  };
  const chat = new ChatController();
  const sink: SessionDocumentSink = {
    getActors: () => state.actors,
    setActors: (next) => {
      state.actors = next;
    },
    chat,
    users: {
      get: () => state.users,
      set: (next) => {
        state.users = next;
      },
    },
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

async function setup(rollResolver?: PlayerRollResolver) {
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
    rollResolver,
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

  it('both sides know who is in the world', async () => {
    const { host, client, gm, gmSide, playerSide } = await setup();
    const ann = client.getUserId()!;
    const known = [gm.id, ann].sort();
    expect(gmSide.state.users.map((u) => u.id).sort()).toEqual(known);
    expect(gmSide.state.users.find((u) => u.id === ann)).toMatchObject({
      name: 'Ann',
      role: USER_ROLES.PLAYER,
    });
    expect(playerSide.state.users.map((u) => u.id).sort()).toEqual(known);

    host.deleteDocument('User', ann);
    expect(gmSide.state.users.map((u) => u.id)).toEqual([gm.id]);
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

  it('rolls the check of a player with the numbers of the host and hides them from the player', async () => {
    const seen: string[] = [];
    const { host, client, hero, gmSide, playerSide } = await setup({
      prepare: ({ card }) => {
        seen.push(JSON.stringify([card.check, card.img ?? null, card.rerollOf ?? null]));
        return { formula: '1d20 + 9', card: { ...card, dc: 21, dcHidden: true } };
      },
      rolled: (msg) => {
        const [roll] = msg.rolls as Record<string, unknown>[];
        host.upsertDocument('ChatMessage', {
          ...msg,
          updatedAt: msg.updatedAt + 1,
          rolls: [
            {
              ...roll,
              outcome: { lines: ['Target: Grabbed'], gmLines: ['DC 21'] },
              outcomeUndo: [{ tokenId: 'secret' }],
            },
          ],
        });
      },
    });
    await client.sendCommand(
      sheetRollCommand({
        formula: '1d20+7',
        flavor: 'Grapple',
        rollMode: 'public',
        card: {
          kind: 'skill',
          check: { action: 'grapple<img>', statistic: 'athletics' },
          img: 'https://example.com/spy.png',
        },
        speaker: { actorId: hero.id },
      }),
    );
    expect(seen).toEqual([
      JSON.stringify([{ action: 'grappleimg', statistic: 'athletics' }, null, null]),
    ]);
    const rollOf = (side: typeof gmSide) => {
      const own = side.chat.getAllMessages().filter((m) => m.flavor === 'Grapple');
      expect(own).toHaveLength(1);
      return own[0]!.rolls[0] as Record<string, unknown>;
    };
    expect(rollOf(gmSide)).toMatchObject({ dc: 21, formula: '1d20 + 9' });
    const shown = rollOf(playerSide);
    expect(shown['outcome']).toEqual({ lines: ['Target: Grabbed'] });
    expect(shown['degreeOfSuccess']).toBeTruthy();
    expect(Object.keys(shown)).not.toEqual(expect.arrayContaining(['dc']));
    expect(JSON.stringify(shown)).not.toMatch(/DC 21|secret|outcomeUndo|dcHidden/);
  });

  it('keeps the buttons of a spell card a player casts, and only sane data in them', async () => {
    const { client, hero, gmSide, playerSide } = await setup({
      prepare: ({ formula, card }) => ({ formula, card }),
      rolled: () => {},
      prepareCard: (card) => ({
        ...card,
        actions: card.actions?.map((a) => ({ ...a, dcHidden: true })),
      }),
    });
    await client.sendCommand({
      type: 'chat.send',
      content: 'Boom',
      flavor: 'Fireball — Spell',
      card: {
        title: 'Fireball',
        traits: ['fire'],
        damageFormula: '6d6',
        damageType: 'fire',
        img: 'https://evil.example/pixel.png',
        template: { t: 'circle', distance: 99999 },
        actions: [
          { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true, dc: 17 },
          { label: 'Hack', actionId: 'inc-dying' },
        ],
      },
      speaker: { actorId: hero.id },
    });
    const message = gmSide.chat.getAllMessages().at(-1)!;
    expect(message.rolls[0]).toEqual({
      cardOnly: true,
      title: 'Fireball',
      traits: ['fire'],
      damageFormula: '6d6',
      damageType: 'fire',
      template: { t: 'circle', distance: 1000 },
      actions: [
        { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true, dc: 17, dcHidden: true },
      ],
    });
    // The caster knows the DC of the spell, another player does not
    expect(playerSide.chat.getAllMessages().at(-1)!.rolls[0]).toMatchObject({ actions: [{ dc: 17 }] });
    const seen = filterDocumentForUser(
      'ChatMessage',
      message,
      { id: 'somebody', role: USER_ROLES.PLAYER },
    ) as ChatMessageDocument;
    expect((seen.rolls[0] as { actions: unknown[] }).actions).toEqual([
      { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true },
    ]);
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
