import { describe, expect, it, vi } from 'vitest';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  remainsOf,
  withRemains,
  type TokenDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine, sanitizeItemTransfer, type PlayerRollResolver } from './hostEngine.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const hp = (value: number) => ({ attributes: { hp: { value, max: 6 } } });
const knife = createDocument('Item', { id: 'knife', name: 'Knife', type: 'weapon' });

async function setup() {
  const settings = new Map<string, unknown>();
  const goblin = createDocument('Actor', {
    name: 'Goblin',
    type: 'npc',
    items: [knife],
    system: hp(6),
    ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
  });
  const token = (more: Partial<TokenDocument> = {}): TokenDocument =>
    createDocument('Token', { name: 'Goblin', actorId: goblin.id, actorLink: true, ...more });
  const [open, hidden, secret, other] = [
    token(),
    token({ hidden: true }),
    token({ disposition: 'secret' }),
    token({ actorLink: false }),
  ];
  const scene = createDocument('Scene', {
    name: 'Cave',
    active: true,
    tokens: [open, hidden, secret, other],
  });
  const transferItem = vi.fn<NonNullable<PlayerRollResolver['transferItem']>>(() => 'gone');
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'World', system: 'test', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
    rollResolver: { transferItem } as unknown as PlayerRollResolver,
    tokenRemains: (tok, actor) => {
      const system = { ...actor.system, ...(tok.actorLink ? {} : tok.delta?.system) };
      const isDead = (system as ReturnType<typeof hp>).attributes.hp.value <= 0;
      const { type, img, items } = actor;
      return isDead && settings.get('closed') !== true ? { type, img, system: {}, items } : null;
    },
  });
  host.upsertDocument('Actor', goblin, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });
  const pair = createMemoryTransportPair('player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  await tick();
  const left = () =>
    [open, hidden, secret, other].map(({ id }) => {
      const seen = client.getDocument('Scene', scene.id)!.tokens.find((it) => it.id === id);
      return seen ? (remainsOf(seen)?.items.map((it) => it.name) ?? null) : undefined;
    });
  return { host, client, goblin, scene, open, other, left, transferItem };
}

describe('things of a dead creature', () => {
  it('come to a player who knows nothing of the creature, and go when it is alive again', async () => {
    const { host, client, goblin, left } = await setup();
    expect(left()).toEqual([null, undefined, null, null]);

    host.upsertDocument('Actor', { ...goblin, system: hp(0) });
    await tick();
    // Not from a token that keeps its side secret; the creature itself stays unknown
    expect(left()).toEqual([['Knife'], undefined, null, ['Knife']]);
    expect(client.getDocument('Actor', goblin.id)).toBeFalsy();

    host.upsertDocument('Actor', { ...goblin, system: hp(0), items: [] });
    await tick();
    expect(left()).toEqual([[], undefined, null, []]);
    host.upsertDocument('Actor', { ...goblin, system: hp(4) });
    await tick();
    expect(left()).toEqual([null, undefined, null, null]);
  });

  it('are never stored with the token', async () => {
    const { host, goblin, scene, open } = await setup();
    host.upsertDocument('Actor', { ...goblin, system: hp(0) });
    await tick();
    const stored = host.getDocument('Scene', scene.id)!.tokens.find((it) => it.id === open.id)!;
    expect(remainsOf(stored)).toBeNull();
    const flags = { a: { b: 1 } };
    expect(
      withRemains(withRemains(flags, { type: 'npc', img: '', system: {}, items: [] }), null),
    ).toEqual(flags);
  });
});

describe('a player takes a thing', () => {
  it('through the host, which answers why it cannot be', async () => {
    const { client, transferItem } = await setup();
    const transfer = {
      from: { tokenId: 'body' },
      to: { actorId: 'ann' },
      itemId: 'knife',
      quantity: 1,
    };
    const answer = await client.sendCommand({ type: 'item.transfer', transfer });
    expect(answer).toBe('gone');
    expect(transferItem.mock.calls[0]![0]).toMatchObject({ user: { name: 'Ann' }, transfer });
    await expect(
      client.sendCommand({ type: 'item.transfer', transfer: { ...transfer, itemId: '' } }),
    ).rejects.toThrow();
    expect(transferItem).toHaveBeenCalledTimes(1);
  });

  it('and nothing else gets through with the command', () => {
    const transfer = {
      from: { actorId: 'shop' },
      to: { actorId: 'ann' },
      itemId: 'ale',
      quantity: 2.9,
    };
    expect(sanitizeItemTransfer({ ...transfer, isPaid: false, price: 0 })).toEqual({
      ...transfer,
      quantity: 2,
    });
    expect(sanitizeItemTransfer({ ...transfer, quantity: -3 })).toBeNull();
    expect(sanitizeItemTransfer({ ...transfer, from: {} })).toBeNull();
    expect(sanitizeItemTransfer(null)).toBeNull();
  });
});
