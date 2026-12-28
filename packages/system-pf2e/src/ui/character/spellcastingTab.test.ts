// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import { OWNERSHIP_LEVELS, type ActorDocument, type ItemDocument } from '@delve/shared';
import type {
  CompendiumBrowserFilter,
  SheetChatCardRequest,
  SheetContext,
  SheetDropPayload,
} from '@delve/sdk';
import { createDelveUi, DuiOverlayRoot } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import { removeWithGrants } from '../../effects/index.js';
import { spellSource } from '../../magic/index.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { SPELL_PREPARATION_PANEL } from '../../spells/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import Pf2eCharacterSheet from '../Pf2eCharacterSheet.vue';
import Pf2eSpellPreparation from './Pf2eSpellPreparation.vue';

type Raw = Record<string, unknown>;
const entry = (id: string, preparedType: string, system: Raw = {}): ItemDocument =>
  createPf2eItem('spellcastingEntry', id, { preparedType, ...system } as never, { id });
const spell = (id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(
    'spell',
    id,
    { rank: 1, time: '2', range: '30 feet', entryId: 'e', ...system } as never,
    { id },
  );
const pc = (items: ItemDocument[]): ActorDocument =>
  createPf2eActor('character', 'Mira', { details: { level: 3 } } as never, items);

let wrapper: VueWrapper | null = null;
afterEach(() => wrapper?.unmount());

function setup(actor: ActorDocument, options: { editable?: boolean; panel?: string } = {}) {
  let doc = actor;
  const revision = ref(0);
  const log = {
    cards: [] as SheetChatCardRequest[],
    drops: [] as SheetDropPayload[],
    panels: [] as string[],
    browser: [] as (CompendiumBrowserFilter | undefined)[],
    updates: 0,
  };
  const change = (items: ItemDocument[]): void => {
    doc = { ...doc, items };
    revision.value += 1;
  };
  const editable = options.editable ?? true;
  const ctx: SheetContext<ActorDocument> = {
    documentType: 'Actor',
    getDocument: () => preparePf2eActor(doc),
    getRawDocument: () => doc,
    revision,
    isGm: false,
    permission: editable ? OWNERSHIP_LEVELS.OWNER : OWNERSHIP_LEVELS.OBSERVER,
    editable,
    isLimited: false,
    locale: ref<'ru' | 'en'>('en'),
    updateDocument: (patch) => {
      log.updates += 1;
      doc = { ...doc, ...patch } as ActorDocument;
      revision.value += 1;
    },
    addEmbeddedItem: (item) => change([...doc.items, item]),
    updateEmbeddedItem: () => undefined,
    deleteEmbeddedItem: (id) => change(removeWithGrants(doc.items, [id])),
    roll: () => undefined,
    postChatCard: (card) => log.cards.push(card),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: (filter) => log.browser.push(filter),
    getWorldActors: () => [],
    getWorldUsers: () => [],
    assignCharacterToUser: () => undefined,
    handleDrop: (payload) => log.drops.push(payload),
    getExtraTabs: () => [],
    toggleActorPanel: (id, arg) => log.panels.push(`${id}:${arg}`),
  };
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  const component = (options.panel ? Pf2eSpellPreparation : Pf2eCharacterSheet) as Component;
  wrapper = mount(component, {
    props: { ctx, ...(options.panel ? { arg: options.panel } : {}) },
    global: { plugins: [ui] },
    attachTo: document.body,
  });
  return { wrapper, log, item: (id: string) => doc.items.find((it) => it.id === id)! };
}

async function openSpells(actor: ActorDocument, options: { editable?: boolean } = {}) {
  const sheet = setup(actor, options);
  await flushPromises();
  await sheet.wrapper.get('[data-tab="spellcasting"]').trigger('click');
  await flushPromises();
  return sheet;
}

const drag = (data: Raw) => ({
  dataTransfer: {
    getData: (type: string) => (type === 'application/x-delve-drag' ? JSON.stringify(data) : ''),
  },
});
const own = (itemId: string, more: Raw = {}) =>
  ({ kind: 'SystemAction', id: `pf2e-spell-${itemId}`, name: itemId, itemId, ...more }) as Raw;
const slots = (item: ItemDocument) => item.system.slots as Record<string, Raw>;

const wizard = () =>
  pc([
    entry('e', 'prepared', {
      tradition: 'arcane',
      slots: {
        '0': { value: 1, max: 1, preparedIds: ['light'] },
        '1': { value: 2, max: 2, preparedIds: ['heal', ''] },
      },
    }),
    spell('light', { isCantrip: true }),
    spell('heal', { defenseSave: 'fortitude', basicSave: true }),
    spell('fear'),
  ]);

describe('spellcasting tab', () => {
  it('shows slots by rank, casts from a slot and spends it', async () => {
    const { wrapper, log, item } = await openSpells(wizard());
    const first = wrapper.get('[data-testid="pf2e-spell-group-1"]');
    expect(first.findAll('[data-testid="pf2e-spell-row"]')).toHaveLength(1);
    expect(first.findAll('[data-testid="pf2e-empty-slot"]')).toHaveLength(1);
    expect(first.get('[data-testid="pf2e-spell-defense"]').text()).toBe('Basic Fortitude');
    expect(first.get('[data-testid="pf2e-spell-range"]').text()).toBe('30 feet');

    await first.get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    expect(log.cards.map((card) => card.title)).toEqual(['heal']);
    expect(slots(item('e'))['1']).toMatchObject({ value: 1, expended: [true, false] });
    // The slot is spent: nothing happens but a warning
    await first.get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    expect(log.cards).toHaveLength(1);

    await first.get('[data-testid="pf2e-expend-slot"]').trigger('click');
    expect(slots(item('e'))['1']!.value).toBe(2);
    await first.get('[data-testid="pf2e-unprepare"]').trigger('click');
    expect(slots(item('e'))['1']!.preparedIds).toEqual(['', '']);
  });

  it('prepares a spell dropped on a slot and swaps two slots', async () => {
    const { wrapper, log, item } = await openSpells(wizard());
    const actorId = (wrapper.props() as { ctx: SheetContext<ActorDocument> }).ctx.getRawDocument()!
      .id;
    await wrapper
      .get('[data-testid="pf2e-empty-slot"]')
      .trigger('drop', drag(own('fear', { actorId })));
    expect(slots(item('e'))['1']!.preparedIds).toEqual(['heal', 'fear']);
    const rows = () =>
      wrapper.findAll('[data-testid="pf2e-spell-group-1"] [data-testid="pf2e-spell-row"]');
    await rows()[0]!.trigger('drop', drag(own('fear', { actorId, slot: 'e:1:1' })));
    expect(slots(item('e'))['1']!.preparedIds).toEqual(['fear', 'heal']);

    // From the compendium: into the entry, then to the window of preparation
    const found = {
      kind: 'CompendiumEntry',
      id: 'x',
      name: 'X',
      documentType: 'Item',
      itemType: 'spell',
    };
    await wrapper.get('[data-testid="pf2e-spell-group-1"]').trigger('drop', drag(found));
    expect(log.drops).toMatchObject([
      { kind: 'CompendiumEntry', id: 'x', targetSlot: 'spell:e:1:' },
    ]);
    expect(log.panels).toEqual([`${SPELL_PREPARATION_PANEL}:e`]);
  });

  it('edits and restores the slots of a spontaneous caster and marks signature spells', async () => {
    const { wrapper, item, log } = await openSpells(
      pc([
        entry('e', 'spontaneous', {
          slots: { '1': { value: 0, max: 2 }, '2': { value: 1, max: 1 } },
        }),
        spell('bolt'),
      ]),
    );
    const group = (rank: number) => wrapper.get(`[data-testid="pf2e-spell-group-${rank}"]`);
    await group(1).get('[data-testid="pf2e-reset-slots"]').trigger('click');
    expect(slots(item('e'))['1']!.value).toBe(2);
    await group(1).get('[data-testid="pf2e-slots-max"]').setValue('4');
    expect(slots(item('e'))['1']).toMatchObject({ value: 2, max: 4 });
    expect(group(2).findAll('[data-testid="pf2e-spell-row"]')).toHaveLength(0);
    await group(1).get('[data-testid="pf2e-signature-toggle"]').trigger('click');
    await group(2).get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    expect(slots(item('e'))['2']!.value).toBe(0);
    expect(log.cards.at(-1)!.subtitle).toContain('Rank 2');

    await group(2).get('[data-testid="pf2e-browse-spells"]').trigger('click');
    expect(log.browser).toEqual([
      {
        tab: 'spells',
        filters: { spellCategories: ['spell'], spellRanks: [1, 2], traditions: ['arcane'] },
      },
    ]);
  });

  it('renames an entry in place and asks before it is deleted with its spells', async () => {
    const { wrapper, item } = await openSpells(wizard());
    await wrapper.get('[data-testid="pf2e-entry-name"]').setValue('Arcane School');
    expect(item('e').name).toBe('Arcane School');
    const host = mount(DuiOverlayRoot, { global: { plugins: [createDelveUi()] } });
    const removeAnd = async (answer: 'cancel' | 'confirm') => {
      await wrapper.get('[data-testid="pf2e-delete-entry"]').trigger('click');
      await flushPromises();
      expect(document.body.textContent).toContain('all spells of this entry');
      document.querySelector<HTMLElement>(`button.${answer}`)!.click();
      await flushPromises();
    };
    await removeAnd('cancel');
    expect(item('e')).toBeDefined();
    await removeAnd('confirm');
    host.unmount();
    expect(['e', 'light', 'heal'].map((id) => item(id))).toEqual([undefined, undefined, undefined]);
  });

  it('counts Focus Points from the focus spells', async () => {
    const actor = pc([entry('e', 'focus'), spell('ward', { isFocus: true })]);
    const { wrapper, log } = await openSpells(actor);
    const cast = () => wrapper.get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    await cast();
    expect(log.cards).toHaveLength(0);
    await wrapper.get('[data-testid="pf2e-focus-pool"]').trigger('click');
    await cast();
    expect(log.cards).toHaveLength(1);
  });

  it('keeps rituals and scrolls on their own parts', async () => {
    const scroll = createPf2eItem(
      'consumable',
      'Scroll',
      {
        category: 'scroll',
        level: 1,
        carryType: 'worn',
        spell: spellSource(spell('bolt', { traditions: ['arcane'] }), null),
      } as never,
      { id: 'scroll' },
    );
    const { wrapper, log, item } = await openSpells(
      pc([
        ...wizard().items,
        spell('raise', { isRitual: true, rank: 2, entryId: null }),
        scroll,
      ]),
    );
    const part = async (index: number) => {
      await wrapper
        .findAll('[data-testid="pf2e-spell-parts"] [role="radio"]')
        [index]!.trigger('click');
      await flushPromises();
    };
    expect(wrapper.find('[data-testid="pf2e-loose-spells"]').exists()).toBe(false);
    await part(1);
    expect(wrapper.get('[data-testid="pf2e-rituals"]').text()).toContain('raise');
    await part(2);
    await wrapper.get('[data-testid="pf2e-draw-item"]').trigger('click');
    expect(item('scroll').system.carryType).toBe('held');
    await wrapper.get('[data-testid="pf2e-cast-spell-btn"]').trigger('click');
    expect(log.cards.at(-1)!.title).toBe('bolt');
    expect(item('scroll')).toBeUndefined();
  });

  it('makes an entry with the settings of the dialog', async () => {
    const { wrapper } = await openSpells(pc([]));
    await wrapper.get('[data-testid="pf2e-add-entry"]').trigger('click');
    await flushPromises();
    const preview = document.querySelector('[data-testid="pf2e-entry-preview"]')!;
    expect(preview.textContent).toMatch(/\+\d+ \/ DC \d+/);
    document.querySelector<HTMLElement>('[data-testid="pf2e-entry-save"]')!.click();
    await flushPromises();
    expect((wrapper.get('[data-testid="pf2e-entry-name"]').element as HTMLInputElement).value).toBe(
      'Arcane innate spells',
    );
  });

  it('changes nothing for a viewer', async () => {
    const { wrapper, log } = await openSpells(wizard(), { editable: false });
    for (const button of wrapper.findAll('[data-testid="pf2e-spell-entry"] button')) {
      if (!button.attributes('data-testid')?.includes('chat')) await button.trigger('click');
    }
    expect(log.updates).toBe(0);
    expect(wrapper.find('[data-testid="pf2e-add-entry"]').exists()).toBe(false);
  });
});

describe('window of spell preparation', () => {
  const rows = (group: number) =>
    wrapper!.findAll(
      `[data-testid="pf2e-preparation-${group}"] [data-testid="pf2e-preparation-row"]`,
    );

  it('prepares and unprepares spells while there are slots', async () => {
    const { item } = setup(wizard(), { panel: 'e' });
    const button = (id: string, kind: string) =>
      wrapper!.get(`[data-item-id="${id}"] [data-testid="pf2e-${kind}-spell"]`);
    expect(wrapper!.get('[data-testid="pf2e-preparation-1"]').text()).toContain('1 / 2');
    expect(button('light', 'prepare').attributes('disabled')).toBeDefined();
    await button('fear', 'prepare').trigger('click');
    expect(slots(item('e'))['1']!.preparedIds).toEqual(['heal', 'fear']);
    expect(button('heal', 'prepare').attributes('disabled')).toBeDefined();
    await button('heal', 'unprepare').trigger('click');
    expect(slots(item('e'))['1']!.preparedIds).toEqual(['', 'fear']);
  });

  it('finds spells and sorts them', async () => {
    setup(wizard(), { panel: 'e' });
    const names = () => rows(1).map((row) => row.attributes('data-item-id'));
    expect(names()).toEqual(['fear', 'heal']);
    await wrapper!.get('[data-testid="pf2e-preparation-1"] .sort.title').trigger('click');
    await wrapper!.get('[data-testid="pf2e-preparation-1"] .sort.title').trigger('click');
    expect(names()).toEqual(['heal', 'fear']);
    await wrapper!.get('[data-testid="pf2e-preparation-search"] input').setValue('fea');
    expect(names()).toEqual(['fear']);
  });

  it('forwards a compendium UUID dropped on a spell group once with its target slot', async () => {
    const { wrapper: w, log } = await openSpells(wizard());
    const uuid = 'Compendium.pf2e.spells-srd.Item.Fireball';
    await w
      .get('[data-testid="pf2e-spell-group-1"]')
      .trigger('drop', drag({ kind: 'CompendiumUuid', uuid, name: 'Огненный шар' }));
    await flushPromises();
    expect(log.drops).toHaveLength(1);
    expect(log.drops[0]).toEqual(
      expect.objectContaining({
        kind: 'CompendiumUuid',
        uuid,
        name: 'Огненный шар',
        targetSlot: expect.stringContaining('e'),
      }),
    );
    expect(log.updates).toBe(0);
  });

  it('lets a flexible caster pick no more spells than there are slots', async () => {
    const { item } = setup(
      pc([
        entry('e', 'prepared', { flexible: true, slots: { '1': { value: 1, max: 1 } } }),
        spell('bolt'),
        spell('fear'),
      ]),
      { panel: 'e' },
    );
    const box = (id: string) => wrapper!.get(`[data-item-id="${id}"] input[type="checkbox"]`);
    await box('bolt').setValue(true);
    expect(item('bolt').system.signature).toBe(true);
    expect(wrapper!.get('[data-testid="pf2e-flexible-count"]').text()).toBe('1 / 1');
    expect(box('fear').attributes('disabled')).toBeDefined();
  });
});
