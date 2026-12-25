import { describe, expect, it } from 'vitest';
import {
  ChatController,
  CombatTrackerEngine,
  MemoryStorageAdapter,
  USER_ROLES,
  type CombatDocument,
} from '@delve/shared';
import { LiveDocumentStore } from './liveDocumentStore';

const gm = { id: 'gm', name: 'Мастер', role: USER_ROLES.GM };
const openStorage = async () => {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  return storage;
};

describe('what changes during a game', () => {
  it('is kept in the storage: new, changed and deleted messages', async () => {
    const storage = await openStorage();
    let own = true;
    const storeOf = (chat: ChatController) =>
      new LiveDocumentStore(
        storage,
        'w',
        'ChatMessage',
        { all: () => chat.getAllMessages(), load: (docs) => chat.loadMessages(docs) },
        () => own,
      );
    const chat = new ChatController();
    const store = storeOf(chat);
    const first = chat.postInput('/r 1d20', { author: gm }).message!;
    const second = chat.postInput('Привет', { author: gm }).message!;
    await store.flush();
    chat.patchRoll(first.id, { undone: true });
    chat.removeMessages([second.id]);
    await store.flush();

    const later = new ChatController();
    const heard: string[] = [];
    later.onMessage((msg) => heard.push(msg.id));
    await storeOf(later).load();
    expect(later.getAllMessages().map((msg) => msg.id)).toEqual([first.id]);
    expect(later.getAllMessages()[0]!.rolls[0]).toMatchObject({ undone: true });
    expect(heard).toEqual([]);

    // The log of somebody else's game never replaces the one of this world
    own = false;
    chat.clearLog();
    await store.flush();
    expect(await storage.listDocuments('w', 'ChatMessage')).toHaveLength(1);
  });

  it('is kept in the storage: an encounter with its round, turn and order', async () => {
    const storage = await openStorage();
    const storeOf = (tracker: CombatTrackerEngine) =>
      new LiveDocumentStore(
        storage,
        'w',
        'Combat',
        {
          all: () => tracker.listAllCombats(),
          load: (docs) => docs.forEach((doc) => tracker.loadCombat(doc)),
        },
        () => true,
      );
    const tracker = new CombatTrackerEngine();
    const store = storeOf(tracker);
    const { id } = tracker.createCombat({ activate: true });
    for (const name of ['A', 'B']) tracker.addCombatant(id, { name, initiative: 10 });
    tracker.dropCombatant(id, tracker.getCombat(id)!.combatants[1]!.id, 0);
    tracker.move(id, 'start');
    await store.flush();
    tracker.move(id, 'nextTurn');
    await store.flush();

    const later = new CombatTrackerEngine();
    await storeOf(later).load();
    expect(later.getActiveCombat()).toEqual(tracker.getActiveCombat());
    expect(later.getActiveCombat()).toMatchObject({ round: 1, turn: 1 });

    tracker.deleteCombat(id);
    await store.flush();
    expect(await storage.listDocuments('w', 'Combat')).toEqual([]);
  });

  it('opens an encounter that was saved before combatants had all their fields', () => {
    const tracker = new CombatTrackerEngine();
    const old = {
      ...new CombatTrackerEngine().createCombat({ activate: true }),
      combatants: [
        { id: 'a', name: 'A', initiative: 10 },
        { id: 'b', name: 'B', initiative: 10 },
      ],
    } as unknown as CombatDocument;
    tracker.loadCombat(old);
    expect(tracker.move(old.id, 'start')?.started?.combatant.name).toBe('A');
    tracker.setInitiative(old.id, 'b', 12);
    expect(tracker.getCurrentCombatant(old.id)?.name).toBe('A');
  });
});
