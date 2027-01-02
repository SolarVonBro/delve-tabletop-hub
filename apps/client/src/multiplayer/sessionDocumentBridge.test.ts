import { describe, expect, it } from 'vitest';
import {
  ChatController,
  CombatTrackerEngine,
  JournalController,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  filterDocumentForUser,
  type ActorDocument,
  type ItemDocument,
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
  bindClientDocuments,
  bindHostDocuments,
  chatInputCommand,
  sheetRollCommand,
  sheetUpdateCommand,
  type SessionDocumentSink,
} from './sessionDocumentBridge';

function makeSink(initialActors: ActorDocument[] = []) {
  const state = {
    actors: initialActors,
    users: [] as UserDocument[],
    changes: 0,
    combats: 0,
    actorIds: [] as string[],
    paused: false,
    items: [] as ItemDocument[],
    journals: 0,
  };
  let itemsChanged = (): void => undefined;
  const chat = new ChatController();
  const tracker = new CombatTrackerEngine();
  const journalCtrl = new JournalController();
  const sink: SessionDocumentSink = {
    combats: {
      tracker,
      onRemote: () => {
        state.combats += 1;
      },
    },
    journals: {
      controller: journalCtrl,
      onRemote: () => {
        state.journals += 1;
      },
    },
    items: {
      get: () => state.items,
      set: (next) => {
        state.items = next;
        itemsChanged();
      },
      onChange: (listener) => {
        itemsChanged = listener;
        return () => undefined;
      },
    },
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
  return { state, chat, tracker, journalCtrl, sink };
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
  it('shows the player the encounter as it goes, without those who hide', async () => {
    const { gmSide, playerSide } = await setup();
    const { tracker } = gmSide;
    const { id } = tracker.createCombat({ activate: true });
    const add = (name: string, initiative: number, hidden = false) =>
      tracker.addCombatant(id, { id: name, name, initiative, hidden });
    add('Rat', 5);
    add('Spy', 12, true);
    const seen = () => {
      const combat = playerSide.tracker.getActiveCombat();
      return combat && [combat.round, combat.turn, combat.combatants.map((c) => c.name).join()];
    };
    // The order goes along: whose turn it is depends on it
    add('Hero', 20);
    await expect.poll(seen).toEqual([0, null, 'Hero,Rat']);
    tracker.move(id, 'start');
    await expect.poll(seen).toEqual([1, 0, 'Hero,Rat']);
    tracker.move(id, 'nextTurn');
    await expect.poll(seen).toEqual([1, null, 'Hero,Rat']);
    tracker.move(id, 'nextTurn');
    await expect.poll(seen).toEqual([1, 1, 'Hero,Rat']);
    tracker.setInitiative(id, 'Rat', 30);
    await expect.poll(seen).toEqual([1, 0, 'Rat,Hero']);
    tracker.deleteCombat(id);
    await expect.poll(seen).toBeNull();
    expect(playerSide.state.combats).toBeGreaterThan(5);
  });

  it('gives the player the actors and chat the host allows, never hidden ones', async () => {
    const { playerSide, hero } = await setup();
    expect(playerSide.state.actors.map((a) => a.id)).toEqual([hero.id]);
    expect(playerSide.chat.getAllMessages().map((m) => m.content)).toEqual([
      'Welcome to the table',
    ]);
  });

  it('shares the items of the world by their ownership, and takes the edits of their owners', async () => {
    const { client, gmSide, playerSide, host } = await setup();
    const seen = () => playerSide.state.items.map((it) => [it.name, it.system.bulk]);
    const item = (name: string, level: 0 | 1 | 2 | 3, bulk = 1): ItemDocument =>
      createDocument('Item', {
        name,
        type: 'equipment',
        ownership: { default: level, users: {} },
        system: { bulk },
      });
    const secret = item('Secret', OWNERSHIP_LEVELS.NONE);
    const rope = item('Rope', OWNERSHIP_LEVELS.OWNER);
    gmSide.sink.items!.set([secret, rope]);
    await expect.poll(seen).toEqual([['Rope', 1]]);

    // Opened to everyone, then closed and deleted
    const open = { ...secret, ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} } };
    gmSide.sink.items!.set([open, rope]);
    await expect.poll(() => seen().length).toBe(2);
    const refused = sheetUpdateCommand('Item', open.id, { system: { bulk: 9 } });
    await expect(client.sendCommand(refused)).rejects.toThrow();
    gmSide.sink.items!.set([{ ...secret, updatedAt: secret.updatedAt + 1 }, rope]);
    await expect.poll(seen).toEqual([['Rope', 1]]);

    await client.sendCommand(sheetUpdateCommand('Item', rope.id, { system: { bulk: 3 } }));
    expect(gmSide.state.items.map((it) => it.system.bulk)).toEqual([1, 3]);
    await expect.poll(seen).toEqual([['Rope', 3]]);
    gmSide.sink.items!.set([secret]);
    await expect.poll(seen).toEqual([]);
    expect(host.listDocuments('Item')).toHaveLength(1);
  });

  it('shares the journal by its access, and a text that is being written in parts', async () => {
    const { gmSide, playerSide, host } = await setup();
    const gm = gmSide.journalCtrl;
    const seen = () => playerSide.journalCtrl.listEntries().map(({ name }) => name);
    const make = (name: string, level: number) =>
      gm.createEntry({ name, ownership: { default: level as never, users: {} } });
    make('Plot', OWNERSHIP_LEVELS.NONE);
    const inn = make('Inn', OWNERSHIP_LEVELS.OBSERVER);
    await expect.poll(seen).toEqual(['Inn']);

    const sent: string[] = [];
    host.onMutation(({ collection }) => sent.push(collection));
    const page = gm.addPage(inn.id, { type: 'text', name: 'Bar', content: '' });
    for (const content of ['A', 'Al', 'Ale']) gm.updateTextPage(inn.id, page.id, { content });
    const text = () => playerSide.journalCtrl.getEntry(inn.id)?.pages.at(-1);
    await expect.poll(text).toMatchObject({ name: 'Bar', content: 'Ale' });
    expect(sent.filter((collection) => collection === 'JournalEntry')).toHaveLength(1);

    gm.updateEntry(inn.id, { ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} } });
    await expect.poll(seen).toEqual([]);
    gm.deleteEntry(inn.id);
    await expect.poll(() => host.listDocuments('JournalEntry').length).toBe(1);
  });

  it('gives the GM an entry that came to the host from elsewhere, once', async () => {
    const { gmSide, host } = await setup();
    const sent: string[] = [];
    host.upsertDocument('JournalEntry', createDocument('JournalEntry', { name: 'Diary' }));
    expect(gmSide.journalCtrl.listEntries().map(({ name }) => name)).toEqual(['Diary']);
    host.onMutation(({ collection }) => sent.push(collection));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(sent).toEqual([]);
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

    await client.sendCommand(sheetUpdateCommand('Actor', hero.id, { system: { hp: 12 } }));
    expect(gmSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 12 });
    expect(playerSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 12 });
  });

  it('rolls the check of a player with the numbers of the host and hides them from the player', async () => {
    const seen: string[] = [];
    const { host, client, hero, gmSide, playerSide } = await setup({
      prepare: ({ card }) => {
        seen.push(JSON.stringify([card.check, card.img ?? null]));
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
      JSON.stringify([{ action: 'grappleimg', statistic: 'athletics' }, null]),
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

  it('shows the player a check before it is rolled, and takes only sane changes of it', async () => {
    const asked: unknown[] = [];
    const { client, hero, gmSide } = await setup({
      prepare: async ({ formula, card }) => {
        asked.push(card.edits);
        return { formula, card };
      },
      rolled: () => {},
      preview: ({ card, speaker }) => {
        asked.push([card.check, speaker.actor]);
        return Promise.resolve({ total: 9 });
      },
    });
    const card = {
      kind: 'attack' as const,
      check: {
        action: 'strike',
        item: 'w1',
        map: 2 as const,
        usage: 'thrown' as const,
        options: ['a:b'],
      },
      edits: {
        off: ['aid', 7 as unknown as string],
        added: [
          { label: 'Rope', value: 5000, type: 'item' },
          { label: 'Nothing', value: 0, type: 'item' },
        ],
        rollTwice: 'thrice' as 'fortune',
      },
    };
    const speaker = { actorId: hero.id };
    expect(await client.sendCommand({ type: 'check.prepare', card, speaker })).toEqual({
      total: 9,
    });
    expect(gmSide.chat.getAllMessages()).toHaveLength(1);
    await client.sendCommand(
      sheetRollCommand({ formula: '1d20', flavor: 'Sword', rollMode: 'public', card, speaker }),
    );
    expect(asked).toEqual([
      [card.check, hero.id],
      { off: ['aid'], on: [], added: [{ label: 'Rope', value: 999, type: 'item' }] },
    ]);
    expect(gmSide.chat.getAllMessages().at(-1)?.flavor).toBe('Sword');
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
        template: { shape: 'burst', distance: 99999 },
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
      template: { shape: 'burst', distance: 1000 },
      actions: [
        { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true, dc: 17, dcHidden: true },
      ],
    });
    // The caster knows the DC of the spell, another player does not
    expect(playerSide.chat.getAllMessages().at(-1)!.rolls[0]).toMatchObject({
      actions: [{ dc: 17 }],
    });
    const seen = filterDocumentForUser('ChatMessage', message, {
      id: 'somebody',
      role: USER_ROLES.PLAYER,
    }) as ChatMessageDocument;
    expect((seen.rolls[0] as { actions: unknown[] }).actions).toEqual([
      { label: 'Reflex', actionId: 'card:save:reflex', bySelected: true },
    ]);
  });

  it('names the actors that somebody else changed or shared', async () => {
    const { host, client, hero, villain, gmSide, playerSide } = await setup();
    gmSide.state.actorIds.length = 0;
    playerSide.state.actorIds.length = 0;

    await client.sendCommand(sheetUpdateCommand('Actor', hero.id, { system: { hp: 5 } }));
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

  it('says words in the name of a creature only for its owner', async () => {
    const { client, hero, villain, gmSide } = await setup();
    const last = () => gmSide.chat.getAllMessages().at(-1)!;
    await client.sendCommand({
      type: 'chat.send',
      content: 'Hi [[2d6]]{hits}',
      speaker: { actorId: hero.id },
    });
    expect(last()).toMatchObject({
      style: 'ic',
      content: 'Hi [[#0]]{hits}',
      speaker: { actor: hero.id, alias: hero.name },
    });
    expect(last().rolls[0]).toMatchObject({ inline: true, formula: '2d6' });
    await client.sendCommand({
      type: 'chat.send',
      content: 'I am evil',
      speaker: { actorId: villain.id, alias: 'The GM' },
    });
    expect(last()).toMatchObject({ style: 'ooc', speaker: { actor: null } });
    expect(last().speaker.alias).not.toBe('The GM');
    await expect(
      client.sendCommand({
        type: 'chat.send',
        content: 'x',
        style: 'ic',
        speaker: { actorId: villain.id },
      }),
    ).rejects.toThrow(/VALIDATION_FAILED/);
    await expect(client.sendCommand({ type: 'chat.roll', formula: '1d20+' })).rejects.toThrow(
      /VALIDATION_FAILED/,
    );
  });

  it('rolls every line of a multi-line command into one message', async () => {
    const { client, playerSide } = await setup();
    await client.sendCommand({ type: 'chat.roll', formula: '1d20', moreFormulas: ['2d6', '3'] });
    const formulas = playerSide.chat
      .getAllMessages()
      .at(-1)!
      .rolls.map((r) => r['formula']);
    expect(formulas).toEqual(['1d20', '2d6', '3']);
  });

  it('deletes messages for everyone and shows a private one', async () => {
    const { host, client, hero, gmSide, playerSide } = await setup();
    const say = (content: string) =>
      client.sendCommand({ type: 'chat.send', content, speaker: { actorId: hero.id } });
    const texts = (side: typeof gmSide) => side.chat.getAllMessages().map((m) => m.content);
    await say('one');
    await say('two');
    const one = gmSide.chat.getAllMessages().at(-2)!;
    // The author deletes their own message
    await client.sendCommand({ type: 'doc.delete', collection: 'ChatMessage', id: one.id });
    expect(texts(gmSide)).not.toContain('one');
    expect(texts(playerSide)).not.toContain('one');
    // The GM clears the log here and at the players
    gmSide.chat.clearLog();
    expect(texts(playerSide)).toEqual([]);
    expect(host.listDocuments('ChatMessage')).toEqual([]);

    const secret = createDocument('ChatMessage', {
      author: 'gm',
      content: 'secret',
      whisper: ['gm'],
    });
    gmSide.chat.appendMessage(secret);
    expect(texts(playerSide)).toEqual([]);
    await expect(
      client.sendCommand({ type: 'doc.delete', collection: 'ChatMessage', id: secret.id }),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(
      client.sendCommand({ type: 'chat.reveal', messageId: secret.id, visible: true }),
    ).rejects.toThrow(/FORBIDDEN/);

    await client.sendCommand({ type: 'chat.roll', formula: '1d20', rollMode: 'gmroll' });
    const own = gmSide.chat.getAllMessages().at(-1)!;
    await client.sendCommand({ type: 'chat.reveal', messageId: own.id, visible: true });
    expect(gmSide.chat.getMessage(own.id)).toMatchObject({ rollMode: 'public', whisper: [] });
  });

  it('stops mirroring after dispose', async () => {
    const { client, hero, gmSide, hostBridge } = await setup();
    hostBridge.dispose();
    await client.sendCommand(sheetUpdateCommand('Actor', hero.id, { system: { hp: 1 } }));
    expect(gmSide.state.actors.find((a) => a.id === hero.id)!.system).toEqual({ hp: 20 });
  });

  it('turns chat input into host commands', () => {
    const speaker = { actorId: 'a1' };
    const whisper = {
      resolve: (names: readonly string[]) =>
        names.filter((n) => n !== 'nobody').map((n) => `id:${n}`),
      replyTo: () => ['id:ann'],
    };
    const command = (input: string, who: { actorId: string | null } = speaker) =>
      chatInputCommand(input, 'public', who, whisper);
    expect(command('/r 1d20+5 # Perception')).toMatchObject({
      action: { type: 'chat.roll', formula: '1d20+5', flavor: 'Perception', rollMode: 'public' },
    });
    expect(command('/gmroll 2d6')).toMatchObject({
      action: { type: 'chat.roll', rollMode: 'gmroll' },
    });
    expect(command('/r 1d20\n/r 2d6')).toMatchObject({
      action: { type: 'chat.roll', formula: '1d20', moreFormulas: ['2d6'] },
    });
    expect(command('Hello')).toEqual({
      action: { type: 'chat.send', content: 'Hello', rollMode: 'public', whisper: [], speaker },
    });
    expect(command('/ooc Hello')).toMatchObject({ action: { type: 'chat.send', style: 'ooc' } });
    expect(command('/w gm a secret')).toMatchObject({
      action: { type: 'chat.send', whisper: ['id:gm'] },
    });
    expect(command('/reply yes')).toMatchObject({ action: { whisper: ['id:ann'] } });
    expect(command('/help')).toMatchObject({ local: { kind: 'help' } });
    // Mistakes are found before anything is sent
    expect(command('/foo bar')).toMatchObject({ error: { code: 'unknownCommand' } });
    expect(command('/r 1d20+')).toMatchObject({ error: { code: 'badFormula' } });
    expect(command('/w nobody psst')).toEqual({ error: { code: 'noRecipient', detail: 'nobody' } });
    expect(command('/em waves', { actorId: null })).toEqual({ error: { code: 'noSpeaker' } });
  });

  it('turns an actor edit into a host command', () => {
    expect(sheetUpdateCommand('Actor', 'a1', { system: { hp: 1 }, ownership: undefined })).toEqual({
      type: 'doc.update',
      collection: 'Actor',
      id: 'a1',
      patch: { system: { hp: 1 } },
      replace: ['system'],
    });
  });
});
