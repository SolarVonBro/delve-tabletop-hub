import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { computePartyDepositPositions, findPartyMemberTokens } from './partyClownCar';

describe('PartyClownCar', () => {
  const baseScene = (walls = [] as ReturnType<typeof createDocument<'Wall'>>[]) => ({
    width: 1200,
    height: 1200,
    grid: createDocument('Scene', { width: 1200, height: 1200 }).grid,
    walls,
  });

  const makeActor = (id: string, name: string) =>
    createDocument('Actor', { name, type: 'character' }, { id });

  it('finds only linked tokens belonging to party members', () => {
    const tokens = [
      createDocument('Token', { name: 'A', actorId: 'a1', actorLink: true, x: 100, y: 100 }),
      createDocument('Token', { name: 'A unlinked', actorId: 'a1', actorLink: false, x: 200, y: 100 }),
      createDocument('Token', { name: 'Goblin', actorId: 'npc1', actorLink: true, x: 300, y: 100 }),
      createDocument('Token', { name: 'B', actorId: 'a2', actorLink: true, x: 400, y: 100 }),
    ];
    const found = findPartyMemberTokens(tokens, ['a1', 'a2']);
    expect(found.map((t) => t.name)).toEqual(['A', 'B']);
  });

  it('deposits members on distinct non-overlapping cells around the party token', () => {
    const partyToken = createDocument('Token', { x: 500, y: 500, width: 1, height: 1, elevation: 10 });
    const members = [
      { actor: makeActor('a1', 'Ronan'), width: 1, height: 1 },
      { actor: makeActor('a2', 'Mira'), width: 1, height: 1 },
      { actor: makeActor('a3', 'Ivva'), width: 1, height: 1 },
      { actor: makeActor('a4', 'Big Bear'), width: 2, height: 2 },
    ];
    const placed = computePartyDepositPositions(partyToken, members, baseScene());
    expect(placed).toHaveLength(4);
    for (const p of placed) {
      expect(p.elevation).toBe(10);
      expect(p.x === partyToken.x && p.y === partyToken.y).toBe(false);
    }
    // No two placements overlap
    const rects = placed.map((p) => {
      const m = members.find((x) => x.actor.id === p.actor.id)!;
      return { x: p.x, y: p.y, w: m.width * 100, h: m.height * 100 };
    });
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it('never deposits members across movement-blocking walls or closed doors, while allowing open doors', () => {
    // Party token sits at (500, 500) -> cell [500..600, 500..600], center (550, 550)
    // Vertical wall at x=500 blocks everything to the left (x < 500),
    // Closed door at y=500 blocks above (y < 500),
    // Open door at x=600 allows right (x >= 600).
    const walls = [
      createDocument('Wall', { c: [500, 0, 500, 1200] }),
      createDocument('Wall', { c: [500, 500, 1200, 500], door: 'door', ds: 'closed' }),
      createDocument('Wall', { c: [600, 500, 600, 600], door: 'door', ds: 'open' }),
    ];
    const partyToken = createDocument('Token', { x: 500, y: 500, width: 1, height: 1, elevation: 0 });
    const members = [
      { actor: makeActor('a1', 'Ronan'), width: 1, height: 1 },
      { actor: makeActor('a2', 'Mira'), width: 1, height: 1 },
      { actor: makeActor('a3', 'Ivva'), width: 1, height: 1 },
    ];
    const placed = computePartyDepositPositions(partyToken, members, baseScene(walls));
    expect(placed).toHaveLength(3);
    for (const p of placed) {
      expect(p.x).toBeGreaterThanOrEqual(500);
      expect(p.y).toBeGreaterThanOrEqual(500);
    }
    // Open door cell (600, 500) is reachable and favored
    expect(placed.some((p) => p.x === 600 && p.y === 500)).toBe(true);
  });

  it('falls back to the party token square when completely boxed in by walls', () => {
    const walls = [
      createDocument('Wall', { c: [500, 500, 600, 500] }),
      createDocument('Wall', { c: [600, 500, 600, 600] }),
      createDocument('Wall', { c: [600, 600, 500, 600] }),
      createDocument('Wall', { c: [500, 600, 500, 500] }),
    ];
    const partyToken = createDocument('Token', { x: 500, y: 500, width: 1, height: 1, elevation: 0 });
    const placed = computePartyDepositPositions(
      partyToken,
      [{ actor: makeActor('a1', 'Ronan'), width: 1, height: 1 }],
      baseScene(walls),
    );
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ x: 500, y: 500 });
  });
});
