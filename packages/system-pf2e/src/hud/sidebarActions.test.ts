import { describe, expect, it } from 'vitest';
import type { TokenHudModel, TokenHudViewerContext } from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { weaponAmmoState } from '../inventory/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const token = createDocument('Token', { name: 'T' });
const model = (actor: ActorDocument, viewer?: TokenHudViewerContext): TokenHudModel =>
  PF2E_TOKEN_HUD_PROVIDER.buildHudModel(token, actor, 'en', viewer)!;
const run = (actor: ActorDocument, id: string, viewer?: TokenHudViewerContext) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en', viewer);
/** Applies the patches of an accepted action, as the host does. */
function apply(actor: ActorDocument, id: string, viewer?: TokenHudViewerContext): ActorDocument {
  const res = run(actor, id, viewer);
  expect(res, id).not.toBeNull();
  expect(res!.refused, `${id}: ${res!.message}`).toBeUndefined();
  return {
    ...actor,
    system: res!.actorSystemPatch ?? actor.system,
    items: res!.actorItemsPatch ?? res!.rollRequest?.spend?.(actor.items) ?? actor.items,
  };
}
const card = (m: TokenHudModel, id: string) =>
  m.drawers!.flatMap((d) => d.sections.flatMap((s) => s.items)).find((it) => it.id === id);
const chips = (m: TokenHudModel, id: string) =>
  (card(m, id)?.chipRows ?? []).flatMap((r) => r.chips);
const pc = (items: ItemDocument[], system: Record<string, unknown> = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    { details: { level: 5 }, abilities: { str: 4, dex: 2, con: 3 }, ...system },
    items,
  );

describe('Actions sidebar: toggles and stances', () => {
  const rage = () =>
    createPf2eItem(
      'feat',
      'Rage',
      {
        rules: [
          {
            key: 'RollOption',
            domain: 'all',
            option: 'rage',
            label: 'Raging',
            toggleable: true,
            value: false,
            suboptions: [
              { value: 'cold', label: 'Cold' },
              { value: 'fire', label: 'Fire' },
            ],
          },
        ],
      },
      { id: 'rage' },
    );

  it('switches a roll option and its suboption', () => {
    let actor = pc([rage()]);
    expect(card(model(actor), 'roll-option-rage')?.toggleActive).toBe(false);
    actor = apply(actor, 'toggle-roll-option:rage');
    expect(card(model(actor), 'roll-option-rage')?.toggleActive).toBe(true);
    actor = apply(actor, 'set-suboption:rage=fire');
    expect(card(model(actor), 'roll-option-rage')?.selects?.[0]?.selected).toBe('fire');
    expect(run(actor, 'set-suboption:rage=acid')).toBeNull();
    expect(run(actor, 'toggle-roll-option:unknown')).toBeNull();
  });

  it('keeps one stance at a time and refuses it outside of combat', () => {
    const stance = (id: string, name: string) =>
      createPf2eItem(
        'feat',
        name,
        { traits: { value: ['stance'] }, actionType: 'action', actions: 1 },
        { id },
      );
    const actor = pc([stance('crane', 'Crane Stance'), stance('wolf', 'Wolf Stance')]);
    expect(run(actor, 'toggle-stance:crane', { inCombat: false })).toMatchObject({ refused: true });

    const inCrane = apply(actor, 'toggle-stance:crane', { inCombat: true });
    expect(card(model(inCrane), 'stance-crane')?.toggleActive).toBe(true);
    const inWolf = apply(inCrane, 'toggle-stance:wolf');
    expect(card(model(inWolf), 'stance-crane')?.toggleActive).toBe(false);
    expect(card(model(inWolf), 'stance-wolf')?.toggleActive).toBe(true);
    expect(inWolf.items.filter((it) => it.type === 'effect')).toHaveLength(1);
    expect(apply(inWolf, 'toggle-stance:wolf').items.some((it) => it.type === 'effect')).toBe(
      false,
    );
  });
});

describe('Actions sidebar: strikes', () => {
  it('fires both barrels for two rounds', () => {
    const bullets = createPf2eItem('consumable', 'Rounds', { quantity: 5 }, { id: 'rounds' });
    const gun = createPf2eItem(
      'weapon',
      'Double Musket',
      {
        carryType: 'held',
        equipped: true,
        carryType: 'held',
        category: 'martial',
        group: 'firearm',
        range: 60,
        reload: '1',
        damage: { dice: 1, die: 'd6', damageType: 'piercing' },
        traits: { value: ['double-barrel'] },
      },
      { id: 'gun' },
    );
    let actor = pc([gun, bullets]);
    const chip = (a: ActorDocument) =>
      card(model(a), 'strike-gun')!
        .chipRows!.flatMap((r) => r.chips)
        .find((c) => c.id === 'double-barrel');
    expect(chip(actor)?.active).toBe(false);
    actor = apply(actor, chip(actor)!.actionId!);
    expect(chip(actor)?.active).toBe(true);
    expect(card(model(actor), 'strike-gun')?.damageFormula).toContain('1d8');
    expect(
      weaponAmmoState(
        actor.items.find((it) => it.id === 'gun')!,
        actor.items,
        true,
      )?.expend,
    ).toBe(2);
  });

  const sword = () =>
    createPf2eItem(
      'weapon',
      'Bastard Sword',
      {
        carryType: 'held',
        carryType: 'held',
        equipped: true,
        damage: { dice: 1, die: 'd8', damageType: 'slashing' },
        traits: { value: ['two-hand-d12', 'versatile-p'] },
      },
      { id: 'sword' },
    );

  it('draws a worn bomb, refuses a spent attack and still rolls its damage', () => {
    const bomb = createPf2eItem(
      'weapon',
      "Alchemist's Fire",
      {
        group: 'bomb',
        baseItem: 'alchemical-bomb',
        category: 'martial',
        carryType: 'worn',
        quantity: 1,
        reload: '-',
        range: 20,
        traits: {
          value: ['alchemical', 'bomb', 'consumable', 'fire', 'splash'],
          rarity: 'common',
        },
        damage: { dice: 1, die: 'd8', damageType: 'fire' },
      },
      { id: 'bomb' },
    );
    let actor = pc([bomb]);
    expect(card(model(actor), 'strike-bomb')?.mapButtons).toHaveLength(3);
    actor = apply(actor, 'strike-attack:bomb:0');
    expect(quantity(actor, 'bomb')).toBe(0);
    expect(run(actor, 'strike-attack:bomb:0')).toMatchObject({ refused: true });
    expect(card(model(actor), 'strike-bomb')?.mapButtons).toBeUndefined();
    expect(card(model(actor), 'strike-bomb')?.damageFormula).toContain('1d8');
    expect(run(actor, 'strike-damage:bomb:normal')?.rollRequest).toMatchObject({ kind: 'damage' });
    expect(run(actor, 'strike-damage:bomb:crit')?.rollRequest).toMatchObject({ kind: 'damage' });
  });

  it('changes the grip and the versatile damage type of the derived strike', () => {
    let actor = pc([sword()]);
    expect(card(model(actor), 'strike-sword')?.damageFormula).toContain('d8');
    actor = apply(actor, 'auxiliary:sword:grip2');
    expect(card(model(actor), 'strike-sword')?.damageFormula).toContain('d12');
    actor = apply(actor, 'set-weapon-mode:sword:versatile:piercing');
    expect(card(model(actor), 'strike-sword')?.damageType).toBe('piercing');
    expect(chips(model(actor), 'strike-sword').find((c) => c.id === 'type-piercing')?.active).toBe(
      true,
    );
    actor = apply(actor, 'set-weapon-mode:sword:versatile:slashing');
    expect(card(model(actor), 'strike-sword')?.damageType).toBe('slashing');
  });

  it('sheathes a weapon into an inactive card and draws it again', () => {
    let actor = apply(pc([sword()]), 'set-carry:sword:worn');
    expect(card(model(actor), 'strike-sword')).toMatchObject({ inactive: true });
    expect(card(model(actor), 'strike-sword')?.mapButtons).toBeUndefined();
    actor = apply(actor, 'set-carry:sword:held');
    expect(card(model(actor), 'strike-sword')?.mapButtons).toHaveLength(3);
  });

  const ammo = (id: string, baseItem: string, system: Record<string, unknown> = {}) =>
    createPf2eItem(
      'ammo',
      id,
      { baseItem, quantity: 10, traits: { value: ['consumable'] }, ...system },
      { id },
    );
  const quantity = (actor: ActorDocument, id: string) =>
    (actor.items.find((it) => it.id === id)?.system as { quantity: number } | undefined)?.quantity;
  const ranged = (group: string, system: Record<string, unknown>) =>
    createPf2eItem(
      'weapon',
      group,
      { carryType: 'held', equipped: true, group, range: 100, ...system },
      { id: 'bow' },
    );

  it('loads a crossbow from the inventory and spends the loaded bolt', () => {
    let actor = pc([ranged('crossbow', { reload: '1' }), ammo('bolts', 'bolts', { quantity: 2 })]);
    expect(card(model(actor), 'strike-bow')).toMatchObject({ inactive: true });
    expect(run(actor, 'strike-attack:bow:0')).toMatchObject({ refused: true });

    actor = apply(actor, 'reload-weapon:bow');
    expect(quantity(actor, 'bolts')).toBe(1);
    expect(run(actor, 'reload-weapon:bow')).toMatchObject({ refused: true });
    expect(run(actor, 'strike-attack:bow:1')?.rollRequest).toMatchObject({ kind: 'attack' });
    actor = apply(actor, 'strike-attack:bow:0');
    expect(run(actor, 'strike-attack:bow:1')).toMatchObject({ refused: true });

    actor = apply(apply(actor, 'reload-weapon:bow'), 'strike-attack:bow:0');
    expect(actor.items.map((it) => it.id)).toEqual(['bow']);
    expect(run(actor, 'reload-weapon:bow')).toMatchObject({ refused: true });
  });

  it('returns unloaded ammunition to its stack', () => {
    let actor = pc([ranged('crossbow', { reload: '1' }), ammo('bolts', 'bolts')]);
    actor = apply(actor, 'reload-weapon:bow');
    expect(quantity(actor, 'bolts')).toBe(9);
    actor = apply(actor, 'unload-ammo:bow:bolts');
    expect(quantity(actor, 'bolts')).toBe(10);
    expect(run(actor, 'strike-attack:bow:0')).toMatchObject({ refused: true });
  });

  it('asks which ammunition to load and fills a weapon with several places', () => {
    const gun = ranged('firearm', {
      reload: '1',
      traits: { value: ['capacity-3'] },
      ammo: { baseType: 'rounds-pepperbox', builtIn: false, capacity: 1 },
    });
    let actor = pc([gun, ammo('rounds', 'rounds'), ammo('arrows', 'arrows')]);
    const options = run(actor, 'reload-weapon:bow')!.dialog!.options!;
    // Arrows do not fit a gun
    expect(options.map((o) => o.actionId)).toEqual([
      'reload-weapon:bow:rounds',
      'reload-weapon:bow:rounds:all',
    ]);
    expect(run(actor, 'reload-weapon:bow:arrows')).toBeNull();
    actor = apply(actor, 'reload-weapon:bow:rounds:all');
    expect(quantity(actor, 'rounds')).toBe(7);
    actor = apply(actor, 'strike-attack:bow:0');
    expect(chips(model(actor), 'strike-bow').map((c) => c.label)).toContain('rounds 2/3');
  });

  it('spends the shots of a magazine before the magazine itself', () => {
    const repeating = ranged('crossbow', {
      reload: '0',
      traits: { value: ['repeating'] },
      ammo: { baseType: 'magazine-repeating-crossbow', builtIn: false, capacity: 1 },
    });
    const magazine = ammo('mag', 'repeating-crossbow-magazine', {
      quantity: 1,
      uses: { value: 2, max: 5, autoDestroy: true },
    });
    let actor = apply(pc([repeating, magazine, ammo('bolts', 'bolts')]), 'reload-weapon:bow');
    actor = apply(apply(actor, 'strike-attack:bow:0'), 'strike-attack:bow:0');
    expect(run(actor, 'strike-attack:bow:0')).toMatchObject({ refused: true });
    expect(quantity(actor, 'bolts')).toBe(10);
  });

  it('shoots a bow only with a linked stack of arrows', () => {
    let actor = pc([ranged('bow', { reload: '0' }), ammo('arrows', 'arrows', { quantity: 1 })]);
    expect(run(actor, 'strike-attack:bow:0')).toMatchObject({ refused: true });
    expect(run(actor, 'link-ammo:bow:sword')).toBeNull();
    actor = apply(actor, 'link-ammo:bow:arrows');
    expect(card(model(actor), 'strike-bow')?.selects?.[0]?.selected).toBe('arrows');
    actor = apply(actor, 'strike-attack:bow:0');
    expect(run(actor, 'strike-attack:bow:0')).toMatchObject({ refused: true });
  });

  it('loads a weapon into another one and tells of special ammunition', () => {
    const dart = createPf2eItem(
      'weapon',
      'Dart',
      { baseItem: 'dart', group: 'dart', canBeAmmo: true, quantity: 2 },
      { id: 'dart' },
    );
    const thrower = ranged('firearm', {
      reload: '1',
      ammo: { baseType: 'dart', builtIn: false, capacity: 1 },
    });
    let actor = pc([thrower, dart, ammo('bolts', 'bolts')]);
    actor = apply(actor, 'reload-weapon:bow');
    expect(quantity(actor, 'dart')).toBe(1);
    expect(run(actor, 'strike-attack:bow:0')?.rollRequest?.spentText).toBeUndefined();

    const silver = ammo('silver', 'arrows', { craftableAs: [], quantity: 2 });
    let archer = pc([ranged('bow', { reload: '0' }), silver]);
    archer = apply(archer, 'link-ammo:bow:silver');
    expect(run(archer, 'strike-attack:bow:0')?.rollRequest?.spentText).toBe('Uses silver');
  });

  it('gives a thrown melee weapon its own attack, with Dexterity and the range', () => {
    const dagger = createPf2eItem(
      'weapon',
      'Dagger',
      {
        carryType: 'held',
        carryType: 'held',
        equipped: true,
        damage: { dice: 1, die: 'd4', damageType: 'piercing' },
        traits: { value: ['thrown-10', 'agile'] },
      },
      { id: 'dagger' },
    );
    const actor = pc([dagger]);
    expect(card(model(actor), 'strike-dagger')?.chipRows?.[0]).toMatchObject({
      id: 'thrown',
      label: 'Thrown, 10 ft',
    });
    const melee = card(model(actor), 'strike-dagger')!.mapButtons![0]!.formula;
    const thrown = run(actor, 'strike-attack:dagger:0:thrown')!.rollRequest!;
    // Strength 4 in melee, Dexterity 2 when thrown; the damage keeps Strength
    expect(thrown.formula).not.toBe(melee);
    expect(thrown.damageFormula).toBe('{(1d4 + 4)[piercing]}');
    expect(thrown.damageRef).toEqual({ source: 'strike', item: 'dagger', usage: 'thrown' });
    expect(thrown.traits).toContain('thrown');
    expect(run(actor, 'strike-damage:dagger:crit:thrown')?.rollRequest).toMatchObject({
      kind: 'damage',
      damageRef: { source: 'strike', item: 'dagger', usage: 'thrown', outcome: 'criticalSuccess' },
    });
  });

  it('rolls every damage part of an NPC attack', () => {
    const jaws = createPf2eItem(
      'melee',
      'Jaws',
      {
        bonus: 12,
        damageRolls: [
          { damage: '2d8+4', damageType: 'piercing' },
          { damage: '1d6', damageType: 'fire' },
        ],
      },
      { id: 'jaws' },
    );
    const npc = createPf2eActor('npc', 'Drake', {}, [jaws]);
    // One roll with every part, like `StrikeAttackPopout` and the sheet
    expect(card(model(npc), 'npc-strike-jaws')).toMatchObject({
      subtitle: '2d8 + 4 piercing + 1d6 fire',
      damageRef: { source: 'strike', item: 'jaws' },
      critDamageText: '2 * (2d8 + 4) piercing + 2 * 1d6 fire',
    });
    expect(run(npc, 'strike-damage:jaws:crit')?.rollRequest).toMatchObject({
      formula: '{(2d8 + 4)[piercing],1d6[fire]}',
      damageRef: { source: 'strike', item: 'jaws', outcome: 'criticalSuccess' },
      kind: 'damage',
    });
    expect(run(npc, 'strike-attack:jaws:1')?.rollRequest).toMatchObject({
      check: { action: 'strike', item: 'jaws', map: 1 },
      damageRef: { source: 'strike', item: 'jaws', map: 1 },
    });
  });
});

describe('Actions sidebar: elemental blasts', () => {
  const kineticist = (extra: Record<string, unknown> = {}, items: ItemDocument[] = []) =>
    pc(
      [
        createPf2eItem('class', 'Kineticist', { slug: 'kineticist' }),
        createPf2eItem('feat', 'Aerial Boomerang', { traits: { value: ['impulse', 'air'] } }),
        createPf2eItem('effect', 'Effect: Kinetic Aura', { slug: 'effect-kinetic-aura' }),
        ...items,
      ],
      extra,
    );

  it('lists only the elements of a kineticist', () => {
    expect(card(model(kineticist()), 'blast-air')).toBeDefined();
    expect(card(model(kineticist()), 'blast-fire')).toBeUndefined();
    const feat = createPf2eItem('feat', 'Aerial Boomerang', {
      traits: { value: ['impulse', 'air'] },
    });
    expect(card(model(pc([feat])), 'blast-air')).toBeUndefined();
    expect(run(kineticist(), 'blast-attack:fire:melee:0')).toBeNull();
  });

  it('has nothing to blast with until the kinetic aura is active', () => {
    const actor = kineticist();
    const closed = { ...actor, items: actor.items.filter((it) => it.type !== 'effect') };
    expect(card(model(closed), 'blast-air')).toBeUndefined();
    expect(run(closed, 'blast-attack:air:melee:0')).toMatchObject({ refused: true });
  });

  it('reshapes the blast with a weapon infusion', () => {
    const infusion = createPf2eItem('effect', 'Effect: Weapon Infusion', {
      slug: 'effect-weapon-infusion',
    });
    const actor = kineticist({}, [infusion]);
    const roll = (mode: string, i: number) =>
      run(actor, `blast-attack:air:${mode}:${i}`)!.rollRequest!;
    const value = (formula: string) => Number(formula.replace(/^1d20/, '').replace(/\s/g, '') || 0);
    // Agile in melee, volley at range by default
    expect(value(roll('melee', 0).formula) - value(roll('melee', 2).formula)).toBe(8);
    expect(value(roll('ranged', 0).formula) - value(roll('ranged', 2).formula)).toBe(10);
    expect(roll('melee', 0).traits).toContain('agile');
    expect(roll('ranged', 0).traits).toContain('volley-30');
    expect(run(actor, 'set-blast-type:air:piercing')).not.toBeNull();
    expect(card(model(actor), 'blast-air')?.chipRows?.[1]?.label).toContain('100');
  });

  it('applies MAP, the damage type and the two-action cost', () => {
    let actor = kineticist();
    const mod = (i: number) => {
      const { formula } = run(actor, `blast-attack:air:ranged:${i}`)!.rollRequest!;
      // A zero modifier leaves a bare die
      return Number(formula.replace(/^1d20/, '').replace(/\s/g, '') || 0);
    };
    expect(mod(0) - mod(2)).toBe(10);
    actor = apply(actor, 'set-blast-type:air:slashing');
    expect(run(actor, 'blast-damage:air:ranged:normal')?.rollRequest?.damageRef).toMatchObject({
      source: 'blast',
      item: 'air',
      usage: 'ranged',
      damageType: 'slashing',
      cost: 1,
    });
    expect(run(actor, 'set-blast-type:air:fire')).toBeNull();
    const one = run(actor, 'blast-damage:air:ranged:normal')?.rollRequest?.formula;
    actor = apply(actor, 'toggle-blast-cost');
    expect(run(actor, 'blast-damage:air:ranged:normal')?.rollRequest?.formula).not.toBe(one);
    expect(card(model(actor), 'blast-cost')?.toggleActive).toBe(true);
  });
});

describe('Actions sidebar: actions', () => {
  it('counts the frequency down and refuses at zero', () => {
    const action = createPf2eItem(
      'action',
      'Smite',
      { actionType: 'action', actions: 1, frequency: { value: 1, max: 1, per: 'day' } },
      { id: 'smite' },
    );
    let actor = pc([action]);
    expect(run(actor, 'use-action:smite')?.chatCard?.title).toBe('Smite');
    actor = apply(actor, 'use-action:smite');
    expect(card(model(actor), 'act-item-smite')).toMatchObject({ inactive: true });
    const refused = run(actor, 'use-action:smite');
    expect(refused).toMatchObject({ refused: true });
    expect(refused?.chatCard).toBeUndefined();
    actor = apply(actor, 'adjust-frequency:smite:1');
    expect(card(model(actor), 'act-item-smite')?.counters?.[0]?.value).toBe(1);
    expect(run(actor, 'adjust-frequency:smite:1')).toBeNull();
  });

  it('toggles an exploration activity', () => {
    const search = createPf2eItem(
      'action',
      'Search',
      { traits: { value: ['exploration'] } },
      { id: 's' },
    );
    let actor = apply(pc([search], { exploration: ['gone'] }), 'toggle-exploration:s');
    expect(actor.system.exploration).toEqual(['s']);
    expect(card(model(actor), 'act-item-s')?.toggleActive).toBe(true);
    actor = apply(actor, 'toggle-exploration:s');
    expect(card(model(actor), 'act-item-s')?.toggleActive).toBe(false);
    actor = apply(apply(actor, 'toggle-exploration:s'), 'clear-exploration');
    expect(actor.system.exploration).toEqual([]);
    expect(run(actor, 'toggle-exploration:search')).toBeNull();
  });
});

describe('Items sidebar', () => {
  const gear = (id: string, system: Record<string, unknown> = {}) =>
    createPf2eItem('equipment', id, system, { id });
  const bag = (id: string, system: Record<string, unknown> = {}) =>
    createPf2eItem('backpack', id, system, { id });
  const sys = (actor: ActorDocument, id: string) =>
    actor.items.find((it) => it.id === id)!.system as Record<string, unknown>;
  const investedCount = (actor: ActorDocument): number =>
    (preparePf2eActor(actor).system.derived as CharacterDerivedData).bulk.investedCount;

  it('nests the contents of open containers and refuses loops', () => {
    let actor = pc([bag('bag'), bag('pouch'), gear('rope')]);
    actor = apply(actor, 'set-carry:pouch:in=bag');
    actor = apply(actor, 'set-carry:rope:in=pouch');
    expect(sys(actor, 'rope')).toMatchObject({
      carryType: 'stowed',
      containerId: 'pouch',
      equipped: false,
    });
    expect(card(model(actor), 'item-rope')?.depth).toBe(2);
    expect(run(actor, 'set-carry:bag:in=pouch')).toMatchObject({ refused: true });
    expect(run(actor, 'set-carry:bag:in=missing')).toBeNull();

    const closed = apply(actor, 'toggle-container:bag');
    expect(card(model(closed), 'item-rope')).toBeUndefined();
    // Deleting a container moves its contents one level up
    const without = apply(actor, 'delete-item:pouch');
    expect(sys(without, 'rope').containerId).toBe('bag');
    expect(sys(apply(actor, 'set-carry:rope:worn'), 'rope').containerId).toBeNull();
  });

  it('counts an invested item only while it is within reach', () => {
    const ring = gear('ring', { carryType: 'worn', traits: { value: ['invested'] } });
    let actor = apply(pc([ring, bag('bag')]), 'toggle-invested:ring');
    expect(sys(actor, 'ring').invested).toBe(true);
    expect(investedCount(actor)).toBe(1);
    actor = apply(actor, 'set-carry:ring:in=bag');
    expect(sys(actor, 'ring')).toMatchObject({ carryType: 'stowed', containerId: 'bag' });
    expect(investedCount(actor)).toBe(0);
    expect(run(actor, 'toggle-invested:ring')).toMatchObject({ refused: true });
    expect(run(pc([gear('rope')]), 'toggle-invested:rope')).toBeNull();
  });

  it('changes the quantity without going below zero and splits a stack', () => {
    let actor = pc([gear('torch', { quantity: 5 })]);
    expect(run(actor, 'split-item:torch')?.dialog?.form).toMatchObject({
      fields: [{ id: 'amount', value: 2, min: 1, max: 4 }],
      actionPrefix: 'split-item:torch:',
    });
    const split = apply(actor, 'split-item:torch:amount=2');
    expect(split.items.map((it) => (it.system as { quantity: number }).quantity)).toEqual([3, 2]);
    expect(new Set(split.items.map((it) => it.id)).size).toBe(2);
    expect(run(actor, 'split-item:torch:5')).toMatchObject({ refused: true });
    actor = apply(actor, 'adjust-quantity:torch:-9');
    expect(sys(actor, 'torch').quantity).toBe(0);
    expect(run(actor, 'adjust-quantity:torch:-1')).toBeNull();
  });

  it('uses a consumable: uses, then quantity, then the item', () => {
    const potion = createPf2eItem(
      'consumable',
      'Potion',
      { category: 'potion', quantity: 2, uses: { value: 1, max: 1, autoDestroy: true } },
      { id: 'potion' },
    );
    let actor = apply(pc([potion]), 'use-consumable:potion');
    expect(sys(actor, 'potion').quantity).toBe(1);
    actor = apply(actor, 'use-consumable:potion');
    expect(actor.items).toHaveLength(0);

    const empty = createPf2eItem('consumable', 'Empty', { quantity: 0 }, { id: 'empty' });
    const res = run(pc([empty]), 'use-consumable:empty');
    expect(res).toMatchObject({ refused: true });
    expect(res?.chatCard).toBeUndefined();
  });

  it('a healing potion heals at once', () => {
    const potion = createPf2eItem(
      'consumable',
      'Healing Potion',
      {
        category: 'potion',
        damage: { formula: '1d8', type: 'untyped', kind: 'healing' },
        traits: { value: ['healing', 'potion'] },
      },
      { id: 'potion' },
    );
    const res = run(pc([potion]), 'use-consumable:potion');
    expect(res?.chatCard).toBeUndefined();
    expect(res?.rollRequest).toMatchObject({
      kind: 'damage',
      formula: '{(1d8)[healing]}',
      damageType: 'healing',
      title: 'Healing Potion',
    });
  });

  it('offers a repair check only for a damaged item', () => {
    const shield = (value: number) =>
      createPf2eItem('shield', 'Buckler', { hp: { value, max: 20 } }, { id: 'shield' });
    expect(run(pc([shield(4)]), 'repair-item:shield')?.rollRequest?.kind).toBe('skill');
    expect(run(pc([shield(20)]), 'repair-item:shield')).toMatchObject({ refused: true });
  });

  it('repairs or damages the item from the chat card of the check', () => {
    const shield = createPf2eItem(
      'shield',
      'Buckler',
      { level: 1, hardness: 3, hp: { value: 4, max: 20 } },
      { id: 'shield' },
    );
    const actor = pc([shield], { proficiencies: { skills: { crafting: 2 } } });
    const roll = run(actor, 'repair-item:shield')!.rollRequest!;
    expect(roll.dc).toBe(15);
    expect(roll.actions?.map((a) => [a.outcomes?.[0], a.actionId])).toEqual([
      ['criticalSuccess', 'card:repair-restore:shield:30'],
      ['success', 'card:repair-restore:shield:15'],
      ['criticalFailure', 'card:repair-roll-damage:shield'],
    ]);
    const hp = (a: ActorDocument) => (sys(a, 'shield').hp as { value: number }).value;
    expect(hp(apply(actor, 'card:repair-restore:shield:30'))).toBe(20);
    expect(run(actor, 'card:repair-roll-damage:shield')?.rollRequest).toMatchObject({
      formula: '2d6',
      suppressDamageButtons: true,
    });
    // Hardness 3 is taken off first
    expect(hp(apply(actor, 'card:repair-damage:shield:5'))).toBe(2);
    expect(run(actor, 'card:repair-damage:shield:3')?.actorItemsPatch).toBeUndefined();
  });

  it('shows the GM the DCs of an unidentified item and posts the checks without its name', () => {
    const wand = createPf2eItem(
      'consumable',
      'Wand of Fire',
      { level: 3, identified: false, traits: { value: ['magical', 'arcane'], rarity: 'rare' } },
      { id: 'wand' },
    );
    const actor = pc([wand]);
    const gm = { isGm: true };
    const dcs = (id: string, viewer = {}) =>
      Object.fromEntries(
        run(actor, id, { ...gm, ...viewer })!.dialog!.rows!.map((r) => [r.label, r.value]),
      );
    // Level 3 is DC 18, rare +5, another tradition +5
    expect(dcs('toggle-identified:wand')).toMatchObject({ Arcana: '23', Nature: '28' });
    expect(dcs('identify-dcs:wand:normal')).toMatchObject({ Arcana: '18', Nature: '23' });
    const lenient = { getSetting: (key: string) => (key.startsWith('identify') ? '0' : undefined) };
    expect(dcs('identify-dcs:wand:normal', lenient)).toMatchObject({ Nature: '18' });
    const posted = run(actor, 'identify-post:wand:normal', gm)!.chatCard!;
    expect(posted.content).toContain('@Check[type:arcana|dc:18');
    expect(JSON.stringify(posted)).not.toContain('Wand of Fire');
    expect(run(actor, 'identify-dcs:wand:normal')).toBeNull();
  });

  it('never shows players the name of an unidentified item', () => {
    const wand = createPf2eItem(
      'consumable',
      'Cursed Elixir',
      { description: 'It kills you', quantity: 3, traits: { value: ['cursed'], rarity: 'rare' } },
      { id: 'x' },
    );
    const actor = pc([wand]);
    expect(run(actor, 'toggle-identified:x')).toMatchObject({ refused: true });
    const hidden = apply(actor, 'toggle-identified:x', { isGm: true });

    const forPlayer = JSON.stringify(model(hidden));
    for (const secret of ['Cursed Elixir', 'It kills you', 'cursed'])
      expect(forPlayer).not.toContain(secret);
    expect(JSON.stringify(run(hidden, 'use-consumable:x')?.chatCard)).not.toMatch(/Cursed|kills/);
    expect(run(hidden, 'edit-item:x')).toMatchObject({ refused: true });
    expect(card(model(hidden, { isGm: true }), 'item-x')?.subtitle).toBe('Cursed Elixir');
    expect(run(hidden, 'edit-item:x', { isGm: true })?.openItemSheet?.itemId).toBe('x');

    const shown = apply(hidden, 'toggle-identified:x:now', { isGm: true });
    expect(card(model(shown), 'item-x')?.label).toBe('Cursed Elixir');
  });

  it('does not write prepared data back into the documents', () => {
    const actor = model(pc([gear('rope')]));
    expect(actor).toBeDefined();
    const res = run(pc([gear('rope'), gear('torch')]), 'adjust-quantity:rope:1');
    for (const it of res!.actorItemsPatch!) expect(it.system).not.toHaveProperty('derived');
    const sysPatch = run(pc([]), 'clear-exploration')!.actorSystemPatch!;
    expect(sysPatch).not.toHaveProperty('derived');
  });
});
