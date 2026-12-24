import { describe, expect, it } from 'vitest';
import { addDieToText } from './chatDice';

describe('dice added to the chat box', () => {
  it('starts a roll in an empty box and counts the dice of a roll', () => {
    expect(addDieToText('', 6)).toBe('/r 1d6');
    expect(addDieToText('/r 1d6', 6)).toBe('/r 2d6');
    expect(addDieToText('/r 2d6', 8)).toBe('/r 2d6 + 1d8');
    expect(addDieToText('/gmr 1d10', 100)).toBe('/gmr 1d10 + 1d100');
    expect(addDieToText('/r 1d100', 10)).toBe('/r 1d100 + 1d10');
    expect(addDieToText('/r 5 - 1d6', 6)).toBe('/r 5 - 1d6 + 1d6');
  });

  it('writes an inline roll into words and goes on with the last one', () => {
    expect(addDieToText('damage', 6)).toBe('damage [[1d6]]');
    expect(addDieToText('damage [[1d6]]', 6)).toBe('damage [[2d6]]');
    expect(addDieToText('first\ndamage [[1d6]]', 4)).toBe('first\ndamage [[1d6 + 1d4]]');
  });
});
