import { describe, expect, it } from 'vitest';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  CHECK_TAG,
  createDocument,
  journalCheckReferenceId,
  journalPageSourceRevision,
  parseLinkParams,
  splitCheckParams,
  type JournalCheckSource,
  type JournalEntryDocument,
  type JournalPageDocument,
  type UserDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import {
  ClientStateEngine,
  HostStateEngine,
  HostedJournalCheckRegistry,
  sanitizeJournalCheckSource,
  sanitizeRollCard,
  type PlayerRollResolver,
} from './index.js';

function textPage(
  content: string,
  ownership?: JournalPageDocument['ownership'],
): JournalPageDocument {
  return createDocument('JournalPage', {
    type: 'text',
    name: 'Handout',
    content,
    ...(ownership ? { ownership } : {}),
  });
}

function journalOf(pages: JournalPageDocument[], ownership?: JournalEntryDocument['ownership']) {
  return createDocument('JournalEntry', {
    name: 'Notes',
    ownership: ownership ?? { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages,
  });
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

async function setup(
  content: string,
  pageOwnership?: JournalPageDocument['ownership'],
  rollResolver?: PlayerRollResolver,
) {
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Journal Checks' }),
    gmUser: gm,
    batchWindowMs: 0,
    rollResolver,
  });
  const alice = createDocument('User', { name: 'Alice', role: USER_ROLES.PLAYER });
  const bob = createDocument('User', { name: 'Bob', role: USER_ROLES.PLAYER });
  host.upsertDocument('User', alice, { broadcast: false });
  host.upsertDocument('User', bob, { broadcast: false });
  const page = textPage(content, pageOwnership);
  const journal = journalOf([page]);
  host.upsertDocument('JournalEntry', journal, { broadcast: false });
  return { gm, host, alice, bob, journal, page };
}

function checksIn(content: string): Record<string, string>[] {
  return [...content.matchAll(new RegExp(CHECK_TAG.source, 'g'))].flatMap((match) =>
    splitCheckParams(parseLinkParams(match[1]!)),
  );
}

function pageContent(client: ClientStateEngine, journalId: string): string {
  const doc = client.getDocument('JournalEntry', journalId);
  const page = doc?.pages[0];
  return page?.type === 'text' ? page.content : '';
}

function sourceOf(
  journal: JournalEntryDocument,
  page: JournalPageDocument,
  params: Record<string, string>,
): JournalCheckSource {
  return {
    kind: 'journal-page',
    journalEntryId: journal.id,
    pageId: page.id,
    referenceId: journalCheckReferenceId(params)!,
  };
}

function checkRefsIn(content: string): Array<Record<string, string>> {
  return checksIn(content).map((params) => ({
    ...params,
    referenceId: journalCheckReferenceId(params) ?? '',
  }));
}

function checksMarkup(count: number, dc = 43): string {
  return Array.from(
    { length: count },
    (_, index) => `@Check[type:will|dc:${dc + (index % 3)}|showdc:gm]{C${index}}`,
  ).join(' ');
}

describe('hosted journal check references', () => {
  it('reuses references for the same page revision, isolates users and stays bounded', () => {
    const registry = new HostedJournalCheckRegistry({
      maxEntries: 3,
      maxPerUser: 2,
      newReferenceId: (() => {
        let i = 0;
        return () => `REF${++i}`;
      })(),
    });
    const base = {
      userId: 'u1',
      journalEntryId: 'j1',
      pageId: 'p1',
      checkIndex: 0,
      variantIndex: 0,
      sourceRevision: 'r1',
    };
    const first = registry.issue(base);
    const again = registry.issue(base);
    expect(again.referenceId).toBe(first.referenceId);
    expect(registry.size).toBe(1);

    const secondUser = registry.issue({ ...base, userId: 'u2' });
    expect(secondUser.referenceId).not.toBe(first.referenceId);
    const secondRevision = registry.issue({ ...base, sourceRevision: 'r2' });
    expect(secondRevision.referenceId).not.toBe(first.referenceId);
    const secondVariant = registry.issue({ ...base, variantIndex: 1 });
    expect(secondVariant.referenceId).not.toBe(first.referenceId);
    // maxPerUser = 2: u1 keeps only the newest two references.
    expect(registry.size).toBe(3);

    registry.invalidatePage('j1', 'p1');
    expect(registry.size).toBe(0);
    expect(registry.isStale(secondRevision.referenceId, 'u1')).toBe(true);
    expect(registry.get(secondRevision.referenceId)).toBeNull();
    registry.clearUser('u1');
    expect(registry.isStale(secondRevision.referenceId, 'u1')).toBe(false);
    expect(registry.isStale(secondUser.referenceId, 'u2')).toBe(true);
    registry.clear();
    expect(registry.size).toBe(0);
    expect(registry.staleSize).toBe(0);
  });

  it('accepts only a complete, bounded journal-page checkSource', () => {
    expect(sanitizeJournalCheckSource(undefined)).toEqual({ invalid: false });
    expect(
      sanitizeJournalCheckSource({
        kind: 'journal-page',
        journalEntryId: 'journal-1',
        pageId: 'page_1',
        referenceId: 'REF123',
      }),
    ).toEqual({
      invalid: false,
      source: {
        kind: 'journal-page',
        journalEntryId: 'journal-1',
        pageId: 'page_1',
        referenceId: 'REF123',
      },
    });
    for (const bad of [
      null,
      'journal-page',
      [],
      { kind: 'actor', journalEntryId: 'a', pageId: 'b', referenceId: 'c' },
      { kind: 'journal-page', journalEntryId: '', pageId: 'b', referenceId: 'c' },
      { kind: 'journal-page', journalEntryId: 'a', pageId: 'b' },
      { kind: 'journal-page', journalEntryId: 'a b', pageId: 'b', referenceId: 'c' },
      {
        kind: 'journal-page',
        journalEntryId: 'a'.repeat(200),
        pageId: 'b',
        referenceId: 'c',
      },
    ]) {
      expect(sanitizeJournalCheckSource(bad).invalid, JSON.stringify(bad)).toBe(true);
    }
  });

  it('keeps a valid checkSource on a sanitized card and flags a malformed one instead of dropping it', () => {
    let invalid = false;
    const valid = sanitizeRollCard(
      {
        check: {
          action: 'statistic',
          statistic: 'will',
          link: {
            params: { type: 'will', dc: '12' },
            checkSource: {
              kind: 'journal-page',
              journalEntryId: 'journal-1',
              pageId: 'page-1',
              referenceId: 'REF1',
            },
          },
        },
      },
      () => {
        invalid = true;
      },
    );
    expect(invalid).toBe(false);
    expect(valid.check?.link?.checkSource).toEqual({
      kind: 'journal-page',
      journalEntryId: 'journal-1',
      pageId: 'page-1',
      referenceId: 'REF1',
    });

    invalid = false;
    const malformed = sanitizeRollCard(
      {
        check: {
          action: 'statistic',
          statistic: 'will',
          link: {
            params: { type: 'will', dc: '12' },
            checkSource: { kind: 'journal-page', journalEntryId: 'j', pageId: 'p' },
          },
        },
      },
      () => {
        invalid = true;
      },
    );
    expect(invalid).toBe(true);
    expect(malformed.check?.link).toBeUndefined();
  });

  it('sends hidden, public and owner checks to players without leaking hidden DCs', async () => {
    const { host, alice, bob, journal, page } = await setup(
      '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]</p>' +
        '<p>@Check[type:will|dc:43|adjustment:-2|showdc:gm]{Will} ' +
        '@Check[type:reflex|dc:15|showdc:all]{Reflex} ' +
        '<span data-visibility="owner">@Check[type:fortitude|dc:17|showdc:owner]{Fort}</span></p>',
      { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    );
    // Alice owns the page; Bob only observes it.
    const ownedJournal = {
      ...journal,
      pages: [
        {
          ...page,
          ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
        } as JournalPageDocument,
      ],
    };
    const aliceJournal = {
      ...ownedJournal,
      pages: ownedJournal.pages.map((p) => ({
        ...p,
        ownership: {
          default: OWNERSHIP_LEVELS.OBSERVER,
          users: { [alice.id]: OWNERSHIP_LEVELS.OWNER },
        },
      })),
    };
    host.upsertDocument('JournalEntry', aliceJournal);

    const aliceClient = await joinAs(host, 'peer_alice', alice);
    const bobClient = await joinAs(host, 'peer_bob', bob);
    expect(aliceClient.getUserId()).toBe(alice.id);
    expect(bobClient.getUserId()).toBe(bob.id);

    const aliceContent = pageContent(aliceClient, journal.id);
    const bobContent = pageContent(bobClient, journal.id);
    expect(aliceContent).not.toContain('dc:99');
    expect(aliceContent).not.toContain('dc:43');
    expect(aliceContent).not.toContain('adjustment');
    expect(aliceContent).toContain('dc:15');
    expect(aliceContent).toContain('dc:17');
    expect(bobContent).not.toContain('dc:99');
    expect(bobContent).not.toContain('dc:43');
    expect(bobContent).not.toContain('dc:17');
    expect(bobContent).not.toContain('data-visibility="owner"');
    expect(bobContent).toContain('dc:15');

    const aliceChecks = checksIn(aliceContent);
    const bobChecks = checksIn(bobContent);
    const aliceHidden = aliceChecks.find((params) => params['type'] === 'will')!;
    const bobHidden = bobChecks.find((params) => params['type'] === 'will')!;
    const alicePublic = aliceChecks.find((params) => params['type'] === 'reflex')!;
    const aliceOwner = aliceChecks.find((params) => params['type'] === 'fortitude')!;
    expect(aliceHidden['dc']).toMatch(/^#j:/);
    expect(bobHidden['dc']).toMatch(/^#j:/);
    expect(aliceHidden['dc']).not.toBe('43');
    expect(aliceHidden['dc']).not.toContain('dc:43');
    expect(aliceHidden['dc']).not.toBe(bobHidden['dc']);
    expect(alicePublic['dc']).toBe('15');
    expect(alicePublic['jref']).toBeTruthy();
    expect(aliceOwner['dc']).toBe('17');
    expect(bobChecks.some((params) => params['type'] === 'fortitude')).toBe(false);

    // The host's original document was not touched.
    expect(journal.pages[0]!.type === 'text' ? journal.pages[0]!.content : '').toContain('dc:43');
    expect(
      (
        host.getDocument('JournalEntry', aliceJournal.id)!.pages[0] as JournalPageDocument & {
          type: 'text';
        }
      ).content,
    ).toContain('dc:43');

    const hiddenSource = sourceOf(aliceJournal, aliceJournal.pages[0]!, aliceHidden);
    const aliceResolved = host.resolveJournalCheckSource(
      { id: alice.id, role: alice.role },
      hiddenSource,
    );
    expect(aliceResolved).toEqual({
      ok: true,
      params: expect.objectContaining({
        type: 'will',
        dc: '43',
        adjustment: '-2',
        showdc: 'gm',
      }),
    });
    const bobResolved = host.resolveJournalCheckSource(
      { id: bob.id, role: bob.role },
      sourceOf(aliceJournal, aliceJournal.pages[0]!, bobHidden),
    );
    expect(bobResolved).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '43' }),
    });

    // References are bound to their user.
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, hiddenSource)).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(
      host.resolveJournalCheckSource(
        { id: alice.id, role: alice.role },
        sourceOf(aliceJournal, aliceJournal.pages[0]!, aliceOwner),
      ),
    ).toEqual({ ok: true, params: expect.objectContaining({ type: 'fortitude', dc: '17' }) });

    // Tampered ids with a real reference are invalid; unknown ones are unavailable.
    expect(
      host.resolveJournalCheckSource(
        { id: alice.id, role: alice.role },
        { ...hiddenSource, pageId: aliceJournal.pages[0]!.id + 'x' },
      ),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(
      host.resolveJournalCheckSource(
        { id: alice.id, role: alice.role },
        { ...hiddenSource, referenceId: 'UNKNOWN_REF' },
      ),
    ).toEqual({ ok: false, reason: 'unavailable' });
    expect(
      host.resolveJournalCheckSource({ id: alice.id, role: alice.role }, {
        ...hiddenSource,
        kind: 'other',
      } as unknown as JournalCheckSource),
    ).toEqual({ ok: false, reason: 'invalid' });
    expect(aliceResolved.ok && aliceResolved.params['dc']).toBe('43');
  });

  it('handles repeated page updates, deletion, ownership changes and rights revocation', async () => {
    const { host, alice, bob, journal, page } = await setup(
      '@Check[type:will|dc:43|showdc:gm]{Will}',
    );
    const bobClient = await joinAs(host, 'peer_bob', bob);
    const first = checksIn(pageContent(bobClient, journal.id))[0]!;
    const firstSource = sourceOf(journal, page, first);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, firstSource)).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '43' }),
    });

    // Editing the page invalidates the old reference and issues a new one in the delta.
    const edited = createDocument('JournalEntry', {
      ...journal,
      pages: [
        { ...page, content: '@Check[type:will|dc:46|showdc:gm]{Will}' } as JournalPageDocument,
      ],
    });
    host.upsertDocument('JournalEntry', edited);
    const updatedContent = pageContent(bobClient, journal.id);
    expect(updatedContent).not.toContain('dc:46');
    const second = checksIn(updatedContent)[0]!;
    const secondSource: JournalCheckSource = {
      kind: 'journal-page',
      journalEntryId: journal.id,
      pageId: page.id,
      referenceId: journalCheckReferenceId(second)!,
    };
    expect(secondSource.referenceId).not.toBe(firstSource.referenceId);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, firstSource)).toEqual({
      ok: false,
      reason: 'stale',
    });
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, secondSource)).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '46' }),
    });

    // Changing page ownership to owner-only hides it and revokes the block for Bob.
    const ownerOnly = createDocument('JournalEntry', {
      ...edited,
      pages: [
        {
          ...edited.pages[0]!,
          ownership: {
            default: OWNERSHIP_LEVELS.NONE,
            users: { [alice.id]: OWNERSHIP_LEVELS.OWNER },
          },
        } as JournalPageDocument,
      ],
    });
    host.upsertDocument('JournalEntry', ownerOnly);
    expect(bobClient.getDocument('JournalEntry', journal.id)?.pages).toEqual([]);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, secondSource)).toEqual({
      ok: false,
      reason: 'forbidden',
    });

    // Granting Bob observer again issues a fresh reference; deleting the page stales it.
    const restored = createDocument('JournalEntry', {
      ...ownerOnly,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages: [
        {
          ...ownerOnly.pages[0]!,
          ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
        } as JournalPageDocument,
      ],
    });
    host.upsertDocument('JournalEntry', restored);
    const third = checksIn(pageContent(bobClient, journal.id))[0]!;
    const thirdSource: JournalCheckSource = {
      kind: 'journal-page',
      journalEntryId: journal.id,
      pageId: page.id,
      referenceId: journalCheckReferenceId(third)!,
    };
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, thirdSource)).toEqual({
      ok: true,
      params: expect.objectContaining({ type: 'will', dc: '46' }),
    });
    host.upsertDocument('JournalEntry', {
      ...restored,
      pages: [],
    });
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, thirdSource)).toEqual({
      ok: false,
      reason: 'stale',
    });

    // Deleting the whole journal is also stale, and a deleted page never comes back.
    host.deleteDocument('JournalEntry', journal.id);
    expect(bobClient.getDocument('JournalEntry', journal.id)).toBeNull();
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, thirdSource)).toEqual({
      ok: false,
      reason: 'stale',
    });
  });

  it('clears references on disconnect/session end and issues new ones on reconnect', async () => {
    const { host, bob, journal, page } = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const firstClient = await joinAs(host, 'peer_bob_1', bob);
    const first = checksIn(pageContent(firstClient, journal.id))[0]!;
    const firstSource = sourceOf(journal, page, first);
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, firstSource),
    ).toMatchObject({ ok: true });

    host.detachPeer('peer_bob_1');
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, firstSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    // A reconnect receives a fresh snapshot with a fresh, valid reference.
    const secondClient = await joinAs(host, 'peer_bob_2', bob);
    const second = checksIn(pageContent(secondClient, journal.id))[0]!;
    const secondSource = sourceOf(journal, page, second);
    expect(secondSource.referenceId).not.toBe(firstSource.referenceId);
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, secondSource),
    ).toMatchObject({ ok: true });

    host.dispose();
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, secondSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('does not resolve the same reference for another game session', async () => {
    const first = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const client = await joinAs(first.host, 'peer_bob_a', first.bob);
    const check = checksIn(pageContent(client, first.journal.id))[0]!;
    const source = sourceOf(first.journal, first.page, check);

    const second = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    expect(
      second.host.resolveJournalCheckSource({ id: first.bob.id, role: first.bob.role }, source),
    ).toEqual({ ok: false, reason: 'unavailable' });
    const secondClient = await joinAs(second.host, 'peer_bob_b', second.bob);
    const freshSource = sourceOf(
      second.journal,
      second.page,
      checksIn(pageContent(secondClient, second.journal.id))[0]!,
    );
    expect(freshSource.referenceId).not.toBe(source.referenceId);
    expect(
      second.host.resolveJournalCheckSource(
        { id: second.bob.id, role: second.bob.role },
        freshSource,
      ),
    ).toMatchObject({ ok: true });
  });

  it('stores one page grant for 600 checks and keeps stale tombstones bounded', () => {
    const registry = new HostedJournalCheckRegistry({
      maxEntries: 2,
      maxPerUser: 2,
      maxStale: 2,
      newReferenceId: (() => {
        let i = 0;
        return () => `PAGE${++i}`;
      })(),
    });
    const base = {
      userId: 'u1',
      journalEntryId: 'j1',
      pageId: 'p1',
      variantIndex: 0,
      sourceRevision: 'r1',
    };
    const references = Array.from(
      { length: 600 },
      (_, checkIndex) => registry.issue({ ...base, checkIndex }).referenceId,
    );
    expect(new Set(references).size).toBe(600);
    expect(registry.size).toBe(1);
    // Re-issuing the same page revision reuses the same grant and references.
    expect(registry.issue({ ...base, checkIndex: 0 }).referenceId).toBe(references[0]);
    expect(registry.size).toBe(1);

    for (let page = 2; page <= 6; page += 1) {
      registry.issue({ ...base, pageId: `p${page}`, checkIndex: 0 });
      registry.invalidatePage('j1', `p${page}`);
    }
    expect(registry.size).toBeLessThanOrEqual(2);
    expect(registry.staleSize).toBeLessThanOrEqual(2);
  });

  it('refreshes one page after LRU eviction without a full snapshot', async () => {
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    let nextRef = 0;
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Eviction' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: {
        maxEntries: 4,
        maxPerUser: 2,
        maxStale: 4,
        newReferenceId: () => `EVREF${++nextRef}`,
      },
    });
    const bob = createDocument('User', { name: 'Bob', role: USER_ROLES.PLAYER });
    host.upsertDocument('User', bob, { broadcast: false });
    const pages = [0, 1, 2].map((i) =>
      textPage(`@Check[type:will|dc:${43 + i}|showdc:gm]{Will ${i}}`),
    );
    const journal = journalOf(pages);
    host.upsertDocument('JournalEntry', journal, { broadcast: false });
    const client = await joinAs(host, 'peer_bob_evict', bob);
    const doc = client.getDocument('JournalEntry', journal.id)!;
    const refBefore = (pageIndex: number): JournalCheckSource =>
      sourceOf(
        journal,
        pages[pageIndex]!,
        checkRefsIn(
          (doc.pages.find((p) => p.id === pages[pageIndex]!.id) as { content: string }).content,
        )[0]!,
      );
    const evicted = refBefore(0);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, evicted)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, refBefore(2)),
    ).toMatchObject({ ok: true });

    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const result = await client.refreshJournalPage(journal.id, pages[0]!.id);
    expect(result.status).toBe('updated');
    if (result.status !== 'updated') throw new Error('expected updated');
    expect(result.page.type === 'text' ? result.page.content : '').not.toContain('dc:43');
    expect(snapshots).toBe(0);
    const refreshed = checksIn(pageContent(client, journal.id))[0]!;
    const refreshedSource = sourceOf(journal, pages[0]!, refreshed);
    expect(refreshedSource.referenceId).not.toBe(evicted.referenceId);
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, refreshedSource),
    ).toMatchObject({ ok: true });
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, evicted)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    const again = await client.refreshJournalPage(journal.id, pages[0]!.id);
    expect(again.status).toBe('unchanged');
    if (again.status === 'unchanged') {
      expect(
        sourceOf(
          journal,
          pages[0]!,
          checksIn(again.page.type === 'text' ? again.page.content : '')[0]!,
        ).referenceId,
      ).toBe(refreshedSource.referenceId);
    }
  });

  it('reuses references on a resent snapshot and keeps other users intact', async () => {
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Resend' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: { maxEntries: 4, maxPerUser: 2 },
    });
    const alice = createDocument('User', { name: 'Alice', role: USER_ROLES.PLAYER });
    const bob = createDocument('User', { name: 'Bob', role: USER_ROLES.PLAYER });
    host.upsertDocument('User', alice, { broadcast: false });
    host.upsertDocument('User', bob, { broadcast: false });
    const pages = [textPage(checksMarkup(20, 40)), textPage(checksMarkup(20, 50))];
    const journal = journalOf(pages);
    host.upsertDocument('JournalEntry', journal, { broadcast: false });
    const bobClient = await joinAs(host, 'peer_bob_resend', bob);
    const aliceClient = await joinAs(host, 'peer_alice_resend', alice);
    const bobContentBefore = pageContent(bobClient, journal.id);
    const bobRefsBefore = checkRefsIn(bobContentBefore).map((params) => params['referenceId']);
    const aliceContentBefore = pageContent(aliceClient, journal.id);
    const bobFirst = sourceOf(journal, pages[0]!, checkRefsIn(bobContentBefore)[0]!);
    const aliceFirst = sourceOf(journal, pages[0]!, checkRefsIn(aliceContentBefore)[0]!);
    expect(bobFirst.referenceId).not.toBe(aliceFirst.referenceId);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, bobFirst)).toMatchObject({
      ok: true,
    });
    expect(
      host.resolveJournalCheckSource({ id: alice.id, role: alice.role }, aliceFirst),
    ).toMatchObject({ ok: true });

    const resend = (
      host as unknown as {
        buildFilteredSnapshot: (u: { id: string; role: number }) => {
          collections: Record<string, Array<Record<string, unknown>>>;
        };
      }
    ).buildFilteredSnapshot({ id: bob.id, role: bob.role });
    const resentJournal = resend.collections['JournalEntry']!.find(
      (doc) => doc['id'] === journal.id,
    )!;
    const resentPages = resentJournal['pages'] as JournalPageDocument[];
    const resentContent = (resentPages.find((p) => p.id === pages[0]!.id) as { content: string })
      .content;
    expect(checkRefsIn(resentContent).map((params) => params['referenceId'])).toEqual(
      bobRefsBefore,
    );
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, bobFirst)).toMatchObject({
      ok: true,
    });
    expect(
      host.resolveJournalCheckSource({ id: alice.id, role: alice.role }, aliceFirst),
    ).toMatchObject({ ok: true });
  });

  it('keeps all links of a 600-check page working and hashes its revision once', async () => {
    let revisionCalls = 0;
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Big Page' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: {
        maxEntries: 8,
        maxPerUser: 8,
        revision: (content) => {
          revisionCalls += 1;
          return journalPageSourceRevision(content);
        },
      },
    });
    const bob = createDocument('User', { name: 'Bob', role: USER_ROLES.PLAYER });
    host.upsertDocument('User', bob, { broadcast: false });
    const page = textPage(checksMarkup(600));
    const journal = journalOf([page]);
    host.upsertDocument('JournalEntry', journal, { broadcast: false });
    revisionCalls = 0;
    const client = await joinAs(host, 'peer_bob_big', bob);
    expect(revisionCalls).toBe(1);
    const content = pageContent(client, journal.id);
    const checks = checkRefsIn(content);
    expect(checks).toHaveLength(600);
    expect(new Set(checks.map((params) => params['referenceId'])).size).toBe(600);
    expect(content).not.toContain('dc:43');
    for (const index of [0, 300, 599]) {
      expect(
        host.resolveJournalCheckSource(
          { id: bob.id, role: bob.role },
          sourceOf(journal, page, checks[index]!),
        ),
      ).toMatchObject({ ok: true });
    }
    revisionCalls = 0;
    const result = await client.refreshJournalPage(journal.id, page.id);
    expect(['unchanged', 'updated']).toContain(result.status);
    expect(revisionCalls).toBe(1);
  });

  it('restores working references after resume and after revocation while away', async () => {
    const { host, bob, journal, page } = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const pair1 = createMemoryTransportPair('peer_bob_resume');
    host.attachPeer(pair1.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: bob.name, authMethod: 'user', targetUserId: bob.id },
      pingIntervalMs: 0,
    });
    await client.connect(pair1.clientLink);
    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const oldContent = pageContent(client, journal.id);
    const oldSource = sourceOf(journal, page, checksIn(oldContent)[0]!);
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, oldSource)).toMatchObject(
      { ok: true },
    );

    host.detachPeer('peer_bob_resume');
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const pair2 = createMemoryTransportPair('peer_bob_resume');
    host.attachPeer(pair2.hostLink);
    const welcome = await client.connect(pair2.clientLink);
    expect(welcome.resumed).toBe(true);
    expect(snapshots).toBe(0);
    expect(pageContent(client, journal.id)).toBe(oldContent);

    const resumed = await client.refreshJournalPage(journal.id, page.id);
    expect(resumed.status).toBe('updated');
    const freshContent = pageContent(client, journal.id);
    const freshSource = sourceOf(journal, page, checksIn(freshContent)[0]!);
    expect(freshSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, freshSource),
    ).toMatchObject({ ok: true });
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    // Revoke rights while the player is away; resume removes the page and refresh says forbidden.
    host.detachPeer('peer_bob_resume');
    host.upsertDocument('JournalEntry', {
      ...journal,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    const pair3 = createMemoryTransportPair('peer_bob_resume');
    host.attachPeer(pair3.hostLink);
    const welcome3 = await client.connect(pair3.clientLink);
    expect(welcome3.resumed).toBe(true);
    expect(client.getDocument('JournalEntry', journal.id)).toBeNull();
    const revoked = await client.refreshJournalPage(journal.id, page.id);
    expect(revoked.status).toBe('entry-forbidden');
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, freshSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('delivers a page changed while away on resume without a full snapshot', async () => {
    const { host, bob, journal, page } = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const pair1 = createMemoryTransportPair('peer_bob_edit_away');
    host.attachPeer(pair1.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: bob.name, authMethod: 'user', targetUserId: bob.id },
      pingIntervalMs: 0,
    });
    await client.connect(pair1.clientLink);
    const oldSource = sourceOf(journal, page, checksIn(pageContent(client, journal.id))[0]!);
    host.detachPeer('peer_bob_edit_away');

    const edited = createDocument('JournalEntry', {
      ...journal,
      pages: [
        {
          ...page,
          content: '@Check[type:will|dc:46|showdc:gm]{Will}',
        } as JournalPageDocument,
      ],
    });
    host.upsertDocument('JournalEntry', edited);
    let snapshots = 0;
    client.onSnapshot(() => {
      snapshots += 1;
    });
    const pair2 = createMemoryTransportPair('peer_bob_edit_away');
    host.attachPeer(pair2.hostLink);
    const welcome = await client.connect(pair2.clientLink);
    expect(welcome.resumed).toBe(true);
    expect(snapshots).toBe(0);
    const content = pageContent(client, journal.id);
    expect(content).not.toContain('dc:46');
    expect(content).not.toContain('dc:43');
    const freshSource = sourceOf(edited, page, checksIn(content)[0]!);
    expect(freshSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, freshSource),
    ).toMatchObject({ ok: true, params: expect.objectContaining({ dc: '46' }) });
    expect(host.resolveJournalCheckSource({ id: bob.id, role: bob.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('invalidates old references and refreshes when a new session starts with the same ids', async () => {
    const first = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const client = await joinAs(first.host, 'peer_bob_session_a', first.bob);
    const oldSource = sourceOf(
      first.journal,
      first.page,
      checksIn(pageContent(client, first.journal.id))[0]!,
    );
    expect(
      first.host.resolveJournalCheckSource({ id: first.bob.id, role: first.bob.role }, oldSource),
    ).toMatchObject({ ok: true });

    const secondHost = new HostStateEngine({
      world: createDocument('World', { title: 'Journal Checks' }, { id: first.host.getWorld().id }),
      gmUser: first.gm,
      batchWindowMs: 0,
    });
    secondHost.upsertDocument('User', first.host.getDocument('User', first.bob.id)!, {
      broadcast: false,
    });
    secondHost.upsertDocument('JournalEntry', first.journal, { broadcast: false });
    const pair = createMemoryTransportPair('peer_bob_session_b');
    secondHost.attachPeer(pair.hostLink);
    await client.connect(pair.clientLink);
    expect(
      secondHost.resolveJournalCheckSource({ id: first.bob.id, role: first.bob.role }, oldSource),
    ).toEqual({ ok: false, reason: 'unavailable' });
    const refreshed = await client.refreshJournalPage(first.journal.id, first.page.id);
    expect(['updated', 'unchanged']).toContain(refreshed.status);
    const freshSource = sourceOf(
      first.journal,
      first.page,
      checksIn(pageContent(client, first.journal.id))[0]!,
    );
    expect(freshSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      secondHost.resolveJournalCheckSource({ id: first.bob.id, role: first.bob.role }, freshSource),
    ).toMatchObject({ ok: true });
  });

  it('reports deleted journals/pages and rejects malformed refresh requests', async () => {
    const { host, bob, journal, page } = await setup('@Check[type:will|dc:43|showdc:gm]{Will}');
    const client = await joinAs(host, 'peer_bob_missing', bob);
    expect((await client.refreshJournalPage('bad id', page.id)).status).toBe('invalid');
    host.upsertDocument('JournalEntry', { ...journal, pages: [] });
    expect((await client.refreshJournalPage(journal.id, page.id)).status).toBe('page-missing');
    host.deleteDocument('JournalEntry', journal.id);
    expect((await client.refreshJournalPage(journal.id, page.id)).status).toBe('entry-missing');
  });

  it('rejects malformed checkSource on check.prepare/chat.roll before the resolver runs', async () => {
    let prepared = 0;
    let previewed = 0;
    const resolver: PlayerRollResolver = {
      prepare() {
        prepared += 1;
        return { formula: '1d20', card: {} };
      },
      preview() {
        previewed += 1;
        return null;
      },
      rolled() {},
    };
    const { host, bob } = await setup(
      '@Check[type:will|dc:43|showdc:gm]{Will}',
      undefined,
      resolver,
    );
    const client = await joinAs(host, 'peer_bob_bad', bob);
    const card = {
      kind: 'check' as const,
      check: {
        action: 'statistic',
        statistic: 'will',
        link: {
          params: { type: 'will', dc: '43' },
          checkSource: { kind: 'unknown', journalEntryId: 'j', pageId: 'p', referenceId: 'r' },
        },
      },
    };
    await expect(
      client.sendCommand({
        type: 'check.prepare',
        card,
        speaker: {},
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    await expect(
      client.sendCommand({
        type: 'chat.roll',
        formula: '1d20+5',
        card,
        speaker: {},
      }),
    ).rejects.toThrow(/CHECK_UNAVAILABLE/);
    expect(previewed).toBe(0);
    expect(prepared).toBe(0);
    expect(host.listDocuments('ChatMessage')).toHaveLength(0);
  });
});
