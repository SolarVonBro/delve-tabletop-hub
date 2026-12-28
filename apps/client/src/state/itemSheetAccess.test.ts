import { describe, expect, it } from 'vitest';
import { OWNERSHIP_LEVELS } from '@delve/shared';
import { mayOpenItemSheet } from './itemSheetAccess';

describe('item sheet access for lootable bodies', () => {
  it('allows the GM and ordinary observer/owner permissions without looting', () => {
    for (const permission of [
      OWNERSHIP_LEVELS.OBSERVER,
      OWNERSHIP_LEVELS.LIMITED,
      OWNERSHIP_LEVELS.OWNER,
    ]) {
      expect(
        mayOpenItemSheet({ isGm: false, permission, lootableSheet: false }),
        String(permission),
      ).toBe(true);
    }
    expect(
      mayOpenItemSheet({ isGm: true, permission: OWNERSHIP_LEVELS.NONE, lootableSheet: false }),
    ).toBe(true);
  });

  it('allows an item of an open lootable body without Actor permission', () => {
    expect(
      mayOpenItemSheet({
        isGm: false,
        permission: OWNERSHIP_LEVELS.NONE,
        lootableSheet: true,
      }),
    ).toBe(true);
  });

  it('denies a plain NPC with zero hit points or any other non-lootable actor without rights', () => {
    expect(
      mayOpenItemSheet({
        isGm: false,
        permission: OWNERSHIP_LEVELS.NONE,
        lootableSheet: false,
      }),
    ).toBe(false);
  });
});
