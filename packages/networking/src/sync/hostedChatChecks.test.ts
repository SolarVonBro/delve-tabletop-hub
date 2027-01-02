import { describe, expect, it } from 'vitest';
import {
  CHECK_TAG,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  documentCheckSourceOf,
  formatLinkParams,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
  type ActorDocument,
  type ChatMessageDocument,
  type DocumentCheckSource,
  type UserDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine, type PlayerRollResolver } from './index.js';
import { createMemoryTransportPair } from '../transport/index.js';

const HIDDEN_WILL = '@Check[type:will|dc:43|adjustment:-2|immutable:true|showdc:gm]{Will}';
const PUBLIC_REFLEX = '@Check[type:reflex|dc:15|showdc:all]{Reflex}';
const OWNER_FORT = '@Check[type:fortitude|dc:19|showdc:owner]{Fort}';
const NONE_ACRO = '@Check[type:acrobatics|dc:22|showdc:none]{Acro}';
const DEFAULT_ATH = '@Check[type:athletics|dc:23]{Ath}';
const MULTI_LORE = '@Check[type:arcana,religion|dc:20|adjustment:0,-2|showdc:gm]{Lore}';
const HIDDEN_HTML =
  '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]{Secret}</p><p>Open</p>';

function checksIn(content: string): Record<string, string>[] {
  return [...content.matchAll(new RegExp(CHECK_TAG.source, 'g'))].flatMap((match) =>
    splitCheckParams(parseLinkParams(match[1] ?? '')),
  );
}

function checkOf(content: string, type: string): Record<string, string> {
  const found = checksIn(content).find((params) => params['type'] === type);
  if (!found) throw new Error(`No check ${type} in ${content}`);
  return found;
}

function sourceOf(params: Record<string, string>, messageId: string): DocumentCheckSource {
  const source = documentCheckSourceOf(params, { messageId });
  if (!source) throw new Error(`No source for ${JSON.stringify(params)}`);
  return source;
}

async function joinAs(
  host: HostStateEngine,
  peerId: string,
  user: UserDocument,
): Promise<ClientStateEngine> {
  const pair = createMemoryTransportPair(peerId);
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({
    auth: { displayName: user.name, authMethod: 'user', targetUserId: user.id },
    pingIntervalMs: 0,
  });
  await client.connect(pair.clientLink);
  return client;
}

async function setup() {
  const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
  const alice = createDocument('User', { id: 'alice', name: 'Alice', role: USER_ROLES.PLAYER });
  const bob = createDocument('User', { id: 'bob', name: 'Bob', role: USER_ROLES.PLAYER });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Chat Checks' }),
    gmUser: gm,
    batchWindowMs: 0,
  });
  host.upsertDocument('User', alice, { broadcast: false });
  host.upsertDocument('User', bob, { broadcast: false });
  const hero = createDocument('Actor', {
    id: 'hero',
    name: 'Hero',
    type: 'character',
    ownership: {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [alice.id]: OWNERSHIP_LEVELS.OWNER, [bob.id]: OWNERSHIP_LEVELS.OBSERVER },
    },
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  return { gm, alice, bob, host, hero };
}

function post(
  host: HostStateEngine,
  gm: UserDocument,
  hero: ActorDocument,
  content: string,
  extra: Record<string, unknown> = {},
): ChatMessageDocument {
  const message = createDocument('ChatMessage', {
    author: gm.id,
    speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
    content,
    ...extra,
  });
  host.upsertDocument('ChatMessage', message);
  return message;
}

describe('authoritative chat message checks', () => {
  it('filters hidden, public, owner, none, default and multi-variant checks without leaking originals', async () => {
    const { gm, alice, bob, host, hero } = await setup();
    const message = post(
      host,
      gm,
      hero,
      `${HIDDEN_HTML} ${HIDDEN_WILL} ${PUBLIC_REFLEX} ${OWNER_FORT} ${NONE_ACRO} ${DEFAULT_ATH} ${MULTI_LORE}`,
      {
        rolls: [
          {
            total: 10,
            notes: [
              {
                text: '<span class="secret">hidden note</span> Note @Check[type:will|dc:44|showdc:gm]{Note}',
              },
              {
                text: 'Owner note @Check[type:fortitude|dc:45|showdc:gm]{Owner note}',
                visibility: 'owner',
              },
              {
                text: 'GM note @Check[type:will|dc:46|showdc:gm]{GM note}',
                visibility: 'gm',
              },
            ],
          },
        ],
      },
    );
    const aliceClient = await joinAs(host, 'peer-alice', alice);
    const bobClient = await joinAs(host, 'peer-bob', bob);

    const aliceMessage = aliceClient.getDocument('ChatMessage', message.id)!;
    const bobMessage = bobClient.getDocument('ChatMessage', message.id)!;
    const aliceContent = aliceMessage.content;
    const bobContent = bobMessage.content;

    for (const text of [aliceContent, bobContent]) {
      expect(text).not.toContain('dc:43');
      expect(text).not.toContain('adjustment');
      expect(text).not.toContain('immutable');
      expect(text).not.toContain('dc:99');
      expect(text).not.toContain('Secret');
      expect(text).not.toContain('dc:22');
      expect(text).not.toContain('dc:23');
      expect(text).toContain('dc:15');
    }
    expect(aliceContent).toContain('dc:19');
    expect(bobContent).not.toContain('dc:19');
    expect(JSON.stringify(aliceMessage)).not.toContain('dc:43');
    expect(JSON.stringify(bobMessage)).not.toContain('dc:43');

    const aliceHidden = checkOf(aliceContent, 'will');
    expect(aliceHidden['dc']).toMatch(/^#j:cc:/);
    const aliceHiddenSource = sourceOf(aliceHidden, message.id);
    expect(aliceHiddenSource.kind).toBe('chat-message');
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, aliceHiddenSource),
    ).toEqual({
      ok: true,
      params: expect.objectContaining({
        type: 'will',
        dc: '43',
        adjustment: '-2',
        immutable: 'true',
        showdc: 'gm',
      }),
    });

    const bobHidden = checkOf(bobContent, 'will');
    const bobHiddenSource = sourceOf(bobHidden, message.id);
    expect(bobHiddenSource.referenceId).not.toBe(aliceHiddenSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: bob.id, role: bob.role }, bobHiddenSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '43' }) });
    expect(
      host.resolveDocumentCheckSource({ id: bob.id, role: bob.role }, aliceHiddenSource),
    ).toEqual({ ok: false, reason: 'forbidden' });

    // Owner DC is visible to the owner of the speaker and hidden from the observer.
    const aliceOwner = checkOf(aliceContent, 'fortitude');
    expect(aliceOwner['dc']).toBe('19');
    expect(aliceOwner['jref']).toMatch(/^cc:/);
    expect(checkOf(bobContent, 'fortitude')['dc']).toMatch(/^#j:cc:/);

    for (const [type, dc] of [
      ['acrobatics', '22'],
      ['athletics', '23'],
    ] as const) {
      const hiddenCheck = checkOf(aliceContent, type);
      expect(hiddenCheck['dc']).toMatch(/^#j:cc:/);
      expect(
        host.resolveDocumentCheckSource(
          { id: alice.id, role: alice.role },
          sourceOf(hiddenCheck, message.id),
        ),
      ).toMatchObject({ ok: true, params: expect.objectContaining({ type, dc }) });
    }

    for (const variant of checksIn(aliceContent).filter(
      (params) => params['type'] === 'arcana' || params['type'] === 'religion',
    )) {
      const resolved = host.resolveDocumentCheckSource(
        { id: alice.id, role: alice.role },
        sourceOf(variant, message.id),
      );
      expect(resolved.ok).toBe(true);
      if (resolved.ok) {
        expect(resolved.params['dc']).toBe('20');
        expect(resolved.params['type']).toBe(variant['type']);
        if (variant['type'] === 'religion') expect(resolved.params['adjustment']).toBe('-2');
      }
    }

    // Notes are filtered and checks in visible notes resolve through the same message source.
    const noteTexts = (aliceMessage.rolls[0] as { notes: { text: string }[] }).notes;
    expect(noteTexts).toHaveLength(2);
    expect(noteTexts[0]!.text).not.toContain('hidden note');
    expect(noteTexts[0]!.text).not.toContain('dc:44');
    expect(noteTexts.some((note) => note.text.includes('GM note'))).toBe(false);
    const noteCheck = checksIn(noteTexts[0]!.text).find((params) => params['type'] === 'will')!;
    expect(noteCheck['dc']).toMatch(/^#j:cc:/);
    expect(
      host.resolveDocumentCheckSource(
        { id: alice.id, role: alice.role },
        sourceOf(noteCheck, message.id),
      ),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '44' }) });

    // The host keeps the original message untouched.
    const stored = host.getDocument('ChatMessage', message.id)!;
    expect(stored.content).toBe(message.content);
    expect(stored.content).toContain('dc:43');
    expect(stored.content).toContain('dc:99');
    expect(stored.rolls[0]).toMatchObject({
      notes: expect.arrayContaining([
        expect.objectContaining({ text: expect.stringContaining('dc:44') }),
      ]),
    });
  });

  it('hides derived damage mechanics of a closed speaker and restores them on OBSERVER, then revokes', async () => {
    const { gm, alice, host } = await setup();
    const closed = createDocument('Actor', {
      id: 'closed-npc',
      name: 'Closed NPC',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    host.upsertDocument('Actor', closed, { broadcast: false });
    const card = post(host, gm, closed, '<p>@Damage[(@actor.level)d6[fire]]</p>', {
      flags: { delve: { itemId: 'npc-action', rank: 4 } },
      rolls: [
        {
          cardOnly: true,
          kind: 'attack',
          formula: '1d20 + 5',
          damageFormula: '{5d6[fire]}',
          damageType: 'fire',
          damageRef: { source: 'spell', item: 'npc-action', rank: 4 },
          damageKinds: ['damage'],
        },
      ],
    });
    const aliceClient = await joinAs(host, 'peer-alice-damage', alice);
    const read = () => aliceClient.getDocument('ChatMessage', card.id)!;
    const mechanics = () => read().rolls[0] as Record<string, unknown>;
    expect(read().content).toBe('<p>@Damage[(@actor.level)d6[fire]]</p>');
    expect(mechanics()).not.toHaveProperty('damageFormula');
    expect(mechanics()).not.toHaveProperty('damageRef');
    expect(mechanics()).not.toHaveProperty('damageType');
    expect(mechanics()).not.toHaveProperty('damageKinds');
    expect(mechanics()['formula']).toBe('1d20 + 5');
    expect(read().flags['delve']).not.toHaveProperty('rank');
    expect(read().flags['delve']).not.toHaveProperty('item');
    expect(JSON.stringify(read())).not.toContain('5d6');

    host.upsertDocument('Actor', {
      ...closed,
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [alice.id]: OWNERSHIP_LEVELS.OBSERVER },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mechanics()).toMatchObject({
      damageFormula: '{5d6[fire]}',
      damageType: 'fire',
      damageKinds: ['damage'],
      damageRef: { source: 'spell', item: 'npc-action', rank: 4 },
    });
    expect(read().flags['delve']).toHaveProperty('rank', 4);

    host.upsertDocument('Actor', closed);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mechanics()).not.toHaveProperty('damageFormula');
    expect(mechanics()).not.toHaveProperty('damageRef');
    expect(read().flags['delve']).not.toHaveProperty('rank');
  });

  it('keeps unrelated edits valid, stales changed text and deletion, and restores via one-message refresh', async () => {
    const { gm, alice, host, hero } = await setup();
    const message = post(host, gm, hero, '@Check[type:will|dc:27|showdc:gm]{Will}');
    const client = await joinAs(host, 'peer-alice', alice);
    const read = () => {
      const doc = client.getDocument('ChatMessage', message.id)!;
      return doc;
    };
    const first = checkOf(read().content, 'will');
    const firstSource = sourceOf(first, message.id);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, firstSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '27' }) });

    // Unrelated fields do not invalidate the check.
    host.upsertDocument('ChatMessage', {
      ...host.getDocument('ChatMessage', message.id)!,
      flavor: 'Renamed flavor',
      updatedAt: Date.now() + 10,
    });
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, firstSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '27' }) });

    // Editing the text invalidates the old reference and issues a new one.
    host.upsertDocument('ChatMessage', {
      ...host.getDocument('ChatMessage', message.id)!,
      content: '@Check[type:will|dc:31|showdc:gm]{Will}',
      updatedAt: Date.now() + 20,
    });
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, firstSource),
    ).toEqual({ ok: false, reason: 'stale' });
    const second = checkOf(read().content, 'will');
    const secondSource = sourceOf(second, message.id);
    expect(secondSource.referenceId).not.toBe(firstSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, secondSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '31' }) });

    // Deleting the message stales it.
    host.deleteDocument('ChatMessage', message.id);
    expect(client.getDocument('ChatMessage', message.id)).toBeNull();
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, secondSource),
    ).toEqual({ ok: false, reason: 'stale' });

    // Restore an evicted reference by refreshing that one message without a snapshot.
    const third = post(host, gm, hero, '@Check[type:will|dc:41|showdc:gm]{Will}');
    const thirdClientMessage = client.getDocument('ChatMessage', third.id)!;
    const oldSource = sourceOf(checkOf(thirdClientMessage.content, 'will'), third.id);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, oldSource),
    ).toMatchObject({ ok: true });
    host.detachPeer('peer-alice');
    const pair2 = createMemoryTransportPair('peer-alice');
    host.attachPeer(pair2.hostLink);
    const welcome = await client.connect(pair2.clientLink);
    expect(welcome.resumed).toBe(true);
    expect(host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const refreshed = await client.refreshDocumentSource({
      kind: 'chat-message',
      messageId: third.id,
      referenceId: oldSource.referenceId,
    });
    expect(refreshed.status).toBe('updated');
    expect(snapshots).toBe(0);
    const fresh = client.getDocument('ChatMessage', third.id)!;
    const freshSource = sourceOf(checkOf(fresh.content, 'will'), third.id);
    expect(freshSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, freshSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '41' }) });
  });

  it('respects whisper, blind and gm visibility for checks and refreshes', async () => {
    const { gm, alice, bob, host, hero } = await setup();
    const aliceClient = await joinAs(host, 'peer-alice', alice);
    const bobClient = await joinAs(host, 'peer-bob', bob);
    const whisper = post(host, gm, hero, '@Check[type:will|dc:47|showdc:gm]{Will}', {
      whisper: [alice.id],
    });
    expect(aliceClient.getDocument('ChatMessage', whisper.id)).not.toBeNull();
    expect(bobClient.getDocument('ChatMessage', whisper.id)).toBeNull();
    const aliceSource = sourceOf(
      checkOf(aliceClient.getDocument('ChatMessage', whisper.id)!.content, 'will'),
      whisper.id,
    );
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, aliceSource),
    ).toMatchObject({ ok: true });
    expect(host.resolveDocumentCheckSource({ id: bob.id, role: bob.role }, aliceSource)).toEqual({
      ok: false,
      reason: 'forbidden',
    });

    const blind = post(host, gm, hero, '@Check[type:will|dc:48|showdc:gm]{Will}', {
      author: gm.id,
      rollMode: 'public',
      rolls: [{ total: 10, kind: 'check' }],
    });
    const seenBlind = aliceClient.getDocument('ChatMessage', blind.id)!;
    expect(seenBlind.content).toContain('#j:cc:');
    const blindSource = sourceOf(checkOf(seenBlind.content, 'will'), blind.id);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, blindSource),
    ).toMatchObject({ ok: true });

    const privateRoll = createDocument('ChatMessage', {
      author: alice.id,
      blind: true,
      rollMode: 'blindroll',
      speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
      content: 'secret result',
      rolls: [{ total: 18 }],
    });
    host.upsertDocument('ChatMessage', privateRoll);
    const redacted = aliceClient.getDocument('ChatMessage', privateRoll.id)!;
    expect(redacted.blindRedacted).toBe(true);
    expect(redacted.content).toBe('');
    expect(redacted.rolls).toEqual([]);
    expect(bobClient.getDocument('ChatMessage', privateRoll.id)).toBeNull();
    expect(host.getDocument('ChatMessage', privateRoll.id)!.content).toBe('secret result');
  });

  it('reposts from the current original without old references and without widening private sources', async () => {
    const { gm, alice, bob, host, hero } = await setup();
    const aliceClient = await joinAs(host, 'peer-alice', alice);
    const bobClient = await joinAs(host, 'peer-bob', bob);
    const source = post(host, gm, hero, `${HIDDEN_WILL} ${PUBLIC_REFLEX}`);
    const seen = aliceClient.getDocument('ChatMessage', source.id)!;
    const hidden = checkOf(seen.content, 'will');
    const publicCheck = checkOf(seen.content, 'reflex');
    const beforeCount = host.listDocuments('ChatMessage').length;

    await aliceClient.sendCommand({
      type: 'chat.send',
      content: '',
      speaker: { actorId: hero.id, alias: hero.name },
      repost: {
        origin: { messageId: source.id, actorId: hero.id },
        posts: [
          {
            text: `@Check[${formatLinkParams(hidden)}]{Will}`,
            name: 'Will',
            hidden: true,
          },
          {
            text: `@Check[${formatLinkParams(publicCheck)}]{Reflex}`,
            name: 'Reflex',
            hidden: false,
          },
        ],
      },
    });
    const messages = host.listDocuments('ChatMessage');
    expect(messages).toHaveLength(beforeCount + 1);
    const reposted = messages.find((entry) => entry.id !== source.id)!;
    expect(reposted.content).toContain('dc:43');
    expect(reposted.content).toContain('dc:15');
    expect(reposted.content).not.toContain('#j:');
    expect(reposted.content).not.toContain('jref');
    expect(reposted.content).not.toContain(referenceIdOf(hidden));
    expect(JSON.stringify(reposted)).not.toContain('jref');
    const bobSeen = bobClient.getDocument('ChatMessage', reposted.id)!;
    expect(bobSeen.content).not.toContain('dc:43');
    expect(bobSeen.content).not.toContain(referenceIdOf(hidden));
    expect(bobSeen.content).not.toContain(referenceIdOf(publicCheck));
    expect(bobSeen.content).not.toContain('data-secret="gm">Will');
    const bobReposted = sourceOf(checkOf(bobSeen.content, 'will'), reposted.id);
    expect(
      host.resolveDocumentCheckSource({ id: bob.id, role: bob.role }, bobReposted),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '43' }) });

    // Private source keeps its audience.
    const whisperSource = post(host, gm, hero, HIDDEN_WILL, {
      whisper: [alice.id],
      rolls: [{ total: 10, cardOnly: true }],
    });
    const aliceWhisper = aliceClient.getDocument('ChatMessage', whisperSource.id)!;
    const whisperHidden = checkOf(aliceWhisper.content, 'will');
    await aliceClient.sendCommand({
      type: 'chat.send',
      content: '',
      speaker: { actorId: hero.id, alias: hero.name },
      repost: {
        origin: { messageId: whisperSource.id, actorId: hero.id },
        posts: [
          {
            text: `@Check[${formatLinkParams(whisperHidden)}]{Will}`,
            name: 'Will',
            hidden: true,
          },
        ],
      },
    });
    const repostedWhisper = host
      .listDocuments('ChatMessage')
      .find(
        (entry) =>
          entry.id !== source.id && entry.id !== whisperSource.id && entry.id !== reposted.id,
      )!;
    expect(repostedWhisper.whisper).toEqual([alice.id]);
    expect(aliceClient.getDocument('ChatMessage', repostedWhisper.id)).not.toBeNull();
    expect(bobClient.getDocument('ChatMessage', repostedWhisper.id)).toBeNull();

    // A deleted source rejects and creates no message.
    host.deleteDocument('ChatMessage', source.id);
    const countAfterDelete = host.listDocuments('ChatMessage').length;
    await expect(
      aliceClient.sendCommand({
        type: 'chat.send',
        content: '',
        speaker: { actorId: hero.id, alias: hero.name },
        repost: {
          origin: { messageId: source.id, actorId: hero.id },
          posts: [
            {
              text: `@Check[${formatLinkParams(hidden)}]{Will}`,
              name: 'Will',
              hidden: true,
            },
          ],
        },
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(countAfterDelete);

    // A check from a GM-only HTML block is never broadened by repost.
    const hiddenBlock = post(host, gm, hero, HIDDEN_HTML);
    const countWithHidden = host.listDocuments('ChatMessage').length;
    const gmHiddenBlock = host.getDocument('ChatMessage', hiddenBlock.id)!;
    await expect(
      aliceClient.sendCommand({
        type: 'chat.send',
        content: '',
        speaker: { actorId: hero.id, alias: hero.name },
        repost: {
          origin: { messageId: hiddenBlock.id },
          posts: [
            {
              text: '@Check[type:will|dc:99|showdc:gm]{Secret}',
              name: 'Secret',
              hidden: true,
            },
          ],
        },
      }),
    ).rejects.toThrow(/REPOST_FORBIDDEN/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(countWithHidden);
    expect(gmHiddenBlock.content).toContain('dc:99');
  });

  it('strips hidden card fields, check links, notes and actions from player chat copies', async () => {
    const { alice, bob, host, hero } = await setup();
    const message = createDocument('ChatMessage', {
      author: alice.id,
      speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
      content: HIDDEN_WILL,
      rolls: [
        {
          kind: 'check',
          total: 30,
          dc: 77,
          dcHidden: true,
          dcInfo: { label: 'PREADJUSTED_SECRET', preadjusted: 87 },
          check: {
            action: 'statistic',
            statistic: 'will',
            link: {
              messageId: 'source',
              params: { type: 'will', dc: '77', showdc: 'gm', adjustment: '-3' },
            },
          },
          actions: [
            { label: 'Secret Save', actionId: 'save', bySelected: true, dc: 77, dcHidden: true },
          ],
          notes: [
            { text: 'public note' },
            {
              text: 'gm note @Check[type:will|dc:78|showdc:gm]{Hidden}',
              visibility: 'gm',
            },
          ],
        },
      ],
    });
    host.upsertDocument('ChatMessage', message);
    const aliceSeen = host.getDocument('ChatMessage', message.id)!;
    expect(aliceSeen.content).toContain('dc:43');
    expect((aliceSeen.rolls[0] as Record<string, unknown>)['dc']).toBe(77);

    const bobClient = await joinAs(host, 'peer-bob', bob);
    const seen = bobClient.getDocument('ChatMessage', message.id)!;
    const serialized = JSON.stringify(seen);
    expect(serialized).not.toContain('PREADJUSTED_SECRET');
    expect(serialized).not.toContain('gm note');
    expect(serialized).not.toContain('dc:43');
    expect(seen.content).toContain('#j:cc:');
    const roll = seen.rolls[0] as Record<string, unknown>;
    expect(roll['dc']).toBeUndefined();
    expect(roll['dcInfo']).toBeUndefined();
    expect((roll['check'] as Record<string, unknown>)['link']).toBeUndefined();
    expect(roll['actions']).toEqual([{ label: 'Secret Save', actionId: 'save', bySelected: true }]);
    expect(roll['notes']).toEqual([{ text: 'public note' }]);
  });

  it('re-resolves the chat source on prepare and confirm, rejects edits/deletions without a message', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const alice = createDocument('User', { id: 'alice', name: 'Alice', role: USER_ROLES.PLAYER });
    const bob = createDocument('User', { id: 'bob', name: 'Bob', role: USER_ROLES.PLAYER });
    const hostBox: { current?: HostStateEngine } = {};
    const resolvedParams: Record<string, string>[] = [];
    const resolveLink = (
      user: UserDocument,
      card: { check?: { link?: { checkSource?: unknown } } },
    ) => {
      const source = card.check?.link?.checkSource as DocumentCheckSource | undefined;
      if (!source) return undefined;
      const result = hostBox.current!.resolveDocumentCheckSource(
        { id: user.id, role: user.role },
        source,
      );
      if (!result.ok) throw new Error('CHECK_UNAVAILABLE');
      resolvedParams.push(result.params);
      return result.params;
    };
    const resolver: PlayerRollResolver = {
      preview: ({ user, card }) => {
        resolveLink(user, card);
        return {
          modifiers: [],
          total: 0,
          substitutions: [],
          rollTwice: 'normal',
          traits: [],
          itemTraits: [],
          flanking: false,
        };
      },
      prepare: ({ user, formula, card }) => {
        const resolved = resolveLink(user, card);
        return {
          formula,
          card: resolved
            ? { ...card, check: { ...card.check, link: { ...card.check?.link, params: resolved } } }
            : card,
        };
      },
      rolled: () => undefined,
    };
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Chat Confirm' }),
      gmUser: gm,
      batchWindowMs: 0,
      rollResolver: resolver,
    });
    hostBox.current = host;
    host.upsertDocument('User', alice, { broadcast: false });
    host.upsertDocument('User', bob, { broadcast: false });
    const hero = createDocument('Actor', {
      id: 'hero',
      name: 'Hero',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [alice.id]: OWNERSHIP_LEVELS.OWNER } },
    });
    host.upsertDocument('Actor', hero, { broadcast: false });
    const sourceMessage = createDocument('ChatMessage', {
      author: gm.id,
      speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
      content: `${HIDDEN_WILL} @Check[type:will|dc:51|showdc:gm]{Second}`,
    });
    host.upsertDocument('ChatMessage', sourceMessage);
    const aliceClient = await joinAs(host, 'peer-alice', alice);
    const bobClient = await joinAs(host, 'peer-bob', bob);
    const seen = aliceClient.getDocument('ChatMessage', sourceMessage.id)!;
    const firstCheck = checkOf(seen.content, 'will');
    const secondHidden = checksIn(seen.content).filter((params) => params['type'] === 'will')[1]!;
    expect(secondHidden['dc']).toMatch(/^#j:cc:/);
    const source = sourceOf(firstCheck, sourceMessage.id);
    const secondSource = sourceOf(secondHidden, sourceMessage.id);
    expect(secondSource.referenceId).not.toBe(source.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, secondSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '51' }) });
    const cardWith = (checkSource: DocumentCheckSource, params: Record<string, string>) => ({
      kind: 'check' as const,
      check: {
        action: 'statistic',
        statistic: 'will',
        link: { messageId: sourceMessage.id, params, checkSource },
      },
    });

    await aliceClient.sendCommand({
      type: 'check.prepare',
      card: cardWith(source, { type: 'will', dc: '1', showdc: 'all', adjustment: '99' }),
      speaker: { actorId: hero.id },
    });
    // Client values are ignored; the host original was resolved.
    expect(resolvedParams.at(-1)).toMatchObject({
      type: 'will',
      dc: '43',
      adjustment: '-2',
      showdc: 'gm',
    });

    const beforeRoll = host.listDocuments('ChatMessage').length;
    await aliceClient.sendCommand({
      type: 'chat.roll',
      formula: '1d20',
      card: cardWith(source, { type: 'will', dc: '1', showdc: 'all' }),
      speaker: { actorId: hero.id },
    });
    expect(resolvedParams).toHaveLength(2);
    expect(host.listDocuments('ChatMessage')).toHaveLength(beforeRoll + 1);

    // Wrong user cannot confirm another user's reference.
    await expect(
      bobClient.sendCommand({
        type: 'chat.roll',
        formula: '1d20',
        card: cardWith(source, firstCheck),
        speaker: { actorId: hero.id },
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);

    // Editing invalidates the prepared reference; confirm rejects and adds no message.
    host.upsertDocument('ChatMessage', {
      ...host.getDocument('ChatMessage', sourceMessage.id)!,
      content: '@Check[type:will|dc:63|showdc:gm]{Will}',
      updatedAt: Date.now() + 50,
    });
    const countAfterEdit = host.listDocuments('ChatMessage').length;
    await expect(
      aliceClient.sendCommand({
        type: 'chat.roll',
        formula: '1d20',
        card: cardWith(source, firstCheck),
        speaker: { actorId: hero.id },
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(countAfterEdit);

    // Deletion rejects both prepare and confirm.
    host.deleteDocument('ChatMessage', sourceMessage.id);
    const countAfterDelete = host.listDocuments('ChatMessage').length;
    expect(countAfterDelete).toBe(countAfterEdit - 1);
    await expect(
      aliceClient.sendCommand({
        type: 'check.prepare',
        card: cardWith(source, firstCheck),
        speaker: { actorId: hero.id },
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    await expect(
      aliceClient.sendCommand({
        type: 'chat.roll',
        formula: '1d20',
        card: cardWith(source, firstCheck),
        speaker: { actorId: hero.id },
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(countAfterDelete);
  });

  it('restores a chat check evicted from both caches and issues no grants for plain messages', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const alice = createDocument('User', { id: 'alice', name: 'Alice', role: USER_ROLES.PLAYER });
    let nextRef = 0;
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Chat Eviction' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: {
        maxEntries: 1,
        maxPerUser: 1,
        maxStale: 1,
        newReferenceId: () => `CHATREF${++nextRef}`,
      },
    });
    host.upsertDocument('User', alice, { broadcast: false });
    const hero = createDocument('Actor', {
      id: 'hero',
      name: 'Hero',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [alice.id]: OWNERSHIP_LEVELS.OWNER } },
    });
    host.upsertDocument('Actor', hero, { broadcast: false });
    const plain = Array.from({ length: 20 }, (_, index) =>
      createDocument('ChatMessage', {
        author: gm.id,
        speaker: { scene: null, actor: hero.id, token: null, alias: hero.name },
        content: `Plain message ${index}`,
      }),
    );
    for (const message of plain) host.upsertDocument('ChatMessage', message, { broadcast: false });
    const first = post(host, gm, hero, '@Check[type:will|dc:41|showdc:gm]{First}');
    const second = post(host, gm, hero, '@Check[type:will|dc:42|showdc:gm]{Second}');
    const third = post(host, gm, hero, '@Check[type:will|dc:43|showdc:gm]{Third}');
    const client = await joinAs(host, 'peer-alice', alice);
    const registry = (
      host as unknown as {
        hostedJournalChecks: { size: number; evictedSize: number };
      }
    ).hostedJournalChecks;
    expect(registry.size).toBe(1);
    expect(registry.evictedSize).toBe(1);
    const firstSeen = client.getDocument('ChatMessage', first.id)!;
    const oldSource = sourceOf(checkOf(firstSeen.content, 'will'), first.id);
    expect(host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    const thirdSeen = client.getDocument('ChatMessage', third.id)!;
    const thirdSource = sourceOf(checkOf(thirdSeen.content, 'will'), third.id);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, thirdSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '43' }) });
    expect(second.id).toBeTruthy();

    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const refreshed = await client.refreshDocumentSource({
      kind: 'chat-message',
      messageId: first.id,
      referenceId: oldSource.referenceId,
    });
    expect(refreshed.status).toBe('updated');
    expect(snapshots).toBe(0);
    const fresh = client.getDocument('ChatMessage', first.id)!;
    const freshSource = sourceOf(checkOf(fresh.content, 'will'), first.id);
    expect(freshSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: alice.id, role: alice.role }, freshSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '41' }) });
    expect(registry.size).toBeLessThanOrEqual(1);
  });

  it('keeps the sender NPC and item context on an ability message', async () => {
    const { gm, alice, host, hero } = await setup();
    const npc = createDocument('Actor', {
      id: 'npc-caster',
      name: 'Caster',
      type: 'npc',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
      items: [
        createDocument('Item', {
          id: 'ability-1',
          name: 'Dread Gaze',
          type: 'action',
          system: { description: HIDDEN_WILL },
        }),
      ],
    });
    host.upsertDocument('Actor', npc, { broadcast: false });
    const abilityMessage = createDocument('ChatMessage', {
      author: gm.id,
      speaker: { scene: null, actor: npc.id, token: null, alias: npc.name },
      flags: { delve: { itemId: 'ability-1' } },
      content: HIDDEN_WILL,
    });
    host.upsertDocument('ChatMessage', abilityMessage);
    const client = await joinAs(host, 'peer-alice', alice);
    const seen = client.getDocument('ChatMessage', abilityMessage.id)!;
    expect(seen.speaker.actor).toBe(npc.id);
    expect(seen.flags['delve']).toMatchObject({ itemId: 'ability-1' });
    expect(seen.flags['delve']?.['item']).toBeUndefined();
    const hidden = checkOf(seen.content, 'will');
    expect(
      host.resolveDocumentCheckSource(
        { id: alice.id, role: alice.role },
        sourceOf(hidden, abilityMessage.id),
      ),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '43' }) });
    // The player's own character is not exported in the message: rolling it is a separate actor.
    expect(hero.ownership.users[alice.id]).toBe(OWNERSHIP_LEVELS.OWNER);
  });

  it('keeps private repost audiences and rejects a message whose last recipient is gone', async () => {
    const { gm, alice, bob, host, hero } = await setup();
    const assistant = createDocument('User', {
      id: 'assistant',
      name: 'Assistant',
      role: USER_ROLES.ASSISTANT,
    });
    host.upsertDocument('User', assistant, { broadcast: false });
    const aliceClient = await joinAs(host, 'peer-alice', alice);
    const bobClient = await joinAs(host, 'peer-bob', bob);
    const assistantClient = await joinAs(host, 'peer-assistant', assistant);
    const repostRaw = (
      client: ClientStateEngine,
      sourceId: string,
      extra: Record<string, unknown> = {},
    ) =>
      client.sendCommand({
        type: 'chat.send',
        content: '',
        flavor: '',
        speaker: { actorId: hero.id, alias: hero.name },
        repost: {
          origin: { messageId: sourceId, actorId: hero.id },
          posts: [{ text: HIDDEN_WILL, name: 'Will', hidden: true }],
        },
        ...extra,
      });
    const createdBy = async (
      client: ClientStateEngine,
      sourceId: string,
      extra: Record<string, unknown> = {},
    ): Promise<ChatMessageDocument> => {
      const before = new Set(host.listDocuments('ChatMessage').map((entry) => entry.id));
      await repostRaw(client, sourceId, extra);
      const created = host.listDocuments('ChatMessage').filter((entry) => !before.has(entry.id));
      expect(created).toHaveLength(1);
      return created[0]!;
    };

    // One whisper recipient and several recipients stay exactly that audience.
    const one = post(host, gm, hero, HIDDEN_WILL, { whisper: [alice.id] });
    const oneRepost = await createdBy(aliceClient, one.id);
    expect(oneRepost.whisper).toEqual([alice.id]);
    expect(bobClient.getDocument('ChatMessage', oneRepost.id)).toBeNull();

    const several = post(host, gm, hero, HIDDEN_WILL, { whisper: [alice.id, bob.id] });
    const severalRepost = await createdBy(aliceClient, several.id);
    expect(severalRepost.whisper).toEqual([alice.id, bob.id]);
    expect(bobClient.getDocument('ChatMessage', severalRepost.id)).not.toBeNull();

    // Blind, GM and self rolls keep their mode (the GM side reposts a blind roll, its author a self roll).
    const blind = post(host, gm, hero, HIDDEN_WILL, { rollMode: 'blindroll', blind: true });
    const blindRepost = await createdBy(assistantClient, blind.id);
    expect(blindRepost.rollMode).toBe('blindroll');
    expect(blindRepost.blind).toBe(true);
    expect(bobClient.getDocument('ChatMessage', blindRepost.id)).toBeNull();

    const gmOnly = post(host, gm, hero, HIDDEN_WILL, { rollMode: 'gmroll' });
    const gmOnlyRepost = await createdBy(assistantClient, gmOnly.id);
    expect(gmOnlyRepost.rollMode).toBe('gmroll');
    expect(bobClient.getDocument('ChatMessage', gmOnlyRepost.id)).toBeNull();

    const gmWhisper = post(host, gm, hero, HIDDEN_WILL, {
      rollMode: 'gmroll',
      whisper: [alice.id],
    });
    const gmWhisperRepost = await createdBy(aliceClient, gmWhisper.id);
    expect(gmWhisperRepost.rollMode).toBe('gmroll');
    expect(gmWhisperRepost.whisper).toEqual([alice.id]);
    expect(bobClient.getDocument('ChatMessage', gmWhisperRepost.id)).toBeNull();

    const self = post(host, alice, hero, HIDDEN_WILL, { rollMode: 'selfroll' });
    const selfRepost = await createdBy(aliceClient, self.id);
    expect(selfRepost.rollMode).toBe('selfroll');
    expect(selfRepost.author).toBe(alice.id);
    expect(bobClient.getDocument('ChatMessage', selfRepost.id)).toBeNull();

    // The author of a private message keeps its recipients.
    const authored = post(host, alice, hero, HIDDEN_WILL, { whisper: [bob.id] });
    const authoredRepost = await createdBy(aliceClient, authored.id);
    expect(authoredRepost.whisper).toEqual([bob.id]);
    expect(bobClient.getDocument('ChatMessage', authoredRepost.id)).not.toBeNull();

    // A public source reposted with an explicitly stricter mode keeps that mode.
    const publicSource = post(host, gm, hero, HIDDEN_WILL);
    for (const mode of ['gmroll', 'blindroll', 'selfroll'] as const) {
      const restricted = await createdBy(aliceClient, publicSource.id, { rollMode: mode });
      expect(restricted.rollMode).toBe(mode);
      expect(restricted.blind).toBe(mode === 'blindroll');
      expect(bobClient.getDocument('ChatMessage', restricted.id)).toBeNull();
    }

    // The author of a blind roll does not see its content and cannot repost its check.
    const authoredBlind = post(host, alice, hero, HIDDEN_WILL, {
      rollMode: 'blindroll',
      blind: true,
    });
    const beforeBlindReject = host.listDocuments('ChatMessage').length;
    await expect(repostRaw(aliceClient, authoredBlind.id)).rejects.toThrow(/REPOST_FORBIDDEN/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(beforeBlindReject);

    // Deleting one recipient keeps the remaining one; deleting the last one rejects the repost.
    host.deleteDocument('User', bob.id);
    const narrowed = await createdBy(aliceClient, several.id);
    expect(narrowed.whisper).toEqual([alice.id]);

    const lastGone = post(host, alice, hero, HIDDEN_WILL, { whisper: [bob.id] });
    const beforeLast = host.listDocuments('ChatMessage').length;
    await expect(repostRaw(aliceClient, lastGone.id)).rejects.toThrow(/REPOST_NO_AUDIENCE/);
    expect(host.listDocuments('ChatMessage')).toHaveLength(beforeLast);
  });

  it('reposts an ability with the original NPC, item, rank and unlinked token context', async () => {
    const { gm, bob, host, hero } = await setup();
    const ability = createDocument('Item', {
      id: 'ability-1',
      name: 'Dread Gaze',
      type: 'action',
      system: { description: HIDDEN_WILL },
    });
    const playerItem = createDocument('Item', {
      id: 'player-item',
      name: 'Player Sword',
      type: 'weapon',
      system: {},
    });
    const npc = createDocument('Actor', {
      id: 'npc-caster',
      name: 'Caster',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [bob.id]: OWNERSHIP_LEVELS.OBSERVER },
      },
      items: [ability],
    });
    const token = createDocument('Token', {
      id: 'tok-npc',
      actorId: npc.id,
      actorLink: false,
      name: 'Caster Token',
    });
    const scene = createDocument('Scene', {
      id: 'scene-npc',
      name: 'Scene',
      active: true,
      navigation: true,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      tokens: [token],
    });
    host.upsertDocument('Actor', npc, { broadcast: false });
    host.upsertDocument('Scene', scene, { broadcast: false });
    host.upsertDocument('Actor', { ...hero, items: [playerItem] }, { broadcast: false });
    const sourceMessage = createDocument('ChatMessage', {
      author: gm.id,
      speaker: { scene: scene.id, actor: npc.id, token: token.id, alias: token.name },
      flags: { delve: { itemId: ability.id, rank: 3, item: ability } },
      content: HIDDEN_WILL,
    });
    host.upsertDocument('ChatMessage', sourceMessage);
    const assistant = createDocument('User', {
      id: 'assistant',
      name: 'Assistant',
      role: USER_ROLES.ASSISTANT,
    });
    host.upsertDocument('User', assistant, { broadcast: false });
    const assistantClient = await joinAs(host, 'peer-assistant', assistant);
    const bobClient = await joinAs(host, 'peer-bob', bob);
    const before = new Set(host.listDocuments('ChatMessage').map((entry) => entry.id));
    await assistantClient.sendCommand({
      type: 'chat.send',
      content: '',
      flavor: '',
      // A tampered client tries to replace the source with its own speaker and item.
      itemId: playerItem.id,
      speaker: { sceneId: scene.id, actorId: hero.id, tokenId: null, alias: hero.name },
      repost: {
        origin: {
          messageId: sourceMessage.id,
          actorId: npc.id,
          tokenId: token.id,
          sceneId: scene.id,
        },
        posts: [{ text: HIDDEN_WILL, name: 'Will', hidden: true }],
      },
    });
    const created = host.listDocuments('ChatMessage').filter((entry) => !before.has(entry.id));
    expect(created).toHaveLength(1);
    const reposted = created[0]!;
    expect(reposted.author).toBe(assistant.id);
    expect(reposted.speaker).toEqual(sourceMessage.speaker);
    expect(reposted.flags['delve']).toMatchObject({
      itemId: ability.id,
      rank: 3,
      item: expect.objectContaining({ id: ability.id, name: ability.name }),
    });
    const seenByBob = bobClient.getDocument('ChatMessage', reposted.id)!;
    expect(seenByBob.speaker).toEqual(sourceMessage.speaker);
    expect(seenByBob.flags['delve']).toMatchObject({ itemId: ability.id, rank: 3 });
    expect(seenByBob.flags['delve']?.['item']).toBeUndefined();
    const hidden = checkOf(seenByBob.content, 'will');
    expect(
      host.resolveDocumentCheckSource(
        { id: bob.id, role: bob.role },
        sourceOf(hidden, reposted.id),
      ),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '43', adjustment: '-2' }) });
  });
});

const referenceIdOf = (params: Record<string, string>): string =>
  journalCheckReferenceId(params) ?? '';
