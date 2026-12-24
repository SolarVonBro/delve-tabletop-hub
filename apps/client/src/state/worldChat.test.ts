import { describe, expect, it } from 'vitest';
import {
  ChatController,
  DiceEngine,
  MemoryStorageAdapter,
  SeededRandomSource,
  USER_ROLES,
} from '@delve/shared';
import { ChatLogStore, diceOfMessage, resolveWhisperNames } from './worldChat';

const gm = { id: 'gm', name: 'Мастер', role: USER_ROLES.GM };

describe('chat of a world', () => {
  it('keeps new, changed and deleted messages in the storage', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const chat = new ChatController();
    let own = true;
    const store = new ChatLogStore(storage, 'w', chat, () => own);
    const first = chat.postInput('/r 1d20', { author: gm }).message!;
    const second = chat.postInput('Привет', { author: gm }).message!;
    await store.flush();
    chat.patchRoll(first.id, { undone: true });
    chat.removeMessages([second.id]);
    await store.flush();

    const later = new ChatController();
    const heard: string[] = [];
    later.onMessage((msg) => heard.push(msg.id));
    await new ChatLogStore(storage, 'w', later, () => true).load();
    expect(later.getAllMessages().map((msg) => msg.id)).toEqual([first.id]);
    expect(later.getAllMessages()[0]!.rolls[0]).toMatchObject({ undone: true });
    expect(heard).toEqual([]);

    // The log of somebody else's game never replaces the one of this world
    own = false;
    chat.clearLog();
    await store.flush();
    expect(await storage.listDocuments('w', 'ChatMessage')).toHaveLength(1);
  });

  it('finds the people behind the names of a whisper', () => {
    const users = [
      { ...gm, characterId: null },
      { id: 'ann', name: 'Аня', role: USER_ROLES.PLAYER, characterId: 'ronan' },
      { id: 'bob', name: 'Боб', role: USER_ROLES.PLAYER, characterId: null },
    ];
    const actors = [{ id: 'ronan', name: 'Ронан' }];
    const find = (...names: string[]) => resolveWhisperNames(names, users, actors, ['Ведущий']);
    expect(find('gm')).toEqual(['gm']);
    expect(find('ведущий')).toEqual(['gm']);
    expect(find('players')).toEqual(['ann', 'bob']);
    expect(find('аня', 'Боб')).toEqual(['ann', 'bob']);
    expect(find('ронан')).toEqual(['ann']);
    expect(find('nobody')).toEqual([]);
  });

  it('shows the dice with the values that were rolled', () => {
    const chat = new ChatController({ diceEngine: new DiceEngine(new SeededRandomSource(1)) });
    const { message } = chat.postInput('/r 1d20 + 2d6\n/r 1d7', { author: gm });
    const dice = diceOfMessage(message!);
    expect(dice.map((die) => die.faces)).toEqual([20, 6, 6]);
    const total = dice.reduce((sum, die) => sum + die.value, 0);
    expect(total).toBe(message!.rolls[0]!['total']);
  });
});
