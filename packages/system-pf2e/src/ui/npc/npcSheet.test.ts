// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetChatCardRequest, SheetContext, SheetRollRequest } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { preparePf2eActor } from '../../actors/index.js';
import { prepareCheck } from '../../checks/prepareCheck.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import Pf2eNpcSheet from '../Pf2eNpcSheet.vue';
import { PF2E_I18N_EN } from '../../constants/index.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

/** The sheet of a creature that keeps what is changed on it. */
async function open(
  system: Record<string, unknown>,
  items: ItemDocument[] = [],
  editable = true,
  extra: Partial<SheetContext<ActorDocument>> = {},
): Promise<{
  doc: () => ActorDocument;
  system: () => Record<string, never>;
  rolls: SheetRollRequest[];
  cards: SheetChatCardRequest[];
}> {
  let doc = createPf2eActor('npc', 'Ogre', system, items);
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const update = (next: ActorDocument): void => {
    doc = next;
    revision.value += 1;
  };
  const withItems = (change: (all: ItemDocument[]) => ItemDocument[]): void =>
    update({ ...doc, items: change(doc.items) });
  const ctx = {
    documentType: 'Actor',
    getDocument: () => doc,
    getRawDocument: () => doc,
    revision,
    isGm: editable,
    permission: 3,
    editable,
    isLimited: false,
    locale: ref('en'),
    updateDocument: (patch: Partial<ActorDocument>) => update({ ...doc, ...patch }),
    addEmbeddedItem: (item: ItemDocument) => withItems((all) => [...all, item]),
    updateEmbeddedItem: (id: string, patch: Partial<ItemDocument>) =>
      withItems((all) => all.map((it) => (it.id === id ? { ...it, ...patch } : it))),
    deleteEmbeddedItem: (id: string) => withItems((all) => all.filter((it) => it.id !== id)),
    roll: (request: SheetRollRequest) => rolls.push(request),
    postChatCard: (card: SheetChatCardRequest) => cards.push(card),
    openItemSheet: () => undefined,
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => undefined,
    openCompendium: () => undefined,
    getWorldActors: () => [],
    getWorldUsers: () => [],
    handleDrop: () => undefined,
    getExtraTabs: () => [],
    ...extra,
  } as unknown as SheetContext<ActorDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  wrapper = mount(Pf2eNpcSheet as Component, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
  });
  await flushPromises();
  return { doc: () => doc, system: () => doc.system as Record<string, never>, rolls, cards };
}
const el = (id: string) => wrapper!.get(`[data-testid="${id}"]`);
const valueOf = (id: string): string => (el(id).element as HTMLInputElement).value;
const type = async (id: string, value: string): Promise<void> => {
  const field = el(id);
  await field.trigger('focus');
  await field.setValue(value);
  await field.trigger('blur');
  await flushPromises();
};
const press = async (id: string): Promise<void> => {
  await el(id).trigger('click');
  await flushPromises();
};

describe('Sheet of a creature', () => {
  it('shows a number with what changes it and edits the written one', async () => {
    const { system } = await open({
      details: { level: 3, adjustment: 'elite' },
      attributes: { ac: 18, hp: { value: 50, max: 50 } },
      conditions: { frightened: 3 },
    });
    // 18, two of the elite adjustment, three less for the fear
    expect(valueOf('pf2e-npc-ac')).toBe('17');
    expect(el('pf2e-npc-ac').attributes('data-change')).toBe('lower');
    expect(valueOf('pf2e-npc-max-hp')).toBe('65');
    expect(el('pf2e-npc-max-hp').attributes('data-change')).toBe('higher');

    await el('pf2e-npc-ac').trigger('focus');
    expect(valueOf('pf2e-npc-ac')).toBe('18');
    await el('pf2e-npc-ac').trigger('blur');
    expect(valueOf('pf2e-npc-ac')).toBe('17');

    await type('pf2e-npc-ac', '20');
    expect(system().attributes).toMatchObject({ ac: 20 });
    expect(valueOf('pf2e-npc-ac')).toBe('19');

    await type('pf2e-npc-ac', 'nonsense');
    expect(system().attributes).toMatchObject({ ac: 20 });
    expect(valueOf('pf2e-npc-ac')).toBe('19');
  });

  it('turns the elite adjustment on and off together with the hit points', async () => {
    const { system } = await open({ attributes: { hp: { value: 12, max: 20 } } });
    await press('pf2e-npc-elite');
    expect(system().attributes).toMatchObject({ hp: { value: 22, max: 20 } });
    expect(valueOf('pf2e-npc-level')).toBe('2');
    await press('pf2e-npc-elite');
    expect(system().attributes).toMatchObject({ hp: { value: 12 } });
    expect(system().details).toMatchObject({ adjustment: 'normal' });
  });

  it('keeps the panel on every tab and shows what only some creatures have', async () => {
    await open({
      traits: { value: ['construct', 'mythic', 'troop'], rarity: 'common', size: 'lg' },
      attributes: { hardness: 5, hp: { value: 60, max: 60, details: 'regeneration 5' } },
    });
    const tabs = wrapper!.findAll('[role="tab"]');
    await tabs.at(-1)!.trigger('click');
    await flushPromises();
    expect(valueOf('pf2e-npc-hardness')).toBe('5');
    expect(valueOf('pf2e-npc-hp-details')).toBe('regeneration 5');
    expect(el('pf2e-npc-thresholds').text()).toContain('40');
    const selectedText = () =>
      wrapper!.find('[data-testid="pf2e-npc-threshold"][data-selected="true"]').text();
    expect(selectedText()).toContain('60');
    await type('pf2e-hp-input', '-20');
    expect(selectedText()).toContain('40');
    await type('pf2e-hp-input', '-20');
    expect(selectedText()).toContain('20');
    expect(el('pf2e-iwr-immunities').findAll('.tags li').length).toBeGreaterThan(10);
    await press('pf2e-npc-mythic');
    expect(el('pf2e-npc-mythic').attributes('aria-label')).toContain('3 / 3');
    await el('pf2e-npc-mythic').trigger('contextmenu');
    await flushPromises();
    expect(el('pf2e-npc-mythic').attributes('aria-label')).toContain('2 / 3');
  });

  it('tells the DCs of Recall Knowledge and of its further attempts', async () => {
    await open({
      details: { level: 5 },
      traits: { value: ['undead'], rarity: 'uncommon', size: 'med' },
    });
    expect(el('pf2e-npc-knowledge').text()).toContain('Religion: DC 22 (hard)');
    expect(el('pf2e-npc-knowledge').text()).toContain('DC 20 (normal) or DC 18 (easy)');
    await press('pf2e-npc-knowledge-attempts');
    const rows = el('pf2e-npc-knowledge-dialog').findAll('tbody tr');
    expect(rows.map((row) => row.findAll('td').map((cell) => cell.text()))).toEqual([
      ['22', '25', '30', '—', '—', '—'],
      ['20', '22', '25', '30', '—', '—'],
      ['18', '20', '22', '25', '30', '—'],
    ]);
  });

  it('edits skills, their special cases and lores', async () => {
    const { system, doc } = await open({ skills: { athletics: { base: 10 } } }, [
      createPf2eItem('lore', 'Bridge Lore', { mod: 4 }),
    ]);
    await press('pf2e-edit-skills');
    const row = (id: string, field: string) =>
      wrapper!.get(`[data-testid="${id}"] [data-field="${field}"]`);
    await row('pf2e-npc-skill-athletics', 'add-special').trigger('click');
    await flushPromises();
    const special = 'pf2e-npc-special-athletics-0';
    await row(special, 'label').setValue('to Swim');
    await row(special, 'base').setValue('14');
    await row(special, 'predicate').setValue('action:swim');
    expect(wrapper!.get('[role="alert"]').text()).toContain('array');
    await row(special, 'predicate').setValue('["action:swim"]');
    await flushPromises();
    expect(system().skills).toEqual({
      athletics: {
        base: 10,
        note: '',
        special: [{ label: 'to Swim', base: 14, predicate: ['action:swim'] }],
      },
    });
    expect(wrapper!.find('[role="alert"]').exists()).toBe(false);

    await row('pf2e-npc-skill-athletics', 'base').setValue('');
    expect(system().skills).toMatchObject({ athletics: { base: null } });

    await wrapper!.get('[data-testid="pf2e-npc-new-lore"] input').setValue('Bridge Lore');
    expect(el('pf2e-npc-add-lore').attributes('disabled')).toBeDefined();
    await wrapper!.get('[data-testid="pf2e-npc-new-lore"] input').setValue('Cooking Lore');
    await wrapper!.get('[data-testid="pf2e-npc-skills-dialog"] form').trigger('submit');
    await flushPromises();
    expect(doc().items.map((it) => it.name)).toEqual(['Bridge Lore', 'Cooking Lore']);
  });

  it('rolls a special case of a skill with the difference it makes', async () => {
    const { rolls, doc } = await open({
      details: { level: 3, adjustment: 'elite' },
      skills: { athletics: { base: 10, special: [{ label: 'to Swim', base: 14 }] } },
    });
    expect(el('pf2e-npc-roll-athletics').text()).toMatch(/\+12[^]*\+16 to Swim/);
    await press('pf2e-npc-roll-special');
    const { check } = rolls.at(-1)!;
    expect(check).toMatchObject({ statistic: 'athletics', options: ['skill-variant:0'] });
    const plan = prepareCheck({
      check: check!,
      locale: 'en',
      self: { actor: doc(), token: null },
      target: { actor: null, token: null },
    } as never) as { modifiers: { label: string; modifier: number; enabled?: boolean }[] };
    const counted = plan.modifiers.filter((m) => m.enabled !== false);
    expect(counted.reduce((sum, m) => sum + m.modifier, 0)).toBe(16);
    expect(counted).toContainEqual(expect.objectContaining({ label: 'to Swim', modifier: 4 }));
  });

  it('edits senses, speeds and languages in their windows', async () => {
    const { system } = await open({ attributes: { speed: { land: 25 } } });
    await press('pf2e-edit-senses');
    await wrapper!.get('[data-testid="pf2e-npc-sense-scent"] input').setValue(true);
    await flushPromises();
    await type('pf2e-npc-sense-range-scent', '30');
    expect(system().senses).toEqual([{ type: 'scent', acuity: 'precise', range: 30 }]);
    await wrapper!.get('[data-testid="pf2e-npc-vision"] input').setValue(false);
    await flushPromises();
    expect(el('pf2e-npc-senses').text()).toBe('Scent (precise) 30 feet, no vision');

    await press('pf2e-edit-speeds');
    await type('pf2e-npc-edit-speed-fly', '40');
    expect(el('pf2e-npc-speed-fly').text()).toBe('Fly 40 ft');
  });

  it('tells the damage of an attack on its button and keeps actions apart from passives', async () => {
    const claw = createPf2eItem('melee', 'Claw', {
      bonus: 9,
      damageRolls: [{ damage: '1d8+4', damageType: 'slashing' }],
      rangeMax: 30,
      description: '<p>Sharp.</p>',
    });
    const { doc } = await open({}, [
      claw,
      createPf2eItem('action', 'Rend', { actionType: 'action', actions: 1 }),
      createPf2eItem('action', 'Stench', {
        actionType: 'passive',
        deathNote: true,
        traits: { value: ['aura'], rarity: 'common' },
      }),
    ]);
    expect(el('pf2e-npc-strike-damage').text()).toContain('1d8 + 4 slashing');
    expect(el('pf2e-npc-strike').text()).toContain('Range 30 ft');
    await press('pf2e-npc-strike-name');
    expect(el('pf2e-npc-strike-text').text()).toBe('Sharp.');
    expect(el('pf2e-npc-actions').text()).toContain('Rend');
    expect(el('pf2e-npc-actions').text()).not.toContain('Stench');
    expect(el('pf2e-npc-passives').find('[data-testid="pf2e-mark-skull"]').exists()).toBe(true);
    expect(el('pf2e-npc-passives').find('[data-testid="pf2e-mark-circle-dot"]').exists()).toBe(
      true,
    );
    await press('pf2e-npc-add-passives');
    expect(doc().items.at(-1)).toMatchObject({ system: { actionType: 'passive' } });
  });

  it('offers a player who may only look nothing to change', async () => {
    await open({ traits: { value: ['undead'], rarity: 'rare', size: 'sm' } }, [], false);
    expect(wrapper!.findAll('input:not([disabled]), textarea').length).toBe(0);
    expect(wrapper!.find('[data-testid="pf2e-edit-skills"]').exists()).toBe(false);
    expect(wrapper!.find('[data-testid="pf2e-npc-elite"]').exists()).toBe(false);
    expect(wrapper!.text()).toContain('Rare');
  });

  const openTab = async (label: string): Promise<void> => {
    await wrapper!
      .findAll('[role="tab"]')
      .find((tab) => tab.text().includes(label))!
      .trigger('click');
    await flushPromises();
  };
  const all = (id: string) => wrapper!.findAll(`[data-testid="${id}"]`);

  it('shows spells, focus pool, scrolls and rituals in one list', async () => {
    const { doc, system } = await open(
      { attributes: { ritualDC: 24, focusPoints: { value: 1, max: 1 } } },
      [
        createPf2eItem(
          'spellcastingEntry',
          'Divine',
          { preparedType: 'innate', spellDC: 22, spellAttack: 14 } as never,
          { id: 'e' },
        ),
        createPf2eItem('spell', 'Fear', { rank: 1, entryId: 'e' } as never, { id: 'fear' }),
        createPf2eItem(
          'spellcastingEntry',
          'Domain',
          { preparedType: 'focus', spellDC: 23, spellAttack: 15 } as never,
          { id: 'f' },
        ),
        createPf2eItem('spell', 'Rebuke', { rank: 1, entryId: 'f', isFocus: true } as never, {
          id: 'rebuke',
        }),
        createPf2eItem('spell', 'Gate', { rank: 5, isRitual: true, entryId: null } as never, {
          id: 'gate',
        }),
      ],
    );
    await openTab('Spells');
    const text = wrapper!.text();
    const order = ['Fear', 'Rebuke', 'Gate'].map((name) => text.indexOf(name));
    expect(order.every((at, i) => at > (order[i - 1] ?? 0))).toBe(true);
    expect(
      all('pf2e-npc-entry-spellDC').map((it) => (it.element as HTMLInputElement).value),
    ).toEqual(['22', '23']);
    expect(valueOf('pf2e-npc-ritual-dc')).toBe('24');

    await type('pf2e-npc-entry-spellDC', '30');
    expect(doc().items.find((it) => it.id === 'e')!.system.spellDC).toBe(30);
    await type('pf2e-npc-ritual-dc', '26');
    expect(system().attributes).toMatchObject({ ritualDC: 26 });
    expect(wrapper!.find('[aria-label="Size of the focus pool"]').exists()).toBe(true);
  });

  it('makes a new entry without a proficiency: its numbers are written by hand', async () => {
    const { doc } = await open({});
    await openTab('Spells');
    expect(all('pf2e-npc-no-spells')).toHaveLength(1);
    await press('pf2e-add-entry');
    expect(all('pf2e-entry-preview')).toHaveLength(0);
    await press('pf2e-entry-save');
    expect(doc().items[0]).toMatchObject({
      type: 'spellcastingEntry',
      system: { preparedType: 'innate', spellDC: 0, spellAttack: 0 },
    });
  });

  it('shows prices of all gear and makes attacks out of weapons', async () => {
    const { doc } = await open({ details: { level: 3 }, abilities: { str: 3 } }, [
      createPf2eItem(
        'weapon',
        'Club',
        {
          damage: { dice: 1, die: 'd6', damageType: 'bludgeoning' },
          price: { gp: 2 },
        } as never,
        { id: 'club' },
      ),
    ]);
    await openTab('Inventory');
    expect(wrapper!.text()).toContain('Price');
    expect(all('pf2e-sell-all')).toHaveLength(0);
    await press('pf2e-generate-attack');
    expect(doc().items.filter((it) => it.type === 'melee')).toMatchObject([
      { name: 'Club', system: { linkedWeapon: 'club' } },
    ]);
  });

  it('keeps the license of the creature and shows no secrets of a tab to the others', async () => {
    const { system } = await open({
      details: { publicNotes: '<p>Hungry</p>', publication: { title: 'Bestiary', license: 'ORC' } },
    });
    await openTab('Effects');
    expect(wrapper!.text()).not.toContain('Intercession');
    await openTab('Notes');
    expect(el('pf2e-npc-public-notes').text()).toContain('Hungry');
    expect(el('pf2e-npc-license').text()).toContain('ORC');
    expect(system().details).toMatchObject({ publication: { license: 'ORC' } });
    expect(all('pf2e-npc-gm-notes')).toHaveLength(1);
  });

  it('shows the condition that the weight of the gear imposes, without buttons', async () => {
    const { system } = await open({}, [], true, {
      getDocument: () =>
        ({
          ...preparePf2eActor(
            createPf2eActor('npc', 'Ogre', {}, [
              createPf2eItem('equipment', 'Anvil', { bulk: 20 } as never),
            ]),
            { encumbrance: true },
          ),
        }) as never,
    });
    await openTab('Effects');
    const row = el('pf2e-cond-encumbered');
    expect(row.text()).toContain('Encumbered');
    expect(row.text()).toContain('Applied by: Bulk of the gear');
    expect(row.findAll('[data-testid=pf2e-effect-delete]')).toHaveLength(0);
    expect(system().conditions ?? {}).not.toHaveProperty('encumbered');
  });

  it('with limited access: portrait, name of the token, line, notes and effects', async () => {
    let token = { name: 'Old troll', overlayEffect: null as string | null, flags: {} };
    const { cards } = await open(
      {
        details: { blurb: 'Bridge keeper', publicNotes: '<p>Hungry</p>' },
        conditions: { frightened: 2 },
      },
      [createPf2eItem('effect', 'Bless', {} as never, { id: 'bless' })],
      false,
      { isLimited: true, permission: 1, getToken: () => token } as never,
    );
    expect(all('pf2e-npc-sidebar')).toHaveLength(0);
    const sheet = el('pf2e-npc-limited');
    for (const text of ['Old troll', 'Bridge keeper', 'Hungry'])
      expect(sheet.text()).toContain(text);
    expect(sheet.text()).not.toContain('Dead');
    const icons = el('pf2e-npc-limited-effects').findAll('button');
    expect(icons.map((it) => it.attributes('aria-label'))).toEqual(['Frightened 2', 'Bless']);
    await icons[1]!.trigger('click');
    expect(cards).toMatchObject([{ title: 'Bless' }]);

    // The weight of the gear: the token says it, and without a token the host does
    const names = () =>
      el('pf2e-npc-limited-effects')
        .findAll('button')
        .map((it) => it.attributes('aria-label'));
    const icon = { slug: 'encumbered', img: '', label: '' };
    const limited = { isLimited: true, permission: 1 };
    wrapper!.unmount();
    const loaded = { name: 'Old troll', flags: { core: { shownIcons: [icon] } } };
    await open({}, [], false, { ...limited, getToken: () => loaded } as never);
    expect(names()).toEqual(['Encumbered']);
    wrapper!.unmount();
    const linkedConditions = [{ slug: 'encumbered', value: null }];
    const told = { ...createPf2eActor('npc', 'Ogre', {}), system: { linkedConditions } };
    await open({}, [], false, { ...limited, getRawDocument: () => told } as never);
    expect(names()).toEqual(['Encumbered']);

    wrapper!.unmount();
    token = { name: '', overlayEffect: 'dead', flags: {} };
    await open({}, [], false, { isLimited: true, getToken: () => token } as never);
    expect(el('pf2e-npc-limited').text()).toContain('Unknown Creature');
    expect(el('pf2e-npc-limited').text()).toContain('[Dead]');
    expect(el('pf2e-npc-limited').text()).not.toContain('Ogre');
  });
});
