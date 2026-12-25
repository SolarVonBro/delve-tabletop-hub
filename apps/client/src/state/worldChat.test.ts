import { describe, expect, it } from 'vitest';
import {
  ChatController,
  DiceEngine,
  SeededRandomSource,
  USER_ROLES,
} from '@delve/shared';
import { diceOfMessage, resolveWhisperNames } from './worldChat';

const gm = { id: 'gm', name: 'Мастер', role: USER_ROLES.GM };

describe('chat of a world', () => {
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
