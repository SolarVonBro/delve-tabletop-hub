import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TokenHudInteractionResult, TokenHudViewerContext } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor } from '../actors/index.js';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { BLANKS } from '../creation/spellItems.js';
import { createActorItemsProvider } from '../creation/index.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { NO_FEAT_SETTINGS } from '../feats/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { loadForRest, restForTheNight } from '../hud/rest.js';
import { rec } from '../hud/shared.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import {
  costAfter,
  craftBar,
  craftCosts,
  craftingAbilities,
  findFormula,
  knownFormulas,
  specialResources,
  type Formula,
} from './index.js';

type Raw = Record<string, unknown>;

const uuid = (key: string): string => `Compendium.pf2e.equipment-srd.Item.${key.padEnd(16, 'A')}`;
const entry = (
  key: string,
  category: Pf2eCompendiumEntry['category'],
  level: number,
  gp: number,
  more: { traits?: string[]; rarity?: string; system?: Raw; id?: string } = {},
): Pf2eCompendiumEntry => ({
  id: `fvtt-${more.id ?? key.padEnd(16, 'A')}`,
  documentType: 'Item',
  category,
  slug: key,
  nameEn: key,
  nameRu: `${key} (ru)`,
  descEn: '',
  descRu: '',
  level,
  rarity: (more.rarity ?? 'common') as never,
  traits: more.traits ?? [],
  source: 'Test',
  rules: [],
  system: { level, price: { value: { gp }, per: 1 }, ...more.system },
});

const SCROLL = BLANKS.scroll[0]!;
const ENTRIES = [
  entry('elixir', 'consumable', 1, 3, { traits: ['alchemical', 'consumable', 'elixir'] }),
  entry('bomb', 'weapon', 1, 3, { traits: ['alchemical', 'bomb', 'consumable'] }),
  entry('vial', 'weapon', 1, 0, { traits: ['alchemical', 'bomb', 'consumable'] }),
  entry('sword', 'weapon', 0, 1),
  entry('rareblade', 'weapon', 5, 160, { rarity: 'rare' }),
  entry('arrows', 'consumable', 0, 1, { system: { price: { value: { sp: 1 }, per: 10 } } }),
  entry('snare', 'consumable', 1, 3, { traits: ['snare', 'consumable'] }),
  entry('scroll', 'consumable', 1, 4, { id: SCROLL.split('.').pop(), traits: ['scroll'] }),
];
beforeEach(async () => {
  pf2eEffectLibrary.setSource({
    listCategory: async (category: string) => ENTRIES.filter((e) => e.category === category),
    getEntries: async (ids: readonly string[]) => ENTRIES.filter((e) => ids.includes(e.id)),
    queryItems: async () => [],
  } as never);
  await pf2eEffectLibrary.load([
    ...['elixir', 'bomb', 'vial', 'sword', 'rareblade', 'arrows', 'snare'].map(uuid),
    SCROLL,
  ]);
});
afterEach(() => pf2eEffectLibrary.setSource(null));

const make = (type: string, id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(type as never, id, system as never, { id }) as ItemDocument;
const who = (formulas: string[], items: ItemDocument[] = [], system: Raw = {}): ActorDocument => {
  const { crafting, ...rest } = system;
  return createPf2eActor(
    'character',
    'Fumbus',
    {
      details: { level: 3 },
      proficiencies: { skills: { crafting: 1 } },
      coins: { pp: 0, gp: 20, sp: 0, cp: 0 },
      ...rest,
      crafting: { formulas: formulas.map((it) => ({ uuid: it })), ...rec(crafting) },
    } as never,
    items,
  );
};
const QUICK = make('action', 'quick', {
  slug: 'quick-alchemy',
  actionType: 'action',
  actions: 1,
  rules: [
    {
      key: 'SpecialResource',
      slug: 'versatile-vials',
      label: 'Vials',
      max: 2,
      itemUUID: uuid('vial'),
    },
    {
      key: 'CraftingAbility',
      slug: 'quick-alchemy',
      resource: 'versatile-vials',
      craftableItems: ['item:trait:alchemical'],
    },
  ],
});
const vials = (quantity: number): ItemDocument => ({
  ...make('weapon', 'vials', { slug: 'vial', quantity }),
  flags: { core: { sourceId: uuid('vial') } } as never,
});
const daily = (more: Raw = {}): ItemDocument =>
  make('feat', 'advanced', {
    slug: 'advanced-alchemy',
    rules: [
      {
        key: 'CraftingAbility',
        slug: 'advanced-alchemy',
        label: 'Advanced Alchemy',
        isDailyPrep: true,
        maxSlots: 3,
        craftableItems: ['item:trait:alchemical'],
        ...more,
      },
    ],
  });

const run = (
  actor: ActorDocument,
  action: string,
  viewer: TokenHudViewerContext = {},
): TokenHudInteractionResult | null =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, action, 'en', viewer) ?? null;
const after = (actor: ActorDocument, res: TokenHudInteractionResult | null): ActorDocument => ({
  ...actor,
  items: res?.actorItemsPatch ?? actor.items,
  system: res?.actorSystemPatch ?? actor.system,
});
const act = (actor: ActorDocument, action: string, viewer?: TokenHudViewerContext) =>
  after(actor, run(actor, action, viewer));
const q = (verb: string, params: Raw): string =>
  `${verb}?${new URLSearchParams(params as Record<string, string>).toString()}`;
const formula = (key: string, more: Raw = {}): Formula =>
  findFormula(uuid(key), { locale: 'en', ...more })!;
const abilitiesOf = (actor: ActorDocument) =>
  craftingAbilities(preparePf2eActor(actor), knownFormulas(actor, { locale: 'en' }), 'en');
const named = (actor: ActorDocument, name: string) => actor.items.filter((it) => it.name === name);

describe('time and cost', () => {
  it('counts the DC with rarity and without the level', () => {
    expect(formula('sword').dc).toBe(14);
    expect(formula('rareblade').dc).toBe(25);
    expect(formula('rareblade', { proficiencyWithoutLevel: true }).dc).toBe(20);
  });

  it('makes consumables by four and pays for them by the batch', () => {
    expect(formula('elixir').batchSize).toBe(4);
    expect(formula('arrows')).toMatchObject({ per: 10, batchSize: 10 });
    expect(craftCosts(formula('arrows'), 20, { level: 1, rank: 1 }).price).toBe(20);
  });

  it('saves by the table; a critical success earns as one level higher', () => {
    const costs = craftCosts(formula('rareblade'), 1, { level: 5, rank: 2 });
    expect(costs).toMatchObject({
      price: 16_000,
      materials: 8_000,
      lost: 800,
      setupDays: 1,
      perDay: { success: 100, criticalSuccess: 200 },
      daysToFree: { success: 80, criticalSuccess: 40 },
    });
    expect(costAfter(costs, 'success', 10)).toBe(15_000);
    expect(costAfter(costs, 'criticalSuccess', 100)).toBe(8_000);
    const noFormula = craftCosts(formula('sword'), 1, { level: 5, rank: 2 }, { hasFormula: false });
    expect(noFormula.setupDays).toBe(2);
  });

  it('refuses items above the level or the rank of the character', () => {
    const at = (level: number): Formula => ({ ...formula('sword'), level });
    expect(craftBar(at(1), { level: 5, rank: 0 })).toBe('untrained');
    expect(craftBar(at(6), { level: 5, rank: 4 })).toBe('level');
    expect(craftBar(at(9), { level: 20, rank: 2 })).toBe('master');
    expect(craftBar(at(17), { level: 20, rank: 3 })).toBe('legendary');
    expect(craftBar(at(17), { level: 20, rank: 4 })).toBeNull();
  });
});

describe('formula book', () => {
  it('learns, sorts within a level and forgets', () => {
    let actor = who([uuid('elixir')]);
    actor = act(actor, q('formula-add', { uuid: uuid('bomb') }));
    expect(run(actor, q('formula-add', { uuid: uuid('bomb') }))?.actorSystemPatch).toBeUndefined();
    actor = act(actor, q('formula-sort', { uuid: uuid('bomb'), target: uuid('elixir') }));
    const refs = () => (actor.system.crafting as { formulas: { uuid: string }[] }).formulas;
    expect(refs().map((it) => it.uuid)).toEqual([uuid('bomb'), uuid('elixir')]);
    actor = act(actor, q('formula-delete', { uuid: uuid('bomb') }));
    expect(refs()).toHaveLength(1);
  });

  it('takes items of the world, and nothing that does not exist', () => {
    const own = make('equipment', 'w1', { level: 2, price: { value: { gp: 10 } } });
    const viewer = { getWorldItems: () => [own] };
    expect(
      run(who([]), q('formula-add', { uuid: 'Item.w1' }), viewer)?.actorSystemPatch,
    ).toBeTruthy();
    expect(run(who([]), q('formula-add', { uuid: 'Item.gone' }), viewer)?.refused).toBe(true);
  });

  it('waits for what is not loaded yet', () => {
    const res = run(who([]), q('formula-add', { uuid: uuid('unknown') }));
    expect(res?.pending).toBeInstanceOf(Promise);
  });
});

describe('craft check', () => {
  it('rolls against the DC and offers to pay by the result', () => {
    const res = run(
      who([uuid('elixir')]),
      q('craft-item', { uuid: uuid('elixir'), quantity: 4, days: 2 }),
    )!;
    expect(res.rollRequest).toMatchObject({
      dc: 15,
      check: { action: 'craft', statistic: 'crafting' },
      traits: ['downtime', 'manipulate'],
    });
    expect(res.rollRequest!.content).toContain(`4 × @UUID[${uuid('elixir')}]{elixir}`);
    // The text of every result, and what a day of work saves after a success
    const notes = (degree: string) =>
      res.rollRequest!.notes!.filter((it) => it.outcomes!.includes(degree as never));
    expect(notes('success').map((it) => it.title)).toEqual([
      'Success',
      'Discount per Day',
      'Days until no Additional Cost',
    ]);
    expect(notes('failure')).toHaveLength(1);
    expect(notes('criticalFailure')).toHaveLength(1);
    const buttons = res.rollRequest!.actions!;
    expect(buttons.map((it) => [it.label, it.outcomes])).toEqual([
      ['Pay 6 gp Material Costs and Craft', ['criticalSuccess', 'success']],
      ['Work 2 more days, pay 10 gp, 6 sp and Craft', ['criticalSuccess']],
      ['Work 2 more days, pay 11 gp and Craft', ['success']],
      ['Pay 12 gp Full Costs and Craft', ['criticalSuccess', 'success']],
      ['Lose 6 sp of Materials', ['criticalFailure']],
    ]);
  });

  it('pays the materials and hands the things over', () => {
    const actor = who([uuid('elixir')]);
    const res = run(
      actor,
      q('card:craft-pay', { uuid: uuid('elixir'), quantity: 4, materials: 1 }),
    )!;
    expect(rec(res.actorSystemPatch!.coins).gp).toBe(14);
    expect(res.receiveItems).toHaveLength(1);
    expect(res.receiveItems![0]!.item).toMatchObject({ name: 'elixir', system: { quantity: 4 } });
    expect(res.receiveItems![0]!.item.system.temporary).not.toBe(true);
  });

  it('gives nothing to those who cannot pay', () => {
    const poor = who([uuid('rareblade')]);
    const res = run(poor, q('card:craft-pay', { uuid: uuid('rareblade'), quantity: 1 }))!;
    expect(res).toMatchObject({ refused: true, message: 'Insufficient coins' });
    expect(res.receiveItems).toBeUndefined();
  });

  it('loses a tenth of the materials on a critical failure', () => {
    const res = run(who([]), q('card:craft-lose', { uuid: uuid('elixir'), quantity: 4 }))!;
    expect(res.actorSystemPatch!.coins).toMatchObject({ gp: 19, sp: 4 });
  });

  it('says why the check is not possible', () => {
    const res = run(who([]), q('craft-item', { uuid: uuid('rareblade') }))!;
    expect(res).toMatchObject({ refused: true });
    expect(res.rollRequest).toBeUndefined();
  });

  it('is free only by the will of the GM', () => {
    const actor = who([uuid('sword')]);
    const toggle = q('craft-toggle', { key: 'freeCrafting' });
    expect(run(actor, toggle, { isGm: false })?.refused).toBe(true);
    const free = act(actor, toggle, { isGm: true });
    const res = run(free, q('craft-item', { uuid: uuid('sword'), quantity: 2 }))!;
    expect(res.receiveItems![0]!.item.system.quantity).toBe(2);
    expect(res.actorSystemPatch).toBeUndefined();
    // The calculator rolls all the same
    const check = run(free, q('craft-item', { uuid: uuid('sword'), check: 1 }))!;
    expect(check.rollRequest).toBeDefined();
  });

  it('takes any item with the action Craft', () => {
    const asked = run(who([uuid('sword')]), 'use-alternate:crafting:craft')!;
    expect(asked.panel).toEqual({ id: 'pf2e-craft-any', arg: 'any?' });
    expect(asked.rollRequest).toBeUndefined();
    const other = run(who([]), 'use-alternate:crafting:craft?statistic=society&dc=30')!;
    expect(other.panel!.arg).toBe('any?skill=society&dc=30');
    // Too high for the sheet, but the action only knows the DC of the level
    const { rollRequest } = run(who([]), q('craft-any', { uuid: uuid('rareblade') }))!;
    expect(rollRequest!.dc).toBeLessThan(formula('rareblade').dc);
    expect(rollRequest!.actions!.length).toBeGreaterThan(0);
    expect(run(who([]), q('craft-any', { uuid: uuid('sword'), dc: 30 }))!.rollRequest!.dc).toBe(30);
    // A creature makes the check and pays nothing
    const npc = run(createPf2eActor('npc', 'Smith'), q('craft-any', { uuid: uuid('sword') }))!;
    expect(npc.rollRequest).toMatchObject({ check: { action: 'craft' }, actions: [] });
  });

  it('asks which spell goes on a blank scroll', () => {
    const spells = [
      make('spellcastingEntry', 'e', { tradition: 'arcane' }),
      make('spell', 'fear', { rank: 1, entryId: 'e' }),
      make('spell', 'fireball', { rank: 3, entryId: 'e' }),
      make('spell', 'shield', {
        rank: 1,
        entryId: 'e',
        isCantrip: true,
        traits: { value: ['cantrip'] },
      }),
    ];
    const pay = q('card:craft-pay', { uuid: SCROLL, quantity: 1, materials: 1 });
    const asked = run(who([], spells), pay)!;
    expect(asked.dialog!.options!.map((it) => it.label)).toEqual(['fear']);
    const res = run(who([], spells), asked.dialog!.options![0]!.actionId)!;
    const [{ item, companions }] = res.receiveItems as [(typeof res.receiveItems & {})[0]];
    expect(item.name).toContain('fear');
    expect(companions).toBeUndefined();
    expect(item.system.spell).toMatchObject({ type: 'spell', name: 'fear' });
    expect(run(who([]), pay)).toMatchObject({ refused: true });
  });
});

describe('quick alchemy', () => {
  it('asks for a formula that the ability can make', () => {
    const actor = who([uuid('bomb'), uuid('sword'), uuid('vial')], [QUICK, vials(2)]);
    const res = run(actor, 'use-action:quick')!;
    expect(res.panel).toEqual({ id: 'pf2e-formula-picker', arg: 'craft:quick' });
    expect(res.dialog!.options!.map((it) => it.label)).toEqual(['bomb']);
    // The button of the sheet asks the same way
    expect(run(actor, 'use-on-sheet:quick')!.panel).toEqual(res.panel);
  });

  it('spends a vial and puts the bomb into the hand until the next preparations', () => {
    const actor = who([uuid('bomb')], [QUICK, vials(2)]);
    const res = run(actor, q('craft-with', { item: 'quick', uuid: uuid('bomb') }))!;
    const done = after(actor, res);
    expect(named(done, 'vials')[0]!.system.quantity).toBe(1);
    expect(named(done, 'bomb')[0]!.system).toMatchObject({
      carryType: 'held',
      handsHeld: 1,
      temporary: true,
    });
    expect(rec(named(done, 'bomb')[0]!.system.traits ?? {})).toBeTruthy();
    expect(res.chatCard!.actions!.some((it) => it.actionId.startsWith('card:strike-attack'))).toBe(
      true,
    );
  });

  it('goes on without vials and says so', () => {
    const actor = who([uuid('elixir')], [QUICK]);
    const res = run(actor, q('craft-with', { item: 'quick', uuid: uuid('elixir') }))!;
    expect(named(after(actor, res), 'elixir')).toHaveLength(1);
    expect(res.chatCard!.notes!.map((it) => it.text)).toContain('Crafted without resources.');
  });

  it('gives the vials together with the feature', async () => {
    const provider = createActorItemsProvider({
      prepare: (actor) => preparePf2eActor(actor),
      settings: () => NO_FEAT_SETTINGS,
    });
    const change = (await provider.addItem({
      actor: who([]),
      item: { ...QUICK, id: 'new' },
      locale: 'en',
      choose: async () => null,
    }))!;
    const made = change.create.find((it) => it.name === 'vial');
    expect(made?.system.quantity).toBe(2);
  });
});

describe('daily preparations', () => {
  const prepare = (actor: ActorDocument, key: string, quantity: string | number = 'increase') =>
    act(actor, q('craft-prepare', { ability: 'advanced-alchemy', uuid: uuid(key), quantity }));

  it('fills the slots and stops when they are full', () => {
    let actor = who([uuid('elixir'), uuid('bomb'), uuid('sword')], [daily()]);
    actor = prepare(actor, 'elixir', 2);
    actor = prepare(actor, 'bomb');
    expect(abilitiesOf(actor)[0]).toMatchObject({ remainingSlots: 0, insufficient: false });
    const more = q('craft-prepare', { ability: 'advanced-alchemy', uuid: uuid('bomb') });
    expect(run(actor, more)?.refused).toBe(true);
    const other = q('craft-prepare', { ability: 'advanced-alchemy', uuid: uuid('sword') });
    expect(run(who([uuid('sword')], [daily()]), other)?.refused).toBe(true);
  });

  it('makes temporary infused things once a day and takes them back', () => {
    let actor = who([uuid('elixir')], [daily()]);
    actor = prepare(actor, 'elixir', 3);
    const made = act(actor, 'craft-daily');
    const [elixir] = named(made, 'elixir');
    expect(elixir!.system).toMatchObject({ quantity: 3, temporary: true });
    expect(JSON.stringify(elixir!.system.traits)).toContain('infused');
    expect(rec(made.system.crafting).dailyComplete).toBe(true);
    expect(run(made, 'craft-daily')).toBeNull();
    const reset = act(made, 'craft-daily-reset');
    expect(named(reset, 'elixir')).toHaveLength(0);
    expect(rec(reset.system.crafting).dailyComplete).toBe(false);
    expect(abilitiesOf(reset)[0]!.formulas[0]!.expended).toBe(false);
  });

  it('starts anew after a night', async () => {
    let actor = who([uuid('elixir')], [daily(), QUICK, vials(1)]);
    actor = act(prepare(actor, 'elixir', 1), 'craft-daily');
    await loadForRest(actor);
    const rested = after(actor, null);
    const rest = restForTheNight(rested, 'en')!;
    const done = { ...actor, items: rest.items, system: rest.system } as ActorDocument;
    expect(named(done, 'elixir')).toHaveLength(0);
    expect(named(done, 'vials')[0]!.system.quantity).toBe(2);
    expect(rec(done.system.crafting).dailyComplete).toBe(false);
    expect(abilitiesOf(done).find((it) => it.isDailyPrep)!.formulas[0]!.expended).toBe(false);
  });

  it('spends the reagents of old alchemists: signature items are cheaper', () => {
    const advanced = daily({ isAlchemical: true, maxSlots: undefined });
    const reagents = make('feat', 'reagents', {
      rules: [
        {
          key: 'ActiveEffectLike',
          mode: 'upgrade',
          path: 'system.resources.crafting.infusedReagents.max',
          value: 5,
        },
      ],
    });
    let actor = who([uuid('elixir')], [advanced, reagents], {
      crafting: { infusedReagents: { value: 5, max: 5 } },
    });
    actor = prepare(actor, 'elixir', 6);
    expect(abilitiesOf(actor)[0]!.resourceCost).toBe(3);
    actor = act(actor, q('craft-signature', { ability: 'advanced-alchemy', index: 0 }));
    expect(abilitiesOf(actor)[0]!.resourceCost).toBe(2);
    const made = act(actor, 'craft-daily');
    const own = specialResources(preparePf2eActor(made), 'en');
    expect(own.find((it) => it.slug === 'infused-reagents')).toMatchObject({ value: 3, max: 5 });
    expect(named(made, 'elixir')[0]!.system.quantity).toBe(6);
  });
});

describe('prepared crafting', () => {
  const snares = make('feat', 'snares', {
    rules: [
      {
        key: 'CraftingAbility',
        slug: 'snares',
        isPrepared: true,
        maxSlots: 2,
        craftableItems: ['item:trait:snare'],
      },
    ],
  });
  const at = (verb: string, more: Raw = {}): string => q(verb, { ability: 'snares', ...more });

  it('uses a slot for every piece, expends and restores it', () => {
    let actor = who([uuid('snare')], [snares]);
    actor = act(actor, at('craft-prepare', { uuid: uuid('snare') }));
    actor = act(actor, at('craft-prepare', { uuid: uuid('snare') }));
    expect(abilitiesOf(actor)[0]!.formulas).toHaveLength(2);
    const res = run(actor, at('craft-prepared', { index: 0 }))!;
    actor = after(actor, res);
    // A snare is set up, not carried
    expect(named(actor, 'snare')).toHaveLength(0);
    expect(res.chatCard!.title).toBe('snare');
    expect(abilitiesOf(actor)[0]!.formulas.map((it) => it.expended)).toEqual([true, false]);
    expect(run(actor, at('craft-prepared', { index: 0 }))?.refused).toBe(true);
    actor = act(actor, at('craft-expend', { index: 0 }));
    expect(abilitiesOf(actor)[0]!.formulas[0]!.expended).toBe(false);
    actor = act(actor, at('craft-unprepare', { index: 1 }));
    expect(abilitiesOf(actor)[0]!.remainingSlots).toBe(1);
  });
});
