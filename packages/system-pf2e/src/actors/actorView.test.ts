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
    // An unidentified effect is known to the GM alone
    expect(view.items.map((item) => item.name)).toEqual(['Elf', 'Secret letter', 'Bless']);
    expect(JSON.stringify(view)).not.toMatch(/the queen|Hex/);
  });

  it('a creature with limited access: the line about it, the notes for the players, the effects', () => {
    const creature: ActorDocument = {
      ...hero({
        details: {
          level: 7,
          blurb: 'Old troll',
          publicNotes: '<p>Hungry</p><section class="secret"><p>Fears fire</p></section>',
        },
        attributes: { ac: 20 },
      }),
      type: 'npc',
    };
    const view = pf2eActorView(creature, 'limited')!;
    expect(view).toMatchObject({
      system: {
        details: { blurb: 'Old troll', publicNotes: '<p>Hungry</p>' },
        conditions: { frightened: 1 },
      },
      items: [{ name: 'Bless' }],
    });
    expect(JSON.stringify(view)).not.toMatch(/Fears fire|"ac"|"level"|Hex|rules|Secret letter/);

    // The world hides conditions of such creatures
    const hidden = pf2eActorView(creature, 'limited', { hidesConditions: true })!;
    expect(hidden.items).toEqual([]);
    expect(hidden.system).not.toHaveProperty('conditions');

    // An observer reads the whole sheet, but not the secret part of the notes
    const observed = pf2eActorView(creature, 'observer')!;
    expect(observed.system).toMatchObject({ attributes: { ac: 20 }, details: { level: 7 } });
    expect(observed.items.map((it) => it.name)).toEqual(['Elf', 'Secret letter', 'Bless']);
    expect(JSON.stringify(observed)).not.toContain('Fears fire');

    // What a token changed is shown the same way, and nothing is added to it
    const delta = { ...creature, system: { attributes: { ac: 3 } }, items: [] };
    expect(pf2eActorView(delta, 'limited', { isDelta: true })).toEqual({ system: {}, items: [] });
    expect(pf2eActorView(delta, 'observer', { isDelta: true })!.system).toEqual(delta.system);
  });

  it('players learn whose side a creature is on, unless that is a secret', () => {
    const npc = (disposition?: 'secret'): ReturnType<typeof hero> => {
      const base = hero({ details: { alliance: 'party' } });
      const token = disposition ? { ...base.prototypeToken, disposition } : base.prototypeToken;
      return { ...base, type: 'npc', prototypeToken: token };
    };
    expect(pf2eActorView(npc(), 'limited')!.system.details).toEqual({ alliance: 'party' });
    expect(pf2eActorView(npc('secret'), 'limited')!.system.details).toEqual({});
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

describe('What the others receive of a chest or a shop', () => {
  const sword = createDocument('Item', { name: 'Sword', type: 'weapon', system: { quantity: 2 } });
  const ring = createDocument('Item', {
    name: 'Ring of Doom',
    type: 'equipment',
    system: { quantity: 1, unidentified: true, description: 'cursed', rules: [{ key: 'X' }] },
  });
  const loot = (system: Record<string, unknown>): ActorDocument =>
    createDocument('Actor', {
      name: 'Loot',
      type: 'loot',
      items: [sword, ring],
      system: { coins: { pp: 0, gp: 7, sp: 0, cp: 0 }, ...system },
    });

  it('goods and coins of a chest with limited access, no secrets of unknown things', () => {
    const view = pf2eActorView(loot({ lootSheetType: 'Loot' }), 'limited')!;
    expect(view.system).toMatchObject({ lootSheetType: 'Loot', coins: { gp: 7 } });
    expect(view.items.map((it) => it.name)).toEqual(['Sword', 'Unusual Item']);
    expect(JSON.stringify(view)).not.toMatch(/Doom|cursed|"rules"/);
  });

  it('a shop shows its terms and keeps its money to itself, on an unlinked token as well', () => {
    const terms = { buyMultiplier: 1.1, sellMultiplier: 0.5 };
    const shop = loot({ lootSheetType: 'Merchant', merchant: terms });
    const view = pf2eActorView(shop, 'observer')!;
    expect(view.system).toEqual({ lootSheetType: 'Merchant', merchant: terms });
    const delta = { ...shop, items: [], system: { coins: { gp: 9 } } } as unknown as ActorDocument;
    const own = pf2eActorView(delta, 'limited', { isDelta: true, base: shop })!;
    expect(own).toEqual({ system: {}, items: [] });
  });
});

describe('What the others receive of a familiar', () => {
  const flier = createDocument('Item', {
    name: 'Flier',
    type: 'action',
    system: { category: 'familiar', rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }] },
  });
  const bless = createDocument('Item', {
    name: 'Bless',
    type: 'effect',
    system: { rules: [{ key: 'FlatModifier', selector: 'attack-roll', value: 1 }] },
  });
  const secretEffect = createDocument('Item', {
    name: 'Secret Hex',
    type: 'effect',
    system: { unidentified: true },
  });
  const fam = createDocument('Actor', {
    name: 'Pip',
    type: 'familiar',
    items: [flier, bless, secretEffect],
    system: {
      master: { id: 'master-1', ability: 'int' },
      details: { creature: 'Owl' },
      traits: { value: ['minion'], rarity: 'common', size: 'tiny' },
      conditions: { frightened: 1 },
      customModifiers: [
        { slug: 'x', label: 'Secret Mod', selector: 'ac', modifier: 2, type: 'status' },
      ],
    },
  });

  it('limited access shows traits, master id, conditions and visible effects without abilities or modifiers', () => {
    const view = pf2eActorView(fam, 'limited')!;
    expect(view.system).toMatchObject({
      master: { id: 'master-1', ability: null },
      traits: { value: ['minion'], size: 'tiny' },
      conditions: { frightened: 1 },
    });
    expect(view.items.map((it) => it.name)).toEqual(['Bless']);
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/Flier|Secret Hex|Secret Mod|"rules"/);

    const hidden = pf2eActorView(fam, 'limited', { hidesConditions: true })!;
    expect(hidden.items).toEqual([]);
    expect(hidden.system).not.toHaveProperty('conditions');
  });

  it('observer sees abilities and visible effects, hiding unidentified effects', () => {
    const view = pf2eActorView(fam, 'observer')!;
    expect(view.items.map((it) => it.name)).toEqual(['Flier', 'Bless']);
  });
});

describe('pf2eActorView of a party', () => {
  const rope = createDocument('Item', {
    name: 'Rope',
    type: 'equipment',
    system: { quantity: 1, bulk: 'L' },
  });
  const mysteryRing = createDocument('Item', {
    name: 'Ring of Wizardry',
    type: 'equipment',
    system: { unidentified: true, quantity: 1, bulk: '-' },
  });
  const party = createDocument('Actor', {
    name: 'Wayfinders',
    type: 'party',
    items: [rope, mysteryRing],
    system: {
      details: {
        description: '<p>Shared camp</p><section class="secret">GM plot note</section>',
        memberIds: ['hero-1'],
        active: true,
      },
      coins: { pp: 0, gp: 50, sp: 0, cp: 0 },
    },
  });

  it('exposes roster, coins and open stash items to LIMITED/OBSERVER while hiding secrets and unidentified names', () => {
    const view = pf2eActorView(party, 'limited')!;
    expect(view.system).toMatchObject({
      details: { memberIds: ['hero-1'], description: '<p>Shared camp</p>' },
      coins: { gp: 50 },
    });
    expect(view.items).toHaveLength(2);
    expect(view.items[0]!.name).toBe('Rope');
    expect(view.items[1]!.name).not.toBe('Ring of Wizardry');
    expect(JSON.stringify(view)).not.toContain('GM plot note');
  });
});

describe('pf2eActorView of a vehicle', () => {
  const shieldBuff = createDocument('Item', {
    name: 'Reinforced Hull',
    type: 'effect',
    system: {},
  });
  const secretHex = createDocument('Item', {
    name: 'Hidden Sabotage',
    type: 'effect',
    system: { unidentified: true },
  });
  const cargo = createDocument('Item', {
    name: 'Powder Keg',
    type: 'equipment',
    system: { quantity: 1, bulk: '1' },
  });
  const ship = createDocument('Actor', {
    name: 'Longship',
    type: 'vehicle',
    items: [cargo, shieldBuff, secretHex],
    system: {
      details: {
        description: '<p>Oared hull</p><section class="secret">Smuggler compartment</section>',
        space: { long: 65, wide: 15, high: 25 },
        crew: '1 pilot, 10 rowers',
      },
      traits: { value: ['clockwork'], rarity: 'uncommon', size: 'grg' },
      conditions: { broken: true },
    },
  });

  it('limited access shows traits, space, public description and visible effects without cargo or secrets', () => {
    const view = pf2eActorView(ship, 'limited')!;
    expect(view.system).toMatchObject({
      details: { space: { long: 65, wide: 15, high: 25 }, description: '<p>Oared hull</p>' },
      traits: { value: ['clockwork'], size: 'grg' },
      conditions: { broken: true },
    });
    expect(view.items.map((i) => i.name)).toEqual(['Reinforced Hull']);
    expect(JSON.stringify(view)).not.toMatch(/Smuggler compartment|Hidden Sabotage|Powder Keg/);
  });

  it('observer sees full sheet with secret HTML stripped and unidentified effects hidden', () => {
    const view = pf2eActorView(ship, 'observer')!;
    expect(view.items.map((i) => i.name)).toEqual(['Powder Keg', 'Reinforced Hull']);
    expect(JSON.stringify(view)).not.toContain('Smuggler compartment');
  });
});
