import { describe, expect, it } from 'vitest';
import { createDocument, type CombatDocument, type TokenDocument } from '@delve/shared';
import {
  buildCombatRows,
  healthHue,
  panelShown,
  typedInitiative,
  type CombatRowWorld,
} from './combatRows';

const token = (id: string, disposition: TokenDocument['disposition'] = 'hostile'): TokenDocument =>
  createDocument('Token', { name: id, disposition }, { id });
const tokens = new Map([token('orc'), token('hero', 'friendly'), token('spy')].map((t) => [t.id, t]));

const combat = createDocument('Combat', {
  started: true,
  round: 1,
  turn: 1,
  combatants: ['hero', 'orc', 'spy', 'far'].map((id) =>
    createDocument('Combatant', { name: id, tokenId: id, hidden: id === 'spy' }, { id }),
  ),
}) as CombatDocument;

const world = (more: Partial<CombatRowWorld> = {}): CombatRowWorld => ({
  isGm: true,
  viewerId: 'gm',
  isHovered: (id) => id === 'hero',
  image: (c) => `${c.name}.webp`,
  token: (id) => tokens.get(id) ?? null,
  runs: (c) => c.id === 'hero',
  observes: (c) => c.id === 'hero',
  isOfPlayer: (c) => c.id === 'hero',
  health: () => null,
  isDefeated: (c) => c.id === 'orc',
  isParty: (c) => c.id === 'hero',
  effects: () => [{ key: 'cond:prone', name: 'Prone', value: null, img: 'p.webp' }],
  resource: () => null,
  nameShown: (c) => (c.id === 'hero' ? null : false),
  targeting: (id) => (id === 'orc' ? [{ userId: 'ann', name: 'Ann', color: '#f00' }] : []),
  ...more,
});

describe('rows of the combat tracker', () => {
  it('tell the GM everything', () => {
    const rows = buildCombatRows(combat, world());
    expect(rows.map((r) => r.id)).toEqual(['hero', 'orc', 'spy', 'far']);
    expect(rows[0]).toMatchObject({ own: true, hovered: true, active: false, color: '#33bc4e', nameShown: null });
    expect(rows[1]).toMatchObject({
      active: true,
      defeated: true,
      onScene: true,
      targeted: false,
      targetedBy: [{ name: 'Ann', color: '#f00', self: false }],
      color: '#e72124',
      nameShown: false,
    });
    // The token of the last one stands on another scene
    expect(rows[3]).toMatchObject({ effects: [], onScene: false, color: '#f1d836' });
  });

  it('leave out who hides, and keep the turn with the right one', () => {
    const rows = buildCombatRows({ ...combat, turn: 3 }, world({ isGm: false, viewerId: 'ann' }));
    expect(rows.map((r) => [r.id, r.active])).toEqual([['hero', false], ['orc', false], ['far', true]]);
    expect(rows[1]).toMatchObject({ targeted: true, nameShown: null });
    expect(buildCombatRows(null, world())).toEqual([]);
  });

  it('hides per-segment effects on troop rows and aggregates hover/targeting across segments', () => {
    const seg1 = token('seg1');
    const seg2 = token('seg2');
    const troopCombat = createDocument('Combat', {
      started: true,
      round: 1,
      turn: 0,
      combatants: [
        createDocument(
          'Combatant',
          { name: 'Troop', tokenId: 'seg1', tokenGroupId: 'grp-1' },
          { id: 'c-troop' },
        ),
      ],
    }) as CombatDocument;
    const rows = buildCombatRows(
      troopCombat,
      world({
        viewerId: 'ann',
        token: (id) => (id === 'seg1' ? seg1 : id === 'seg2' ? seg2 : null),
        tokens: () => [seg1, seg2],
        isHovered: (id) => id === 'seg2',
        targeting: (id) => (id === 'seg2' ? [{ userId: 'ann', name: 'Ann', color: '#f00' }] : []),
      }),
    );
    expect(rows[0]).toMatchObject({
      effects: [],
      onScene: true,
      hovered: true,
      targeted: true,
    });
  });
});

describe('combat panel', () => {
  const player = { isGm: false, onlyStarted: false };
  const rows = (more: Partial<CombatRowWorld> = {}) =>
    buildCombatRows(combat, world({ isGm: false, viewerId: 'ann', ...more }));

  it('is there for a player with somebody in the encounter', () => {
    const waiting = { ...combat, started: false };
    expect(panelShown(waiting, rows(), player)).toBe(true);
    expect(panelShown(waiting, rows(), { ...player, onlyStarted: true })).toBe(false);
    expect(panelShown(waiting, rows({ runs: () => false }), player)).toBe(false);
    // From the start on it is enough to see into the sheet of somebody
    expect(panelShown(combat, rows({ runs: () => false }), player)).toBe(true);
    expect(panelShown(combat, rows({ observes: () => false }), player)).toBe(false);
  });

  it('is there for the GM as soon as somebody has joined', () => {
    const gm = { isGm: true, onlyStarted: true };
    expect(panelShown({ ...combat, started: false }, rows(), gm)).toBe(true);
    expect(panelShown(combat, [], gm)).toBe(false);
    expect(panelShown(null, [], gm)).toBe(false);
  });

  it('colours health from red to green', () => {
    expect([healthHue(30, 30), healthHue(15, 30), healthHue(0, 30), healthHue(40, 30)]).toEqual([
      125, 34, 3, 125,
    ]);
  });
});

describe('typed initiative', () => {
  it('is a number or a change', () => {
    expect(typedInitiative('12', 5)).toBe(12);
    expect(typedInitiative(' = 7 ', 5)).toBe(7);
    expect(typedInitiative('+2', 15)).toBe(17);
    expect(typedInitiative('-3', 15)).toBe(12);
    expect(typedInitiative('+4', null)).toBe(4);
    expect(typedInitiative('', 15)).toBeNull();
    expect(typedInitiative('abc', 15)).toBeNull();
  });
});
