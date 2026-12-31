import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  SheetChatCardRequest,
  TokenHudInteractionResult,
  TokenHudViewerContext,
} from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { pf2eEffectLibrary } from '../effects/effectLibrary.js';
import { spellSource } from '../magic/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const run = (actor: ActorDocument, id: string, viewer?: TokenHudViewerContext) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en', viewer) as TokenHudInteractionResult;
const cardOf = (actor: ActorDocument, id: string): SheetChatCardRequest => run(actor, id).chatCard!;
const labels = (card: SheetChatCardRequest): string[] => (card.actions ?? []).map((a) => a.label);
const item = (
  type: Parameters<typeof createPf2eItem>[0],
  id: string,
  system: Record<string, unknown> = {},
): ItemDocument => createPf2eItem(type, id, system as never, { id });
const mage = (...items: ItemDocument[]): ActorDocument =>
  createPf2eActor('character', 'Mage', { details: { level: 5 }, abilities: { wis: 4 } }, [
    item('spellcastingEntry', 'divine', {
      preparedType: 'prepared',
      tradition: 'divine',
      attribute: 'wis',
      slots: { '3': { value: 2, max: 2, preparedIds: ['heal', 'heal'] } },
    }),
    ...items,
  ]);

const heal = item('spell', 'heal', {
  rank: 1,
  time: '1 to 3',
  entryId: 'divine',
  damage: { 0: { formula: '1d8', type: 'vitality', kinds: ['damage', 'healing'] } },
  heightening: { type: 'interval', interval: 1, damage: { 0: '1d8' } },
  variants: [
    { id: 'touch', name: 'Heal (Touch)', sort: 1, system: { time: '1', range: 'touch' } },
    {
      id: 'burst',
      name: 'Heal (Emanation)',
      sort: 2,
      system: {
        time: '3',
        area: { type: 'emanation', value: 30 },
        defenseSave: 'fortitude',
        basicSave: true,
      },
    },
  ],
});

describe('card of a spell', () => {
  it('asks for the variant first, puts it into the same card and lets choose again', () => {
    const actor = mage(heal);
    const card = cardOf(actor, 'cast:divine:heal:3');
    expect(card).toMatchObject({
      title: 'heal',
      subtitle: 'Spell · Rank 3 · divine',
      actionCost: '1 to 3',
    });
    expect(card.actions).toMatchObject([
      { label: 'Heal (Touch)', actionCost: '1' },
      { label: 'Heal (Emanation)', actionCost: '3' },
    ]);
    // Nothing to roll or to place until the variant is known
    expect(card.damageFormula ?? null).toBeNull();
    expect(card.template ?? null).toBeNull();

    const viewer = { card: { title: 'heal', traits: [], subtitle: card.subtitle } };
    const chosen = run(actor, card.actions![1]!.actionId, viewer);
    expect(chosen.replacesCard).toBe(true);
    expect(chosen.actorItemsPatch).toBeUndefined();
    expect(chosen.chatCard).toMatchObject({
      title: 'Heal (Emanation)',
      subtitle: card.subtitle,
      actionCost: '3',
      damageKinds: ['damage', 'healing'],
      damageRef: { source: 'spell', item: 'heal', rank: 3, variant: 'burst' },
      template: { shape: 'emanation', distance: 30, label: '30-foot emanation' },
      footer: ['Base Rank: 1', 'Heightened: +2'],
    });
    expect(chosen.chatCard!.damageFormula).toContain('3d8');
    expect(labels(chosen.chatCard!)).toEqual(['Basic Fortitude save', 'Select Other Variant']);

    const again = run(actor, chosen.chatCard!.actions![1]!.actionId, viewer).chatCard!;
    expect(labels(again)).toEqual(['Heal (Touch)', 'Heal (Emanation)']);
  });

  it('rolls a counteract check without a DC and says what every result is enough for', () => {
    const actor = mage(
      item('spell', 'dispel', { rank: 2, entryId: 'divine', counteraction: true }),
    );
    const [button] = cardOf(actor, 'item-to-chat:dispel:4').actions!;
    expect(button).toMatchObject({ label: 'Counteract', after: 'damage' });
    const viewer = { card: { title: 'dispel', traits: ['concentrate'] } };
    const roll = run(actor, button!.actionId, viewer).rollRequest!;
    expect(roll).toMatchObject({
      kind: 'check',
      label: 'Counteract Check: dispel',
      traits: ['concentrate'],
    });
    expect(roll.dc ?? null).toBeNull();
    const notes = Object.fromEntries(
      roll.notes!.filter((n) => n.outcomes).map((n) => [n.outcomes![0], n.text]),
    );
    expect(notes['criticalSuccess']).toContain('is 7 or less');
    expect(notes['success']).toContain('is 5 or less');
    expect(notes['failure']).toContain('less than 4');
  });

  it('is shown without spending anything, at the rank it stands at', () => {
    const shown = run(mage(heal), 'item-to-chat:heal:3');
    expect(Object.keys(shown)).toEqual(['chatCard']);
    expect(shown.chatCard!.subtitle).toContain('Rank 3');
  });

  it('is cast by a creature at the rank it is prepared at, with the numbers of its entry', () => {
    const entry = (id: string, more: Record<string, unknown>): ItemDocument =>
      item('spellcastingEntry', id, { preparedType: 'prepared', ...more });
    const lich = createPf2eActor(
      'npc',
      'Lich',
      { attributes: { spellDC: 20, spellAttack: 10 } } as never,
      [
        entry('arcane', {
          spellDC: 36,
          spellAttack: 28,
          slots: { '6': { value: 1, max: 1, preparedIds: ['ball'] } },
        }),
        entry('occult', { slots: { '3': { value: 1, max: 1, preparedIds: ['fear'] } } }),
        item('spell', 'ball', {
          rank: 3,
          entryId: 'arcane',
          defenseSave: 'reflex',
          basicSave: true,
        }),
        item('spell', 'fear', { rank: 3, entryId: 'occult', defenseSave: 'will' }),
      ],
    );
    const cast = run(lich, 'cast:arcane:ball');
    expect(cast.chatCard!.subtitle).toBe('Spell · Rank 6 · arcane');
    expect(cast.chatCard!.actions![0]!.dc).toBe(36);
    expect(cardOf(lich, 'cast:occult:fear').actions![0]!.dc).toBe(20);
    expect(run({ ...lich, items: cast.actorItemsPatch! }, 'cast:arcane:ball').refused).toBe(true);
  });
});

describe('cards of items', () => {
  it('describes a weapon in the footer and hides it for an unidentified one', () => {
    const bow = {
      category: 'martial',
      level: 2,
      range: 60,
      reload: '0',
      price: { value: { gp: 6 } },
    };
    expect(cardOf(mage(item('weapon', 'bow', bow)), 'item-to-chat:bow')).toMatchObject({
      footer: ['Item 2', 'Price: 6 gp', 'Martial Weapon', 'Reload 0', 'Range Increment 60 ft.'],
      footerHidden: false,
      actions: [],
    });
    const hidden = cardOf(
      mage(item('weapon', 'bow', { ...bow, identified: false })),
      'item-to-chat:bow',
    );
    expect(hidden).toMatchObject({ footerHidden: true, content: '', traits: [] });
    expect(hidden.title).not.toBe('bow');
  });

  it('uses up a consumable from its card, and offers nothing when it is empty', () => {
    const potion = (value: number): ActorDocument =>
      mage(
        item('consumable', 'potion', {
          category: 'potion',
          quantity: 1,
          carryType: 'held',
          uses: { value, max: 1, autoDestroy: true },
        }),
      );
    const [use] = cardOf(potion(1), 'item-to-chat:potion').actions!;
    expect(use).toMatchObject({ label: 'Use', actionId: 'card:consume:potion' });
    const used = run(potion(1), use!.actionId);
    expect(used.actorItemsPatch!.some((it) => it.id === 'potion')).toBe(false);
    expect(cardOf(potion(0), 'item-to-chat:potion').actions).toMatchObject([
      { label: 'No Uses Remain', disabled: true },
    ]);
  });

  it('casts a scroll from its card', () => {
    const scroll = item('consumable', 'scroll', {
      category: 'scroll',
      level: 5,
      quantity: 1,
      carryType: 'held',
      spell: spellSource(
        item('spell', 'fear', { rank: 1, defenseSave: 'will', traditions: ['arcane'] }),
        3,
      ),
    });
    const actor = mage(
      scroll,
      item('spellcastingEntry', 'arcane', { tradition: 'arcane', preparedType: 'prepared' }),
    );
    const cast = run(actor, cardOf(actor, 'item-to-chat:scroll').actions![0]!.actionId);
    expect(cast.chatCard).toMatchObject({ title: 'fear', subtitle: 'Spell · Rank 3 · scroll' });
    expect(cast.actorItemsPatch!.some((it) => it.id === 'scroll')).toBe(false);
  });

  it('shows the cost of an action and the level of a feat, but no level of a class feature', () => {
    const actor = mage(
      item('feat', 'power', { actionType: 'action', actions: 2, level: 1, category: 'class' }),
      item('feat', 'feature', { level: 3, category: 'classfeature' }),
      item('action', 'react', { actionType: 'reaction' }),
    );
    expect(cardOf(actor, 'item-to-chat:power')).toMatchObject({
      actionCost: '2',
      footer: ['Feat 1'],
    });
    expect(cardOf(actor, 'item-to-chat:feature')).toMatchObject({ actionCost: null, footer: [] });
    expect(cardOf(actor, 'item-to-chat:react')).toMatchObject({ actionCost: 'reaction' });
  });
});

describe('an action used from the sheet', () => {
  const RAGE: Pf2eCompendiumEntry = {
    id: 'fvtt-rage000000000000',
    documentType: 'Item',
    category: 'effect',
    slug: 'effect-rage',
    nameEn: 'Effect: Rage',
    nameRu: 'Эффект: Ярость',
    descEn: '',
    descRu: '',
    level: 1,
    rarity: 'common',
    traits: [],
    source: 'Test',
    rules: [],
    system: {},
  };
  beforeEach(() =>
    pf2eEffectLibrary.setSource({
      listCategory: async (category) => (category === 'effect' ? [RAGE] : []),
      getEntries: async (ids) => (ids.includes(RAGE.id) ? [RAGE] : []),
    }),
  );
  afterEach(() => pf2eEffectLibrary.setSource(null));

  it('spends a use, folds the text and applies its effect from the card', async () => {
    const actor = mage(
      item('action', 'rage', {
        actionType: 'action',
        actions: 1,
        frequency: { value: 1, max: 1, per: 'day' },
        selfEffect: {
          uuid: 'Compendium.pf2e.feat-effects.Item.Effect: Rage',
          name: 'Effect: Rage',
        },
      }),
    );
    const used = run(actor, 'use-on-sheet:rage');
    expect(used.chatCard).toMatchObject({ collapsed: true, actionCost: '1' });
    expect(labels(used.chatCard!)).toEqual(['Apply Effect']);
    const spent = { ...actor, items: used.actorItemsPatch! };
    expect(run(spent, 'use-on-sheet:rage').refused).toBe(true);

    const apply = used.chatCard!.actions![0]!.actionId;
    await run(spent, apply).pending;
    const applied = run(spent, apply);
    expect(applied.replacesCard).toBe(true);
    expect(applied.actorItemsPatch!.map((it) => it.name)).toContain('Effect: Rage');
    expect(applied.chatCard).toMatchObject({
      actions: [],
      notes: [{ text: 'Effect: Rage was applied.' }],
    });
  });
});
