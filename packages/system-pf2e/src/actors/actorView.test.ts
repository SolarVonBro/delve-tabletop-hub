import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument } from '@delve/shared';
import { pf2eActorView, prepareCharacterData, type CharacterDerivedData } from './index.js';

function hero(system: Record<string, unknown> = {}): ActorDocument {
  return createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    items: [
      createDocument('Item', { name: 'Elf', type: 'ancestry', system: { hp: 6 } }),
      createDocument('Item', { name: 'Secret letter', type: 'equipment', system: {} }),
      createDocument('Item', { name: 'Bless', type: 'effect', system: { rules: [{ key: 'X' }] } }),
      createDocument('Item', { name: 'Hex', type: 'effect', system: { unidentified: true } }),
    ],
    system: {
      details: {
        level: 3,
        height: '180 cm',
        biography: {
          appearance: 'tall',
          backstory: 'exile',
          allies: 'the queen',
          visibility: { backstory: true },
        },
      },
      conditions: { frightened: 1 },
      coins: { pp: 0, gp: 500, sp: 0, cp: 0 },
      ...system,
    },
  });
}

describe('What the others receive of a character', () => {
  it('limited access: the open sections, conditions and effects', () => {
    const view = pf2eActorView(hero(), 'limited')!;
    expect(view.system).toMatchObject({
      details: { level: 3, height: '', biography: { backstory: 'exile' } },
      conditions: { frightened: 1 },
    });
    const text = JSON.stringify(view);
    for (const secret of ['tall', 'the queen', '"gp"', '180 cm', 'Secret letter', 'Hex', 'rules']) {
      expect(text).not.toContain(secret);
    }
    expect(view.items.map((item) => item.name)).toEqual(['Elf', 'Bless']);
    expect(view.items[0]!.system).toEqual({});
  });

  it('observers: everything but the closed sections; creatures of the GM stay as they were', () => {
    const view = pf2eActorView(hero(), 'observer')!;
    expect(view.system).toMatchObject({ coins: { gp: 500 } });
    expect(view.items).toHaveLength(4);
    expect(JSON.stringify(view)).not.toContain('the queen');
    expect(pf2eActorView({ ...hero(), type: 'npc' }, 'limited')).toBeNull();
  });

  it('players learn whose side a creature is on, unless that is a secret', () => {
    const npc = (disposition?: 'secret'): ReturnType<typeof hero> => {
      const base = hero({ details: { alliance: 'party', publicNotes: 'spy' } });
      const token = disposition ? { ...base.prototypeToken, disposition } : base.prototypeToken;
      return { ...base, type: 'npc', prototypeToken: token };
    };
    const known = { system: { details: { alliance: 'party' } }, items: [] };
    expect(pf2eActorView(npc(), 'limited')).toEqual(known);
    expect(pf2eActorView(npc('secret'), 'limited')).toBeNull();
    expect(pf2eActorView(hero(), 'limited')!.system).toMatchObject({
      details: { alliance: 'party' },
    });
  });

  it('level bump of the society: +1 to rolls and at least 10 hit points', () => {
    const derived = (pfs: object) =>
      prepareCharacterData(hero({ pfs })).system['derived'] as CharacterDerivedData;
    const plain = derived({});
    const bumped = derived({ levelBump: true });
    expect(bumped.maxHp).toBe(plain.maxHp + 10);
    expect(bumped.saves.will.totalModifier).toBe(plain.saves.will.totalModifier + 1);
    expect(bumped.ac.dc).toBe(plain.ac.dc + 1);
  });
});
