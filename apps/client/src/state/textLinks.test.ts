import { createDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { linkOf, settleLinks, settleTyped, sourceOfText, type LinkRules, type LinkWorld } from './textLinks';

const claw = createDocument('Item', { id: 'claw', name: 'Claw', type: 'action' });
const loose = createDocument('Item', { id: 'loose', name: 'Loose', type: 'spell' });
const wolf = createDocument('Actor', { id: 'wolf', name: 'Wolf', type: 'npc', items: [claw] });
const message = createDocument('ChatMessage', {
  id: 'm1',
  author: 'gm',
  content: '@Check[type:will|dc:23|showdc:gm]',
  speaker: { scene: null, actor: 'wolf', token: null, alias: 'Wolf' },
  flags: { delve: { itemId: 'claw' } },
});
const world: LinkWorld = {
  message: (id) => (id === 'm1' ? message : null),
  token: () => null,
  actorOfToken: () => null,
  actor: (id) => (id === 'wolf' ? wolf : null),
  item: (id) => (id === 'loose' ? loose : null),
  hasPlayerOwner: () => false,
};
const rules: LinkRules = {
  provider: {
    checkLink: (params) => ({ label: 'x', params: { ...params, immutable: 'true' } }),
    damageLink: () => ({ label: '3d6 fire' }),
  },
  rollData: ({ actor }) => ({ actor: { level: actor ? 3 : 1 }, str: 4 }),
  locale: 'en',
};

describe('links of texts in the client', () => {
  it('finds the creature and the item of a text', () => {
    expect(sourceOfText(world, { messageId: 'm1' })).toMatchObject({ actor: wolf, item: claw });
    expect(sourceOfText(world, { itemId: 'loose' })).toMatchObject({ actor: null, item: loose });
    expect(sourceOfText(world, {})).toMatchObject({ actor: null, item: null });
  });

  it('gives the DC back to a link the player got without it', () => {
    expect(linkOf(world, { messageId: 'm1', params: { type: 'will', dc: '#0' } }).params['dc']).toBe('23');
    expect(linkOf(world, { messageId: 'gone', params: { type: 'will', dc: '#0' } }).params['dc']).toBe('#0');
  });

  it('writes the numbers of the creature into a text for the chat', () => {
    const source = sourceOfText(world, { actorId: 'wolf' });
    expect(
      settleLinks('@Check[will|dc:20] @Damage[(@actor.level)d6[fire]] [[/r 1d4+@str #days]]', source, rules),
    ).toBe('@Check[dc:20|type:will|immutable:true] @Damage[(@actor.level)d6[fire]]{3d6 fire} [[/r 1d4+4 #days]]');
  });

  it('fills what the user typed', () => {
    const source = sourceOfText(world, { actorId: 'wolf' });
    expect(settleTyped('/r 1d20 + @str # for @GM', source, rules)).toBe('/r 1d20 + 4 # for @GM');
    expect(settleTyped('/gmr 1d20 + @nothing.here', source, rules)).toBe('/gmr 1d20 + 0');
    expect(settleTyped('hits for [[1d6+@str]], mail a@b.c', source, rules)).toBe(
      'hits for [[1d6+4]], mail a@b.c',
    );
  });
});
