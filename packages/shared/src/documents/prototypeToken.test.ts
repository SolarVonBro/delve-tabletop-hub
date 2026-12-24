import { describe, expect, it } from 'vitest';
import { createDocument, prototypeTokenName } from './index.js';

describe('the name of a new token', () => {
  const actor = (prototype?: string) =>
    createDocument('Actor', {
      name: 'River Cutthroat',
      ...(prototype === undefined ? {} : { prototypeToken: { name: prototype } }),
    });

  it('is the name of the actor unless the prototype has its own', () => {
    expect(prototypeTokenName(actor())).toBe('River Cutthroat');
    expect(prototypeTokenName(actor('  '))).toBe('River Cutthroat');
    expect(prototypeTokenName(actor('Thug'))).toBe('Thug');
  });

  it('ignores the placeholder of earlier versions', () => {
    expect(prototypeTokenName(actor('Токен'))).toBe('River Cutthroat');
  });
});
