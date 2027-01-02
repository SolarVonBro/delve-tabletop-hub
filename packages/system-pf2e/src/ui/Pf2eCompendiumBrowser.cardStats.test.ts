// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { makeCompendiumEntry } from '../../tests/compendiumTestFixtures.js';
import { mountCompendiumBrowser, settle } from '../../tests/compendiumBrowserTestUtils.js';

function cardEntries(): Pf2eCompendiumEntry[] {
  return [
    makeCompendiumEntry(0, {
      id: 'card-weapon',
      category: 'weapon',
      documentType: 'Item',
      nameRu: 'Длинный меч',
      nameEn: 'Longsword',
      partial: false,
      level: 0,
      rarity: 'common',
      traits: ['fire'],
      priceCp: 100,
      facets: { hasRu: true },
      system: {
        damage: { dice: 1, die: 'd8', damageType: 'slashing' },
        bulk: 'L',
        acBonus: 4,
      },
    }),
    makeCompendiumEntry(1, {
      id: 'card-spell',
      category: 'spell',
      documentType: 'Item',
      nameRu: 'Огненный шар',
      nameEn: 'Fireball',
      partial: false,
      level: 3,
      rank: 3,
      rarity: 'common',
      traits: ['fire'],
      traditions: ['arcane'],
      facets: { hasRu: true, spellCategory: 'spell' },
      system: {
        time: '2',
        range: '500 feet',
        area: { type: 'burst', value: 20 },
        defenseSave: 'reflex',
        basicSave: true,
        duration: '1 minute',
      },
    }),
    makeCompendiumEntry(2, {
      id: 'card-npc',
      category: 'npc',
      documentType: 'Actor',
      actorType: 'npc',
      nameRu: 'Летун',
      nameEn: 'Flyer',
      partial: false,
      facets: { size: 'sm' },
      system: {
        attributes: {
          ac: 18,
          hp: { max: 30 },
          perception: 0,
          saves: { fortitude: null, reflex: -1, will: 0 },
          speed: { land: 0, fly: 30, swim: 0, climb: 0, burrow: 0 },
          stealth: { value: 30 },
        },
        details: {},
      },
    }),
    makeCompendiumEntry(3, {
      id: 'card-action',
      category: 'action',
      documentType: 'Item',
      nameRu: 'Ответный удар',
      nameEn: 'Counterstrike',
      partial: false,
      traits: ['concentrate'],
      system: { actionType: 'reaction', actions: null, category: 'offensive' },
    }),
    makeCompendiumEntry(4, {
      id: 'card-condition',
      category: 'condition',
      documentType: 'Item',
      nameRu: 'Испуг',
      nameEn: 'Frightened',
      partial: false,
      descRu: 'Вы @UUID[Compendium.pf2e.conditionitems.Item.Frightened]{Frightened} 2.',
      descEn: 'You are @UUID[Compendium.pf2e.conditionitems.Item.Frightened]{Frightened} 2.',
      system: { value: { isValued: true, value: 2 } },
    }),
    makeCompendiumEntry(5, {
      id: 'card-effect',
      category: 'effect',
      documentType: 'Item',
      nameRu: 'Эффект',
      nameEn: 'Effect',
      partial: false,
      system: { badge: { type: 'formula', value: 1, formula: '1d20' } },
    }),
  ];
}

function chip(wrapper: { get(selector: string): { text(): string } }, id: string) {
  const el = wrapper.get(`.pb-stat-chip[data-stat="${id}"]`);
  return {
    label: el.get('.pb-stat-k').text(),
    value: el.get('.pb-stat-v').text(),
  };
}

describe('Pf2e Compendium Browser compact cards — localization matrix', () => {
  it.each([
    ['ru', 'ru'],
    ['ru', 'en'],
    ['en', 'ru'],
    ['en', 'en'],
  ] as const)('keeps UI labels in %s and content values in %s', async (uiLocale, content) => {
    const { wrapper, store } = await mountCompendiumBrowser({
      locale: uiLocale,
      ctx: { initialTab: 'equipment' },
      store: { entries: cardEntries() },
    });
    if (content !== uiLocale) {
      const label = uiLocale === 'ru' ? 'Язык контента' : 'Content Language';
      const group = wrapper.get(`[aria-label="${label}"]`);
      const option = group
        .findAll('button')
        .find((btn) => btn.text().trim() === content.toUpperCase());
      expect(option, `option ${content}`).toBeTruthy();
      await option!.trigger('click');
      await settle();
    }
    const rows = wrapper.findAll('[data-testid="pf2e-compendium-entry"]');
    const ru = content === 'ru';

    await rows[0]!.trigger('click');
    await settle();
    expect(chip(wrapper, 'damage').label).toBe(uiLocale === 'ru' ? 'Урон' : 'Damage');
    expect(chip(wrapper, 'damage').value).toBe(ru ? '1d8 Рубящий' : '1d8 Slashing');
    expect(chip(wrapper, 'bulk').label).toBe(uiLocale === 'ru' ? 'Нагрузка' : 'Bulk');
    expect(chip(wrapper, 'bulk').value).toBe(ru ? 'Лёгкая' : 'Light');
    expect(chip(wrapper, 'price').label).toBe(uiLocale === 'ru' ? 'Цена' : 'Price');
    expect(chip(wrapper, 'price').value).toBe(ru ? '1 зм' : '1 gp');
    expect(wrapper.get('.pf2e-level-pill').text()).toContain(
      uiLocale === 'ru' ? 'Оружие' : 'Weapon',
    );
    expect(wrapper.get('.pf2e-traits').text()).toContain(ru ? 'Обычный' : 'Common');
    expect(wrapper.get('.pf2e-traits').text()).toContain(ru ? 'Огонь' : 'Fire');

    await rows[1]!.trigger('click');
    await settle();
    expect(chip(wrapper, 'castTime').label).toBe(
      uiLocale === 'ru' ? 'Время сотворения' : 'Cast Time',
    );
    expect(chip(wrapper, 'castTime').value).toBe(ru ? '2 действия' : '2 actions');
    expect(chip(wrapper, 'range').value).toBe(ru ? '500 фт' : '500 feet');
    expect(chip(wrapper, 'area').value).toBe(ru ? 'взрыв, 20 фт.' : '20-foot burst');
    expect(chip(wrapper, 'defense').value).toBe(ru ? 'Реакция (базовый)' : 'Basic Reflex');
    expect(chip(wrapper, 'duration').value).toBe(ru ? '1 минута' : '1 minute');
    expect(wrapper.get('.pf2e-traits').text()).toContain(ru ? 'Арканная' : 'Arcane');

    await rows[2]!.trigger('click');
    await settle();
    expect(chip(wrapper, 'speed').label).toBe(uiLocale === 'ru' ? 'Скорость' : 'Speed');
    expect(chip(wrapper, 'speed').value).toBe(ru ? 'Полёт 30 фт' : 'Fly 30 ft');
    expect(chip(wrapper, 'size').value).toBe(ru ? 'Маленький' : 'Small');
    expect(chip(wrapper, 'saves').label).toBe(uiLocale === 'ru' ? 'Спасброски' : 'Saves');
    expect(chip(wrapper, 'saves').value).toBe('— / -1 / +0');

    await rows[3]!.trigger('click');
    await settle();
    expect(chip(wrapper, 'actionCost').label).toBe(uiLocale === 'ru' ? 'Действия' : 'Actions');
    expect(chip(wrapper, 'actionCost').value).toBe(ru ? 'Реакция' : 'Reaction');
    expect(chip(wrapper, 'actionCategory').label).toBe(
      uiLocale === 'ru' ? 'Категория действия' : 'Action Category',
    );
    expect(chip(wrapper, 'actionCategory').value).toBe(ru ? 'Наступательное' : 'Offensive');

    await rows[4]!.trigger('click');
    await settle();
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toBe(ru ? 'Испуг' : 'Frightened');
    expect(chip(wrapper, 'conditionValue').label).toBe(
      uiLocale === 'ru' ? 'Значение состояния' : 'Value of the condition',
    );
    expect(chip(wrapper, 'conditionValue').value).toBe('2');

    await rows[5]!.trigger('click');
    await settle();
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toBe(ru ? 'Эффект' : 'Effect');
    expect(chip(wrapper, 'effectBadge').label).toBe(uiLocale === 'ru' ? 'Бейдж' : 'Badge');
    expect(chip(wrapper, 'effectBadge').value).toBe('1d20');

    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('updates the open card values when the content language changes', async () => {
    const { wrapper, store } = await mountCompendiumBrowser({
      locale: 'ru',
      ctx: { initialTab: 'equipment' },
      store: { entries: cardEntries() },
    });
    await wrapper.findAll('[data-testid="pf2e-compendium-entry"]')[0]!.trigger('click');
    await settle();
    expect(chip(wrapper, 'damage').label).toBe('Урон');
    expect(chip(wrapper, 'damage').value).toBe('1d8 Рубящий');
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toBe('Длинный меч');

    const group = wrapper.get('[aria-label="Язык контента"]');
    await group
      .findAll('button')
      .find((btn) => btn.text().trim() === 'EN')!
      .trigger('click');
    await settle();
    expect(chip(wrapper, 'damage').label).toBe('Урон');
    expect(chip(wrapper, 'damage').value).toBe('1d8 Slashing');
    expect(chip(wrapper, 'bulk').value).toBe('Light');
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toBe('Longsword');
    expect(wrapper.get('.pf2e-traits').text()).toContain('Common');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});

describe('Pf2e Compendium Browser compact cards — hazards and partial data', () => {
  it('shows the Stealth DC once, hides unconfirmed complexity and defense zeros', async () => {
    const entries = [
      makeCompendiumEntry(0, {
        id: 'hazard-dc',
        category: 'hazard',
        documentType: 'Actor',
        nameRu: 'Ловушка',
        nameEn: 'Trap',
        partial: false,
        facets: { hasRu: true, isComplex: true, stealthDc: 40 },
        system: {
          details: { isComplex: true },
          attributes: {
            stealth: { value: 30, details: '(expert)' },
            ac: 0,
            hardness: 0,
            hp: { max: 0 },
          },
        },
      }),
      makeCompendiumEntry(1, {
        id: 'hazard-unknown',
        category: 'hazard',
        documentType: 'Actor',
        nameRu: 'Неизвестная',
        nameEn: 'Unknown',
        partial: false,
        facets: {},
        system: {
          details: { level: 4 },
          attributes: { stealth: { value: null, details: '' }, ac: 0, hardness: 0, hp: { max: 0 } },
        },
      }),
    ];
    const { wrapper, store } = await mountCompendiumBrowser({
      locale: 'ru',
      ctx: { initialTab: 'hazards' },
      store: { entries },
    });
    expect(chip(wrapper, 'stealthDc').label).toBe('КС скрытности');
    expect(chip(wrapper, 'stealthDc').value).toBe('40');
    expect(chip(wrapper, 'hazardKind').value).toBe('Сложная');
    expect(wrapper.find('.pb-stat-chip[data-stat="ac"]').exists()).toBe(false);
    expect(wrapper.find('.pb-stat-chip[data-stat="hardness"]').exists()).toBe(false);
    expect(wrapper.find('.pb-stat-chip[data-stat="hp"]').exists()).toBe(false);

    await wrapper.findAll('[data-testid="pf2e-compendium-entry"]')[1]!.trigger('click');
    await settle();
    const preview = wrapper.get('.pb-preview').text();
    expect(wrapper.find('.pb-stat-chip[data-stat="stealthDc"]').exists()).toBe(false);
    expect(wrapper.find('.pb-stat-chip[data-stat="hazardKind"]').exists()).toBe(false);
    expect(preview).not.toMatch(/Сложная|Простая/);
    expect(preview).not.toMatch(/undefined|null|NaN|\[object Object\]/);
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });

  it('keeps condition names and trailing condition values without duplicating the number', async () => {
    const { wrapper, store } = await mountCompendiumBrowser({
      locale: 'en',
      ctx: { initialTab: 'other' },
      store: { entries: cardEntries() },
    });
    await wrapper.findAll('[data-testid="pf2e-compendium-entry"]')[4]!.trigger('click');
    await settle();
    expect(wrapper.get('.pb-preview .pf2e-name-title').text()).toBe('Frightened');
    const link = wrapper.get('.pb-desc a.delve-uuid-link');
    expect(link.text()).toBe('Frightened 2');
    expect(wrapper.get('.pb-desc').text()).not.toContain('Frightened 2 2');
    expect(chip(wrapper, 'conditionValue').value).toBe('2');
    wrapper.unmount();
    store.ensureLoaded.mockClear();
  });
});
