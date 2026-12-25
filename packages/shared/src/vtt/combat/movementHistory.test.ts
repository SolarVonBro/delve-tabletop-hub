import { describe, expect, it } from 'vitest';
import { fightingTokens, recordMovement, type MovementPoint } from './movementHistory.js';

const at = (x: number, y: number, elevation = 0) => ({ x, y, elevation });
const brief = (history: MovementPoint[]) => history.map((p) => [p.x, p.y, p.elevation, p.free]);

describe('movement of a turn', () => {
  it('begins where the token stood and goes through the corners of the path', () => {
    const token = { ...at(0, 0), movementHistory: [] };
    const history = recordMovement(token, { ...at(200, 100), waypoints: [at(100, 0)] }, 'walk');
    expect(brief(history)).toEqual([
      [0, 0, 0, true],
      [100, 0, 0, false],
      [200, 100, 0, false],
    ]);
    expect(token.movementHistory).toEqual([]);
  });

  it('joins steps in one direction, but not a way back or another kind of movement', () => {
    let token = { ...at(0, 0), movementHistory: [] as MovementPoint[] };
    const step = (x: number, y: number, action: 'walk' | 'fly' = 'walk', elevation = 0): void => {
      token = { ...at(x, y, elevation), movementHistory: recordMovement(token, at(x, y, elevation), action) };
    };
    step(100, 0);
    step(200, 0);
    step(300, 0);
    expect(brief(token.movementHistory)).toHaveLength(2);
    step(200, 0);
    step(200, 0);
    expect(brief(token.movementHistory)).toHaveLength(3);
    step(100, 0, 'fly');
    step(0, 0, 'fly', 10);
    expect(token.movementHistory.map((p) => p.action)).toEqual(['walk', 'walk', 'walk', 'fly', 'fly']);
  });

  it('charges nothing for what was not walked', () => {
    const token = {
      ...at(500, 0),
      movementHistory: [
        { ...at(0, 0), action: 'walk' as const, free: true },
        { ...at(100, 0), action: 'walk' as const, free: false },
      ],
    };
    const history = recordMovement(token, { ...at(900, 0), displaced: true }, 'walk');
    expect(brief(history).slice(2)).toEqual([
      [500, 0, 0, true],
      [900, 0, 0, true],
    ]);
    expect(recordMovement({ ...at(1, 1), movementHistory: [] }, at(1, 1), 'walk')).toEqual([]);
  });

  it('is written down in a started encounter only', () => {
    const combatants = [{ tokenId: 'orc' }, { tokenId: null }];
    expect([...fightingTokens([{ started: true, combatants }])]).toEqual(['orc']);
    expect(fightingTokens([{ started: false, combatants }]).size).toBe(0);
  });
});
