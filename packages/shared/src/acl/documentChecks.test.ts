import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS, USER_ROLES, createDocument } from '../documents/index.js';
import {
  filterDocumentForUser,
  sanitizeTextOnPlayerSave,
  serializeJournalCheckParams,
  stripHostCheckReferences,
  type AclUser,
  type DocumentCheckFilterInput,
} from './index.js';
import {
  CHECK_TAG,
  containsHiddenCheckReference,
  documentCheckSourceOf,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
} from '../vtt/links/index.js';
import { parseCheckEnricher } from '../vtt/journals/index.js';

const GM: AclUser = { id: 'u-gm', role: USER_ROLES.GM };
const OWNER: AclUser = { id: 'u-owner', role: USER_ROLES.PLAYER };
const PLAYER: AclUser = { id: 'u-player', role: USER_ROLES.PLAYER };

const checksIn = (content: string): Record<string, string>[] =>
  [...content.matchAll(new RegExp(CHECK_TAG.source, 'g'))].flatMap((match) =>
    splitCheckParams(parseLinkParams(match[1] ?? '')),
  );

const makeHook = () => {
  const calls: DocumentCheckFilterInput[] = [];
  const documentCheck = (input: DocumentCheckFilterInput) => {
    calls.push(input);
    const prefix =
      input.kind === 'actor'
        ? 'ac:'
        : input.kind === 'item'
          ? 'ic:'
          : input.kind === 'embedded-item'
            ? 'ec:'
            : input.kind === 'token'
              ? 'tc:'
              : 'tic:';
    return serializeJournalCheckParams(
      input.params,
      `${prefix}REF.${input.checkIndex}.${input.variantIndex}`,
      input.viewer,
    );
  };
  return { calls, documentCheck };
};

describe('supported document rich-text filtering', () => {
  it('rewrites supported actor/item fields and leaves unsupported system strings alone', () => {
    const actor = createDocument('Actor', {
      id: 'a1',
      name: 'NPC',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      system: {
        details: {
          publicNotes:
            '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]</p>' +
            '@Check[type:will|dc:27|showdc:gm]{Will} @Check[type:reflex|dc:15|showdc:all]{Reflex}',
        },
        arbitrary: '@Check[type:will|dc:88|showdc:gm]',
      },
      items: [
        createDocument('Item', {
          id: 'i1',
          type: 'action',
          name: 'Strike',
          system: {
            description: '@Check[type:fortitude|dc:31|showdc:gm]{Fort}',
            arbitrary: '@Check[type:will|dc:77|showdc:gm]',
          },
        }),
      ],
    });
    const { calls, documentCheck } = makeHook();
    const seen = filterDocumentForUser('Actor', actor, PLAYER, { documentCheck })!;
    const notes = (seen.system['details'] as { publicNotes: string }).publicNotes;
    expect(notes).not.toContain('dc:99');
    expect(notes).not.toContain('dc:27');
    expect(notes).not.toContain('dc:99');
    expect(notes).toContain('dc:#j:ac:REF.1.0');
    expect(notes).toContain('jref:ac:REF.2.0');
    expect(notes).toContain('dc:15');
    expect(seen.system['arbitrary']).toBe('@Check[type:will|dc:88|showdc:gm]');
    expect(seen.items[0]!.system['arbitrary']).toBe('@Check[type:will|dc:77|showdc:gm]');
    expect(seen.items[0]!.system['description']).toContain('dc:#j:ec:REF.0.0');
    expect(calls.map((call) => [call.kind, call.fieldPath, call.checkIndex])).toEqual([
      ['actor', 'system.details.publicNotes', 1],
      ['actor', 'system.details.publicNotes', 2],
      ['embedded-item', 'system.description', 0],
    ]);
    expect(calls[0]!.fieldText).toContain('dc:99');
    expect(calls[0]!.fieldText).toContain('dc:27');
    // The host document is unchanged.
    expect(JSON.stringify(actor)).toContain('dc:27');
    expect(JSON.stringify(actor)).toContain('dc:99');

    // Observer dc stays hidden from a player and the original is never given to the GM filter.
    const ownerActor = createDocument('Actor', {
      ...actor,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [OWNER.id]: OWNERSHIP_LEVELS.OWNER } },
      system: {
        details: {
          publicNotes: '@Check[type:fortitude|dc:19|showdc:owner]{Fort}',
        },
      },
    });
    const ownerHook = makeHook();
    const ownerSeen = filterDocumentForUser('Actor', ownerActor, OWNER, {
      documentCheck: ownerHook.documentCheck,
    })!;
    expect((ownerSeen.system['details'] as { publicNotes: string }).publicNotes).toContain('dc:19');
    const playerSeen = filterDocumentForUser('Actor', ownerActor, PLAYER, {
      documentCheck: makeHook().documentCheck,
    });
    expect(playerSeen).toBeNull();
    const gmSeen = filterDocumentForUser('Actor', ownerActor, GM);
    expect((gmSeen!.system['details'] as { publicNotes: string }).publicNotes).toBe(
      '@Check[type:fortitude|dc:19|showdc:owner]{Fort}',
    );
  });

  it('filters world item, token delta and token item fields with host-only chains', () => {
    const worldItem = createDocument('Item', {
      id: 'w1',
      type: 'equipment',
      name: 'Gear',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      system: {
        description:
          '@Check[type:will|dc:27|showdc:gm]{Will} @Check[type:reflex|dc:15|showdc:all]{Reflex}',
        subitems: [
          createDocument('Item', {
            id: 'sub',
            type: 'weapon',
            name: 'Sub',
            system: { description: '@Check[type:fortitude|dc:32|showdc:gm]{Fort}' },
          }),
        ],
      },
    });
    const hook = makeHook();
    const seenWorld = filterDocumentForUser('Item', worldItem, PLAYER, {
      documentCheck: hook.documentCheck,
    })!;
    expect(String(seenWorld.system['description'])).toContain('dc:#j:ic:REF.0.0');
    const seenSub = (seenWorld.system['subitems'] as { system: { description: string } }[])[0]!;
    expect(seenSub.system.description).toContain('dc:#j:ic:REF.0.0');
    expect(
      hook.calls.map((call) => [call.kind, call.itemId, call.chain?.map((s) => s.rel)]),
    ).toEqual([
      ['item', 'w1', ['item']],
      ['item', 'w1', ['item']],
      ['item', 'sub', ['item', 'subitem']],
    ]);

    const actor = createDocument('Actor', {
      id: 'a1',
      name: 'NPC',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      system: {},
      items: [
        createDocument('Item', {
          id: 'i1',
          type: 'action',
          name: 'Base Action',
          system: { description: '@Check[type:will|dc:20|showdc:gm]{Base}' },
        }),
      ],
    });
    const token = createDocument('Token', {
      id: 't1',
      actorId: actor.id,
      actorLink: false,
      name: 'NPC A',
      delta: {
        system: { details: { publicNotes: '@Check[type:will|dc:27|showdc:gm]{Token}' } },
        items: [
          createDocument('Item', {
            id: 'ti1',
            type: 'action',
            name: 'Token Action',
            system: { description: '@Check[type:reflex|dc:29|showdc:gm]{TokenItem}' },
          }),
        ],
      },
    });
    const scene = createDocument('Scene', {
      id: 's1',
      name: 'Scene',
      active: true,
      navigation: true,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      tokens: [token],
    });
    const tokenHook = makeHook();
    const seenScene = filterDocumentForUser('Scene', scene, PLAYER, {
      documentCheck: tokenHook.documentCheck,
      actorsById: new Map([[actor.id, actor]]),
      actorView: (viewed) => ({ system: viewed.system, items: viewed.items }),
    })!;
    const seenToken = seenScene.tokens[0]!;
    const deltaSystem = seenToken.delta['system'] as { details: { publicNotes: string } };
    expect(deltaSystem.details.publicNotes).toContain('dc:#j:tc:REF.0.0');
    const deltaItem = (seenToken.delta['items'] as { system: { description: string } }[])[0]!;
    expect(deltaItem.system.description).toContain('dc:#j:tic:REF.0.0');
    expect(
      tokenHook.calls.map((call) => [call.kind, call.sceneId, call.tokenId, call.itemId]),
    ).toEqual([
      ['token', 's1', 't1', undefined],
      ['token-item', 's1', 't1', 'ti1'],
    ]);
    expect(tokenHook.calls[1]!.chain?.[0]).toMatchObject({ rel: 'item', id: 'ti1' });
    // Host token delta stays original.
    expect(JSON.stringify(token.delta)).toContain('dc:27');
  });
});

describe('player save sanitizing for rich text', () => {
  it('keeps protected fields untouched and strips host markers from editable fields', () => {
    const viewer = { isGm: false, viewerIsOwner: true };
    const hidden = '@Check[type:will|dc:27|adjustment:-2|showdc:gm]{Will}';
    expect(
      sanitizeTextOnPlayerSave(hidden, '@Check[type:will|dc:#j:REF.0.0]{Will}', viewer),
    ).toEqual({ text: hidden, protected: true });
    expect(sanitizeTextOnPlayerSave(hidden, 'changed', viewer)).toEqual({
      text: hidden,
      protected: true,
    });
    const publicText = '@Check[type:reflex|dc:15|showdc:all]{Reflex}';
    expect(
      sanitizeTextOnPlayerSave(
        publicText,
        '@Check[type:reflex|dc:15|showdc:all|jref:ec:REF.0.0]{Reflex} edited',
        viewer,
      ),
    ).toEqual({
      text: '@Check[dc:15|showdc:all|type:reflex]{Reflex} edited',
      protected: false,
    });
    expect(sanitizeTextOnPlayerSave(publicText, 'plain text', viewer)).toEqual({
      text: 'plain text',
      protected: false,
    });
    expect(stripHostCheckReferences('A @Check[type:will|dc:#j:REF.0.0]{Will} B')).toBe('A Will B');
  });
});

describe('document check source contracts', () => {
  it('derives the source kind from the reference prefix and identity from the window origin', () => {
    const actorCheck = parseCheckEnricher('type:will|dc:#j:ac:REF.0.0', 'Will', { actorId: 'a1' });
    expect(actorCheck.dcHidden).toBe(true);
    expect(actorCheck.checkSource).toEqual({
      kind: 'actor',
      actorId: 'a1',
      referenceId: 'ac:REF.0.0',
    });
    expect(
      parseCheckEnricher('type:will|dc:#j:ec:REF.0.0', 'Will', { actorId: 'a1', itemId: 'i1' })
        .checkSource,
    ).toEqual({
      kind: 'embedded-item',
      actorId: 'a1',
      itemId: 'i1',
      referenceId: 'ec:REF.0.0',
    });
    expect(
      parseCheckEnricher('type:will|dc:#j:tic:REF.0.0', 'Will', {
        sceneId: 's1',
        tokenId: 't1',
        itemId: 'i1',
      }).checkSource,
    ).toEqual({
      kind: 'token-item',
      sceneId: 's1',
      tokenId: 't1',
      itemId: 'i1',
      referenceId: 'tic:REF.0.0',
    });
    expect(
      parseCheckEnricher('type:will|dc:#j:tc:REF.0.0', 'Will', { sceneId: 's1', tokenId: 't1' })
        .checkSource,
    ).toEqual({ kind: 'token', sceneId: 's1', tokenId: 't1', referenceId: 'tc:REF.0.0' });
    expect(
      parseCheckEnricher('type:will|dc:#j:ic:REF.0.0', 'Will', { itemId: 'w1' }).checkSource,
    ).toEqual({ kind: 'item', itemId: 'w1', referenceId: 'ic:REF.0.0' });
    // Missing identity keeps the reference playable as an opaque link but without a source.
    expect(
      parseCheckEnricher('type:will|dc:#j:tc:REF.0.0', 'Will', { tokenId: 't1' }).checkSource,
    ).toBeUndefined();
    expect(
      documentCheckSourceOf(
        { type: 'will', dc: '#j:REF.0.0' },
        { journalEntryId: 'j1', pageId: 'p1' },
      ),
    ).toEqual({
      kind: 'journal-page',
      journalEntryId: 'j1',
      pageId: 'p1',
      referenceId: 'REF.0.0',
    });
    expect(journalCheckReferenceId({ dc: '#j:ac:REF.0.0' })).toBe('ac:REF.0.0');
    expect(checksIn('@Check[type:will|dc:#j:ac:REF.0.0]')[0]!['dc']).toBe('#j:ac:REF.0.0');
    expect(containsHiddenCheckReference('@Check[type:will|dc:#j:ac:REF.0.0]{Will}')).toBe(true);
    expect(
      containsHiddenCheckReference('@Check[type:reflex|dc:15|showdc:all|jref:ic:REF.0.0]{Reflex}'),
    ).toBe(false);
    expect(containsHiddenCheckReference('plain text')).toBe(false);
  });
});
