import { describe, expect, it } from 'vitest';
import {
  CHECK_TAG,
  DEFAULT_WORLD_PERMISSIONS,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  documentCheckSourceOf,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
  type DocumentCheckSource,
  type ItemDocument,
  type UserDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine } from './index.js';
import { createMemoryTransportPair } from '../transport/index.js';

const HIDDEN_WILL = '@Check[type:will|dc:27|adjustment:-2|showdc:gm]{Will}';
const PUBLIC_REFLEX = '@Check[type:reflex|dc:15|showdc:all]{Reflex}';
const GM_ONLY_HTML =
  '<p data-visibility="gm">@Check[type:will|dc:99|showdc:gm]{Secret}</p><p>Open</p>';

const fieldText = (seed: number): string =>
  `@Check[type:will|dc:${20 + (seed % 40)}|showdc:gm]{Field ${seed}}`;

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

function sourceOf(
  content: string,
  type: string,
  origin: Parameters<typeof documentCheckSourceOf>[1],
): DocumentCheckSource {
  const source = documentCheckSourceOf(checkOf(content, type), origin);
  if (!source) throw new Error('No source');
  return source;
}

function fieldItem(id: string, seed: number): ItemDocument {
  return createDocument('Item', {
    id,
    type: 'action',
    name: `Item ${id}`,
    system: { description: fieldText(seed), quantity: 1 },
  });
}

function fieldActor(id: string, itemCount: number, ownershipUsers: Record<string, number>) {
  const items: ItemDocument[] = [];
  for (let i = 0; i < itemCount; i += 1) items.push(fieldItem(`field-${i}`, i));
  return createDocument('Actor', {
    id,
    name: `Actor ${id}`,
    type: 'npc',
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: ownershipUsers },
    system: { details: { publicNotes: 'Notes' } },
    items,
  });
}

function item(id: string, description: string, extra: Record<string, unknown> = {}): ItemDocument {
  return createDocument('Item', {
    id,
    type: 'equipment',
    name: `Item ${id}`,
    system: { description, ...extra },
  });
}

function sheetUpdateCommand(
  collection: 'Actor' | 'Item',
  id: string,
  patch: Record<string, unknown>,
) {
  return { type: 'doc.update' as const, collection, id, patch, replace: Object.keys(patch) };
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

const registrySizes = (host: HostStateEngine) => {
  const registry = (host as unknown as { hostedJournalChecks: { size: number; staleSize: number } })
    .hostedJournalChecks;
  return { size: registry.size, stale: registry.staleSize };
};

function textPage(content: string) {
  return createDocument('JournalPage', { type: 'text', name: 'Handout', content });
}

function journalOf(pages: ReturnType<typeof textPage>[]) {
  return createDocument('JournalEntry', {
    name: 'Notes',
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages,
  });
}

describe('document check registry overflow', () => {
  it.each([600, 1500])(
    'keeps a large actor usable with %i fields across snapshot, refresh, second player and reconnect',
    async (fieldCount) => {
      const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
      const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
      const second = createDocument('User', {
        id: 'second',
        name: 'Second',
        role: USER_ROLES.PLAYER,
      });
      const host = new HostStateEngine({
        world: createDocument('World', { title: 'Overflow' }),
        gmUser: gm,
        batchWindowMs: 0,
      });
      host.upsertDocument('User', owner, { broadcast: false });
      host.upsertDocument('User', second, { broadcast: false });
      const actor = fieldActor('fields', fieldCount, {
        [owner.id]: OWNERSHIP_LEVELS.OWNER,
        [second.id]: OWNERSHIP_LEVELS.OWNER,
      });
      host.upsertDocument('Actor', actor, { broadcast: false });

      const ownerClient = await joinAs(host, 'peer-owner', owner);
      const seen = ownerClient.getDocument('Actor', actor.id)!;
      expect(seen.items).toHaveLength(fieldCount);
      const firstDesc = String(seen.items[0]!.system['description']);
      const lastDesc = String(seen.items[seen.items.length - 1]!.system['description']);
      const firstSource = sourceOf(firstDesc, 'will', {
        actorId: actor.id,
        itemId: seen.items[0]!.id,
      });
      const lastSource = sourceOf(lastDesc, 'will', {
        actorId: actor.id,
        itemId: seen.items[seen.items.length - 1]!.id,
      });

      // End of the snapshot is active, the beginning was evicted by the 512 per-user bound.
      expect(registrySizes(host).size).toBeLessThanOrEqual(512);
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, lastSource),
      ).toMatchObject({ ok: true });
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, firstSource),
      ).toEqual({ ok: false, reason: 'unavailable' });

      // A second player gets own grants without sharing the first player's filtered results.
      const secondClient = await joinAs(host, 'peer-second', second);
      const secondSeen = secondClient.getDocument('Actor', actor.id)!;
      const secondLast = sourceOf(
        String(secondSeen.items[secondSeen.items.length - 1]!.system['description']),
        'will',
        { actorId: actor.id, itemId: secondSeen.items[secondSeen.items.length - 1]!.id },
      );
      expect(secondLast.referenceId).not.toBe(lastSource.referenceId);
      expect(
        host.resolveDocumentCheckSource({ id: second.id, role: second.role }, secondLast),
      ).toMatchObject({ ok: true });
      expect(
        host.resolveDocumentCheckSource({ id: second.id, role: second.role }, lastSource),
      ).toMatchObject({ ok: false });

      // Reconnect clears that user's grants; fresh snapshot references work again.
      host.detachPeer('peer-owner');
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, lastSource),
      ).toEqual({ ok: false, reason: 'unavailable' });
      const reconnected = await joinAs(host, 'peer-owner-2', owner);
      const freshActor = reconnected.getDocument('Actor', actor.id)!;
      const freshLast = sourceOf(
        String(freshActor.items[freshActor.items.length - 1]!.system['description']),
        'will',
        {
          actorId: actor.id,
          itemId: freshActor.items[freshActor.items.length - 1]!.id,
        },
      );
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, freshLast),
      ).toMatchObject({ ok: true });

      const freshFirstOld = sourceOf(String(freshActor.items[0]!.system['description']), 'will', {
        actorId: actor.id,
        itemId: freshActor.items[0]!.id,
      });
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, freshFirstOld),
      ).toEqual({ ok: false, reason: 'unavailable' });

      // Clicking an evicted reference -> targeted refresh keeps that exact source alive and the
      // refreshed document link resolves immediately (no refresh loop).
      const refreshed = await reconnected.refreshDocumentSource({
        kind: 'embedded-item',
        actorId: actor.id,
        itemId: actor.items[0]!.id,
        referenceId: freshFirstOld.referenceId,
      });
      expect(['updated', 'unchanged']).toContain(refreshed.status);
      const refreshedActor = reconnected.getDocument('Actor', actor.id)!;
      const newFirstDesc = String(refreshedActor.items[0]!.system['description']);
      expect(newFirstDesc).not.toBe(String(freshActor.items[0]!.system['description']));
      const newFirstSource = sourceOf(newFirstDesc, 'will', {
        actorId: actor.id,
        itemId: actor.items[0]!.id,
      });
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newFirstSource),
      ).toMatchObject({ ok: true });
      expect(registrySizes(host).size).toBeLessThanOrEqual(2048);
      // The refreshed document's end link is fresh and active too.
      const newLastSource = sourceOf(
        String(refreshedActor.items[refreshedActor.items.length - 1]!.system['description']),
        'will',
        { actorId: actor.id, itemId: actor.items[actor.items.length - 1]!.id },
      );
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newLastSource),
      ).toMatchObject({ ok: true });

      // Reusing the evicted reference for another refresh stays stable.
      const again = await reconnected.refreshDocumentSource({
        kind: 'embedded-item',
        actorId: actor.id,
        itemId: actor.items[0]!.id,
        referenceId: freshFirstOld.referenceId,
      });
      expect(['updated', 'unchanged']).toContain(again.status);
      const againActor = reconnected.getDocument('Actor', actor.id)!;
      const againFirst = sourceOf(String(againActor.items[0]!.system['description']), 'will', {
        actorId: actor.id,
        itemId: actor.items[0]!.id,
      });
      expect(
        host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, againFirst),
      ).toMatchObject({ ok: true });
    },
    60_000,
  );

  it('restores a refreshed source even when its reference left both the active and evicted caches', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Evicted Both' }),
      gmUser: gm,
      batchWindowMs: 0,
      journalChecks: { maxStale: 4 },
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = fieldActor('both', 520, { [owner.id]: OWNERSHIP_LEVELS.OWNER });
    host.upsertDocument('Actor', actor, { broadcast: false });
    // Other documents push the earliest evicted reference out of the bounded evicted cache too.
    host.upsertDocument(
      'Actor',
      fieldActor('other-docs', 20, { [owner.id]: OWNERSHIP_LEVELS.OWNER }),
      {
        broadcast: false,
      },
    );
    const client = await joinAs(host, 'peer-owner', owner);
    const seen = client.getDocument('Actor', actor.id)!;
    const oldSource = sourceOf(String(seen.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    // With maxStale=4 the 8 evictions of the snapshot already replaced the oldest evicted record.
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const result = await client.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: actor.id,
      itemId: actor.items[0]!.id,
      referenceId: oldSource.referenceId,
    });
    expect(result.status).toBe('updated');
    const refreshed = client.getDocument('Actor', actor.id)!;
    const newSource = sourceOf(String(refreshed.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    expect(newSource.referenceId).not.toBe(oldSource.referenceId);
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource),
    ).toMatchObject({ ok: true });

    // A new deliberate click resolves and a repeated refresh with the old reference stays stable.
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource),
    ).toMatchObject({ ok: true });
    const again = await client.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: actor.id,
      itemId: actor.items[0]!.id,
      referenceId: oldSource.referenceId,
    });
    expect(['updated', 'unchanged']).toContain(again.status);
    const againSource = sourceOf(
      String(client.getDocument('Actor', actor.id)!.items[0]!.system['description']),
      'will',
      { actorId: actor.id, itemId: actor.items[0]!.id },
    );
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, againSource),
    ).toMatchObject({ ok: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
  });

  it('restores an old reference after reconnect with a full registry', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Reconnect Full' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = fieldActor('reconnect-big', 520, { [owner.id]: OWNERSHIP_LEVELS.OWNER });
    host.upsertDocument('Actor', actor, { broadcast: false });
    const firstClient = await joinAs(host, 'peer-owner-1', owner);
    const firstSeen = firstClient.getDocument('Actor', actor.id)!;
    const oldSource = sourceOf(String(firstSeen.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    host.detachPeer('peer-owner-1');
    // Reconnect clears this user's active grants and evicted records.
    const reconnected = await joinAs(host, 'peer-owner-2', owner);
    const fresh = reconnected.getDocument('Actor', actor.id)!;
    expect(String(fresh.items[0]!.system['description'])).not.toBe(
      String(firstSeen.items[0]!.system['description']),
    );
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const result = await reconnected.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: actor.id,
      itemId: actor.items[0]!.id,
      referenceId: oldSource.referenceId,
    });
    expect(result.status).toBe('updated');
    const refreshed = reconnected.getDocument('Actor', actor.id)!;
    const newSource = sourceOf(String(refreshed.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource),
    ).toMatchObject({ ok: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
  });

  it('does not evict a just-refreshed actor source again before the refresh completes', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Priority' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = fieldActor('big', 520, { [owner.id]: OWNERSHIP_LEVELS.OWNER });
    host.upsertDocument('Actor', actor, { broadcast: false });
    const client = await joinAs(host, 'peer-owner', owner);
    const seen = client.getDocument('Actor', actor.id)!;
    const oldSource = sourceOf(String(seen.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    expect(host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, oldSource)).toEqual({
      ok: false,
      reason: 'unavailable',
    });

    const result = await client.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: actor.id,
      itemId: actor.items[0]!.id,
      referenceId: oldSource.referenceId,
    });
    expect(result.status).toBe('updated');
    const refreshed = client.getDocument('Actor', actor.id)!;
    const newSource = sourceOf(String(refreshed.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, newSource),
    ).toMatchObject({ ok: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
  });

  it('allows mutual eviction and recovery between journal pages and actor fields', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Mutual' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = fieldActor('mutual', 520, { [owner.id]: OWNERSHIP_LEVELS.OWNER });
    host.upsertDocument('Actor', actor, { broadcast: false });
    const page = textPage('@Check[type:will|dc:43|showdc:gm]{Journal}');
    const journal = journalOf([page]);
    host.upsertDocument('JournalEntry', journal, { broadcast: false });
    const client = await joinAs(host, 'peer-owner', owner);
    const journalContent = () => {
      const seen = client.getDocument('JournalEntry', journal.id)!;
      const seenPage = seen.pages[0]!;
      return seenPage.type === 'text' ? seenPage.content : '';
    };
    const journalContentBefore = journalContent();
    const params = checkOf(journalContentBefore, 'will');
    const journalSource = {
      kind: 'journal-page' as const,
      journalEntryId: journal.id,
      pageId: page.id,
      referenceId: journalCheckReferenceId(params)!,
    };
    expect(
      host.resolveJournalCheckSource({ id: owner.id, role: owner.role }, journalSource),
    ).toMatchObject({ ok: true });

    const seen = client.getDocument('Actor', actor.id)!;
    const firstSource = sourceOf(String(seen.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    await client.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: actor.id,
      itemId: actor.items[0]!.id,
      referenceId: firstSource.referenceId,
    });
    const afterActorRefresh = client.getDocument('Actor', actor.id)!;
    const restoredActor = sourceOf(
      String(afterActorRefresh.items[0]!.system['description']),
      'will',
      { actorId: actor.id, itemId: actor.items[0]!.id },
    );
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, restoredActor),
    ).toMatchObject({ ok: true });
    // Journal grant was the newest but 520 actor fields after it pushed it out.
    expect(
      host.resolveJournalCheckSource({ id: owner.id, role: owner.role }, journalSource),
    ).toEqual({ ok: false, reason: 'unavailable' });

    const refreshed = await client.refreshJournalPage(journal.id, page.id);
    expect(['updated', 'unchanged']).toContain(refreshed.status);
    const newJournalParams = checkOf(journalContent(), 'will');
    const newJournalSource = {
      kind: 'journal-page' as const,
      journalEntryId: journal.id,
      pageId: page.id,
      referenceId: journalCheckReferenceId(newJournalParams)!,
    };
    expect(
      host.resolveJournalCheckSource({ id: owner.id, role: owner.role }, newJournalSource),
    ).toMatchObject({ ok: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
  });

  it('handles journal, actor, embedded item, world item, token and token-item grants together', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'All Kinds' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const actor = createDocument('Actor', {
      id: 'all-actor',
      name: 'All Actor',
      type: 'npc',
      ownership: {
        default: OWNERSHIP_LEVELS.OBSERVER,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: fieldText(1) } },
      items: [fieldItem('embedded', 2)],
    });
    const worldItem = createDocument('Item', {
      id: 'world-kit',
      name: 'World Kit',
      type: 'equipment',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
      system: { description: fieldText(3) },
    });
    const token = createDocument('Token', {
      id: 'all-token',
      actorId: actor.id,
      actorLink: false,
      name: 'Token',
      delta: {
        system: { details: { publicNotes: fieldText(4) } },
        items: [fieldItem('token-field', 5)],
      },
    });
    const scene = createDocument('Scene', {
      id: 'all-scene',
      name: 'Scene',
      active: true,
      navigation: true,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      tokens: [token],
    });
    const page = textPage('@Check[type:will|dc:43|showdc:gm]{Journal}');
    const journal = journalOf([page]);
    host.upsertDocument('Actor', actor, { broadcast: false });
    host.upsertDocument('Item', worldItem, { broadcast: false });
    host.upsertDocument('Scene', scene, { broadcast: false });
    host.upsertDocument('JournalEntry', journal, { broadcast: false });
    const client = await joinAs(host, 'peer-owner', owner);
    const seenActor = client.getDocument('Actor', actor.id)!;
    const seenJournal = client.getDocument('JournalEntry', journal.id)!;
    const seenPage = seenJournal.pages[0]!;
    const journalParams = checkOf(seenPage.type === 'text' ? seenPage.content : '', 'will');
    const journalSource = {
      kind: 'journal-page' as const,
      journalEntryId: journal.id,
      pageId: page.id,
      referenceId: journalCheckReferenceId(journalParams)!,
    };
    const actorSource = sourceOf(
      (seenActor.system['details'] as { publicNotes: string }).publicNotes,
      'will',
      { actorId: actor.id },
    );
    const embeddedSource = sourceOf(String(seenActor.items[0]!.system['description']), 'will', {
      actorId: actor.id,
      itemId: actor.items[0]!.id,
    });
    const worldSource = sourceOf(
      String(client.getDocument('Item', worldItem.id)!.system['description']),
      'will',
      { itemId: worldItem.id },
    );
    const seenToken = client.getDocument('Scene', scene.id)!.tokens[0]!;
    const tokenSource = sourceOf(
      (
        (seenToken.delta as Record<string, unknown>)['system'] as {
          details: { publicNotes: string };
        }
      ).details.publicNotes,
      'will',
      { sceneId: scene.id, tokenId: token.id },
    );
    const tokenItemSource = sourceOf(
      String(
        ((seenToken.delta as Record<string, unknown>)['items'] as ItemDocument[])[0]!.system[
          'description'
        ],
      ),
      'will',
      { sceneId: scene.id, tokenId: token.id, itemId: 'token-field' },
    );
    const sources: Record<string, DocumentCheckSource> = {
      journalSource,
      actorSource,
      embeddedSource,
      worldSource,
      tokenSource,
      tokenItemSource,
    };
    for (const source of Object.values(sources)) {
      const result =
        source.kind === 'journal-page'
          ? host.resolveJournalCheckSource({ id: owner.id, role: owner.role }, source)
          : host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source);
      expect(result).toMatchObject({ ok: true });
    }

    // A large new actor pushes all older kinds past the 512 per-user bound.
    const big = fieldActor('big-overflow', 520, { [owner.id]: OWNERSHIP_LEVELS.OWNER });
    host.upsertDocument('Actor', big, { broadcast: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
    for (const source of Object.values(sources)) {
      const result =
        source.kind === 'journal-page'
          ? host.resolveJournalCheckSource({ id: owner.id, role: owner.role }, source)
          : host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source);
      expect(result).toMatchObject({ ok: false });
    }

    // Every kind can be restored through its targeted refresh.
    await client.refreshJournalPage(journal.id, page.id);
    const nextPage = client.getDocument('JournalEntry', journal.id)!.pages[0]!;
    const nextParams = checkOf(nextPage.type === 'text' ? nextPage.content : '', 'will');
    expect(
      host.resolveJournalCheckSource(
        { id: owner.id, role: owner.role },
        {
          kind: 'journal-page',
          journalEntryId: journal.id,
          pageId: page.id,
          referenceId: journalCheckReferenceId(nextParams)!,
        },
      ),
    ).toMatchObject({ ok: true });
    await client.refreshDocumentSource({
      kind: 'actor',
      actorId: actor.id,
      referenceId: actorSource.referenceId,
    });
    const restoredActor = client.getDocument('Actor', actor.id)!;
    expect(
      host.resolveDocumentCheckSource(
        { id: owner.id, role: owner.role },
        sourceOf((restoredActor.system['details'] as { publicNotes: string }).publicNotes, 'will', {
          actorId: actor.id,
        }),
      ),
    ).toMatchObject({ ok: true });
    await client.refreshDocumentSource({
      kind: 'item',
      itemId: worldItem.id,
      referenceId: worldSource.referenceId,
    });
    expect(
      host.resolveDocumentCheckSource(
        { id: owner.id, role: owner.role },
        sourceOf(String(client.getDocument('Item', worldItem.id)!.system['description']), 'will', {
          itemId: worldItem.id,
        }),
      ),
    ).toMatchObject({ ok: true });
    await client.refreshDocumentSource({
      kind: 'token-item',
      sceneId: scene.id,
      tokenId: token.id,
      itemId: 'token-field',
      referenceId: tokenItemSource.referenceId,
    });
    const restoredToken = client
      .getDocument('Scene', scene.id)!
      .tokens.find((entry) => entry.id === token.id)!;
    expect(
      host.resolveDocumentCheckSource(
        { id: owner.id, role: owner.role },
        sourceOf(
          String(
            ((restoredToken.delta as Record<string, unknown>)['items'] as ItemDocument[])[0]!
              .system['description'],
          ),
          'will',
          { sceneId: scene.id, tokenId: token.id, itemId: 'token-field' },
        ),
      ),
    ).toMatchObject({ ok: true });
    expect(registrySizes(host).size).toBeLessThanOrEqual(512);
  }, 60_000);

  it('stays bounded with six users owning large documents', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Six Users' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    const players = Array.from({ length: 6 }, (_, i) =>
      createDocument('User', { id: `p-${i}`, name: `P${i}`, role: USER_ROLES.PLAYER }),
    );
    for (const player of players) host.upsertDocument('User', player, { broadcast: false });
    for (let i = 0; i < players.length; i += 1) {
      const actor = fieldActor(`u-${i}`, 450, { [`p-${i}`]: OWNERSHIP_LEVELS.OWNER });
      host.upsertDocument('Actor', actor, { broadcast: false });
    }
    const clients: ClientStateEngine[] = [];
    for (let i = 0; i < players.length; i += 1) {
      clients.push(await joinAs(host, `peer-${i}`, players[i]!));
    }
    expect(registrySizes(host).size).toBeLessThanOrEqual(2048);
    // The last user's last field is alive; the first user's first field was globally evicted.
    const lastClient = clients[5]!;
    const lastActor = lastClient.getDocument('Actor', 'u-5')!;
    const lastSource = sourceOf(
      String(lastActor.items[lastActor.items.length - 1]!.system['description']),
      'will',
      { actorId: 'u-5', itemId: lastActor.items[lastActor.items.length - 1]!.id },
    );
    expect(
      host.resolveDocumentCheckSource({ id: 'p-5', role: USER_ROLES.PLAYER }, lastSource),
    ).toMatchObject({ ok: true });
    const firstClient = clients[0]!;
    const firstActor = firstClient.getDocument('Actor', 'u-0')!;
    const firstSource = sourceOf(String(firstActor.items[0]!.system['description']), 'will', {
      actorId: 'u-0',
      itemId: firstActor.items[0]!.id,
    });
    expect(
      host.resolveDocumentCheckSource({ id: 'p-0', role: USER_ROLES.PLAYER }, firstSource),
    ).toMatchObject({ ok: false });
    const restored = await firstClient.refreshDocumentSource({
      kind: 'embedded-item',
      actorId: 'u-0',
      itemId: 'field-0',
      referenceId: firstSource.referenceId,
    });
    expect(['updated', 'unchanged']).toContain(restored.status);
    const refreshedActor = firstClient.getDocument('Actor', 'u-0')!;
    const refreshedSource = sourceOf(
      String(refreshedActor.items[0]!.system['description']),
      'will',
      { actorId: 'u-0', itemId: 'field-0' },
    );
    expect(
      host.resolveDocumentCheckSource({ id: 'p-0', role: USER_ROLES.PLAYER }, refreshedSource),
    ).toMatchObject({ ok: true });
  }, 60_000);
});

describe('document integrity', () => {
  async function integritySetup() {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const other = createDocument('User', { id: 'other', name: 'Other', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Integrity' }),
      gmUser: gm,
      batchWindowMs: 0,
      permissions: {
        ...DEFAULT_WORLD_PERMISSIONS,
        actorCreate: [USER_ROLES.PLAYER],
        itemCreate: [USER_ROLES.PLAYER],
      },
      rollResolver: {
        prepare: () => ({ formula: '1d20', card: {} }),
        rolled: () => undefined,
        transferItem: () => null,
      },
    });
    host.upsertDocument('User', owner, { broadcast: false });
    host.upsertDocument('User', other, { broadcast: false });
    const protectedItem = item('protected', `Protected ${HIDDEN_WILL} ${GM_ONLY_HTML}`, {
      quantity: 5,
      containerId: null,
    });
    const ordinary = item('ordinary', 'Ordinary item', { quantity: 1, containerId: null });
    const publicItem = item('public', `Public ${PUBLIC_REFLEX}`, { quantity: 1 });
    const actor = createDocument('Actor', {
      id: 'hero',
      name: 'Hero',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
      system: {
        details: { publicNotes: `Notes ${HIDDEN_WILL} ${PUBLIC_REFLEX}`, description: 'Desc' },
        attributes: { hp: { value: 20, max: 20, temp: 0, details: '' } },
      },
      items: [protectedItem, ordinary, publicItem],
    });
    const otherItem = item('other-item', `Other ${HIDDEN_WILL}`);
    const otherActor = createDocument('Actor', {
      id: 'other-actor',
      name: 'Other Actor',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [other.id]: OWNERSHIP_LEVELS.OWNER } },
      system: { details: { publicNotes: 'Other notes', description: 'Other' } },
      items: [otherItem],
    });
    host.upsertDocument('Actor', actor, { broadcast: false });
    host.upsertDocument('Actor', otherActor, { broadcast: false });
    const ownerClient = await joinAs(host, 'peer-owner', owner);
    const otherClient = await joinAs(host, 'peer-other', other);
    return { gm, owner, other, host, actor, otherActor, ownerClient, otherClient };
  }

  it('updates HP and quantity together and protects only edited rich text', async () => {
    const { host, actor, ownerClient } = await integritySetup();
    const seen = ownerClient.getDocument('Actor', actor.id)!;
    const items = seen.items.map((entry) =>
      entry.id === 'protected'
        ? {
            ...entry,
            system: {
              ...entry.system,
              quantity: 3,
              description: `${String(entry.system['description'])} edited`,
            },
          }
        : entry,
    );
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        system: {
          ...seen.system,
          attributes: { hp: { value: 12, max: 20, temp: 0, details: '' } },
        },
        items,
      }),
    );
    const stored = host.getDocument('Actor', actor.id)!;
    expect((stored.system['attributes'] as { hp: { value: number } }).hp.value).toBe(12);
    const storedProtected = stored.items.find((entry) => entry.id === 'protected')!;
    expect(storedProtected.system['quantity']).toBe(3);
    expect(String(storedProtected.system['description'])).toContain('dc:27');
    expect(String(storedProtected.system['description'])).not.toContain('edited');
    expect(JSON.stringify(stored)).not.toContain('#j:');
    expect(JSON.stringify(stored)).not.toContain('jref');
    expect(result?.protectedFields ?? []).not.toContain('system.details.publicNotes');
  });

  it('renames an item while keeping a protected description and allows editing a public one', async () => {
    const { host, actor, ownerClient } = await integritySetup();
    const seen = ownerClient.getDocument('Actor', actor.id)!;
    const protectedItem = seen.items.find((entry) => entry.id === 'protected')!;
    const renamed = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        items: seen.items.map((entry) =>
          entry.id === 'protected' ? { ...entry, name: 'Renamed' } : entry,
        ),
      }),
    );
    expect(renamed?.protectedFields).toBeUndefined();
    expect(host.getDocument('Actor', actor.id)!.items.find((i) => i.id === 'protected')!.name).toBe(
      'Renamed',
    );
    expect(
      String(
        host.getDocument('Actor', actor.id)!.items.find((i) => i.id === 'protected')!.system[
          'description'
        ],
      ),
    ).toContain('dc:27');
    expect(String(protectedItem.system['description'])).not.toContain('dc:27');

    const blocked = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        items: seen.items.map((entry) =>
          entry.id === 'protected'
            ? {
                ...entry,
                name: 'Renamed',
                system: {
                  ...entry.system,
                  description: `${String(entry.system['description'])} edited`,
                },
              }
            : entry,
        ),
      }),
    );
    expect(blocked?.protectedFields).toContain('system.description');
    const publicSeen = seen.items.find((entry) => entry.id === 'public')!;
    const publicEdited = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        items: seen.items.map((entry) =>
          entry.id === 'public'
            ? {
                ...entry,
                system: {
                  ...entry.system,
                  description: `Edited ${String(publicSeen.system['description'])}`,
                },
              }
            : entry,
        ),
      }),
    );
    expect(publicEdited?.protectedFields ?? []).not.toContain('system.description');
    const storedPublic = host
      .getDocument('Actor', actor.id)!
      .items.find((entry) => entry.id === 'public')!;
    expect(String(storedPublic.system['description'])).toContain('Edited ');
    expect(String(storedPublic.system['description'])).toContain('dc:15');
    expect(String(storedPublic.system['description'])).not.toContain('jref');
  });

  it('deletes an ordinary item next to a protected sibling without losing its hidden check', async () => {
    const { host, actor, ownerClient } = await integritySetup();
    const seen = ownerClient.getDocument('Actor', actor.id)!;
    const kept = seen.items.filter((entry) => entry.id !== 'ordinary');
    await ownerClient.sendCommand(sheetUpdateCommand('Actor', actor.id, { items: kept }));
    const stored = host.getDocument('Actor', actor.id)!;
    expect(stored.items.map((entry) => entry.id)).toEqual(['protected', 'public']);
    const protectedStored = stored.items.find((entry) => entry.id === 'protected')!;
    expect(String(protectedStored.system['description'])).toContain('dc:27');
    expect(String(protectedStored.system['description'])).toContain('Open');
    expect(JSON.stringify(stored)).not.toContain('#j:');
    expect(JSON.stringify(stored)).not.toContain('jref');
    const clientItems = ownerClient.getDocument('Actor', actor.id)!.items;
    expect(clientItems.map((entry) => entry.id)).toEqual(['protected', 'public']);
  });

  it('preserves checks through sorting, container moves, split and merge', async () => {
    const { owner, other, host, actor, otherActor, ownerClient, otherClient } =
      await integritySetup();
    const seen = ownerClient.getDocument('Actor', actor.id)!;
    // Sorting inventory: reverse order.
    const reversed = [...seen.items].reverse();
    await ownerClient.sendCommand(sheetUpdateCommand('Actor', actor.id, { items: reversed }));
    const clientAfterSort = ownerClient.getDocument('Actor', actor.id)!;
    expect(clientAfterSort.items.map((entry) => entry.id)).toEqual([
      'public',
      'ordinary',
      'protected',
    ]);
    expect(host.getDocument('Actor', actor.id)!.items.map((entry) => entry.id)).toEqual([
      'public',
      'ordinary',
      'protected',
    ]);

    // Move into a container.
    const sorted = ownerClient.getDocument('Actor', actor.id)!;
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: sorted.items.map((entry) =>
          entry.id === 'protected'
            ? { ...entry, system: { ...entry.system, containerId: 'bag-1' } }
            : entry,
        ),
      }),
    );
    expect(
      host.getDocument('Actor', actor.id)!.items.find((entry) => entry.id === 'protected')!.system[
        'containerId'
      ],
    ).toBe('bag-1');

    // Split stack: reduce source quantity and add a filtered copy under a new id.
    const beforeSplit = ownerClient.getDocument('Actor', actor.id)!;
    const stack = beforeSplit.items.find((entry) => entry.id === 'protected')!;
    const splitCopy = { ...stack, id: 'protected-copy', name: 'Split stack' };
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: [
          ...beforeSplit.items.map((entry) =>
            entry.id === 'protected'
              ? { ...entry, system: { ...entry.system, quantity: 2 } }
              : entry,
          ),
          splitCopy,
        ],
      }),
    );
    let stored = host.getDocument('Actor', actor.id)!;
    const copy = stored.items.find((entry) => entry.id === 'protected-copy')!;
    expect(String(copy.system['description'])).toContain('dc:27');
    expect(JSON.stringify(stored)).not.toContain('#j:');
    expect(JSON.stringify(stored)).not.toContain('jref');
    expect(stored.items.find((entry) => entry.id === 'protected')!.system['quantity']).toBe(2);

    // Merge stacks: remove the copy and restore quantity.
    const beforeMerge = ownerClient.getDocument('Actor', actor.id)!;
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: beforeMerge.items
          .filter((entry) => entry.id !== 'protected-copy')
          .map((entry) =>
            entry.id === 'protected'
              ? { ...entry, system: { ...entry.system, quantity: 5 } }
              : entry,
          ),
      }),
    );
    stored = host.getDocument('Actor', actor.id)!;
    expect(stored.items.some((entry) => entry.id === 'protected-copy')).toBe(false);
    expect(stored.items.find((entry) => entry.id === 'protected')!.system['quantity']).toBe(5);
    expect(
      String(stored.items.find((entry) => entry.id === 'protected')!.system['description']),
    ).toContain('dc:27');

    // Transfer an item to another actor of the same player keeps the hidden check.
    const hero2Actor = createDocument('Actor', {
      id: 'hero-2',
      name: 'Hero 2',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Second', description: 'Second' } },
      items: [],
    });
    host.upsertDocument('Actor', hero2Actor);
    const sourceItemsNow = ownerClient.getDocument('Actor', actor.id)!.items;
    const transferred = sourceItemsNow.find((entry) => entry.id === 'protected')!;
    // The host first confirms the transfer operation, then the filtered copies move.
    await ownerClient.sendCommand({
      type: 'item.transfer',
      transfer: {
        from: { actorId: actor.id },
        to: { actorId: hero2Actor.id },
        itemId: 'protected',
        quantity: 1,
      },
    });
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: sourceItemsNow.filter((entry) => entry.id !== 'protected'),
      }),
    );
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', hero2Actor.id, { items: [transferred] }),
    );
    const target = host.getDocument('Actor', hero2Actor.id)!;
    expect(String(target.items[0]!.system['description'])).toContain('dc:27');
    expect(JSON.stringify(target)).not.toContain('#j:');
    expect(JSON.stringify(target)).not.toContain('jref');

    // GM move to another player's character preserves the original host text and sends the new
    // owner only filtered check references.
    const hostTarget = host.getDocument('Actor', otherActor.id)!;
    const movedToOther = {
      ...target.items[0]!,
      id: 'moved-to-other',
    };
    host.upsertDocument('Actor', {
      ...hostTarget,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [other.id]: OWNERSHIP_LEVELS.OWNER } },
      items: [...hostTarget.items, movedToOther],
    });
    const storedHost = host.getDocument('Actor', otherActor.id)!;
    const movedStored = storedHost.items.find((entry) => entry.id === 'moved-to-other')!;
    expect(String(movedStored.system['description'])).toContain('dc:27');
    expect(JSON.stringify(storedHost)).not.toContain('#j:');
    expect(JSON.stringify(storedHost)).not.toContain('jref');
    const otherSeenTarget = otherClient
      .getDocument('Actor', otherActor.id)!
      .items.find((entry) => entry.id === 'moved-to-other')!;
    expect(String(otherSeenTarget.system['description'])).not.toContain('dc:27');
    expect(String(otherSeenTarget.system['description'])).toContain('#j:');
  });

  it('does not carry another user references or restore hidden text into an unrelated document', async () => {
    const { host, owner, other, actor, otherActor, ownerClient, otherClient } =
      await integritySetup();
    const otherSeen = otherClient.getDocument('Actor', otherActor.id)!;
    const otherFiltered = String(otherSeen.items[0]!.system['description']);
    expect(otherFiltered).not.toContain('dc:27');
    expect(otherFiltered).toContain('#j:');
    const ownerSeen = ownerClient.getDocument('Actor', actor.id)!;
    const pastedFromOther = {
      ...ownerSeen.items[0]!,
      id: 'pasted-other',
      name: 'Pasted other',
      system: { ...ownerSeen.items[0]!.system, description: otherFiltered },
    };
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: [...ownerSeen.items, pastedFromOther],
      }),
    );
    const storedPasted = host
      .getDocument('Actor', actor.id)!
      .items.find((entry) => entry.id === 'pasted-other')!;
    expect(String(storedPasted.system['description'])).not.toContain('#j:');
    expect(String(storedPasted.system['description'])).not.toContain('jref');
    expect(String(storedPasted.system['description'])).not.toContain('dc:27');

    // Copying the whole filtered field of another actor's document into a new actor must not
    // restore that document's hidden secrets.
    const ownerNotes = (ownerSeen.system['details'] as { publicNotes: string }).publicNotes;
    const forgedActor = createDocument('Actor', {
      id: 'forged-actor',
      name: 'Forged',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [owner.id]: OWNERSHIP_LEVELS.OWNER } },
      system: { details: { publicNotes: ownerNotes, description: 'Forged' } },
      items: [],
    });
    await ownerClient.sendCommand({
      type: 'doc.create',
      collection: 'Actor',
      data: forgedActor as unknown as Record<string, unknown>,
    });
    const storedForged = host.listDocuments('Actor').find((entry) => entry.name === 'Forged');
    expect(storedForged).toBeDefined();
    if (storedForged) {
      const forgedNotes = (storedForged.system['details'] as { publicNotes: string }).publicNotes;
      expect(forgedNotes).not.toContain('#j:');
      expect(forgedNotes).not.toContain('jref');
      expect(forgedNotes).not.toContain('dc:27');
      expect(forgedNotes).not.toContain('Secret');
    }
    // The source actor still has its hidden original for the GM.
    expect(
      (host.getDocument('Actor', actor.id)!.system['details'] as { publicNotes: string })
        .publicNotes,
    ).toContain('dc:27');

    // Another user's source resolves only for that user.
    const otherSource = sourceOf(otherFiltered, 'will', {
      actorId: otherActor.id,
      itemId: otherActor.items[0]!.id,
    });
    expect(
      host.resolveDocumentCheckSource({ id: other.id, role: other.role }, otherSource),
    ).toMatchObject({ ok: true });
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, otherSource),
    ).toMatchObject({ ok: false });
  });

  it('player HP save and token rotation do not lock or rewrite untouched protected text', async () => {
    const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
    const owner = createDocument('User', { id: 'owner', name: 'Owner', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Hot Path' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', owner, { broadcast: false });
    const guardedItem = item('guarded', `Guarded ${HIDDEN_WILL} ${GM_ONLY_HTML}`, { quantity: 1 });
    const actor = createDocument('Actor', {
      id: 'token-hero',
      name: 'Token Hero',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: {
        details: { publicNotes: `Notes ${HIDDEN_WILL} ${GM_ONLY_HTML}`, description: 'Desc' },
        attributes: { hp: { value: 30, max: 30, temp: 0, details: '' } },
      },
      items: [guardedItem],
    });
    const token = createDocument('Token', {
      id: 'unlinked',
      actorId: actor.id,
      actorLink: false,
      name: 'Unlinked',
      x: 0,
      y: 0,
      delta: { system: { details: { publicNotes: `Delta ${HIDDEN_WILL}` } }, items: [] },
    });
    const scene = createDocument('Scene', {
      id: 'scene-hot',
      name: 'Scene',
      active: true,
      navigation: true,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      tokens: [token],
    });
    host.upsertDocument('Actor', actor, { broadcast: false });
    host.upsertDocument('Scene', scene, { broadcast: false });
    const client = await joinAs(host, 'peer-hot', owner);

    const seenActor = client.getDocument('Actor', actor.id)!;
    const hpResult = await client.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', actor.id, {
        system: {
          ...seenActor.system,
          attributes: { hp: { value: 17, max: 30, temp: 0, details: '' } },
        },
      }),
    );
    expect(hpResult?.protectedFields).toBeUndefined();
    const storedActor = host.getDocument('Actor', actor.id)!;
    expect((storedActor.system['attributes'] as { hp: { value: number } }).hp.value).toBe(17);
    expect((storedActor.system['details'] as { publicNotes: string }).publicNotes).toContain(
      'dc:27',
    );
    expect(JSON.stringify(storedActor)).not.toContain('#j:');
    expect(JSON.stringify(storedActor)).not.toContain('jref');
    expect(JSON.stringify(storedActor)).toContain('Secret');

    const seenToken = client
      .getDocument('Scene', scene.id)!
      .tokens.find((entry) => entry.id === token.id)!;
    const deltaSystem = (seenToken.delta as Record<string, unknown>)['system'] as {
      details: { publicNotes: string };
    };
    const tokenSource = sourceOf(deltaSystem.details.publicNotes, 'will', {
      sceneId: scene.id,
      tokenId: token.id,
    });
    const rotateResult = await client.sendCommand<{ protectedFields?: string[] }>({
      type: 'token.update',
      sceneId: scene.id,
      tokenId: token.id,
      patch: { rotation: 45 },
    });
    expect(rotateResult?.protectedFields).toBeUndefined();
    const storedToken = host
      .getDocument('Scene', scene.id)!
      .tokens.find((entry) => entry.id === token.id)!;
    expect(storedToken.rotation).toBe(45);
    expect(
      (
        (storedToken.delta as Record<string, unknown>)['system'] as {
          details: { publicNotes: string };
        }
      ).details.publicNotes,
    ).toContain('dc:27');
    expect(JSON.stringify(storedToken)).not.toContain('#j:');
    expect(
      host.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, tokenSource),
    ).toMatchObject({ ok: true });
  });

  it('restores the current hidden check instead of a stale revision on item transfer', async () => {
    const { host, owner, actor, ownerClient } = await integritySetup();
    const opened = ownerClient.getDocument('Actor', actor.id)!;
    const staleItem = structuredClone(opened.items.find((entry) => entry.id === 'protected')!);
    const hostActor = host.getDocument('Actor', actor.id)!;
    const updatedDescription = `Protected ${HIDDEN_WILL.replace('dc:27', 'dc:41')} ${GM_ONLY_HTML}`;
    host.upsertDocument('Actor', {
      ...hostActor,
      items: hostActor.items.map((entry) =>
        entry.id === 'protected'
          ? { ...entry, system: { ...entry.system, description: updatedDescription } }
          : entry,
      ),
    });
    const hero2 = createDocument('Actor', {
      id: 'stale-hero-2',
      name: 'Stale Hero 2',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Second', description: 'Second' } },
      items: [],
    });
    host.upsertDocument('Actor', hero2);
    await ownerClient.sendCommand(sheetUpdateCommand('Actor', hero2.id, { items: [staleItem] }));
    const stored = host.getDocument('Actor', hero2.id)!;
    const description = String(stored.items[0]!.system['description']);
    expect(description).toContain('dc:41');
    expect(description).not.toContain('dc:27');
    expect(description).not.toContain('#j:');
    expect(description).not.toContain('jref');
  });

  it('restores a changed hidden HTML block when a stale item is duplicated', async () => {
    const { host, actor, ownerClient } = await integritySetup();
    const opened = ownerClient.getDocument('Actor', actor.id)!;
    const staleItem = structuredClone(opened.items.find((entry) => entry.id === 'protected')!);
    const hostActor = host.getDocument('Actor', actor.id)!;
    const updatedSecret =
      '<p data-visibility="gm">@Check[type:will|dc:88|showdc:gm]{Updated secret}</p><p>Open</p>';
    host.upsertDocument('Actor', {
      ...hostActor,
      items: hostActor.items.map((entry) =>
        entry.id === 'protected'
          ? {
              ...entry,
              system: {
                ...entry.system,
                description: `Protected ${HIDDEN_WILL} ${updatedSecret}`,
              },
            }
          : entry,
      ),
    });
    const current = ownerClient.getDocument('Actor', actor.id)!;
    const duplicate = { ...staleItem, id: 'protected-dup', name: 'Duplicate' };
    await ownerClient.sendCommand(
      sheetUpdateCommand('Actor', actor.id, {
        items: [...current.items, duplicate],
      }),
    );
    const stored = host.getDocument('Actor', actor.id)!;
    const description = String(
      stored.items.find((entry) => entry.id === 'protected-dup')!.system['description'],
    );
    expect(description).toContain('dc:88');
    expect(description).toContain('Updated secret');
    expect(description).not.toContain('dc:99');
    expect(description).not.toContain('#j:');
    expect(description).not.toContain('jref');
  });

  it('does not restore hidden text after the source permissions are revoked', async () => {
    const { host, owner, actor, ownerClient } = await integritySetup();
    const opened = ownerClient.getDocument('Actor', actor.id)!;
    const staleItem = structuredClone(opened.items.find((entry) => entry.id === 'protected')!);
    const hostActor = host.getDocument('Actor', actor.id)!;
    host.upsertDocument('Actor', {
      ...hostActor,
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    });
    const receiver = createDocument('Actor', {
      id: 'revoked-hero-2',
      name: 'Revoked Hero 2',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Second', description: 'Second' } },
      items: [],
    });
    host.upsertDocument('Actor', receiver);
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', receiver.id, {
        items: [{ ...staleItem, id: 'revoked-copy' }],
      }),
    );
    const stored = host.getDocument('Actor', receiver.id)!;
    expect(stored.items).toHaveLength(1);
    const description = String(stored.items[0]!.system['description']);
    expect(description).not.toContain('dc:27');
    expect(description).not.toContain('Secret');
    expect(description).not.toContain('#j:');
    expect(description).not.toContain('jref');
    expect(result?.protectedFields).toContain('system.description');
  });

  it('does not restore a deleted item from an arbitrary client update', async () => {
    const { host, owner, actor, ownerClient } = await integritySetup();
    const opened = ownerClient.getDocument('Actor', actor.id)!;
    const staleItem = structuredClone(opened.items.find((entry) => entry.id === 'protected')!);
    const hostActor = host.getDocument('Actor', actor.id)!;
    // The GM deletes the original item without any transfer operation.
    host.upsertDocument('Actor', {
      ...hostActor,
      items: hostActor.items.filter((entry) => entry.id !== 'protected'),
    });
    const receiver = createDocument('Actor', {
      id: 'deleted-hero-2',
      name: 'Deleted Hero 2',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Second', description: 'Second' } },
      items: [],
    });
    host.upsertDocument('Actor', receiver);
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', receiver.id, {
        items: [{ ...staleItem, id: 'resurrected-copy' }],
      }),
    );
    const stored = host.getDocument('Actor', receiver.id)!;
    expect(stored.items).toHaveLength(1);
    const description = String(stored.items[0]!.system['description']);
    expect(description).not.toContain('dc:27');
    expect(description).not.toContain('Secret');
    expect(description).not.toContain('#j:');
    expect(description).not.toContain('jref');
    expect(result?.protectedFields).toContain('system.description');

    // A world item deleted normally must not have its hidden text restored into a new item.
    const worldItem = item('world-protected', `World ${HIDDEN_WILL} ${GM_ONLY_HTML}`);
    host.upsertDocument('Item', {
      ...worldItem,
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
    });
    const seenWorld = ownerClient.getDocument('Item', worldItem.id)!;
    const staleWorldDescription = String(seenWorld.system['description']);
    await ownerClient.sendCommand({ type: 'doc.delete', collection: 'Item', id: worldItem.id });
    expect(host.getDocument('Item', worldItem.id)).toBeNull();
    await ownerClient.sendCommand({
      type: 'doc.create',
      collection: 'Item',
      data: {
        name: 'Copied after delete',
        type: 'equipment',
        system: { description: staleWorldDescription },
      },
    });
    const copied = host
      .listDocuments('Item')
      .find((entry) => entry.name === 'Copied after delete')!;
    const copiedDescription = String(copied.system['description']);
    expect(copiedDescription).not.toContain('dc:27');
    expect(copiedDescription).not.toContain('Secret');
    expect(copiedDescription).not.toContain('#j:');
    expect(copiedDescription).not.toContain('jref');
  });

  it('keeps the item and notifies the user when a safe transfer cannot restore hidden text', async () => {
    const { host, owner, actor, ownerClient } = await integritySetup();
    const opened = ownerClient.getDocument('Actor', actor.id)!;
    const staleItem = structuredClone(opened.items.find((entry) => entry.id === 'protected')!);
    const hostActor = host.getDocument('Actor', actor.id)!;
    host.upsertDocument('Actor', {
      ...hostActor,
      items: hostActor.items.map((entry) =>
        entry.id === 'protected'
          ? {
              ...entry,
              system: {
                ...entry.system,
                description: `Protected changed by GM ${HIDDEN_WILL} ${GM_ONLY_HTML}`,
              },
            }
          : entry,
      ),
    });
    const receiver = createDocument('Actor', {
      id: 'unsafe-hero-2',
      name: 'Unsafe Hero 2',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Second', description: 'Second' } },
      items: [],
    });
    host.upsertDocument('Actor', receiver);
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', receiver.id, {
        items: [{ ...staleItem, id: 'unsafe-copy', name: 'Unsafe copy' }],
      }),
    );
    const stored = host.getDocument('Actor', receiver.id)!;
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0]!.name).toBe('Unsafe copy');
    const description = String(stored.items[0]!.system['description']);
    expect(description).not.toContain('dc:27');
    expect(description).not.toContain('Protected changed by GM');
    expect(description).not.toContain('#j:');
    expect(description).not.toContain('jref');
    expect(result?.protectedFields).toContain('system.description');
  });

  it('preserves duplicate item ids, order, deletions, additions and nested items in the item guard', async () => {
    const { host, owner, ownerClient } = await integritySetup();
    const nestedA = item('nested', `Nested A ${HIDDEN_WILL}`);
    const nestedB = item('nested', 'Nested B plain');
    const nestedC = item('nested', `Nested C ${HIDDEN_WILL.replace('dc:27', 'dc:33')}`);
    const nestedD = item('nested', 'Nested D plain');
    const dupA = item('dup', `Dup A ${HIDDEN_WILL}`, {
      quantity: 1,
      subitems: [nestedA, nestedB],
    });
    const unique = item('uniq', 'Unique item', { quantity: 2 });
    const dupB = item('dup', `Dup B ${HIDDEN_WILL.replace('dc:27', 'dc:31')}`, {
      quantity: 3,
      subitems: [nestedC, nestedD],
    });
    const dupesActor = createDocument('Actor', {
      id: 'dupes',
      name: 'Dupes',
      type: 'character',
      ownership: {
        default: OWNERSHIP_LEVELS.NONE,
        users: { [owner.id]: OWNERSHIP_LEVELS.OWNER },
      },
      system: { details: { publicNotes: 'Dupes notes', description: 'Dupes' } },
      items: [dupA, unique, dupB],
    });
    host.upsertDocument('Actor', dupesActor);
    const seen = ownerClient.getDocument('Actor', dupesActor.id)!;
    expect(seen.items.map((entry) => entry.id)).toEqual(['dup', 'uniq', 'dup']);
    const seenDupA = structuredClone(seen.items[0]!);
    const seenUnique = structuredClone(seen.items[1]!);
    const seenDupB = structuredClone(seen.items[2]!);
    const newDup = {
      ...item('dup', 'Brand new duplicate', { quantity: 7 }),
      name: 'Brand new duplicate',
    };
    const newNested = item('nested', 'Brand new nested', { quantity: 1 });
    const incomingFirstDup = {
      ...seenDupA,
      name: 'First duplicate slot',
      system: {
        ...seenDupA.system,
        subitems: [
          ...(Array.isArray(seenDupA.system['subitems'])
            ? (seenDupA.system['subitems'] as ItemDocument[])
            : []),
          newNested,
        ],
      },
    };
    const incoming = [
      { ...seenUnique, system: { ...seenUnique.system, quantity: 9 } },
      incomingFirstDup,
      { ...seenDupB, name: 'Second duplicate slot' },
      newDup,
    ];
    const result = await ownerClient.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdateCommand('Actor', dupesActor.id, { items: incoming }),
    );
    expect(result?.protectedFields ?? []).not.toContain('system.description');
    const stored = host.getDocument('Actor', dupesActor.id)!;
    expect(stored.items.map((entry) => entry.name)).toEqual([
      'Item uniq',
      'First duplicate slot',
      'Second duplicate slot',
      'Brand new duplicate',
    ]);
    expect(stored.items.map((entry) => entry.id)).toEqual(['uniq', 'dup', 'dup', 'dup']);
    expect(stored.items[0]!.system['quantity']).toBe(9);
    expect(String(stored.items[1]!.system['description'])).toContain('Dup A');
    expect(String(stored.items[1]!.system['description'])).toContain('dc:27');
    expect(String(stored.items[2]!.system['description'])).toContain('Dup B');
    expect(String(stored.items[2]!.system['description'])).toContain('dc:31');
    expect(String(stored.items[3]!.system['description'])).toBe('Brand new duplicate');
    expect(stored.items[3]!.system['quantity']).toBe(7);
    const storedFirstSubitems = stored.items[1]!.system['subitems'] as ItemDocument[];
    expect(storedFirstSubitems.map((entry) => entry.system['description'])).toEqual([
      `Nested A ${HIDDEN_WILL}`,
      'Nested B plain',
      'Brand new nested',
    ]);
    expect(JSON.stringify(stored)).not.toContain('#j:');
    expect(JSON.stringify(stored)).not.toContain('jref');

    // Deleting and reordering one duplicate keeps nth-per-id matching and the requested order.
    const reordered = [
      structuredClone(stored.items[2]!),
      structuredClone(stored.items[1]!),
      structuredClone(stored.items[0]!),
    ];
    await ownerClient.sendCommand(sheetUpdateCommand('Actor', dupesActor.id, { items: reordered }));
    const afterDelete = host.getDocument('Actor', dupesActor.id)!;
    expect(afterDelete.items.map((entry) => entry.id)).toEqual(['dup', 'dup', 'uniq']);
    expect(String(afterDelete.items[0]!.system['description'])).toContain('Dup A');
    expect(String(afterDelete.items[1]!.system['description'])).toContain('Dup B');
    expect(afterDelete.items[2]!.system['quantity']).toBe(9);
  });

  it('preserves documents through export/import and world reload', async () => {
    const { gm, owner, host, actor } = await integritySetup();
    const exported: Array<{ collection: string; doc: unknown }> = [];
    for (const collection of [
      'World',
      'User',
      'Actor',
      'Item',
      'Scene',
      'JournalEntry',
      'Combat',
    ] as const) {
      for (const doc of host.listDocuments(collection)) exported.push({ collection, doc });
    }
    const serialized = JSON.stringify(exported);
    expect(serialized).not.toContain('#j:');
    expect(serialized).not.toContain('jref');
    expect(serialized).toContain('dc:27');
    expect(serialized).toContain('Secret');

    // Reload into a fresh host (same documents, new session references).
    const reloadedHost = new HostStateEngine({
      world: createDocument('World', { title: 'Reloaded' }),
      gmUser: gm,
      batchWindowMs: 0,
    });
    const parsed = JSON.parse(serialized) as Array<{ collection: string; doc: { id: string } }>;
    for (const entry of parsed) {
      if (entry.collection === 'World' || entry.collection === 'User') continue;
      reloadedHost.upsertDocument(entry.collection as never, entry.doc as never, {
        broadcast: false,
      });
    }
    reloadedHost.upsertDocument('User', owner, { broadcast: false });
    const gmActor = reloadedHost.getDocument('Actor', actor.id)!;
    expect((gmActor.system['details'] as { publicNotes: string }).publicNotes).toContain('dc:27');
    const client = await joinAs(reloadedHost, 'peer-reloaded', owner);
    const seen = client.getDocument('Actor', actor.id)!;
    const notes = (seen.system['details'] as { publicNotes: string }).publicNotes;
    expect(notes).not.toContain('dc:27');
    expect(notes).not.toContain('Secret');
    const source = sourceOf(notes, 'will', { actorId: actor.id });
    expect(
      reloadedHost.resolveDocumentCheckSource({ id: owner.id, role: owner.role }, source),
    ).toMatchObject({ ok: true });
    expect(JSON.stringify(reloadedHost.getDocument('Actor', actor.id))).not.toContain('#j:');
  });
});
