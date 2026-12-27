// @vitest-environment happy-dom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { Component } from 'vue';
import { ref } from 'vue';
import { describe, expect, it, vi } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext, SheetDropPayload } from '@delve/sdk';
import { createDelveUi, pushToast } from '@delve/ui';
import { variantItem } from '../../magic/index.js';
import { createPf2eItem } from '../../schemas/index.js';
import { preparePf2eItem } from '../../actors/prepareItem.js';
import { DELVE_DRAG_MIME } from '../sheetDrops.js';
import { pf2eUiMessagesEn, pf2eUiMessagesRu } from '../i18n/pf2eUiMessages.js';
import Pf2eItemSheet from '../Pf2eItemSheet.vue';
import { hasSidebar, itemSource, levelFieldOf, validTraitsOf } from './itemSheet.js';

vi.mock('@delve/ui', async (original) => ({
  ...(await original<object>()),
  pushToast: vi.fn(),
}));

type Raw = Record<string, unknown>;

interface Bench {
  readonly wrapper: VueWrapper;
  readonly doc: () => ItemDocument;
  readonly system: () => Raw;
  readonly views: string[];
}

function open(
  item: ItemDocument,
  options: {
    locale?: 'ru' | 'en';
    isGm?: boolean;
    owner?: ActorDocument;
    /** What each dragged id stands for. */
    dropped?: Record<string, ItemDocument>;
    worldItems?: ItemDocument[];
  } = {},
): Bench {
  const { locale = 'en', isGm = true, owner, dropped = {}, worldItems = [] } = options;
  const revision = ref(0);
  const views: string[] = [];
  let doc = item;
  const ctx = {
    documentType: 'Item',
    parentActorId: owner?.id ?? null,
    getDocument: () => preparePf2eItem(doc),
    getRawDocument: () => doc,
    revision,
    isGm,
    permission: 3,
    editable: true,
    isLimited: false,
    locale: ref(locale),
    updateDocument: (patch: Partial<ItemDocument>) => {
      doc = { ...doc, ...patch, system: patch.system ? { ...patch.system } : doc.system };
      revision.value += 1;
    },
    imageUrl: (src: string) => (src.startsWith('asset:') ? `blob:${src.slice(6)}` : src),
    openFilePicker: vi.fn(),
    openItemSheet: vi.fn(),
    openOwnership: vi.fn(),
    postChatCard: vi.fn(),
    getWorldActors: () => (owner ? [owner] : []),
    getWorldItems: () => worldItems,
    viewItem: (uuid: string) => views.push(uuid),
    droppedItem: async (payload: SheetDropPayload) => dropped[payload.id] ?? null,
    ...(owner
      ? { ownerSheet: () => ({ getRawDocument: () => owner, getDocument: () => owner }) }
      : {}),
  } as unknown as SheetContext<ItemDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', pf2eUiMessagesRu);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale(locale);
  const wrapper = mount(Pf2eItemSheet as Component, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
  });
  return { wrapper, doc: () => doc, system: () => doc.system as Raw, views };
}

const tabs = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('[role="tab"]').map((it) => it.text());
async function openTab({ wrapper }: Bench, name: string): Promise<void> {
  await wrapper
    .findAll('[role="tab"]')
    .find((it) => it.text() === name)!
    .trigger('click');
  await flushPromises();
}
async function drop({ wrapper }: Bench, selector: string, id: string): Promise<void> {
  const json = JSON.stringify({ kind: 'CompendiumEntry', id, name: id });
  await wrapper.get(selector).trigger('drop', {
    dataTransfer: { getData: (type: string) => (type === DELVE_DRAG_MIME ? json : '') },
  });
  await flushPromises();
}
const fromPack = (item: ItemDocument, uuid: string): ItemDocument => ({
  ...item,
  flags: { core: { sourceId: uuid } },
});

describe('the shell of the item sheet', () => {
  it('has a sidebar, a level and traits by the type of the item', () => {
    expect(['weapon', 'effect', 'heritage', 'campaignFeature'].every(hasSidebar)).toBe(true);
    expect(['spell', 'deity', 'kit', 'lore', 'melee', 'class'].some(hasSidebar)).toBe(false);

    expect(levelFieldOf('weapon', {})?.label).toBe('item');
    expect(levelFieldOf('feat', { category: 'class' })?.label).toBe('feat');
    expect(levelFieldOf('feat', { category: 'classfeature' })?.label).toBe('level');
    expect(levelFieldOf('spell', { isCantrip: true })).toMatchObject({
      key: 'rank',
      label: 'cantrip',
    });
    expect(levelFieldOf('campaignFeature', { category: 'kingdom-activity' })).toBeNull();
    expect(levelFieldOf('action', {})).toBeNull();

    expect(validTraitsOf('weapon')).toContain('deadly-d8');
    expect(validTraitsOf('action')).not.toContain('dedication');
    expect(validTraitsOf('effect')).toHaveLength(0);
  });

  it('edits what is stored, without anything derived from it', async () => {
    const bench = open(createPf2eItem('weapon', 'Axe'));
    await bench.wrapper.get('[data-testid="pf2e-item-rarity"]').setValue('rare');
    expect((bench.system().traits as Raw).rarity).toBe('rare');
    expect(bench.system()).not.toHaveProperty('derived');

    const price = bench.wrapper.get('[data-testid="pf2e-item-price"] input');
    await price.setValue('1 gp 5 sp');
    await price.trigger('focusout');
    expect((bench.system().price as Raw).value).toEqual({ pp: 0, gp: 1, sp: 5, cp: 0 });
    expect(bench.system()).not.toHaveProperty('derived');
    bench.wrapper.unmount();
  });

  it('tells why armor that is not worn is bulkier', () => {
    const [mail, worn] = [false, true].map((equipped) =>
      createPf2eItem('armor', 'Chain Mail', { equipped, carryType: 'worn' }),
    ) as [ItemDocument, ItemDocument];
    const owner = {
      id: 'hero',
      type: 'character',
      items: [mail, worn],
    } as unknown as ActorDocument;
    const hints = [open(mail, { owner }), open(worn, { owner }), open(mail)].map(({ wrapper }) => {
      const has = wrapper.text().includes('This armor is bulkier');
      wrapper.unmount();
      return has;
    });
    expect(hints).toEqual([true, false, false]);
  });

  it('shows pictures of the world by their address', () => {
    const { wrapper } = open({ ...createPf2eItem('weapon', 'Axe'), img: 'asset:axe' });
    expect(wrapper.get('header img').attributes('src')).toBe('blob:axe');
    wrapper.unmount();
  });

  it('names every choice in the language of the sheet', async () => {
    const bench = open(createPf2eItem('weapon', 'Топор'), { locale: 'ru' });
    await openTab(bench, 'Параметры');
    expect(bench.wrapper.html()).not.toMatch(/greaterStriking|>low<|itemSheet\./);
    bench.wrapper.unmount();
  });
});

describe('mystification', () => {
  it('hides an item and identifies it again', async () => {
    const bench = open(createPf2eItem('weapon', 'Flaming Axe'));
    expect(tabs(bench.wrapper)).toContain('Mystification');
    await openTab(bench, 'Mystification');
    const status = (): unknown => (bench.system().identification as Raw).status;

    const panel = bench.wrapper.getComponent({ name: 'Pf2eMystifyPanel' });
    const select = panel.getComponent({ name: 'DuiSelect' });
    select.vm.$emit('update:modelValue', 'unidentified');
    await flushPromises();
    expect(status()).toBe('unidentified');
    expect(bench.system()).toMatchObject({ identified: false, unidentified: true });

    await panel.get('[data-testid="pf2e-item-mystify-name"] input').setValue('Odd axe');
    expect(bench.system().identification).toMatchObject({ unidentified: { name: 'Odd axe' } });

    select.vm.$emit('update:modelValue', 'identified');
    await flushPromises();
    expect(status()).toBe('identified');
    expect(bench.system()).toMatchObject({ identified: true, unidentified: false });
    expect(bench.system().identification).toMatchObject({ unidentified: { name: 'Odd axe' } });
    bench.wrapper.unmount();
  });

  it('is for the GM, for things, and not for what is attached to another one', () => {
    const player = open(createPf2eItem('weapon', 'Axe'), { isGm: false });
    expect(tabs(player.wrapper)).not.toContain('Mystification');
    player.wrapper.unmount();

    const feat = open(createPf2eItem('feat', 'Toughness'));
    expect(tabs(feat.wrapper)).not.toContain('Mystification');
    feat.wrapper.unmount();

    const owner = { id: 'hero', type: 'character', items: [] } as unknown as ActorDocument;
    const spikes = open(createPf2eItem('weapon', 'Shield Spikes'), { owner });
    expect(tabs(spikes.wrapper)).not.toContain('Mystification');
    expect(spikes.wrapper.find('[data-testid="pf2e-item-quantity"]').exists()).toBe(false);
    spikes.wrapper.unmount();
  });
});

describe('dropping on an item sheet', () => {
  const ELF = 'Compendium.pf2e.ancestries.Item.elf';
  const elf = fromPack(createPf2eItem('ancestry', 'Elf', { slug: 'elf' }), ELF);
  const sword = createPf2eItem('weapon', 'Longsword');

  it('gives a heritage its ancestry and takes it away', async () => {
    const homemade = createPf2eItem('ancestry', 'Moon Elf');
    const bench = open(createPf2eItem('heritage', 'Arctic Elf'), {
      dropped: { elf, sword, homemade },
    });
    const zone = '[data-testid="pf2e-heritage-ancestry"]';
    expect(bench.wrapper.get(zone).text()).toBe('None (Versatile)');

    await drop(bench, zone, 'sword');
    await drop(bench, zone, 'homemade');
    expect(itemSource(bench.doc()).ancestry).toBeNull();
    expect(vi.mocked(pushToast).mock.calls.map(([it]) => it.title)).toEqual([
      'Longsword cannot be dropped here.',
      'Moon Elf cannot be dropped here.',
    ]);

    await drop(bench, zone, 'elf');
    expect(bench.system().ancestry).toEqual({ name: 'Elf', slug: 'elf', uuid: ELF });
    expect(bench.system().ancestrySlug).toBe('elf');

    await bench.wrapper.get(`${zone} button`).trigger('click');
    expect(bench.system()).toMatchObject({ ancestry: null, ancestrySlug: null });
    bench.wrapper.unmount();
  });

  it('gives a class its features, and only those', async () => {
    const uuid = 'Compendium.pf2e.classfeatures.Item.rage';
    const rage = fromPack(
      createPf2eItem('feat', 'Rage', { category: 'classfeature', level: 1 }),
      uuid,
    );
    const talent = fromPack(
      createPf2eItem('feat', 'Toughness', { category: 'general' }),
      `${uuid}x`,
    );
    const bench = open(createPf2eItem('class', 'Barbarian'), { dropped: { rage, talent } });
    await openTab(bench, 'Details');
    const zone = '[data-testid="pf2e-given-items"]';
    await drop(bench, zone, 'talent');
    await drop(bench, zone, 'rage');
    expect(bench.system().items).toEqual([{ uuid, name: 'Rage', level: 1 }]);

    await bench.wrapper.get(`${zone} li button`).trigger('click');
    expect(bench.views).toEqual([uuid]);
    bench.wrapper.unmount();
  });

  it('puts things into a kit and into its containers', async () => {
    const pack = createPf2eItem('backpack', 'Backpack');
    const bench = open(createPf2eItem('kit', 'Adventurer’s Pack'), {
      dropped: { pack, sword, elf, [pack.id]: pack },
      worldItems: [pack, sword],
    });
    await openTab(bench, 'Details');
    await drop(bench, '[data-testid="pf2e-kit-items"]', 'elf');
    await drop(bench, '[data-testid="pf2e-kit-items"]', 'pack');
    await drop(bench, '[data-testid="pf2e-kit-item"]', 'sword');
    expect(bench.system().items).toEqual([
      { uuid: `Item.${pack.id}`, name: 'Backpack', quantity: 1, parent: null },
      { uuid: `Item.${sword.id}`, name: 'Longsword', quantity: 1, parent: 0 },
    ]);

    // A container goes with what is in it
    await bench.wrapper.get('[aria-label="Delete Backpack"]').trigger('click');
    expect(bench.system().items).toEqual([]);
    bench.wrapper.unmount();
  });
});

describe('details of things', () => {
  /** The list of a select is drawn while it is open. */
  async function options({ wrapper }: Bench, id: string): Promise<string[]> {
    const field = wrapper.get(`[data-testid="${id}"]`);
    await field.get('button').trigger('click');
    const list = wrapper.findAll('[role="option"]').map((it) => it.text());
    await field.get('button').trigger('click');
    return list;
  }
  async function pick({ wrapper }: Bench, id: string, label: string, at = 0): Promise<void> {
    await wrapper.findAll(`[data-testid="${id}"]`)[at]!.get('button').trigger('click');
    const option = wrapper.findAll('[role="option"]').find((it) => it.text() === label);
    expect(option, `${id}: ${label}`).toBeDefined();
    await option!.trigger('click');
    await flushPromises();
  }
  const details = async (
    type: string,
    system: Raw,
    more: Parameters<typeof open>[1] = {},
  ): Promise<Bench> => {
    const bench = open(createPf2eItem(type as 'weapon', 'Thing', system), more);
    await openTab(bench, more.locale === 'ru' ? 'Параметры' : 'Details');
    return bench;
  };
  const has = ({ wrapper }: Bench, id: string): boolean =>
    wrapper.find(`[data-testid="${id}"]`).exists();

  it('gives a weapon a material with its grade and runes by its potency', async () => {
    const bench = await details('weapon', { group: 'sword' });
    const materials = await options(bench, 'pf2e-item-material');
    expect(materials).toContain('Cold Iron (Low-Grade)');
    // There is no low-grade adamantine
    expect(materials).not.toContain('Adamantine (Low-Grade)');
    await pick(bench, 'pf2e-item-material', 'Orichalcum (High-Grade)');
    expect(bench.system().material).toMatchObject({ type: 'orichalcum', grade: 'high' });

    const slots = () => bench.wrapper.findAll('[data-testid="pf2e-item-property-rune"]').length;
    expect(slots()).toBe(1);
    await pick(bench, 'pf2e-item-potency', 'Weapon Potency (+2)');
    expect(slots()).toBe(3);
    await pick(bench, 'pf2e-item-property-rune', 'Flaming');
    await pick(bench, 'pf2e-item-property-rune', 'Frost', 1);
    expect(bench.system().runes).toMatchObject({ potency: 2, property: ['flaming', 'frost'] });
    // No gaps are left between them
    await pick(bench, 'pf2e-item-property-rune', '—');
    expect((bench.system().runes as Raw).property).toEqual(['frost']);

    await bench.wrapper.get('[data-testid="pf2e-item-specific"] input').setValue(true);
    expect(bench.system().specific).toBe(true);
    expect(slots()).toBe(1);
    bench.wrapper.unmount();
  });

  it('shows only what a weapon of this kind has', async () => {
    const bomb = await details('weapon', { group: 'bomb', range: 20, bonus: { value: 1 } });
    expect([has(bomb, 'pf2e-item-bonus'), has(bomb, 'pf2e-item-runes')]).toEqual([true, false]);
    // A bomb always has a range
    expect(await options(bomb, 'pf2e-item-range')).not.toContain('None (Melee)');
    bomb.wrapper.unmount();

    const bow = await details('weapon', {
      group: 'crossbow',
      range: 120,
      reload: '1',
      ammo: { baseType: 'bolts', builtIn: false, capacity: 1 },
    });
    await pick(bow, 'pf2e-item-reload', '1 min');
    await pick(bow, 'pf2e-item-ammo-type', 'Any Basic Ammo');
    expect(bow.system()).toMatchObject({ reload: '10', ammo: { baseType: null, capacity: 1 } });
    bow.wrapper.unmount();

    const knife = await details('weapon', { traits: { value: ['thrown-10', 'modular'] } });
    expect(['reload', 'can-be-ammo', 'modular'].map((id) => has(knife, `pf2e-item-${id}`))).toEqual(
      [false, true, true],
    );
    await knife.wrapper.get('[data-testid="pf2e-item-modular"] button').trigger('click');
    expect(knife.system().modular).toEqual([{ damageType: 'bludgeoning', traits: [] }]);
    knife.wrapper.unmount();
  });

  it('keeps the numbers of the document beside those of the game', async () => {
    const bench = await details('shield', {
      baseItem: 'steel-shield',
      hardness: 5,
      hp: { value: 20, max: 20 },
    });
    expect(bench.wrapper.text()).not.toContain('In play');
    await pick(bench, 'pf2e-item-reinforcing', 'Minor Reinforcing');
    const hardness = bench.wrapper.get('[data-testid="pf2e-item-hardness"]');
    expect(hardness.get('input').element.value).toBe('5');
    expect(hardness.text()).toContain('In play: 8');
    expect(bench.system()).toMatchObject({ hardness: 5, hp: { max: 20 } });
    expect(has(bench, 'pf2e-item-potency')).toBe(false);
    bench.wrapper.unmount();

    const blade = await details('shield', { traits: { value: ['integrated-1d6-s'] } });
    await pick(blade, 'pf2e-item-potency', 'Weapon Potency (+1)');
    expect(blade.system()).toMatchObject({ integrated: { runes: { potency: 1 } } });
    blade.wrapper.unmount();
  });

  it('gives a barding no runes', async () => {
    const bench = await details('armor', { category: 'light-barding' });
    expect(
      ['material', 'potency', 'specific', 'base'].map((id) => has(bench, `pf2e-item-${id}`)),
    ).toEqual([true, false, false, false]);
    bench.wrapper.unmount();
  });

  it('lets a consumable heal only with what heals', async () => {
    const bench = await details('consumable', { category: 'potion' });
    await bench.wrapper.get('[data-testid="pf2e-item-add-damage"]').trigger('click');
    expect(bench.system().damage).toEqual({ formula: '1d4', type: 'untyped', kind: 'damage' });
    await bench.wrapper.get('[data-testid="pf2e-item-remove-damage"]').trigger('click');
    expect(bench.system().damage).toBeNull();
    expect(has(bench, 'pf2e-item-embedded-spell')).toBe(false);
    bench.wrapper.unmount();

    const spell = { name: 'Fear', type: 'spell', system: { rank: 3 } };
    const scroll = await details('consumable', { category: 'scroll', spell });
    expect(scroll.wrapper.get('[data-testid="pf2e-item-embedded-spell"]').text()).toMatch(
      /Fear.*3/,
    );
    expect(has(scroll, 'pf2e-item-consumable-damage')).toBe(false);
    scroll.wrapper.unmount();
  });

  it('makes ammunition special and back', async () => {
    const bench = await details('ammo', { baseItem: 'bolts' });
    const special = () => bench.wrapper.get('[data-testid="pf2e-item-special-ammo"] input');
    await special().setValue(true);
    expect(bench.system()).toMatchObject({ craftableAs: [], baseItem: null });
    await special().setValue(false);
    expect(bench.system()).toMatchObject({ craftableAs: null, baseItem: 'arrows' });
    expect(has(bench, 'pf2e-item-uses')).toBe(false);
    await pick(bench, 'pf2e-item-ammo-type', 'Magazine');
    expect(bench.system().uses).toMatchObject({ value: 5, max: 5 });
    expect(has(bench, 'pf2e-item-uses')).toBe(true);
    bench.wrapper.unmount();
  });

  it('weighs a container in use and put away, and hides its capacity when it holds nothing', async () => {
    const bench = await details('backpack', { bulk: 'L', wornBulk: '-' });
    await pick(bench, 'pf2e-item-stowed-bulk', '1');
    await pick(bench, 'pf2e-item-bulk', 'Light');
    expect(bench.system()).toMatchObject({ bulk: 1, wornBulk: 'L' });
    await bench.wrapper.get('[data-testid="pf2e-item-stowing"] input').setValue(false);
    expect(has(bench, 'pf2e-item-capacity')).toBe(false);
    bench.wrapper.unmount();
  });

  it('keeps money apart from other treasure', async () => {
    const gem = await details('treasure', {});
    await pick(gem, 'pf2e-item-treasure-category', 'Art Object');
    expect(gem.system().category).toBe('art-object');
    gem.wrapper.unmount();
  });

  it('counts several materials of one part of the damage', async () => {
    const damage = { 0: { formula: '1d6', type: 'slashing', materials: ['silver', 'cold-iron'] } };
    const bench = await details('spell', { rank: 1, damage });
    const tags = bench.wrapper.get('[data-testid="pf2e-damage-materials"]');
    expect(tags.findAll('[data-tag]')).toHaveLength(2);
    await tags.get('[data-tag="silver"] button').trigger('click');
    expect((bench.system().damage as Record<string, Raw>)['0']!.materials).toEqual(['cold-iron']);
    bench.wrapper.unmount();
  });
});

describe('details of a spell', () => {
  const part = (formula: string, type = 'fire') => ({
    formula,
    type,
    category: null,
    materials: [],
    kinds: ['damage'],
    applyMod: false,
  });
  const fireball = (extra: Raw = {}): ItemDocument =>
    createPf2eItem('spell', 'Fireball', {
      rank: 3,
      traditions: ['arcane'],
      range: '500 feet',
      area: { value: 20, type: 'burst' },
      defenseSave: 'reflex',
      basicSave: true,
      damage: { '0': part('6d6') },
      ...extra,
    } as never);
  const details = async (item: ItemDocument, options = {}): Promise<Bench> => {
    const bench = open(item, options);
    await openTab(bench, 'Details');
    return bench;
  };
  const at = (id: string): string => `[data-testid="${id}"]`;
  const press = async ({ wrapper }: Bench, id: string): Promise<void> => {
    await wrapper.get(at(id)).trigger('click');
    await flushPromises();
  };

  it('grows with every rank, and loses that together with a part of the damage', async () => {
    const bench = await details(fireball());
    await press(bench, 'pf2e-heighten-interval');
    expect(bench.system().heightening).toEqual({
      type: 'interval',
      interval: 1,
      area: 0,
      damage: { '0': '0' },
    });
    // Either every few ranks or at fixed ones
    expect(bench.wrapper.find(at('pf2e-heighten-fixed')).exists()).toBe(false);
    await bench.wrapper.get(`${at('pf2e-spell-damage')} .remove`).trigger('click');
    expect(bench.system()).toMatchObject({ damage: {}, heightening: { damage: {} } });
  });

  it('changes at fixed ranks only in what is named there', async () => {
    const bench = await details(fireball());
    await press(bench, 'pf2e-heighten-fixed');
    await press(bench, 'pf2e-heighten-fixed');
    await press(bench, 'pf2e-heighten-add-area');
    expect(bench.system().heightening).toEqual({
      type: 'fixed',
      levels: { '4': { area: { value: 20, type: 'burst' } }, '5': {} },
    });
    const rank = bench.wrapper.get(at('pf2e-heighten-rank-5'));
    expect(rank.find(at('pf2e-heighten-add-area')).exists()).toBe(true);
    await rank.get('button[aria-label="Remove heightening at rank 5"]').trigger('click');
    await bench.wrapper.get('button[aria-label="Remove heightening at rank 4"]').trigger('click');
    expect(bench.system().heightening).toBeNull();
  });

  it('becomes a ritual with checks instead of damage and variants', async () => {
    const bench = await details(fireball());
    await bench.wrapper.get(`${at('pf2e-spell-is-ritual')} input`).setValue(true);
    expect(bench.system()).toMatchObject({
      isRitual: true,
      ritual: { primary: '', secondary: '', casters: 0 },
    });
    const shown = ['ritual', 'damage', 'variants', 'traditions'].filter((id) =>
      bench.wrapper.find(at(`pf2e-spell-${id}`)).exists(),
    );
    expect(shown).toEqual(['ritual']);
  });

  it('keeps variants with sheets of their own', async () => {
    const bench = await details(fireball());
    await press(bench, 'pf2e-variant-add');
    const [variant] = bench.system().variants as { id: string }[];
    expect(variant).toMatchObject({ name: '', sort: 1, system: {} });
    await press(bench, 'pf2e-variant-open');
    const { openItemSheet } = (bench.wrapper.props() as { ctx: SheetContext<ItemDocument> }).ctx;
    expect(vi.mocked(openItemSheet).mock.calls[0]![0].id).toBe(`${bench.doc().id}~${variant!.id}`);
  });

  it('has neither a rank nor rules of its own as a variant', async () => {
    const spell = fireball({ variants: [{ id: 'cold', name: 'Iceball', sort: 1, system: {} }] });
    const bench = await details(variantItem(spell, 'cold')!, { worldItems: [spell] });
    expect(tabs(bench.wrapper)).toEqual(['Description', 'Details']);
    expect(bench.wrapper.get(at('pf2e-variant-of')).text()).toBe('Variant of Fireball');
    expect(bench.wrapper.find(at('pf2e-item-to-chat')).exists()).toBe(false);
    expect(bench.wrapper.find(at('pf2e-spell-variants')).exists()).toBe(false);
  });

  it('shows its range and defense before the text', () => {
    const { wrapper } = open(fireball({ description: '<p>Boom.</p>' }), { locale: 'ru' });
    const text = wrapper.get(at('pf2e-rich-description')).text();
    expect(text).toContain('Традиции арканная');
    expect(text).toContain('Дистанция 500 фт; Область Взрыв, 20 фт.');
    expect(text).toContain('Защита Реакция (базовый)');
    expect(text).toContain('Boom.');
  });
});

describe('details of a spellcasting entry', () => {
  it('sets the slots and the numbers of a creature', async () => {
    const entry = createPf2eItem('spellcastingEntry', 'Arcane', { preparedType: 'spontaneous' });
    const owner = { id: 'npc', type: 'npc', items: [entry] } as unknown as ActorDocument;
    const bench = open(entry, { owner });
    await openTab(bench, 'Details');
    const fill = async (id: string, value: string): Promise<void> => {
      const input = bench.wrapper.get(`[data-testid="${id}"] input`);
      await input.setValue(value);
      await input.trigger('blur');
    };
    await fill('pf2e-entry-slot-max-2', '3');
    await fill('pf2e-entry-dc', '24');
    expect(bench.system()).toMatchObject({ spellDC: 24, slots: { '2': { max: 3 } } });
  });
});
