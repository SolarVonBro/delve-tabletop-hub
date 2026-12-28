import { describe, expect, it, vi } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  computeDegreeOfSuccess,
  createDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import {
  ClientStateEngine,
  HostStateEngine,
  sanitizeRollCard,
  sanitizeTradeAct,
  type PlayerRollResolver,
} from './index.js';
import type { TradeEvent } from '../protocol/index.js';

async function setup(rollResolver?: PlayerRollResolver) {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const hero = createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    system: { conditions: { frightened: 2, prone: true }, hp: 20 },
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Sheets' }),
    gmUser: gm,
    storage,
    batchWindowMs: 0,
    rollResolver,
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  const pair = createMemoryTransportPair('peer_player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Player', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  return { host, client, hero };
}

describe('sheet commands from players (phase 19)', () => {
  it('rolls a sheet card on the host with the modifier breakdown, DC and degree of success', async () => {
    const { host, client, hero } = await setup();
    await client.sendCommand({
      type: 'chat.roll',
      formula: '1d20+9',
      flavor: 'Longsword Strike',
      rollMode: 'public',
      card: {
        kind: 'attack',
        modifiers: [
          { label: 'Strength', value: 4, type: 'ability' },
          { label: 'Trained', value: 3, type: 'proficiency' },
          { label: 'Frightened', value: -2, type: 'status', suppressed: true },
        ],
        traits: ['versatile-p'],
        dc: 18,
        damageFormula: '1d8+4',
        damageType: 'slashing',
      },
      speaker: { actorId: hero.id },
    });

    const [msg] = host.listDocuments('ChatMessage');
    const roll = msg!.rolls[0] as Record<string, unknown>;
    expect(msg!.flavor).toBe('Longsword Strike');
    expect(msg!.speaker.actor).toBe(hero.id);
    expect(roll['kind']).toBe('attack');
    expect(roll['dc']).toBe(18);
    expect(roll['damageFormula']).toBe('1d8+4');
    expect(roll['traits']).toEqual(['versatile-p']);
    expect(roll['modifiers']).toEqual([
      { label: 'Strength', modifier: 4, type: 'ability', enabled: true, suppressed: false },
      { label: 'Trained', modifier: 3, type: 'proficiency', enabled: true, suppressed: false },
      { label: 'Frightened', modifier: -2, type: 'status', enabled: true, suppressed: true },
    ]);
    const terms = roll['terms'] as Array<{ faces?: number; results?: Array<{ value: number }> }>;
    const natural = terms.find((t) => t.faces === 20)!.results![0]!.value;
    expect(roll['degreeOfSuccess']).toBe(
      computeDegreeOfSuccess(roll['total'] as number, 18, natural),
    );

    // The player receives the same card through the session.
    const seen = client.listDocuments('ChatMessage')[0]!.rolls[0] as Record<string, unknown>;
    expect(seen['modifiers']).toEqual(roll['modifiers']);
    expect(seen['degreeOfSuccess']).toBe(roll['degreeOfSuccess']);
  });

  it('puts another variant of a spell into its own card, and into nothing else', async () => {
    const { host, client, hero } = await setup();
    const send = (title: string, more: Record<string, unknown> = {}) =>
      client.sendCommand({
        type: 'chat.send',
        content: title,
        style: 'ic',
        flavor: title,
        speaker: { actorId: hero.id },
        card: {
          actions: [{ label: 'Variant', actionId: 'card:spell-variant:x' }],
          subtitle: 'Rank 3',
        },
        ...more,
      } as Parameters<typeof client.sendCommand>[0]);
    await send('Heal');
    const [before] = host.listDocuments('ChatMessage');
    await send('Heal (Touch)', { replaces: before!.id });
    const after = host.listDocuments('ChatMessage');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: before!.id,
      flavor: 'Heal (Touch)',
      speaker: before!.speaker,
    });
    expect(after[0]!.timestamp).toBe(before!.timestamp);

    const text = createDocument('ChatMessage', {
      author: 'gm',
      content: 'Words',
      speaker: before!.speaker,
    });
    const lich = createDocument('Actor', { name: 'Lich', type: 'npc' });
    host.upsertDocument('Actor', lich);
    const others = createDocument('ChatMessage', {
      author: 'gm',
      speaker: { scene: null, actor: lich.id, token: null, alias: 'Lich' },
      rolls: [{ cardOnly: true }],
    });
    for (const doc of [text, others]) {
      host.upsertDocument('ChatMessage', doc);
      await expect(send('Mine', { replaces: doc.id })).rejects.toThrow();
      expect(host.getDocument('ChatMessage', doc.id)!.flavor).toBe(doc.flavor);
    }
  });

  it('keeps the item of a card that its speaker has used up, in bounds', async () => {
    const { host, client, hero } = await setup();
    const send = (item: Record<string, unknown>) =>
      client.sendCommand({
        type: 'chat.send',
        content: 'Fear',
        style: 'ic',
        speaker: { actorId: hero.id },
        itemId: 'scroll-spell',
        item,
        card: { actions: [{ label: 'Damage', actionId: 'card:spell-damage:scroll-spell' }] },
      } as unknown as Parameters<typeof client.sendCommand>[0]);
    const spell = { id: 'scroll-spell', type: 'spell', name: 'Fear', system: { rank: 1 } };
    await send({ ...spell, img: 'https://evil.test/x.png', ownership: { default: 3 }, evil: 1 });
    await send({ ...spell, system: { text: 'x'.repeat(50_000) } });
    const [kept, tooLong] = host.listDocuments('ChatMessage');
    const item = kept!.flags['delve']!['item'] as Record<string, unknown>;
    expect(item).toMatchObject({ ...spell, img: '' });
    expect(item).not.toHaveProperty('evil');
    expect(tooLong!.flags['delve']).not.toHaveProperty('item');
  });

  it('never trusts a card: sizes are bounded, junk is dropped and the degree is recomputed', () => {
    const card = sanitizeRollCard({
      kind: 'exploit',
      modifiers: [...Array.from({ length: 100 }, (_, i) => ({ label: `m${i}`, value: 1 }))],
      traits: ['x'.repeat(500), 42],
      dc: 'NaN',
      degreeOfSuccess: 'criticalSuccess',
      damageFormula: 'd'.repeat(1000),
      __proto__: { polluted: true },
    });
    expect(card.kind).toBeUndefined();
    expect(card.modifiers).toHaveLength(48);
    expect(card.traits).toEqual(['x'.repeat(40)]);
    expect(card.dc).toBeUndefined();
    expect(card.degreeOfSuccess).toBeUndefined();
    expect(card.damageFormula).toHaveLength(600);
    expect(sanitizeRollCard({ modifiers: [{ label: 'a', value: Infinity }] }).modifiers).toEqual(
      [],
    );
    expect(sanitizeRollCard(null)).toEqual({});
  });

  it('takes from the player what deals the damage and what the dialog changed, and nothing it counts itself', () => {
    const card = sanitizeRollCard({
      kind: 'damage',
      damageRef: {
        source: 'strike',
        item: 'w1',
        usage: 'thrown',
        outcome: 'criticalSuccess',
        map: 2,
        evil: 1,
      },
      damageBypass: { immunity: ['fire'] },
      damageBreakdown: ['Sneak Attack +9d6'],
      degreeOfSuccess: 'criticalSuccess',
      edits: {
        off: ['die:sneak'],
        dice: [
          { label: 'Extra', number: 2, faces: 6, damageType: 'fire', category: 'persistent' },
          { label: 'Too big', number: 2, faces: 100 },
          { label: 'Too many', number: 5000, faces: 6 },
        ],
        added: [{ label: 'Mine', value: 3, type: 'status', damageType: 'cold' }],
      },
    });
    expect(card.damageRef).toMatchObject({
      source: 'strike',
      item: 'w1',
      usage: 'thrown',
      outcome: 'criticalSuccess',
    });
    expect(card.damageRef).not.toHaveProperty('evil');
    for (const own of ['damageBypass', 'damageBreakdown', 'degreeOfSuccess'])
      expect(card).not.toHaveProperty(own);
    expect(card.edits).toMatchObject({
      off: ['die:sneak'],
      dice: [{ label: 'Extra', number: 2, faces: 6, damageType: 'fire', category: 'persistent' }],
      added: [{ label: 'Mine', value: 3, type: 'status', damageType: 'cold' }],
    });
    expect(card.edits?.dice).toHaveLength(1);
    expect(
      sanitizeRollCard({ damageRef: { source: 'macro', item: 'w1' } }).damageRef,
    ).toBeUndefined();
    expect(sanitizeRollCard({ damageRef: { source: 'spell' } }).damageRef).toBeUndefined();
  });

  it('replaces whole fields on request so removed keys disappear, but never ownership', async () => {
    const { host, client, hero } = await setup();

    // Default deep merge keeps keys the patch does not mention.
    await client.sendCommand({
      type: 'doc.update',
      collection: 'Actor',
      id: hero.id,
      patch: { system: { conditions: { prone: false } } },
    });
    expect(host.getDocument('Actor', hero.id)!.system['conditions']).toEqual({
      frightened: 2,
      prone: false,
    });

    // `replace` drops what the sheet removed (the condition list is now just `prone: false`).
    await client.sendCommand({
      type: 'doc.update',
      collection: 'Actor',
      id: hero.id,
      patch: {
        system: { conditions: { prone: false }, hp: 15 },
        ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
      },
      replace: ['system', 'ownership', 'id'],
    });
    const stored = host.getDocument('Actor', hero.id)!;
    expect(stored.system).toEqual({ conditions: { prone: false }, hp: 15 });
    expect(stored.id).toBe(hero.id);
    expect(stored.ownership.default).toBe(OWNERSHIP_LEVELS.OWNER);
    expect(client.getDocument('Actor', hero.id)!.system).toEqual({
      conditions: { prone: false },
      hp: 15,
    });
  });

  it('damage of a card goes to creatures the player runs, and is counted by the workspace', async () => {
    const applyDamage = vi.fn(() => ['The shield is broken.']);
    const undoDamage = vi.fn(() => 'Undone');
    const damageToken = vi.fn(() => []);
    const { host, client, hero } = await setup({
      prepare: ({ formula, card }) => ({ formula, card }),
      rolled: () => undefined,
      applyDamage,
      undoDamage,
      damageToken,
    });
    const goblin = createDocument('Actor', { name: 'Goblin', type: 'npc' });
    const mine = createDocument('Token', { name: 'Hero', actorId: hero.id, actorLink: true });
    const foe = createDocument('Token', { name: 'Goblin', actorId: goblin.id });
    host.upsertDocument('Actor', goblin, { broadcast: false });
    host.upsertDocument(
      'Scene',
      createDocument('Scene', { name: 'Cave', active: true, tokens: [mine, foe] }),
      {
        broadcast: false,
      },
    );
    const gm = host.listDocuments('User').find((user) => user.role === USER_ROLES.GM)!;
    const post = (
      more: Record<string, unknown>,
      roll: Record<string, unknown> = { total: 7, kind: 'damage' },
    ) => {
      const message = createDocument('ChatMessage', { author: gm.id, rolls: [roll], ...more });
      host.upsertDocument('ChatMessage', message);
      return message.id;
    };
    const messageId = post({});
    const ask = {
      type: 'chat.action',
      action: 'applyDamage',
      messageId,
      tokenIds: [mine.id],
    } as const;
    expect(
      await client.sendCommand({ ...ask, multiplier: 0.5, addend: 1e9, shieldBlock: 'sh1' }),
    ).toEqual(['The shield is broken.']);
    expect(applyDamage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        rollIndex: 0,
        multiplier: 0.5,
        addend: 9999,
        tokenIds: [mine.id],
        shieldBlock: 'sh1',
      }),
    );
    await expect(client.sendCommand({ ...ask, tokenIds: [mine.id, foe.id] })).rejects.toThrow(
      'FORBIDDEN',
    );
    await expect(client.sendCommand({ ...ask, multiplier: 100 })).rejects.toThrow(
      'VALIDATION_FAILED',
    );
    await expect(client.sendCommand({ ...ask, rollIndex: 3 })).rejects.toThrow('VALIDATION_FAILED');
    await expect(client.sendCommand({ ...ask, tokenIds: [] })).rejects.toThrow('VALIDATION_FAILED');
    // A message the player does not see
    const secret = post({ rollMode: 'gmroll' });
    await expect(client.sendCommand({ ...ask, messageId: secret })).rejects.toThrow('NOT_FOUND');
    expect(applyDamage).toHaveBeenCalledTimes(1);

    const report = (tokenId: string, more = {}) =>
      post(
        {},
        { cardOnly: true, damageReport: { tokenId, text: '' }, damageUndo: { hp: 7 }, ...more },
      );
    const undo = (id: string) =>
      client.sendCommand({ type: 'chat.action', action: 'undoDamage', messageId: id });
    expect(await undo(report(mine.id))).toBe('Undone');
    await expect(undo(report(foe.id))).rejects.toThrow('FORBIDDEN');
    await expect(undo(report(mine.id, { undone: true }))).rejects.toThrow('FORBIDDEN');
    expect(undoDamage).toHaveBeenCalledTimes(1);

    await client.sendCommand({ type: 'token.damage', tokenId: mine.id, amount: -4 });
    expect(damageToken).toHaveBeenCalledWith(
      expect.objectContaining({ tokenId: mine.id, amount: -4 }),
    );
    await expect(
      client.sendCommand({ type: 'token.damage', tokenId: foe.id, amount: 4 }),
    ).rejects.toThrow('NOT_FOUND');
    await expect(
      client.sendCommand({ type: 'token.damage', tokenId: mine.id, amount: 0.5 }),
    ).rejects.toThrow('VALIDATION_FAILED');
  });

  it('a player acts in an encounter for the creatures they run, turns only in their own turn', async () => {
    const actInCombat = vi.fn(() => 'Done');
    const addToCombat = vi.fn(() => null);
    const { host, client, hero } = await setup({
      prepare: ({ formula, card }) => ({ formula, card }),
      rolled: () => undefined,
      actInCombat,
      addToCombat,
    });
    const goblin = createDocument('Actor', { name: 'Goblin', type: 'npc' });
    const mine = createDocument('Token', { name: 'Hero', actorId: hero.id, actorLink: true });
    const foe = createDocument('Token', { name: 'Goblin', actorId: goblin.id });
    const quiet = { broadcast: false };
    host.upsertDocument('Actor', goblin, quiet);
    host.upsertDocument(
      'Scene',
      createDocument('Scene', { name: 'Cave', active: true, tokens: [mine, foe] }),
      quiet,
    );
    const [heroIn, foeIn] = [mine, foe].map(({ id, name }) =>
      createDocument('Combatant', { name, tokenId: id, initiative: 10 }),
    );
    const combat = createDocument('Combat', {
      started: true,
      round: 1,
      turn: 1,
      combatants: [heroIn!, foeIn!],
    });
    host.upsertDocument('Combat', combat, quiet);
    const act = (kind: string, combatantId = heroIn!.id) =>
      client.sendCommand({
        type: 'combat.act',
        combatId: combat.id,
        combatantId,
        act: kind as 'delay',
      });

    expect(await act('delay')).toBe('Done');
    expect(actInCombat).toHaveBeenLastCalledWith(
      expect.objectContaining({ combatId: combat.id, combatantId: heroIn!.id, act: 'delay' }),
    );
    await expect(act('endTurn')).rejects.toThrow('FORBIDDEN');
    await expect(act('endTurn', foeIn!.id)).rejects.toThrow('FORBIDDEN');
    await expect(act('remove', foeIn!.id)).rejects.toThrow('FORBIDDEN');
    await expect(act('explode')).rejects.toThrow('NOT_FOUND');
    host.upsertDocument('Combat', { ...combat, turn: 0 });
    expect(await act('endTurn')).toBe('Done');
    // Hidden from the players, whoever runs it
    host.upsertDocument('Combat', {
      ...combat,
      combatants: [{ ...heroIn!, hidden: true }, foeIn!],
    });
    await expect(act('join')).rejects.toThrow('NOT_FOUND');
    expect(actInCombat).toHaveBeenCalledTimes(2);

    const add = (...tokenIds: string[]) =>
      client.sendCommand({ type: 'combat.add', combatId: combat.id, tokenIds });
    await add(mine.id, mine.id);
    expect(addToCombat).toHaveBeenCalledWith(expect.objectContaining({ tokenIds: [mine.id] }));
    await expect(add(mine.id, foe.id)).rejects.toThrow('FORBIDDEN');
    await expect(add()).rejects.toThrow('FORBIDDEN');
  });

  it('a check is rolled again only by its author, for a creature they own', async () => {
    const reroll = vi.fn(() => 'No points left');
    const { host, client, hero } = await setup({
      prepare: ({ formula, card }) => ({ formula, card }),
      rolled: () => undefined,
      reroll,
    });
    const goblin = createDocument('Actor', { name: 'Goblin', type: 'npc' });
    host.upsertDocument('Actor', goblin, { broadcast: false });
    const player = host.listDocuments('User').find((user) => user.role < USER_ROLES.GM)!;
    const post = (author: string, actor: string) => {
      const message = createDocument('ChatMessage', {
        author,
        speaker: { actor },
        rolls: [{ total: 7, kind: 'check' }],
      });
      host.upsertDocument('ChatMessage', message);
      return message.id;
    };
    const ask = (messageId: string, more = {}) =>
      client.sendCommand({ type: 'chat.action', action: 'reroll', messageId, ...more });
    const own = post(player.id, hero.id);
    expect(await ask(own, { resource: 'hero-points<b>', keep: 'anything' })).toBe('No points left');
    expect(reroll).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: own }),
      { resource: 'hero-pointsb', keep: 'new' },
      expect.objectContaining({ id: player.id }),
    );
    await ask(own, { keep: 'higher' });
    expect(reroll.mock.lastCall).toEqual([
      expect.anything(),
      { keep: 'higher' },
      expect.anything(),
    ]);
    await expect(ask(post('somebody', hero.id))).rejects.toThrow('FORBIDDEN');
    await expect(ask(post(player.id, goblin.id))).rejects.toThrow('FORBIDDEN');
    expect(reroll).toHaveBeenCalledTimes(2);
  });
});

describe('trades between users', () => {
  it('a step goes to the host with its user, the news come back to that user only', async () => {
    const trade = vi.fn(() => ({ key: 'busy', params: {} }));
    const { host, client } = await setup({ trade } as unknown as PlayerRollResolver);
    const act = { kind: 'request', self: { actorId: 'a' }, trader: { tokenId: 't' } } as const;
    expect(await client.sendCommand({ type: 'trade.act', act })).toEqual({
      key: 'busy',
      params: {},
    });
    const user = expect.objectContaining({ id: client.getUserId() }) as unknown;
    expect(trade).toHaveBeenCalledWith({ user, act });

    const heard: TradeEvent[] = [];
    client.onTradeEvent((event) => heard.push(event));
    const event: TradeEvent = { kind: 'end', tradeId: 'x', note: null };
    expect(host.sendTradeEvent(client.getUserId()!, event)).toBe(true);
    expect(host.sendTradeEvent('nobody', event)).toBe(false);
    await vi.waitFor(() => expect(heard).toEqual([event]));

    const broken = { type: 'trade.act', act: { kind: 'steal' } } as never;
    await expect(client.sendCommand(broken)).rejects.toThrow('VALIDATION_FAILED');
  });

  it('keeps only what a trade knows', () => {
    expect(
      sanitizeTradeAct({
        kind: 'update',
        tradeId: 'x',
        marked: { a: 2.7, b: -1, c: 'no', '': 3 },
        accepted: 'yes',
        extra: 1,
      }),
    ).toEqual({ kind: 'update', tradeId: 'x', marked: { a: 2 } });
    expect(sanitizeTradeAct({ kind: 'update', marked: {} })).toBeNull();
    expect(sanitizeTradeAct({ kind: 'request', self: null, trader: {}, gift: 1 })).toBeNull();
    expect(sanitizeTradeAct(null)).toBeNull();
  });
});
