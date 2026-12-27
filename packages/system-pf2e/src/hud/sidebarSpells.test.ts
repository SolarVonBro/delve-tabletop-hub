import { describe, expect, it } from 'vitest';
import type { TokenHudModel } from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { spellSource } from '../magic/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const token = createDocument('Token', { name: 'T' });
const model = (actor: ActorDocument): TokenHudModel =>
  PF2E_TOKEN_HUD_PROVIDER.buildHudModel(token, actor, 'en')!;
const spells = (actor: ActorDocument) => model(actor).drawers!.find((d) => d.id === 'spells')!;
const run = (actor: ActorDocument, id: string) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en');
function apply(actor: ActorDocument, id: string): ActorDocument {
  const res = run(actor, id);
  expect(res, id).not.toBeNull();
  expect(res!.refused, `${id}: ${res!.message}`).toBeUndefined();
  return {
    ...actor,
    system: res!.actorSystemPatch ?? actor.system,
    items: res!.actorItemsPatch ?? actor.items,
  };
}
/** Nothing may happen on a refusal: no card, no roll, no patch; only the reason. */
function expectRefused(actor: ActorDocument, id: string): void {
  const res = run(actor, id)!;
  expect(Object.keys(res).sort()).toEqual(['message', 'refused']);
  expect(res.message).toBeTruthy();
}
const pc = (items: ItemDocument[], system: Record<string, unknown> = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Mage',
    { details: { level: 5 }, abilities: { int: 4, cha: 2 }, ...system },
    items,
  );
/** The item schema has no `slots[].expended` yet, so the raw system is set after creation. */
function entry(
  id: string,
  preparedType: string,
  slots: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
): ItemDocument {
  const item = createPf2eItem('spellcastingEntry', id, { preparedType, ...extra } as never, { id });
  (item.system as Record<string, unknown>).slots = slots;
  return item;
}
const spell = (id: string, system: Record<string, unknown> = {}): ItemDocument =>
  createPf2eItem('spell', id, { rank: 1, time: '2', ...system } as never, { id });
const slotsOf = (actor: ActorDocument, id: string) =>
  (actor.items.find((it) => it.id === id)!.system as { slots: Record<string, { value: number }> })
    .slots;

describe('Spells sidebar', () => {
  it('spends and restores exactly the chosen prepared slot', () => {
    let actor = pc([
      entry('wiz', 'prepared', { '1': { value: 2, max: 2, preparedIds: ['heal', 'fear'] } }),
      spell('heal', { entryId: 'wiz' }),
      spell('fear', { entryId: 'wiz' }),
    ]);
    actor = apply(actor, 'cast:wiz:fear:1:1');
    expect(slotsOf(actor, 'wiz')['1']).toMatchObject({ value: 1, expended: [false, true] });
    expectRefused(actor, 'cast:wiz:fear:1:1');
    expectRefused(actor, 'cast-spell:fear:1');
    // The slot index must belong to the spell
    expectRefused(actor, 'cast:wiz:fear:1:0');
    actor = apply(actor, 'cast:wiz:heal:1:0');
    expect(slotsOf(actor, 'wiz')['1']!.value).toBe(0);
    actor = apply(actor, 'toggle-slot:wiz:1:1');
    expect(slotsOf(actor, 'wiz')['1']).toMatchObject({ value: 1, expended: [true, false] });
    expect(run(actor, 'cast:wiz:fear:1:1')?.chatCard?.title).toBe('fear');
  });

  it('spends spontaneous slots, and heightens only signature spells', () => {
    let actor = pc([
      entry('sor', 'spontaneous', {
        '1': { value: 1, max: 3 },
        '2': { value: 1, max: 2 },
      }),
      spell('bolt', { entryId: 'sor' }),
    ]);
    expectRefused(actor, 'cast:sor:bolt:2');
    actor = apply(actor, 'cast:sor:bolt:1');
    expect(slotsOf(actor, 'sor')['1']!.value).toBe(0);
    expectRefused(actor, 'cast:sor:bolt:1');
    const ranks = () => spells(actor).sections.map((s) => s.title);
    expect(ranks()).not.toContain('Rank 2');
    actor = apply(actor, 'toggle-signature:bolt');
    expect(ranks()).toContain('Rank 2');
    actor = apply(actor, 'cast:sor:bolt:2');
    expectRefused(actor, 'cast:sor:bolt:2');
    actor = apply(actor, 'adjust-slot:sor:1:1');
    expect(slotsOf(actor, 'sor')['1']!.value).toBe(1);
  });

  it('reads the slot keys written by the Delve mapper', () => {
    const actor = pc([
      entry('sor', 'spontaneous', { slot1: { value: 1, max: 1 } }),
      spell('bolt', { entryId: 'sor' }),
    ]);
    expect(spells(actor).sections.find((s) => s.title === 'Rank 1')?.badge).toBe('1/1');
    expectRefused(apply(actor, 'cast:sor:bolt:1'), 'cast:sor:bolt:1');
  });

  it('refuses a focus spell without Focus Points', () => {
    let actor = pc([entry('foc', 'focus'), spell('surge', { entryId: 'foc', isFocus: true })], {
      attributes: { focusPoints: { value: 1, max: 1 } },
    });
    actor = apply(actor, 'cast:foc:surge:1');
    expect(actor.system.attributes).toMatchObject({ focusPoints: { value: 0, max: 1 } });
    expectRefused(actor, 'cast:foc:surge:1');
    expectRefused(actor, 'cast-focus:surge');
    expect(run(apply(actor, 'refocus'), 'cast-focus:surge')?.chatCard?.title).toBe('surge');
  });

  it('casts cantrips and rituals without a cost', () => {
    const actor = pc([
      entry('wiz', 'prepared', { '0': { max: 1, preparedIds: ['light'] } }),
      spell('light', { entryId: 'wiz', isCantrip: true }),
      spell('raise', { entryId: 'wiz', isRitual: true, rank: 5 }),
    ]);
    for (const id of ['cast:wiz:light:0', 'cast:wiz:raise:5']) {
      const res = run(actor, id)!;
      expect(res.actorItemsPatch).toBeUndefined();
      expect(res.chatCard).toBeDefined();
    }
    expect(spells(actor).sections.map((s) => s.title)).toEqual(['Cantrips', 'Rituals']);
  });

  it('gives every entry its own statistics', () => {
    const actor = pc([
      entry(
        'wiz',
        'prepared',
        { '0': { max: 1, preparedIds: ['light'] } },
        { tradition: 'arcane', attribute: 'int' },
      ),
      entry(
        'sor',
        'spontaneous',
        { '1': { value: 1, max: 1 } },
        { tradition: 'occult', attribute: 'cha' },
      ),
      spell('light', { entryId: 'wiz', isCantrip: true }),
      spell('bolt', { entryId: 'sor' }),
    ]);
    const drawer = spells(actor);
    expect(drawer.headerSummary).toContain('wiz');
    expect(drawer.headerSummary).toContain('sor');
    const dcs = drawer.sections
      .flatMap((s) => s.items)
      .map((it) => /DC (\d+)/.exec(it.subtitle ?? '')?.[1]);
    expect(new Set(dcs).size).toBe(2);
  });

  it('puts the attacks and the saving throw of a spell on its card', () => {
    const actor = pc([
      entry('wiz', 'prepared', {}, { tradition: 'arcane', attribute: 'int' }),
      spell('spark', {
        entryId: 'wiz',
        isCantrip: true,
        traits: { value: ['attack'] },
        damage: { 0: { formula: '2d4', type: 'fire' } },
      }),
      spell('arc', { entryId: 'wiz', isCantrip: true, defenseSave: 'reflex', basicSave: true }),
    ]);
    const attacks = run(actor, 'cast:wiz:spark:0')!.chatCard!.actions!;
    expect(attacks.map((a) => a.label)).toEqual(['Attack', 'MAP -5', 'MAP -10']);
    const viewer = { card: { title: 'spark', traits: ['attack'], damageFormula: '6d4' } };
    const [first, , third] = attacks.map(
      (a) => PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, a.actionId, 'en', viewer)!.rollRequest!,
    );
    expect(first).toMatchObject({ kind: 'spell', damageFormula: '6d4', traits: ['attack'] });
    const modOf = (formula: string) => Number(formula.replace(/^1d20/, '').replace(/ /g, '') || 0);
    expect(modOf(third!.formula)).toBe(modOf(first!.formula) - 10);

    const [save] = run(actor, 'cast:wiz:arc:0')!.chatCard!.actions!;
    expect(save).toMatchObject({ label: 'Basic Reflex save', bySelected: true });
    expect(save!.dc).toBeGreaterThan(10);
    const ogre = createPf2eActor('npc', 'Ogre', {
      attributes: { saves: { fortitude: 9, reflex: 3, will: 4 } },
    } as never);
    expect(run(ogre, save!.actionId)!.rollRequest).toMatchObject({
      kind: 'save',
      formula: '1d20 + 3',
    });
    expect(run(createPf2eActor('loot', 'Chest'), save!.actionId)).toMatchObject({ refused: true });
  });

  it('counts the uses of innate spells', () => {
    let actor = pc([
      entry('inn', 'innate'),
      spell('fly', { entryId: 'inn', uses: { value: 1, max: 1 } }),
    ]);
    actor = apply(actor, 'cast:inn:fly:1');
    expectRefused(actor, 'cast:inn:fly:1');
    expect(run(apply(actor, 'adjust-innate:fly:1'), 'cast:inn:fly:1')?.chatCard).toBeDefined();
  });

  it('uses up a scroll, and a wand only once a day', () => {
    const item = (id: string, category: 'scroll' | 'wand', carryType: 'held' | 'worn') =>
      createPf2eItem(
        'consumable',
        id,
        {
          category,
          carryType,
          level: 3,
          spell: spellSource(spell('bolt', { traditions: ['arcane'] }), null),
          uses: { value: 1, max: 1 },
        },
        { id },
      );
    const caster = createPf2eItem(
      'spellcastingEntry',
      'wizard',
      { preparedType: 'prepared', tradition: 'arcane' },
      { id: 'wizard' },
    );
    const actor = pc([
      caster,
      item('scroll', 'scroll', 'held'),
      item('wand', 'wand', 'held'),
    ]);
    const afterScroll = apply(actor, 'cast-item:scroll');
    expect(afterScroll.items.some((it) => it.id === 'scroll')).toBe(false);
    const afterWand = apply(actor, 'cast-item:wand');
    expect(afterWand.items.some((it) => it.id === 'wand')).toBe(true);
    expectRefused(afterWand, 'cast-item:wand');
    expectRefused(pc([caster, item('scroll', 'scroll', 'worn')]), 'cast-item:scroll');
    expect(
      run(apply(afterWand, 'rest-for-night:confirmed'), 'cast-item:wand')?.chatCard?.title,
    ).toBe('bolt');
  });

  it('casts from a staff while it has charges', () => {
    const staff = createPf2eItem(
      'weapon',
      'Staff of Fire',
      { carryType: 'held', traits: { value: ['staff'] } },
      { id: 'staff' },
    );
    let actor = pc([
      entry('wiz', 'prepared', { '1': { value: 1, max: 1 }, '3': { value: 1, max: 1 } }),
      staff,
      spell('ball', { entryId: 'staff', rank: 3 }),
    ]);
    expectRefused(actor, 'cast-staff:staff:ball');
    actor = apply(actor, 'prepare-staff:staff');
    actor = apply(actor, 'cast-staff:staff:ball');
    expectRefused(actor, 'cast-staff:staff:ball');
    actor = apply(actor, 'adjust-staff:staff:1');
    expectRefused(actor, 'cast-staff:staff:ball');
    // A staff spell does not appear in the wizard's own entry
    expect(run(actor, 'cast:wiz:ball:3')).toBeNull();
  });

  it('restores all slots with a night of rest', () => {
    let actor = pc([
      entry('wiz', 'prepared', {
        '1': { value: 0, max: 2, preparedIds: ['heal', 'heal'], expended: [true, true] },
      }),
      spell('heal', { entryId: 'wiz' }),
    ]);
    actor = apply(actor, 'rest-for-night:confirmed');
    expect(slotsOf(actor, 'wiz')['1']).toMatchObject({ value: 2, expended: [false, false] });
  });
});
