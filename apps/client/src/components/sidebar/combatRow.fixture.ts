import type { CombatRow } from '../../state/combatRows';

/** A combatant of the tests: rolled, on the scene, somebody else's. */
export const row = (id: string, more: Partial<CombatRow> = {}): CombatRow => ({
  id,
  tokenId: id,
  name: id,
  img: '',
  initiative: 10,
  hidden: false,
  defeated: false,
  delayed: false,
  active: false,
  color: '#ffffff',
  effects: [],
  resource: null,
  health: null,
  scale: { x: 1, y: 1 },
  nameShown: null,
  own: false,
  observed: false,
  ofPlayer: false,
  onScene: true,
  targeted: false,
  targetedBy: [],
  hovered: false,
  ...more,
});
