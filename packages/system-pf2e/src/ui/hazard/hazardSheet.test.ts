// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { ref, type Component } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetChatCardRequest, SheetContext, SheetRollRequest } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { preparePf2eActor, type HazardDerivedData } from '../../actors/index.js';
import { prepareCheck } from '../../checks/prepareCheck.js';
import { affectsActor } from '../../combat/applyDamage.js';
import { PF2E_I18N_EN } from '../../constants/index.js';
import { getStatistic } from '../../hud/stats.js';
import { createPf2eActor, createPf2eItem } from '../../schemas/index.js';
import { importFoundryPf2eActor } from '../../tools/importers.js';
import { pf2eUiMessagesEn } from '../i18n/pf2eUiMessages.js';
import { iwrSourceLabel } from '../pf2eSheetHelpers.js';
import Pf2eHazardSheet from '../Pf2eHazardSheet.vue';

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

async function open(
  system: Record<string, unknown>,
  items: ItemDocument[] = [],
  editable = true,
  extra: Partial<SheetContext<ActorDocument>> = {},
) {
  let doc = createPf2eActor('hazard', 'Scythe Blades', system, items);
  const revision = ref(0);
  const rolls: SheetRollRequest[] = [];
  const cards: SheetChatCardRequest[] = [];
  const hudActions: string[] = [];
  const update = (next: ActorDocument): void => {
    doc = next;
    revision.value += 1;
  };
  const withItems = (change: (all: ItemDocument[]) => ItemDocument[]): void =>
    update({ ...doc, items: change(doc.items) });
  const ctx = {
    documentType: 'Actor',
    getDocument: () => (revision.value, preparePf2eActor(doc)),
    getRawDocument: () => (revision.value, doc),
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
    runHudAction: (action: string) => hudActions.push(action),
    openItemSheet: vi.fn(),
    openPrototypeTokenConfig: vi.fn(),
    openOwnership: vi.fn(),
    openCompendium: vi.fn(),
    getWorldActors: () => [],
    getWorldUsers: () => [],
    handleDrop: vi.fn(),
    getExtraTabs: () => [],
    ...extra,
  } as unknown as SheetContext<ActorDocument>;
  const ui = createDelveUi();
  ui.i18n.registerMessages('en', PF2E_I18N_EN);
  ui.i18n.registerMessages('en', pf2eUiMessagesEn);
  ui.i18n.setLocale('en');
  wrapper = mount(Pf2eHazardSheet as Component, {
    props: { ctx },
    global: { plugins: [ui], stubs: { teleport: true } },
  });
  await flushPromises();
  return {
    doc: () => doc,
    prepared: () => preparePf2eActor(doc),
    derived: () => preparePf2eActor(doc).system.derived as HazardDerivedData,
    rolls,
    cards,
    hudActions,
  };
}

const el = (id: string) => wrapper!.get(`[data-testid="${id}"]`);
const has = (id: string) => wrapper!.find(`[data-testid="${id}"]`).exists();

async function typeField(id: string, value: string): Promise<void> {
  const field = el(id);
  await field.trigger('focus');
  await field.setValue(value);
  await field.trigger('change');
  await field.trigger('blur');
  await flushPromises();
}

describe('Hazard preparation, IWR, modifiers and Foundry import (5.5)', () => {
  it('auto-adds object-immunities with actor:hazard source and adds exceptions for matching weaknesses/resistances', () => {
    const haunt = createPf2eActor('hazard', 'Banshee Symphony', {
      attributes: {
        ac: 0,
        hardness: 0,
        hp: { value: 0, max: 0 },
        iwr: {
          immunities: [],
          weaknesses: [{ type: 'vitality', value: 10 }],
          resistances: [{ type: 'mental', value: 5 }],
        },
      },
    });
    const d = preparePf2eActor(haunt).system.derived as HazardDerivedData;
    expect(d.hasDefenses).toBe(false);
    expect(d.hasHealth).toBe(false);
    expect(d.ac).toBeNull();
    const objImm = d.iwr.immunities.find((im) => im.type === 'object-immunities');
    expect(objImm).toBeDefined();
    expect(objImm?.source).toBe('actor:hazard');
    expect(objImm?.exceptions).toContain('vitality');
    expect(objImm?.exceptions).toContain('mental');
    expect(iwrSourceLabel(objImm?.source, 'en')).toBe('Hazard');
    expect(iwrSourceLabel(objImm?.source, 'ru')).toBe('Опасность');

    // Hazard with maxHp === 0 is unaffected by any damage
    const preparedHaunt = preparePf2eActor(haunt);
    expect(affectsActor(preparedHaunt)('slashing')).toBe(false);
    expect(affectsActor(preparedHaunt)('vitality')).toBe(false);

    // Hazard with HP is affected by physical damage, and vitality/void ONLY when matching W/R exists
    const physicalHaunt = preparePf2eActor(
      createPf2eActor('hazard', 'Haunted Mirror', {
        attributes: {
          ac: 18,
          hp: { value: 30, max: 30 },
          iwr: {
            immunities: [],
            weaknesses: [{ type: 'vitality', value: 5 }],
            resistances: [],
          },
        },
      }),
    );
    expect(affectsActor(physicalHaunt)('bludgeoning')).toBe(true);
    expect(affectsActor(physicalHaunt)('vitality')).toBe(true);
    expect(affectsActor(physicalHaunt)('void')).toBe(false);
  });

  it('applies custom modifiers to AC, Stealth (bonus & DC), and +0 saves in derived, getStatistic and prepareCheck', () => {
    const trap = createPf2eActor('hazard', 'Arcane Turret', {
      details: { level: 5, isComplex: true },
      attributes: {
        ac: 22,
        hardness: 12,
        hp: { value: 50, max: 50 },
        stealth: { value: 13, details: '(expert)' },
        saves: { fortitude: 14, reflex: 0, will: null },
      },
      customModifiers: [
        { slug: 'runic-ward', selector: 'ac', label: 'Runic Ward', modifier: 2, type: 'status', enabled: true },
        { slug: 'camouflage', selector: 'stealth', label: 'Camouflage', modifier: 3, type: 'circumstance', enabled: true },
        { slug: 'grease', selector: 'reflex', label: 'Grease', modifier: -2, type: 'item', enabled: true },
      ],
    });
    const prep = preparePf2eActor(trap);
    const d = prep.system.derived as HazardDerivedData;
    expect(d.ac?.totalModifier).toBe(24);
    expect(d.stealthBonus).toBe(16);
    expect(d.stealthDC).toBe(26);
    expect(d.saves.fortitude?.totalModifier).toBe(14);
    expect(d.saves.reflex?.totalModifier).toBe(-2);
    expect(d.saves.will).toBeUndefined();

    expect(getStatistic(prep, 'ac')?.dc).toBe(24);
    expect(getStatistic(prep, 'stealth')?.report?.totalModifier).toBe(16);
    expect(getStatistic(prep, 'reflex')?.report?.totalModifier).toBe(-2);
    expect(getStatistic(prep, 'will')).toBeNull();

    const check = prepareCheck({
      self: { actor: prep, token: null },
      target: { actor: null, token: null },
      check: { action: 'statistic', statistic: 'reflex' },
      locale: 'en',
    });
    expect(check && 'formula' in check).toBe(true);
    if (check && 'formula' in check) {
      expect(check.formula).toBe('1d20 - 2');
      expect(check.modifiers.some((m) => m.label === 'Grease' && m.modifier === -2)).toBe(true);
    }
  });

  it('imports Foundry hazard JSON preserving +0 save, null stealth, hp.details, emitsSound and publication', () => {
    const imported = importFoundryPf2eActor({
      name: 'Hallway Pit',
      type: 'hazard',
      system: {
        details: {
          level: { value: 0 },
          isComplex: false,
          disable: '@Check[thievery|dc:15]',
          routine: 'Falls shut.',
          reset: 'Manual.',
          description: '<p>A concealed pit.</p>',
          publication: { title: 'Pathfinder GM Core', license: 'ORC', remaster: true },
        },
        attributes: {
          ac: { value: 10 },
          hardness: 5,
          hp: { value: 20, max: 20, temp: 0, details: 'trapdoor only' },
          stealth: { value: null, details: '' },
          emitsSound: false,
        },
        saves: { fortitude: { value: 0 }, reflex: { value: null }, will: { value: null } },
        traits: { rarity: 'common', value: ['mechanical', 'trap'] },
      },
      items: [],
    });
    expect(imported.actor.type).toBe('hazard');
    expect(imported.actor.system.attributes).toMatchObject({
      ac: 10,
      hardness: 5,
      hp: { value: 20, max: 20, details: 'trapdoor only' },
      stealth: { value: null, details: '' },
      saves: { fortitude: 0, reflex: null, will: null },
      emitsSound: 'never',
    });
    expect(imported.actor.system.details).toMatchObject({
      disable: '@Check[thievery|dc:15]',
      routine: 'Falls shut.',
      publication: { title: 'Pathfinder GM Core', license: 'ORC', remaster: true },
    });
  });
});

describe('Pf2eHazardSheet (5.5 Foundry parity)', () => {
  it('starts locked in view mode, allows HP delta while locked, hides absent defenses/stealth/saves, and has no send-sheet-to-chat button', async () => {
    const h = await open({
      details: {
        level: 2,
        isComplex: false,
        description: '<p>A ghostly chill.</p>',
        disable: 'DC 18 Religion (trained)',
        routine: 'Simple routine text shown even on simple hazards.',
        reset: '',
        publication: { title: 'GM Core', license: 'ORC', remaster: true },
      },
      attributes: {
        ac: 0,
        hardness: 0,
        hp: { value: 0, max: 0, details: '' },
        stealth: { value: null, details: '' },
        saves: { fortitude: null, reflex: null, will: null },
        emitsSound: 'encounter',
      },
      traits: { value: ['haunt'], rarity: 'uncommon' },
    });

    // View mode: no edit controls, no send-to-chat header button
    expect(has('pf2e-hazard-add-action')).toBe(false);
    expect(has('pf2e-hazard-rarity')).toBe(false);
    expect(has('pf2e-hazard-send-chat')).toBe(false);

    // No defenses -> "None", no Stealth card, no Saves section, no Initiative section
    expect(el('pf2e-hazard-defenses').text()).toContain('None');
    expect(has('pf2e-hazard-stealth')).toBe(false);
    expect(has('pf2e-hazard-saves')).toBe(false);
    expect(has('pf2e-hazard-initiative')).toBe(false);

    // Routine IS shown even for a simple hazard when populated
    expect(has('pf2e-hazard-routine')).toBe(true);
    expect(el('pf2e-hazard-routine').text()).toContain('Simple routine text');
    // Reset hidden when empty in view mode
    expect(has('pf2e-hazard-reset')).toBe(false);
    // Publication shown
    expect(has('pf2e-hazard-publication')).toBe(true);

    // Unlocking sets flags.pf2e.editMode = true and shows all editable sections
    await el('pf2e-hazard-lock').trigger('click');
    await flushPromises();
    expect((h.doc().flags.pf2e as { editMode?: boolean })?.editMode).toBe(true);
    expect(has('pf2e-hazard-stealth-dc-input')).toBe(true);
    expect(has('pf2e-hazard-save-input-fortitude')).toBe(true);
    expect(has('pf2e-hazard-reset')).toBe(true);
    expect(has('pf2e-hazard-add-action')).toBe(true);
    expect(has('pf2e-hazard-add-melee')).toBe(true);
    expect(has('pf2e-hazard-add-ranged')).toBe(true);
  });

  it('edits HP delta while locked, displays Broken/Destroyed badges, rolls +0 saves & complex initiative, and separates reactions from other actions and strikes', async () => {
    const items = [
      createPf2eItem('action', 'Spring Trap', {
        actionType: 'reaction',
        actions: null,
        description: '<p>Triggered on entry.</p>',
      }),
      createPf2eItem('action', 'Reset Lever', {
        actionType: 'action',
        actions: 2,
        description: '<p>Resets the blades.</p>',
      }),
      createPf2eItem('melee', 'Scythe Blade', {
        bonus: 15,
        damageRolls: [{ damage: '2d8+6', damageType: 'slashing', category: null }],
        traits: { value: ['deadly-d10'], rarity: 'common' },
      }),
    ] as ItemDocument[];

    const h = await open(
      {
        details: {
          level: 4,
          isComplex: true,
          disable: '@Check[thievery|dc:22]',
          routine: '2 actions sweeping the corridor.',
          reset: '1 minute',
        },
        attributes: {
          ac: 21,
          hardness: 11,
          hp: { value: 44, max: 44, details: 'per blade' },
          stealth: { value: 12, details: '(expert)' },
          saves: { fortitude: 11, reflex: 0, will: null },
          emitsSound: 'always',
        },
        traits: { value: ['mechanical', 'trap'], rarity: 'common' },
      },
      items,
    );

    // Complex badge, HP details, BT=22, Stealth DC 22, Initiative +12, +0 Reflex save visible, Will hidden
    expect(has('pf2e-hazard-complex')).toBe(true);
    expect(el('pf2e-hazard-bt').text()).toBe('22');
    expect(el('pf2e-hazard-stealth-dc').text()).toBe('22');
    expect(el('pf2e-hazard-init-val').text()).toBe('+12');
    expect(el('pf2e-hazard-save-val-reflex').text()).toBe('+0');
    expect(has('pf2e-hazard-save-will')).toBe(false);

    // HP delta works even while locked -> -24 drops HP from 44 to 20 (<= BT 22 => Broken)
    const hpInput = el('pf2e-hazard-hp');
    await hpInput.setValue('-24');
    await hpInput.trigger('change');
    await flushPromises();
    expect(h.derived().hp).toBe(20);
    expect(has('pf2e-hazard-broken')).toBe(true);

    // Dropping HP to 0 => Destroyed
    await hpInput.setValue('-20');
    await hpInput.trigger('change');
    await flushPromises();
    expect(h.derived().hp).toBe(0);
    expect(has('pf2e-hazard-destroyed')).toBe(true);

    // Roll +0 Reflex save
    await el('pf2e-hazard-save-reflex').get('button').trigger('click');
    expect(h.rolls.at(-1)).toMatchObject({ kind: 'save', formula: '1d20' });

    // Roll complex initiative (uses Stealth +12)
    await el('pf2e-hazard-roll-init').trigger('click');
    expect(h.rolls.at(-1)).toMatchObject({
      kind: 'check',
      formula: '1d20 + 12',
      check: { action: 'statistic', statistic: 'stealth', initiative: true },
    });

    // Reactions, other actions, and strikes rendered in separate lists
    expect(el('pf2e-hazard-reactions').text()).toContain('Spring Trap');
    expect(el('pf2e-hazard-other-actions').text()).toContain('Reset Lever');
    expect(el('pf2e-hazard-strikes').text()).toContain('Scythe Blade');

    // Unlock -> clear Stealth DC writes null, setting save to 0 writes 0, creating melee/ranged adds items
    await el('pf2e-hazard-lock').trigger('click');
    await flushPromises();
    await typeField('pf2e-hazard-stealth-dc-input', '');
    expect(
      (h.doc().system.attributes as { stealth: { value: number | null } }).stealth.value,
    ).toBeNull();
    expect(h.derived().stealth).toBeNull();
    expect(h.derived().stealthDC).toBeNull();
    expect(el('pf2e-hazard-roll-init').attributes('disabled')).toBeDefined();
    await typeField('pf2e-hazard-save-input-will', '0');
    expect((h.doc().system.attributes as { saves: { will: number | null } }).saves.will).toBe(0);
    await el('pf2e-hazard-add-melee').trigger('click');
    await el('pf2e-hazard-add-ranged').trigger('click');
    await flushPromises();
    expect(h.doc().items.filter((it) => it.type === 'melee')).toHaveLength(3);
  });
});
