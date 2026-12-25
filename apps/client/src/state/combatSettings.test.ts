import { describe, expect, it } from 'vitest';
import { createDocument, type CombatDocument } from '@delve/shared';
import { combatSoundEvent, parseCombatSounds, parseTurnMarker } from './combatSettings';

const combat = (more: Partial<CombatDocument> = {}): CombatDocument => ({
  ...createDocument(
    'Combat',
    { combatants: ['a', 'b', 'c'].map((id) => createDocument('Combatant', { name: id }, { id })) },
    { id: 'fight' },
  ),
  started: true,
  round: 1,
  turn: 0,
  ...more,
});

describe('sounds of an encounter', () => {
  const viewer = (own: string, skipped = '', isGm = false) => ({
    isGm,
    runs: (c: { id: string }) => c.id === own,
    skips: (c: { id: string }) => c.id === skipped,
  });

  it('announce the beginning to everybody', () => {
    const before = combat({ started: false, round: 0, turn: null });
    expect(combatSoundEvent(before, combat(), viewer('a'))).toBe('startEncounter');
    expect(combatSoundEvent(before, combat(), viewer('', '', true))).toBe('startEncounter');
    // Joining a game in the middle of a fight is no beginning
    expect(combatSoundEvent(null, combat(), viewer('a'))).toBeNull();
  });

  it('call the player who acts and the one who is next', () => {
    const second = combat({ turn: 1 });
    expect(combatSoundEvent(combat(), second, viewer('b'))).toBe('yourTurn');
    expect(combatSoundEvent(combat(), second, viewer('c'))).toBe('nextUp');
    expect(combatSoundEvent(combat(), second, viewer('a'))).toBeNull();
    expect(combatSoundEvent(combat(), second, viewer('a', 'c'))).toBe('nextUp');
    expect(combatSoundEvent(combat(), second, viewer('b', '', true))).toBeNull();
    // Another change of the encounter: the turn is still the same
    expect(combatSoundEvent(second, combat({ turn: 1 }), viewer('b'))).toBeNull();
  });
});

describe('settings of the combat tracker', () => {
  it('fall back to the defaults', () => {
    expect(parseTurnMarker(null)).toEqual({ enabled: true, animation: 'spin', src: null, disposition: false });
    expect(parseTurnMarker({ enabled: false, animation: 'jump', src: 'm.webm' })).toEqual({
      enabled: false,
      animation: 'spin',
      src: 'm.webm',
      disposition: false,
    });
    expect(parseCombatSounds({ yourTurn: 'bell.ogg', nextUp: 5 })).toEqual({
      startEncounter: '',
      yourTurn: 'bell.ogg',
      nextUp: '',
    });
  });
});
