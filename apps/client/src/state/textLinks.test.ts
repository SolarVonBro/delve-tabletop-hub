import { createDocument, hideCheckDcs } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  legacyChatCheckParams,
  linkOf,
  settleLinks,
  settleTyped,
  sourceOfText,
  type LinkRules,
  type LinkWorld,
} from './textLinks';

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
    expect(
      linkOf(world, { messageId: 'm1', params: { type: 'will', dc: '#0' } }).params['dc'],
    ).toBe('23');
    expect(
      linkOf(world, { messageId: 'gone', params: { type: 'will', dc: '#0' } }).params['dc'],
    ).toBe('#0');
  });

  it('keeps the unlinked token, item and spell rank of a reposted ability', () => {
    const ability = createDocument('Item', { id: 'ability-1', name: 'Dread Gaze', type: 'action' });
    const caster = createDocument('Actor', {
      id: 'caster',
      name: 'Caster',
      type: 'npc',
      items: [ability],
    });
    const token = createDocument('Token', {
      id: 'tok-caster',
      actorId: 'caster',
      actorLink: false,
    });
    const repost = createDocument('ChatMessage', {
      id: 'repost-1',
      author: 'gm',
      speaker: { scene: 'scene-1', actor: 'caster', token: 'tok-caster', alias: 'Caster Token' },
      flags: { delve: { itemId: 'ability-1', rank: 3 } },
      content: '@Check[type:will|dc:resolve(@actor.level + 5)|showdc:gm]',
    });
    const tokenWorld: LinkWorld = {
      ...world,
      message: (id) => (id === repost.id ? repost : null),
      token: (id) => (id === token.id ? token : null),
      actorOfToken: (tok) => (tok.id === token.id ? caster : null),
    };
    const source = sourceOfText(tokenWorld, { messageId: repost.id });
    expect(source.actor?.id).toBe('caster');
    expect(source.item?.id).toBe('ability-1');
    expect(source.rank).toBe(3);
  });

  it('restores an old legacy check only when its parameters identify one check', () => {
    const original =
      '@Check[type:will|dc:20|adjustment:-2|traits:emotion|basic:true|showdc:gm]{A} ' +
      '@Check[type:will|dc:20|adjustment:1|traits:visual|showdc:all]{B}';
    const visible = { isGm: false, viewerIsOwner: false };
    expect(
      legacyChatCheckParams(
        original,
        original,
        { type: 'will', dc: '20', adjustment: '1', traits: 'visual', showdc: 'all' },
        visible,
      ),
    ).toMatchObject({ dc: '20', adjustment: '1', traits: 'visual', showdc: 'all' });
    expect(
      legacyChatCheckParams(
        original,
        original,
        {
          type: 'will',
          dc: '20',
          adjustment: '-2',
          traits: 'emotion',
          basic: 'true',
          showdc: 'gm',
        },
        visible,
      ),
    ).toMatchObject({ dc: '20', adjustment: '-2', traits: 'emotion', basic: 'true', showdc: 'gm' });
    // Without the distinguishing parameters the first check must not be guessed.
    expect(
      legacyChatCheckParams(original, original, { type: 'will', dc: '20' }, visible),
    ).toBeNull();

    const hidden = hideCheckDcs(original, () => false);
    expect(
      legacyChatCheckParams(
        original,
        hidden,
        { type: 'will', dc: '#1', adjustment: '1', traits: 'visual', showdc: 'all' },
        visible,
      ),
    ).toMatchObject({ dc: '20', adjustment: '1', traits: 'visual', showdc: 'all' });
    expect(
      legacyChatCheckParams(
        original,
        hidden,
        { type: 'will', dc: '#1', adjustment: '-2' },
        visible,
      ),
    ).toBeNull();

    const hiddenBlock =
      '<p data-visibility="gm">@Check[type:will|dc:20|showdc:gm]{GM}</p> ' +
      '@Check[type:will|dc:20|showdc:gm]{Open}';
    expect(
      legacyChatCheckParams(hiddenBlock, hiddenBlock, { type: 'will', dc: '#0' }, visible),
    ).toBeNull();
  });

  it('writes the numbers of the creature into a text for the chat', () => {
    const source = sourceOfText(world, { actorId: 'wolf' });
    expect(
      settleLinks(
        '@Check[will|dc:20] @Damage[(@actor.level)d6[fire]] [[/r 1d4+@str #days]]',
        source,
        rules,
      ),
    ).toBe(
      '@Check[dc:20|type:will|immutable:true] @Damage[(@actor.level)d6[fire]]{3d6 fire} [[/r 1d4+4 #days]]',
    );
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
