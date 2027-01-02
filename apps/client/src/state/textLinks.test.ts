import { createDocument, hideCheckDcs } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import {
  actorSourceIsIncomplete,
  fillFormula,
  itemSourceIsIncomplete,
  legacyChatCheckParams,
  linkOf,
  resolveFormula,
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

  it('takes the local preview source and never replaces a deleted embedded item with a world one', () => {
    const localItem = createDocument('Item', { id: 'claw', name: 'Preview Claw', type: 'action' });
    const preview = sourceOfText(
      world,
      {},
      { actor: null, item: localItem, hasPlayerOwner: false },
    );
    expect(preview.actor).toBeNull();
    expect(preview.item).toBe(localItem);
    expect(preview.hasPlayerOwner).toBe(false);

    const previewActor = createDocument('Actor', {
      id: 'wolf',
      name: 'Preview Wolf',
      type: 'npc',
      items: [localItem],
    });
    const local = sourceOfText(
      world,
      { itemId: 'claw' },
      {
        actor: previewActor,
        item: null,
        hasPlayerOwner: false,
      },
    );
    expect(local.actor).toBe(previewActor);
    expect(local.item).toMatchObject({ id: 'claw', name: 'Preview Claw' });
    expect(local.item).not.toBe(world.item?.('claw'));

    // The actor exists, so a missing item was deleted: the world item `loose` is not it.
    expect(sourceOfText(world, { actorId: 'wolf', itemId: 'loose' }).item).toBeNull();
    // No actor at all: a world item of its own still opens.
    expect(sourceOfText(world, { itemId: 'loose' }).item).toBe(loose);
  });

  it('keeps the effective actor of an unlinked token over its base actor', () => {
    const tokenClaw = createDocument('Item', {
      id: 'token-claw',
      name: 'Token Claw',
      type: 'action',
    });
    const effective = createDocument('Actor', {
      id: 'wolf',
      name: 'Token Wolf',
      type: 'npc',
      items: [tokenClaw],
    });
    const token = createDocument('Token', { id: 'tok', actorId: 'wolf', actorLink: false });
    const tokenWorld: LinkWorld = {
      ...world,
      token: (id) => (id === token.id ? token : null),
      actorOfToken: (tok) => (tok.id === token.id ? effective : null),
      item: (id) => (id === 'token-claw' ? loose : null),
    };
    const source = sourceOfText(tokenWorld, { tokenId: 'tok', itemId: 'token-claw' });
    expect(source.actor).toBe(effective);
    expect(source.item).toMatchObject({ id: 'token-claw', name: 'Token Claw' });

    // The base actor does not lend an item that the token's own actor lost.
    const noClaw = createDocument('Actor', {
      id: 'wolf',
      name: 'Token Wolf',
      type: 'npc',
      items: [],
    });
    const lostWorld: LinkWorld = {
      ...tokenWorld,
      actorOfToken: () => noClaw,
    };
    expect(sourceOfText(lostWorld, { tokenId: 'tok', itemId: 'claw' }).item).toBeNull();
  });

  it('marks a limited actor or unreadable item as incomplete context', () => {
    const rawLimited = createDocument('Actor', {
      id: 'limited',
      name: 'Limited',
      type: 'npc',
      system: { details: { blurb: 'Seen from afar' } },
    });
    const prepared = createDocument('Actor', {
      ...rawLimited,
      system: { details: { level: 1 }, abilities: {} },
    });
    const limitedWorld: LinkWorld = {
      ...world,
      actor: () => prepared,
      source: () => rawLimited,
    };
    expect(actorSourceIsIncomplete(rawLimited)).toBe(true);
    expect(actorSourceIsIncomplete(prepared)).toBe(false);
    expect(sourceOfText(limitedWorld, { actorId: 'limited' }).actorIncomplete).toBe(true);

    const rawItem = createDocument('Item', {
      id: 'secret-item',
      name: 'Secret',
      type: 'spell',
      system: {},
    });
    expect(itemSourceIsIncomplete(rawItem)).toBe(true);
    const readable = createDocument('Item', {
      id: 'readable',
      name: 'Readable',
      type: 'action',
      system: { slug: 'readable' },
    });
    expect(itemSourceIsIncomplete(readable)).toBe(false);
  });

  it('resolves formulas strictly and keeps the original one when context is missing', () => {
    const source = sourceOfText(world, { actorId: 'wolf' });
    expect(fillFormula('(@actor.level)d6[fire]', source, rules)).toBe('(3)d6[fire]');
    expect(fillFormula('(@actor.level + @nothing)d6[fire]', source, rules)).toBe(
      '(@actor.level + @nothing)d6[fire]',
    );
    expect(resolveFormula('(@actor.level + @nothing)d6[fire]', source, rules)).toEqual({
      status: 'missing-context',
      missing: ['@nothing'],
    });
    expect(fillFormula('(@nothing)d6[fire]', source, rules)).toBe('(@nothing)d6[fire]');
  });

  it('never asks roll data for an incomplete actor or item', () => {
    const seen: Array<{ actor: unknown; item: unknown }> = [];
    const source = {
      ...sourceOfText(world, { actorId: 'wolf' }),
      actorIncomplete: true,
      itemIncomplete: true,
    };
    const limitedRules: LinkRules = {
      ...rules,
      rollData: (given) => {
        seen.push({ actor: given.actor, item: given.item });
        return {
          actor: given.actor ? { level: 9 } : null,
          item: given.item ? { rank: 9 } : null,
        };
      },
    };
    expect(resolveFormula('(@actor.level + @item.rank)d6[fire]', source, limitedRules)).toEqual({
      status: 'missing-context',
      missing: ['@actor.level', '@item.rank'],
    });
    expect(seen[0]).toEqual({ actor: null, item: null });
    expect(settleTyped('/r @actor.level', source, limitedRules)).toBe('/r 0');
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

  it('keeps automatically calculated damage labels out of published chat content', () => {
    const source = sourceOfText(world, { actorId: 'wolf' });
    const published = { ...rules, deferDamageLabels: true };
    expect(
      settleLinks(
        '@Damage[(@actor.level)d6[fire]] @Damage[2d6[cold]] @Damage[(@actor.level)d6[fire]]{written by author}',
        source,
        published,
      ),
    ).toBe(
      '@Damage[(@actor.level)d6[fire]] @Damage[2d6[cold]] @Damage[(@actor.level)d6[fire]]{written by author}',
    );
    // Each reader resolves with its own source: the creature is there, or the link stays unresolved.
    expect(fillFormula('(@actor.level)d6[fire]', source, published)).toBe('(3)d6[fire]');
    const realRollData = {
      ...published,
      rollData: (given: typeof source) => ({ actor: given.actor ? { level: 3 } : null }),
    };
    expect(
      fillFormula('(@actor.level)d6[fire]', { ...source, actorIncomplete: true }, realRollData),
    ).toBe('(@actor.level)d6[fire]');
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
