import type { ActorDocument, ItemDocument } from '@delve/shared';
import { describe, expect, it } from 'vitest';
import { preparePf2eActor } from '../actors/index.js';
import { removeWithGrants } from '../effects/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from '../hud/pf2eHudProvider.js';
import { spellSource } from '../magic/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { focusPoolOf, looseSpellsOf, spellCollectionsOf, spellItemsOf } from './index.js';

type Raw = Record<string, unknown>;

const pc = (items: ItemDocument[], system: Raw = {}): ActorDocument =>
  createPf2eActor('character', 'Mira', { details: { level: 5 }, ...system } as never, items);
const entry = (id: string, preparedType: string, system: Raw = {}): ItemDocument =>
  createPf2eItem('spellcastingEntry', id, { preparedType, ...system } as never, { id });
const spell = (id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem('spell', id, { rank: 1, time: '2', entryId: 'e', ...system } as never, { id });

const collection = (actor: ActorDocument, id = 'e') =>
  spellCollectionsOf(preparePf2eActor(actor), 'en').find((it) => it.id === id)!;
/** `{ cantrips: ['light'], 1: ['heal', null] }` */
const shape = (actor: ActorDocument, id = 'e') =>
  Object.fromEntries(
    collection(actor, id).groups.map((group) => [
      group.id,
      group.active.map((it) => (it ? it.spell.id : null)),
    ]),
  );

const run = (actor: ActorDocument, action: string) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, action, 'en');
const apply = (actor: ActorDocument, action: string): ActorDocument => {
  const result = run(actor, action);
  expect(result?.refused ?? false, `${action}: ${result?.message}`).toBe(false);
  return {
    ...actor,
    items: result?.actorItemsPatch ?? actor.items,
    system: result?.actorSystemPatch ?? actor.system,
  } as ActorDocument;
};
const refused = (actor: ActorDocument, action: string): void => {
  const result = run(actor, action);
  expect(result).toMatchObject({ refused: true });
  expect(result!.message).toBeTruthy();
  expect(result!.chatCard).toBeUndefined();
};
const slot = (actor: ActorDocument, rank: number) =>
  (actor.items.find((it) => it.id === 'e')!.system as { slots: Record<string, Raw> }).slots[rank]!;

describe('spells of an entry by rank', () => {
  it('lists the slots of a prepared caster, empty ones as well', () => {
    const actor = pc([
      entry('e', 'prepared', {
        slots: {
          '0': { value: 2, max: 2, preparedIds: ['light'] },
          '2': { value: 2, max: 2, preparedIds: ['', 'heal'], expended: [false, true] },
        },
      }),
      spell('light', { isCantrip: true }),
      spell('heal'),
    ]);
    // Up to half the level of the character, rounded up
    expect(shape(actor)).toEqual({ cantrips: ['light', null], 1: [], 2: [null, 'heal'], 3: [] });
    const [cantrips, , second] = collection(actor).groups;
    expect(cantrips!.active[0]).toMatchObject({ castRank: 3 });
    expect(second!.active[1]).toMatchObject({ castRank: 2, expended: true });
    expect(second!.uses).toEqual({ value: null, max: 2 });

    expect(shape(apply(actor, 'toggle-slotless:e'))).toEqual({
      cantrips: ['light', null],
      2: [null, 'heal'],
    });
  });

  it('shows a signature spell at every rank with slots', () => {
    const actor = pc([
      entry('e', 'spontaneous', {
        slots: { '1': { value: 1, max: 3 }, '3': { value: 0, max: 2 } },
      }),
      spell('bolt', { signature: true }),
      spell('fear'),
      spell('fly', { heightenedRank: 3 }),
    ]);
    expect(shape(actor)).toEqual({ cantrips: [], 1: ['bolt', 'fear'], 2: [], 3: ['fly', 'bolt'] });
    const third = collection(actor).groups.at(-1)!;
    expect(third.active).toMatchObject([
      { expended: true, virtual: false },
      { expended: true, virtual: true, castRank: 3 },
    ]);
    refused(actor, 'cast:e:fly:1');
    expect(run(apply(actor, 'set-slot:e:3:value:1'), 'cast:e:fly:3')?.chatCard?.subtitle).toContain(
      'Rank 3',
    );
  });

  it('spends the slots of a flexible caster by rank and counts the picked spells', () => {
    let actor = pc([
      entry('e', 'prepared', {
        flexible: true,
        slots: { '1': { value: 2, max: 2 }, '2': { value: 1, max: 1 } },
      }),
      spell('bolt', { signature: true }),
      spell('fear'),
    ]);
    expect(shape(actor)).toMatchObject({ 1: ['bolt'], 2: ['bolt'] });
    expect(collection(actor).flexibleAvailable).toEqual({ value: 1, max: 3 });
    actor = apply(actor, 'cast:e:bolt:2');
    expect(slot(actor, 2).value).toBe(0);
    refused(actor, 'cast:e:bolt:2');
    expect(slot(apply(actor, 'reset-slots:e:2'), 2).value).toBe(1);
  });

  it('gives a character one Focus Point for every focus spell, three at most', () => {
    const focus = (n: number) => [
      entry('e', 'focus'),
      ...Array.from({ length: n }, (_, i) => spell(`f${i}`, { isFocus: true })),
      spell('hymn', { isFocus: true, isCantrip: true }),
    ];
    const pool = (n: number) =>
      focusPoolOf(
        preparePf2eActor(pc(focus(n), { attributes: { focusPoints: { value: 3, max: 3 } } })),
      );
    expect([0, 1, 5].map((n) => pool(n).max)).toEqual([0, 1, 3]);
    expect(shape(pc(focus(1)))).toEqual({ cantrips: ['hymn'], focus: ['f0'] });
  });

  it('keeps rituals apart and leaves out spells without an entry', () => {
    const actor = pc([
      entry('e', 'prepared', { slots: { '1': { value: 1, max: 1 } } }),
      spell('raise', { isRitual: true, rank: 5, entryId: null }),
      spell('lost', { entryId: null }),
    ]);
    expect(shape(actor, 'rituals')).toEqual({ 5: ['raise'] });
    expect(looseSpellsOf(actor).map((it) => it.id)).toEqual(['lost']);
    expect(run(actor, 'cast:e:lost:1')).toBeNull();
    expect(run(actor, 'cast:rituals:raise:5')?.chatCard?.title).toBe('raise');
  });
});

describe('changes to an entry', () => {
  const wizard = () =>
    pc([
      entry('e', 'prepared', {
        slots: { '0': { value: 1, max: 1 }, '1': { value: 2, max: 2 }, '2': { value: 1, max: 1 } },
      }),
      spell('light', { isCantrip: true }),
      spell('heal'),
      spell('fly', { rank: 2 }),
    ]);

  it('casts only a spell that is prepared and not expended', () => {
    let actor = wizard();
    refused(actor, 'cast:e:heal:1');
    actor = apply(actor, 'prepare-spell:e:1::heal');
    expect(slot(actor, 1).preparedIds).toEqual(['heal', '']);
    refused(actor, 'cast:e:heal:2');
    actor = apply(actor, 'cast:e:heal:1');
    expect(slot(actor, 1)).toMatchObject({ value: 1, expended: [true, false] });
    refused(actor, 'cast:e:heal:1');
  });

  it('prepares, unprepares and swaps, and refuses what does not fit', () => {
    let actor = wizard();
    refused(actor, 'prepare-spell:e:1:0:fly');
    refused(actor, 'prepare-spell:e:1:0:light');
    refused(actor, 'prepare-spell:e:0:0:heal');
    actor = apply(actor, 'prepare-spell:e:0:0:light');
    refused(actor, 'prepare-spell:e:0::light');
    actor = apply(actor, 'prepare-spell:e:1:1:heal');
    actor = apply(actor, 'toggle-slot:e:1:1');
    actor = apply(actor, 'swap-slots:e:1:1:0');
    expect(slot(actor, 1)).toMatchObject({ preparedIds: ['heal', ''], expended: [true, false] });
    expect(slot(apply(actor, 'unprepare-spell:e:1::heal'), 1).preparedIds).toEqual(['', '']);
  });

  it('changes the number of slots and keeps what is prepared in them', () => {
    let actor = apply(wizard(), 'prepare-spell:e:1:0:heal');
    actor = apply(actor, 'toggle-slot:e:1:0');
    actor = apply(actor, 'set-slot:e:1:max:3');
    expect(slot(actor, 1)).toMatchObject({ value: 2, max: 3, preparedIds: ['heal', '', ''] });
    actor = apply(actor, 'set-slot:e:3:max:1');
    expect(slot(actor, 3)).toMatchObject({ value: 1, max: 1, preparedIds: [''] });
  });

  it('moves spells between entries and ranks', () => {
    let actor = pc([
      entry('e', 'prepared', { slots: { '1': { value: 1, max: 1, preparedIds: ['heal'] } } }),
      entry('s', 'spontaneous', { slots: { '2': { value: 1, max: 1 } } }),
      spell('heal'),
      spell('ward', { isFocus: true, entryId: null }),
    ]);
    refused(actor, 'move-spell:ward:e:');
    actor = apply(actor, 'move-spell:heal:s:2');
    expect(slot(actor, 1).preparedIds).toEqual(['']);
    expect(actor.items.find((it) => it.id === 'heal')!.system).toMatchObject({
      entryId: 's',
      heightenedRank: 2,
    });
    expect(shape(actor, 's')).toMatchObject({ 1: [], 2: ['heal'] });
  });

  it('keeps the order the player gives to spells and entries', () => {
    let actor = pc([
      entry('e', 'innate'),
      entry('b', 'innate'),
      spell('x'),
      spell('y'),
      spell('z'),
    ]);
    actor = apply(actor, 'sort-spell:z:x:0');
    expect(shape(actor)[1]).toEqual(['z', 'x', 'y']);
    actor = apply(actor, 'sort-spell:z:y:1');
    expect(shape(actor)[1]).toEqual(['x', 'y', 'z']);
    const ids = (it: ActorDocument) =>
      spellCollectionsOf(preparePf2eActor(it), 'en').map(({ id }) => id);
    expect(ids(apply(actor, 'sort-entry:b:e'))).toEqual(['b', 'e']);
  });

  it('counts the uses of an innate spell, one a day by default', () => {
    let actor = pc([entry('e', 'innate'), spell('fly'), spell('light', { isCantrip: true })]);
    actor = apply(actor, 'cast:e:fly:1');
    refused(actor, 'cast:e:fly:1');
    actor = apply(actor, 'set-innate:fly:max:3');
    actor = apply(actor, 'reset-innate:fly');
    expect(actor.items.find((it) => it.id === 'fly')!.system.uses).toEqual({ value: 3, max: 3 });
    expect(run(actor, 'cast:e:light:3')?.actorItemsPatch).toBeUndefined();
  });

  it('does not count what a creature casts at will, and gives the rest one use a day', () => {
    const at = (id: string, system: Raw = {}): ItemDocument => spell(id, { rank: 4, ...system });
    let actor = createPf2eActor('npc', 'Demon', { details: { level: 8 } } as never, [
      entry('e', 'innate', { spellDC: 26, spellAttack: 18 }),
      at('Fear'),
      at('Teleport (At Will)', { uses: { value: 99, max: 99 } }),
      at('Невидимость (по желанию)'),
      at('True Seeing (Constant)'),
      at('Gate', { isRitual: true, entryId: null }),
    ]);
    const usesOf = (id: string) =>
      collection(actor)
        .groups.flatMap(({ active }) => active)
        .find((it) => it?.spell.id === id)?.uses;
    expect(usesOf('Fear')).toEqual({ value: 1, max: 1 });
    for (const id of ['Teleport (At Will)', 'Невидимость (по желанию)', 'True Seeing (Constant)']) {
      expect(usesOf(id), id).toBeNull();
      const cast = run(actor, `cast:e:${id}:4`);
      expect(cast?.chatCard?.title, id).toBe(id);
      expect(cast?.actorItemsPatch, id).toBeUndefined();
    }
    actor = apply(actor, 'cast:e:Fear:4');
    refused(actor, 'cast:e:Fear:4');
    // Rituals of a creature lie apart from its entries, as those of a character do
    expect(shape(actor, 'rituals')).toEqual({ 4: ['Gate'] });
    expect(run(actor, 'cast:rituals:Gate:4')?.chatCard?.title).toBe('Gate');
  });

  it('keeps the focus pool of a creature in its document', () => {
    let actor = createPf2eActor('npc', 'Priest', {} as never, [
      entry('e', 'focus'),
      spell('rebuke'),
    ]);
    actor = apply(actor, 'set-focus-max:7');
    actor = apply(actor, 'set-focus:2');
    expect(focusPoolOf(preparePf2eActor(actor))).toMatchObject({ value: 2, max: 3 });
    actor = apply(actor, 'set-focus-max:1');
    expect(focusPoolOf(preparePf2eActor(actor))).toMatchObject({ value: 1, max: 1 });
    expect(run(pc([]), 'set-focus-max:2')).toBeNull();
  });

  it('removes the spells of an entry with it', () => {
    expect(removeWithGrants(wizard().items, ['e'])).toEqual([]);
  });
});

describe('activations', () => {
  const gear = (id: string, system: Raw = {}) =>
    createPf2eItem(
      'consumable',
      id,
      {
        category: 'scroll',
        level: 3,
        carryType: 'held',
        uses: { value: 1, max: 1 },
        ...system,
      } as never,
      { id },
    );
  const caster = entry('e', 'prepared', { tradition: 'arcane' });
  const items = (list: ItemDocument[]) => spellItemsOf(preparePf2eActor(pc(list)), 'en');

  const written = (id: string, traditions: string[], rank: number | null = null) => ({
    spell: spellSource(spell(id, { traditions }), rank),
  });

  it('lists scrolls and wands with a spell of the tradition', () => {
    const bolt = written('bolt', ['arcane'], 2);
    const [view] = items([caster, gear('scroll', bolt)]);
    expect(view).toMatchObject({ kind: 'scroll', mustDraw: false, entry: { id: 'e' } });
    expect(view!.groups).toMatchObject([
      { id: 2, active: [{ castRank: 2, expended: false, spell: { id: 'scroll-spell' } }] },
    ]);
    expect(items([caster, gear('scroll', { ...bolt, carryType: 'worn' })])[0]!.mustDraw).toBe(true);
    for (const system of [{ carryType: 'stowed' }, { unidentified: true }, { quantity: 0 }]) {
      expect(items([caster, gear('scroll', { ...bolt, ...system })])).toEqual([]);
    }
    expect(items([caster, gear('scroll', written('b', ['divine']))])).toEqual([]);
    expect(items([entry('e', 'focus'), gear('scroll', bolt)])).toEqual([]);
    // Nothing is written in it
    expect(items([caster, gear('scroll')])).toEqual([]);
  });

  it('reads scrolls with an entry that is there for them alone', () => {
    const creature = (validItems: string): ActorDocument =>
      createPf2eActor('npc', 'Cultist', {} as never, [
        entry('e', 'items', { tradition: null, validItems, spellDC: 21, spellAttack: 13 }),
        gear('scroll', written('heal', ['divine'])),
        gear('wand', { ...written('fear', ['occult']), category: 'wand' }),
      ]);
    const entriesOf = (actor: ActorDocument) =>
      Object.fromEntries(
        spellItemsOf(preparePf2eActor(actor), 'en').map(({ item, entry: used }) => [
          item.id,
          used?.dc ?? null,
        ]),
      );
    expect(entriesOf(creature(''))).toEqual({ scroll: 21, wand: 21 });
    expect(entriesOf(creature('scroll'))).toEqual({ scroll: 21 });
    expect(shape(creature(''))).toEqual({});
  });

  it('takes the last scroll away, and the card keeps its spell', () => {
    const scroll = gear('scroll', { ...written('bolt', ['arcane']), quantity: 2 });
    const once = run(pc([caster, scroll]), 'cast-item:scroll')!;
    expect(once.actorItemsPatch!.map((it) => it.id)).toEqual(['e', 'scroll']);
    expect(once.chatCard).toMatchObject({ itemId: 'scroll-spell', item: { name: 'bolt' } });
    const actor = apply(pc([caster, scroll]), 'cast-item:scroll');
    expect(apply(actor, 'cast-item:scroll').items.map((it) => it.id)).toEqual(['e']);
  });
});
