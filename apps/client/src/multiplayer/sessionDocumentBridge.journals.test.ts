import { describe, expect, it } from 'vitest';
import {
  CHECK_TAG,
  ChatController,
  CombatTrackerEngine,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  journalCheckReferenceId,
  parseLinkParams,
  splitCheckParams,
  type ActorDocument,
  type JournalEntryDocument,
  type JournalPageDocument,
  type UserDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import { bindClientDocuments, type SessionDocumentSink } from './sessionDocumentBridge';

function sink() {
  const state = {
    actors: [] as ActorDocument[],
    users: [] as UserDocument[],
    journals: [] as JournalEntryDocument[],
  };
  const chat = new ChatController();
  const tracker = new CombatTrackerEngine();
  const value: SessionDocumentSink = {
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
    combats: { tracker, onRemote: () => {} },
    journals: {
      apply: (next) => {
        state.journals = [...next];
      },
    },
    onChanged: () => {},
  };
  return { state, sink: value };
}

function checkParams(content: string): Record<string, string> {
  const raw = [...content.matchAll(new RegExp(CHECK_TAG.source, 'g'))][0]?.[1] ?? '';
  return splitCheckParams(parseLinkParams(raw))[0] ?? {};
}

describe('journal delivery to a player', () => {
  it('delivers filtered journal pages on snapshot, update and rights revocation', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const alice = createDocument('User', { name: 'Alice', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Journals' }),
      gmUser: gm,
      storage,
      batchWindowMs: 0,
    });
    host.upsertDocument('User', alice, { broadcast: false });
    const page = createDocument('JournalPage', {
      type: 'text',
      name: 'Handout',
      content: '@Check[type:will|dc:43|showdc:gm]{Will}',
    });
    const journal = createDocument('JournalEntry', {
      name: 'Notes',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages: [page],
    });
    host.upsertDocument('JournalEntry', journal, { broadcast: false });

    const pair = createMemoryTransportPair('peer_alice');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Alice', authMethod: 'user', targetUserId: alice.id },
      pingIntervalMs: 0,
    });
    await client.connect(pair.clientLink);
    const side = sink();
    const bridge = bindClientDocuments(client, side.sink);

    expect(side.state.journals).toHaveLength(1);
    const firstContent =
      side.state.journals[0]!.pages[0]!.type === 'text'
        ? side.state.journals[0]!.pages[0]!.content
        : '';
    expect(firstContent).not.toContain('dc:43');
    const first = checkParams(firstContent);
    expect(journalCheckReferenceId(first)).toBeTruthy();

    // A page edit reaches the player with a new reference.
    const editedPage = {
      ...page,
      content: '@Check[type:will|dc:46|showdc:gm]{Will}',
    } as JournalPageDocument;
    const edited = createDocument('JournalEntry', {
      ...journal,
      pages: [editedPage],
    });
    host.upsertDocument('JournalEntry', edited);
    const secondContent =
      side.state.journals[0]!.pages[0]!.type === 'text'
        ? side.state.journals[0]!.pages[0]!.content
        : '';
    expect(secondContent).not.toContain('dc:46');
    const second = checkParams(secondContent);
    expect(journalCheckReferenceId(second)).toBeTruthy();
    expect(second['dc']).not.toBe(first['dc']);

    // Revoking access removes the page from the snapshot the player holds.
    host.upsertDocument('JournalEntry', {
      ...edited,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
    });
    expect(side.state.journals).toHaveLength(0);
    bridge.dispose();
  });

  it('delivers one refreshed page after eviction and keeps its DC hidden', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const bob = createDocument('User', { name: 'Bob', role: USER_ROLES.PLAYER });
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Journal Refresh' }),
      gmUser: gm,
      storage,
      batchWindowMs: 0,
      journalChecks: { maxEntries: 2, maxPerUser: 1, newReferenceId: (() => {
        let i = 0;
        return () => `JREF${++i}`;
      })() },
    });
    host.upsertDocument('User', bob, { broadcast: false });
    const pages = [
      createDocument('JournalPage', {
        type: 'text',
        name: 'One',
        content: '@Check[type:will|dc:43|showdc:gm]{Will}',
      }),
      createDocument('JournalPage', {
        type: 'text',
        name: 'Two',
        content: '@Check[type:reflex|dc:15|showdc:all]{Reflex}',
      }),
    ];
    const journal = createDocument('JournalEntry', {
      name: 'Notes',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages,
    });
    host.upsertDocument('JournalEntry', journal, { broadcast: false });

    const pair = createMemoryTransportPair('peer_bob_refresh');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({
      auth: { displayName: 'Bob', authMethod: 'user', targetUserId: bob.id },
      pingIntervalMs: 0,
    });
    await client.connect(pair.clientLink);
    const side = sink();
    const bridge = bindClientDocuments(client, side.sink);
    const firstPage = side.state.journals[0]!.pages.find((p) => p.id === pages[0]!.id)!;
    const firstContent = firstPage.type === 'text' ? firstPage.content : '';
    expect(firstContent).not.toContain('dc:43');
    const oldRef = journalCheckReferenceId(checkParams(firstContent));
    expect(oldRef).toBeTruthy();

    // Opening the page asks the host only for this page: its evicted reference is reissued.
    await expect(client.refreshJournalPage(journal.id, pages[0]!.id)).resolves.toMatchObject({
      status: 'updated',
    });
    const refreshedPage = side.state.journals[0]!.pages.find((p) => p.id === pages[0]!.id)!;
    const refreshedContent = refreshedPage.type === 'text' ? refreshedPage.content : '';
    expect(refreshedContent).not.toContain('dc:43');
    const freshRef = journalCheckReferenceId(checkParams(refreshedContent));
    expect(freshRef).toBeTruthy();
    expect(freshRef).not.toBe(oldRef);
    bridge.dispose();
  });
});
