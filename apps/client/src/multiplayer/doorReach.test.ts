import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument } from '@delve/shared';
import { reachesDoor } from './doorReach';

describe('reaching for a door', () => {
  const actor = createDocument('Actor', { name: 'Hero', type: 'character' });
  const { grid } = createDocument('Scene', { name: 'Hall' });
  const token = (x: number, y: number) =>
    createDocument('Token', { name: 'Hero', actorId: actor.id, x, y });
  /** Between the squares 2 and 3 of the first two rows. */
  const door = createDocument('Wall', { c: [300, 0, 300, 200], door: 'door' });
  const reaches = (
    tokens: ReturnType<typeof token>[],
    reach: number | null = 5,
    isChecked = true,
    actorOf: () => ActorDocument | null = () => actor,
  ) =>
    reachesDoor({
      door,
      grid,
      tokens,
      actorOf,
      rule: { isChecked: () => isChecked, of: () => reach },
    });

  it('takes a creature next to its ends or its middle', () => {
    expect(reaches([token(200, 0)])).toBe(true);
    expect(reaches([token(300, 100)])).toBe(true);
    expect(reaches([token(0, 0)])).toBe(false);
    expect(reaches([token(0, 0), token(200, 200)])).toBe(true);
    expect(reaches([token(100, 0)], 10)).toBe(true);
    expect(reaches([token(100, 0)], 5)).toBe(false);
  });

  it('needs a creature that opens doors, unless the world does not ask for it', () => {
    expect(reaches([])).toBe(false);
    expect(reaches([token(200, 0)], null)).toBe(false);
    expect(reaches([token(200, 0)], 5, true, () => null)).toBe(false);
    expect(reaches([], 5, false)).toBe(true);
    expect(reachesDoor({ door, grid, tokens: [], actorOf: () => null, rule: undefined })).toBe(
      true,
    );
  });
});
