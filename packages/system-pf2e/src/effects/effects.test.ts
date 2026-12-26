import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuraAutomationInput, TokenHudInteractionResult, TokenHudModel } from '@delve/sdk';
import {
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import { PF2E_COMBAT_AUTOMATION } from '../combat/liveAutomation.js';
import { mapFoundryItemSystem, type Pf2eCompendiumEntry } from '../compendium/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { resolveRuleNumber } from '../rules/elements/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { pf2eEffectLibrary } from './effectLibrary.js';
import { preloadSelfEffects } from './selfEffects.js';
import { rewriteMathCalls } from '../rules/elements/index.js';

const FEAT = 'Compendium.pf2e.feat-effects.Item.';
const COND = 'Compendium.pf2e.conditionitems.Item.';

const entry = (
  id: string,
  category: Pf2eCompendiumEntry['category'],
  slug: string,
  nameEn: string,
  rules: Record<string, unknown>[] = [],
  more: Partial<Pf2eCompendiumEntry> = {},
): Pf2eCompendiumEntry => ({
  id: `fvtt-${id.padEnd(16, '0')}`,
  documentType: 'Item',
  category,
  slug,
  nameEn,
  nameRu: `${nameEn} (ru)`,
  descEn: '',
  descRu: '',
  level: 1,
  rarity: 'common',
  traits: [],
  source: 'Test',
  rules,
  system: {},
  ...more,
});

const feet = (value: number, ...predicate: unknown[]) => ({
  label: `PF2E.Foot.Preformatted.${value}`,
  value,
  ...(predicate.length > 0 ? { predicate } : {}),
});

const ENTRIES: Pf2eCompendiumEntry[] = [
  entry('crane', 'effect', 'stance-crane-stance', 'Stance: Crane Stance', [
    { key: 'FlatModifier', selector: 'ac', type: 'circumstance', value: 1 },
    {
      key: 'Strike',
      category: 'unarmed',
      label: 'PF2E.SpecificRule.Stance.Attack.CraneWing',
      damage: { base: { damageType: 'bludgeoning', dice: 1, die: 'd6' } },
      traits: ['agile', 'finesse', 'nonlethal', 'unarmed'],
    },
  ]),
  entry('kaiju', 'effect', 'stance-kaiju-stance', 'Stance: Kaiju Stance', [
    { key: 'GrantItem', inMemoryOnly: true, uuid: `${COND}Clumsy` },
  ]),
  entry('clumsy', 'condition', 'clumsy', 'Clumsy', [], {
    system: { value: { isValued: true, value: 1 }, active: true },
  }),
  // packs/pf2e/feat-effects/effect-kinetic-aura.json
  entry('kinetic', 'effect', 'effect-kinetic-aura', 'Effect: Kinetic Aura', [
    {
      key: 'ChoiceSet',
      adjustName: false,
      flag: 'auraRadius',
      choices: [
        feet(5, 'feat:aura-shaping'),
        feet(10),
        feet(15, 'feat:aura-shaping'),
        feet(25, 'feat:aura-shaping', { gte: ['self:level', 15] }),
      ],
    },
    {
      key: 'Aura',
      slug: 'kinetic-aura',
      level: '@actor.level',
      radius: '@item.flags.system.rulesSelections.auraRadius',
      traits: ['primal'],
    },
    {
      key: 'ActiveEffectLike',
      mode: 'override',
      path: 'flags.system.kineticist.auraRadius',
      value: '@item.flags.system.rulesSelections.auraRadius',
    },
  ]),
  entry('courage', 'effect', 'effect-courage', 'Effect: Courage', [
    { key: 'FlatModifier', selector: 'attack', type: 'status', value: 1 },
  ]),
  entry('sting', 'effect', 'effect-sting', 'Effect: Sting', [
    { key: 'FlatModifier', selector: 'ac', type: 'circumstance', value: -1 },
  ]),
  entry('channel', 'action', 'channel-elements', 'Channel Elements', [], {
    system: { selfEffect: { uuid: `${FEAT}Effect: Kinetic Aura`, name: 'Effect: Kinetic Aura' } },
  }),
  entry(
    'badge',
    'effect',
    'effect-focus',
    'Effect: Focus',
    [{ key: 'FlatModifier', selector: 'will', type: 'status', value: '@item.badge.value' }],
    { system: { badge: { type: 'counter', value: 2, max: 4 } } },
  ),
  // packs/pf2e/feat-effects/effect-osteo-armaments.json
  entry('osteo', 'effect', 'effect-osteo-armaments', 'Effect: Osteo Armaments', [
    {
      key: 'ChoiceSet',
      adjustName: false,
      flag: 'weapon',
      choices: {
        filter: [{ nor: ['item:category:unarmed', 'item:magical', 'item:trait:consumable'] }],
        itemType: 'weapon',
      },
    },
    {
      key: 'GrantItem',
      onDeleteActions: { grantee: 'cascade', granter: 'cascade' },
      uuid: '{item|flags.system.rulesSelections.weapon}',
    },
    {
      key: 'ItemAlteration',
      itemType: 'weapon',
      mode: 'upgrade',
      property: 'runes-potency',
      predicate: ['item:granter:id:{item|id}'],
      value: 'ternary(gte(@actor.level,10),2,1)',
    },
  ]),
  entry('bone', 'action', 'osteo-armaments', 'Osteo Armaments', [], {
    system: { selfEffect: { uuid: `${FEAT}Effect: Osteo Armaments`, name: '' } },
  }),
  entry('scythe', 'weapon', 'scythe', 'Scythe', [], { system: { category: 'martial' } }),
  entry('sickle', 'weapon', 'sickle', 'Sickle', [], { system: { category: 'simple' } }),
  entry('claw', 'weapon', 'claw', 'Claw', [], { system: { category: 'unarmed' } }),
  entry('flair', 'feat', 'flair-rider', 'Flair Rider', [], { traits: ['stance'] }),
];

const source = {
  listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
  getEntries: async (ids: readonly string[]) => ENTRIES.filter((e) => ids.includes(e.id)),
};
beforeEach(() => pf2eEffectLibrary.setSource(source));
afterEach(() => pf2eEffectLibrary.setSource(null));

const run = (actor: ActorDocument, id: string): TokenHudInteractionResult | null =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en', { inCombat: true });
/** Runs an action as the host does: waits for data and applies the patches. */
async function use(actor: ActorDocument, id: string): Promise<ActorDocument> {
  let res = run(actor, id);
  if (res?.pending) {
    expect(res.refused).toBe(true);
    await res.pending;
    res = run(actor, id);
  }
  expect(res?.refused, res?.message).toBeUndefined();
  expect(res?.dialog).toBeUndefined();
  return {
    ...actor,
    system: res?.actorSystemPatch ?? actor.system,
    items: res?.actorItemsPatch ?? actor.items,
  };
}
const pc = (items: ItemDocument[] = [], level = 5): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    { details: { level }, abilities: { str: 4, dex: 2, con: 3, int: 0, wis: 1, cha: 0 } },
    items,
  );
const derived = (actor: ActorDocument): CharacterDerivedData =>
  preparePf2eActor(actor).system.derived as unknown as CharacterDerivedData;
const effects = (actor: ActorDocument): ItemDocument[] =>
  actor.items.filter((it) => it.type === 'effect');
const ability = (
  type: 'feat' | 'action',
  id: string,
  name: string,
  system: Record<string, unknown> = {},
): ItemDocument => createPf2eItem(type, name, system, { id });
const stance = (id: string, name: string, effect: string): ItemDocument =>
  ability('feat', id, name, {
    traits: { value: ['stance'] },
    selfEffect: { uuid: `${FEAT}${effect}`, name: effect },
  });
const card = (model: TokenHudModel, id: string) =>
  model.drawers!.flatMap((d) => d.sections.flatMap((s) => s.items)).find((it) => it.id === id);

describe('self-applied effects', () => {
  it('keeps selfEffect of actions and feats when Foundry data is mapped', () => {
    const selfEffect = { uuid: `${FEAT}Stance: Crane Stance`, name: 'Stance: Crane Stance' };
    for (const type of ['feat', 'action']) {
      expect(mapFoundryItemSystem(type, { selfEffect })?.system.selfEffect).toEqual(selfEffect);
      expect(mapFoundryItemSystem(type, {})?.system).not.toHaveProperty('selfEffect');
    }
  });

  it('puts the real stance effect with its rules on the actor', async () => {
    const before = pc([
      stance('crane', 'Crane Stance', 'Stance: Crane Stance'),
      stance('kaiju', 'Kaiju Stance', 'Stance: Kaiju Stance'),
    ]);
    const crane = await use(before, 'toggle-stance:crane');
    expect(derived(crane).ac.totalModifier).toBe(derived(before).ac.totalModifier + 1);
    expect(derived(crane).strikes.map((s) => s.name)).toContain('Crane Wing');

    // Another stance replaces it and brings the condition it grants; leaving takes both away
    const kaiju = await use(crane, 'toggle-stance:kaiju');
    expect(kaiju.items.map((it) => it.name)).toEqual([
      'Crane Stance',
      'Kaiju Stance',
      'Stance: Kaiju Stance',
      'Clumsy',
    ]);
    expect(derived(kaiju).ac.totalModifier).toBeLessThan(derived(before).ac.totalModifier);
    expect((await use(kaiju, 'toggle-stance:kaiju')).items).toHaveLength(2);
  });

  it('marks a stance the compendium does not know and says that bonuses are missing', async () => {
    const actor = pc([ability('feat', 'x', 'Unknown Stance', { traits: { value: ['stance'] } })]);
    await run(actor, 'toggle-stance:x')!.pending;
    const res = run(actor, 'toggle-stance:x');
    expect(res?.message).toContain('by hand');
    expect(res?.actorItemsPatch).toHaveLength(2);
  });

  it('does not offer a stance that has no effect in the rules data', async () => {
    const actor = pc([ability('feat', 'x', 'Flair Rider', { traits: { value: ['stance'] } })]);
    const model = (): string =>
      JSON.stringify(
        PF2E_TOKEN_HUD_PROVIDER.buildHudModel(createDocument('Token', {}), actor, 'en'),
      );
    await preloadSelfEffects(actor.items);
    expect(model()).not.toContain('stance-x');
    expect(run(actor, 'toggle-stance:x')).toBeNull();
  });

  it('offers weapons of the compendium, grants the chosen one and alters only it', async () => {
    const actor = pc([ability('action', 'oa', 'Osteo Armaments')]);
    await run(actor, 'use-action:oa')!.pending;
    const options = run(actor, 'use-action:oa')!.dialog!.options!;
    expect(options.map((o) => o.label)).toEqual(['Scythe', 'Sickle']);
    const res = run(actor, options[0]!.actionId)!;
    const armed = { ...actor, items: res.actorItemsPatch! };
    const scythe = armed.items.find((it) => it.name === 'Scythe')!;
    const held = {
      ...armed,
      items: [
        ...armed.items.filter((it) => it !== scythe),
        ...[scythe, { ...scythe, id: 'own', flags: {} }].map((it) => ({
          ...it,
          system: { ...it.system, equipped: true, carryType: 'held' },
        })),
      ],
    };
    const attack = (id: string) =>
      derived(held).strikes.find((s) => s.itemId === id)!.attackModifier;
    expect(attack(scythe.id)).toBe(attack('own') + 1);
  });

  it('applies the kinetic aura by Channel Elements with the only allowed radius', async () => {
    // The item itself has no `selfEffect`: it is found through its compendium entry
    const actor = pc([ability('action', 'ce', 'Channel Elements')]);
    const on = await use(actor, 'use-action:ce');
    expect(effects(on).map((it) => it.system.slug)).toEqual(['effect-kinetic-aura']);
    expect(derived(on).auras).toMatchObject([
      { slug: 'kinetic-aura', label: 'Kinetic Aura', radius: 10, level: 5 },
    ]);
    expect(derived(on).synthetics.activeEffectLikes).toMatchObject([{ value: 10 }]);
    expect(effects(await use(on, 'use-action:ce'))).toHaveLength(0);
  });

  it('asks for a choice when there is more than one', async () => {
    const actor = pc([
      ability('action', 'ce', 'Channel Elements'),
      ability('feat', 'as', 'Aura Shaping'),
    ]);
    await run(actor, 'use-action:ce')!.pending;
    const options = run(actor, 'use-action:ce')!.dialog!.options!;
    expect(options.map((o) => o.label)).toEqual(['5 feet', '10 feet', '15 feet']);
    const on = await use(actor, options[2]!.actionId);
    expect(derived(on).auras[0]?.radius).toBe(15);
  });

  it('spends a use only when the action really happens', async () => {
    const actor = pc([
      ability('action', 'f', 'Focus', {
        frequency: { value: 1, max: 1, per: 'day' },
        selfEffect: { uuid: `${FEAT}Effect: Focus`, name: 'Effect: Focus' },
      }),
    ]);
    const first = run(actor, 'use-action:f');
    expect(first?.actorItemsPatch).toBeUndefined();
    const on = await use(actor, 'use-action:f');
    expect(on.items[0]!.system.frequency).toMatchObject({ value: 0 });

    // The counter of the effect stays connected with its rules
    const will = (a: ActorDocument) => derived(a).saves.will.totalModifier;
    expect(will(on)).toBe(will(actor) + 2);
    expect(will(await use(on, `increase-effect:${on.items[1]!.id}`))).toBe(will(actor) + 3);
  });

  it('answers at once without a compendium', () => {
    pf2eEffectLibrary.setSource(null);
    const res = run(pc([ability('action', 'a', 'Anything')]), 'use-action:a');
    expect(res?.pending).toBeUndefined();
    expect(res?.chatCard?.title).toBe('Anything');
  });

  it('translates math calls of Foundry', () => {
    const value = rewriteMathCalls('ternary(gte(@actor.level,10),7,floor(5/2))+1');
    const at = (actorLevel: number) =>
      resolveRuleNumber(value, { actorLevel, itemLevel: 1, abilities: {}, selections: {} });
    expect([at(9), at(10)]).toEqual([3, 8]);
  });
});

describe('Follow the Expert', () => {
  it('asks for the skill and the proficiency and gives the real bonus', async () => {
    const actor = pc();
    const skills = run(actor, 'toggle-follow-expert')!.dialog!.options!;
    expect(skills).toHaveLength(17);
    const stealth = skills.find((o) => o.label === 'Stealth')!;
    const ranks = run(actor, stealth.actionId)!.dialog!.options!;
    expect(ranks.map((o) => o.label)).toEqual(['Expert', 'Master', 'Legendary']);
    const on = await use(actor, ranks[1]!.actionId);
    const mod = (a: ActorDocument, s: 'stealth' | 'arcana') => derived(a).skills[s].totalModifier;
    expect(mod(on, 'stealth')).toBe(mod(actor, 'stealth') + 5 + 3);
    expect(mod(on, 'arcana')).toBe(mod(actor, 'arcana'));

    const model = (a: ActorDocument) =>
      PF2E_TOKEN_HUD_PROVIDER.buildHudModel(createDocument('Token', { name: 'T' }), a, 'en')!;
    const chips = card(model(on), 'follow-the-expert')!.chipRows![0]!.chips;
    expect(chips.map((c) => c.active)).toEqual([false, true, false]);
    const legendary = await use(on, chips[2]!.actionId!);
    expect(mod(legendary, 'stealth')).toBe(mod(actor, 'stealth') + 5 + 4);
    expect((await use(legendary, 'toggle-follow-expert')).items).toHaveLength(0);
  });

  it('works for creatures too', async () => {
    const npc = createPf2eActor('npc', 'Guard', {
      details: { level: 4 },
      skills: { stealth: { base: 5 } },
    });
    const id = `toggle-follow-expert?${encodeURIComponent(
      JSON.stringify({ followTheExpertSkill: 'stealth', followTheExpertProficiency: 2 }),
    )}`;
    const stat = (a: ActorDocument) =>
      (preparePf2eActor(a).system.derived as { skills: Record<string, { totalModifier: number }> })
        .skills.stealth!.totalModifier;
    expect(stat(await use(npc, id))).toBe(stat(npc) + 4 + 2);
  });
});

describe('aura automation', () => {
  let scene = 0;
  const aura = (effect: Record<string, unknown>) =>
    createPf2eItem('feat', 'Banner', {
      rules: [{ key: 'Aura', slug: 'banner', radius: 15, traits: ['mental'], effects: [effect] }],
    });

  /** A board that applies the actions as the host does. */
  function board(auraItem: ItemDocument, sides: Record<string, TokenDocument['disposition']>) {
    const actors = new Map<string, ActorDocument>();
    const tokens = Object.entries(sides).map(([id, disposition]) => {
      actors.set(id, { ...pc(id === 'leader' ? [auraItem] : []), id });
      return {
        ...createDocument('Token', { name: id, disposition, actorLink: true, actorId: id }),
        id,
      };
    });
    const inside = new Set(Object.keys(sides));
    const sceneId = `scene-${scene++}`;
    let ready = 0;
    const check = (event?: AuraAutomationInput['event']) => {
      const actions = PF2E_COMBAT_AUTOMATION.evaluateAuras!({
        sceneId,
        tokens,
        getActor: (t) => preparePf2eActor(actors.get(t.id)!),
        isInside: (from, to) => inside.has(from) && inside.has(to),
        event,
        locale: 'en',
        onReady: () => ready++,
      });
      for (const a of actions) {
        const actor = actors.get(a.targetTokenId)!;
        const gone = new Set(a.removeItemIds ?? []);
        actors.set(actor.id, {
          ...actor,
          items: [...actor.items.filter((it) => !gone.has(it.id)), ...(a.addItems ?? [])],
        });
      }
      return actions;
    };
    const load = async () => {
      expect(check()).toEqual([]);
      await new Promise((resolve) => setTimeout(resolve));
      expect(ready).toBe(1);
    };
    return {
      check,
      load,
      inside,
      names: (id: string) => effects(actors.get(id)!).map((e) => e.name),
      actors,
    };
  }

  it('gives allies the effect with its rules, once, and takes it back on leaving', async () => {
    const b = board(aura({ uuid: `${FEAT}Effect: Courage`, affects: 'allies' }), {
      leader: 'friendly',
      ally: 'friendly',
      foe: 'hostile',
      bystander: 'neutral',
    });
    await b.load();
    b.check();
    expect(b.check()).toEqual([]);
    expect(b.names('ally')).toEqual(['Effect: Courage']);
    expect(b.names('leader')).toEqual(['Effect: Courage']);
    expect([...b.names('foe'), ...b.names('bystander')]).toEqual([]);
    expect(effects(b.actors.get('ally')!)[0]).toMatchObject({
      system: { duration: { unit: 'unlimited' }, traits: { value: ['mental'] } },
      flags: { pf2e: { aura: { slug: 'banner', origin: 'actor:leader', removeOnExit: true } } },
    });
    b.inside.delete('ally');
    b.check();
    expect(b.names('ally')).toEqual([]);
    expect(b.names('leader')).toEqual(['Effect: Courage']);
  });

  it('respects affects, includesSelf and removeOnExit', async () => {
    const b = board(
      aura({ uuid: `${FEAT}Effect: Sting`, affects: 'enemies', removeOnExit: false }),
      {
        leader: 'friendly',
        ally: 'friendly',
        foe: 'hostile',
      },
    );
    await b.load();
    b.check();
    expect([b.names('leader'), b.names('ally'), b.names('foe')]).toEqual([
      [],
      [],
      ['Effect: Sting'],
    ]);
    b.inside.delete('foe');
    b.check();
    expect(b.names('foe')).toEqual(['Effect: Sting']);
  });

  it('applies turn effects only to the creature whose turn it is', async () => {
    const b = board(
      aura({ uuid: `${FEAT}Effect: Sting`, affects: 'enemies', events: ['turn-start'] }),
      { leader: 'friendly', foe: 'hostile', other: 'hostile' },
    );
    await b.load();
    b.check();
    b.check({ type: 'turn-end', tokenId: 'foe' });
    expect(b.names('foe')).toEqual([]);
    b.check({ type: 'turn-start', tokenId: 'foe' });
    b.check({ type: 'turn-start', tokenId: 'foe' });
    expect([b.names('foe'), b.names('other')]).toEqual([['Effect: Sting'], []]);
    b.inside.delete('foe');
    b.check();
    expect(b.names('foe')).toEqual([]);
  });

  it('runs conditions on turn events, by slug or by the conditions pack', () => {
    const b = board(
      aura({ slug: `${COND}Frightened`, value: 1, affects: 'enemies', events: ['turn-end'] }),
      { leader: 'friendly', foe: 'hostile' },
    );
    expect(b.check()).toEqual([]);
    expect(b.check({ type: 'turn-start', tokenId: 'foe' })).toEqual([]);
    expect(b.check({ type: 'turn-end', tokenId: 'foe' })).toMatchObject([
      { kind: 'apply', targetTokenId: 'foe', effectSlug: 'frightened', value: 1 },
    ]);
    b.inside.delete('foe');
    expect(b.check()).toMatchObject([{ kind: 'remove', effectSlug: 'frightened' }]);
  });
});
