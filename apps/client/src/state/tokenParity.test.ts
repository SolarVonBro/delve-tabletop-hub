// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createDocument, type ActorDocument } from '@delve/shared';
import { computeHealthEstimate, type TokenDisplayPolicy } from '@delve/engine';
import type { TokenHudModel } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import {
  actorWithAdditions,
  additionsOf,
  buildClearConditionsMutation,
  buildConditionSyncMutation,
  buildEmbedItemOnTokenMutation,
  deltaOfItems,
  resolveEffectiveTokenActor,
  tokenWithAdditions,
} from './tokenActorSync';
import CanvasTokenHud from '../components/game/CanvasTokenHud.vue';
import CanvasActionHud from '../components/game/CanvasActionHud.vue';
import TokenHoverTooltip from '../components/game/TokenHoverTooltip.vue';
import TokenActionHud from '../components/game/TokenActionHud.vue';
import TokenVariantBar from '../components/game/TokenVariantBar.vue';

function makeUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.setLocale(locale);
  return ui;
}

/** System-agnostic mock prepareActor verifying condition/effect recalculation pipeline. */
function mockPrepareActor(actor: ActorDocument): ActorDocument {
  const sys = (actor.system ?? {}) as Record<string, unknown>;
  const conds = (sys.conditions as Record<string, unknown> | undefined) ?? {};
  const baseAc =
    typeof (sys.attributes as { ac?: number } | undefined)?.ac === 'number'
      ? (sys.attributes as { ac: number }).ac
      : 18;
  const frightened = typeof conds.frightened === 'number' ? conds.frightened : 0;
  const encumberedPenalty = conds.encumbered ? 1 : 0;
  const itemBonus = actor.items.reduce((acc, it) => {
    const b = (it.system as { acBonus?: number } | undefined)?.acBonus;
    return acc + (typeof b === 'number' ? b : 0);
  }, 0);
  const ac = baseAc - frightened - encumberedPenalty + itemBonus;
  const baseSpeed =
    typeof (sys.attributes as { speed?: { land?: number } } | undefined)?.speed?.land === 'number'
      ? (sys.attributes as { speed: { land: number } }).speed.land
      : 25;
  const speed = baseSpeed - (conds.encumbered ? 10 : 0);
  return {
    ...actor,
    system: {
      ...sys,
      derived: { ac: { totalModifier: ac }, speeds: { land: speed } },
    },
  };
}

describe('Token & Actor Deep Foundry Parity (Core & UI — system-agnostic)', () => {
  it('syncs conditions & embedded effects bidirectionally on linked PC and synthetic unlinked NPC tokens', () => {
    const pc = createDocument('Actor', {
      name: 'Valeros',
      type: 'character',
      system: {
        attributes: { ac: 19, hp: { value: 44, max: 44, temp: 0 }, speed: { land: 25 } },
      },
    });
    const pcToken = createDocument('Token', {
      name: 'Valeros',
      actorId: pc.id,
      actorLink: true,
      disposition: 'friendly',
    });

    const basePrep = resolveEffectiveTokenActor(pcToken, pc, mockPrepareActor)!;
    expect((basePrep.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(
      19,
    );

    const mut = buildConditionSyncMutation(pcToken, pc, 'encumbered', true);
    expect(mut.target).toBe('actor');
    if (mut.target === 'actor') {
      const updatedPc = { ...pc, system: mut.systemPatch, items: mut.itemsPatch };
      const updatedTok = { ...pcToken, statusEffects: mut.statusEffects };
      const encPrep = resolveEffectiveTokenActor(updatedTok, updatedPc, mockPrepareActor)!;
      expect((encPrep.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(
        18,
      );
      expect((encPrep.system.derived as { speeds: { land: number } }).speeds.land).toBe(15);
    }

    // Two unlinked copies of the same NPC maintain independent synthetic deltas
    const goblinBase = createDocument('Actor', {
      name: 'Goblin Warrior',
      type: 'npc',
      system: { attributes: { ac: 16, hp: { value: 6, max: 6, temp: 0 } } },
    });
    const gob1 = createDocument('Token', {
      name: 'Goblin #1',
      actorId: goblinBase.id,
      actorLink: false,
      disposition: 'hostile',
    });
    const gob2 = createDocument('Token', {
      name: 'Goblin #2',
      actorId: goblinBase.id,
      actorLink: false,
      disposition: 'hostile',
    });

    const fMut = buildConditionSyncMutation(gob1, goblinBase, 'frightened', 2);
    expect(fMut.target).toBe('tokenDelta');
    const gob1Fright =
      fMut.target === 'tokenDelta'
        ? { ...gob1, delta: fMut.delta, statusEffects: fMut.statusEffects }
        : gob1;

    const effGob1 = resolveEffectiveTokenActor(gob1Fright, goblinBase, mockPrepareActor)!;
    const effGob2 = resolveEffectiveTokenActor(gob2, goblinBase, mockPrepareActor)!;
    expect((effGob1.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(14);
    expect((effGob2.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(16);

    // Drag-and-drop effect item onto unlinked Goblin #1 embeds into delta only
    const shieldEffect = createDocument('Item', {
      name: 'Blessing of Protection',
      type: 'effect',
      system: { acBonus: 2 },
    });
    const effMut = buildEmbedItemOnTokenMutation(gob1Fright, goblinBase, shieldEffect);
    expect(effMut.target).toBe('tokenDelta');
    if (effMut.target === 'tokenDelta') {
      const gob1Buffed = { ...gob1Fright, delta: effMut.delta };
      const prepBuffed = resolveEffectiveTokenActor(gob1Buffed, goblinBase, mockPrepareActor)!;
      expect(
        (prepBuffed.system.derived as { ac: { totalModifier: number } }).ac.totalModifier,
      ).toBe(16);
    }

    const cleared = buildClearConditionsMutation(gob1Fright, goblinBase);
    expect(cleared.statusEffects).toEqual([]);
  });

  it('computes Health Estimate tiers and enforces player visibility matrix in TokenHoverTooltip', () => {
    expect(computeHealthEstimate(20, 20, 'ru').label).toBe('Невредим');
    expect(computeHealthEstimate(18, 20, 'ru').label).toBe('Слегка ранен');
    expect(computeHealthEstimate(12, 20, 'ru').label).toBe('Ранен');
    expect(computeHealthEstimate(7, 20, 'ru').label).toBe('Тяжело ранен');
    expect(computeHealthEstimate(2, 20, 'ru').label).toBe('При смерти');
    expect(computeHealthEstimate(0, 20, 'ru').label).toBe('Без сознания');

    const enemyToken = createDocument('Token', {
      name: 'Red Dragon',
      disposition: 'hostile',
      statusEffects: ['frightened:1'],
    });
    const policy: TokenDisplayPolicy = {
      allyName: 'always',
      enemyName: 'none',
      allyHealth: 'numbers',
      enemyHealth: 'estimate',
      allyConditions: 'all',
      enemyConditions: 'gm',
      locale: 'ru',
    };

    // Player sees hidden enemy name as Unknown, qualitative injury label (no exact HP), and no GM-only AC/conditions
    const tip = (over: Partial<TokenDisplayPolicy> = {}) =>
      mount(TokenHoverTooltip, {
        props: {
          data: {
            token: enemyToken,
            hpCurrent: 45,
            hpMax: 100,
            hpTemp: 0,
            isOwner: false,
            distance: { target: 'selected', value: '30', unit: 'feet', gridUnits: 'ft' },
            screenBounds: { x: 200, y: 200, width: 100, height: 100 },
          },
          isGm: false,
          policy: { ...policy, ...over },
          showStatus: true,
        },
        global: { plugins: [makeUi('ru')] },
      });
    const playerTip = tip();
    expect(playerTip.get('[data-testid="tooltip-status"]').text()).toBe('Тяжело ранен');
    expect(playerTip.get('[data-testid="tooltip-distance"]').text()).toContain('30');
    expect(playerTip.text()).not.toContain('Red Dragon');
    expect(playerTip.text()).not.toContain('45');
    playerTip.unmount();

    // The GM hid enemy health: the tooltip keeps only the distance.
    const hidden = tip({ enemyHealth: 'none' });
    expect(hidden.find('[data-testid="tooltip-status"]').exists()).toBe(false);
    hidden.unmount();
  });

  it('removes Open Sheet from CanvasTokenHud and shows TokenVariantBar ONLY when > 1 variant exists', async () => {
    const ui = makeUi('ru');
    const tok = createDocument('Token', {
      name: 'Ronan',
      actorId: 'a1',
      actorLink: true,
      variants: [
        {
          id: 'v1',
          name: 'Normal',
          src: 'a.png',
          assetHash: null,
          scaleX: 1,
          scaleY: 1,
          ringColor: null,
        },
        {
          id: 'v2',
          name: 'Wolf Form',
          src: 'b.png',
          assetHash: null,
          scaleX: 1,
          scaleY: 1,
          ringColor: null,
        },
      ],
      activeVariantId: 'v1',
    });

    const rmbHud = mount(CanvasTokenHud, {
      props: {
        token: {
          document: tok,
          bars: [
            { attribute: 'attributes.hp', value: 20, max: 24, temp: 0, editable: true },
            { attribute: 'resources.focus', value: 1, max: 2, temp: 0, editable: true },
          ],
          hpCurrent: 20,
          hpMax: 24,
          hpTemp: 0,
          shieldCurrent: null,
          shieldMax: null,
          targeted: false,
          inCombat: false,
          canEdit: true,
          canOpenSheet: true,
          screenBounds: { x: 300, y: 300, width: 100, height: 100 },
        },
        isGm: true,
        conditions: [],
        locale: 'ru',
        viewportWidth: 1366,
        viewportHeight: 768,
      },
      global: { plugins: [ui] },
    });
    expect(rmbHud.find('[aria-label*="Открыть лист"]').exists()).toBe(false);
    // Bar 2 shows the chosen attribute, not always the shield, and commits it once.
    const bar2 = rmbHud.get<HTMLInputElement>('[data-testid="token-hud-bar2-input"]');
    expect(bar2.element.value).toBe('1');
    await bar2.setValue('+1');
    await bar2.trigger('blur');
    expect(rmbHud.emitted('commit-bar')).toEqual([['resources.focus', '+1']]);
    rmbHud.unmount();

    const oneVar = mount(TokenVariantBar, {
      props: {
        variants: [tok.variants[0]!],
        activeVariantId: 'v1',
        resolveSrc: (s) => s,
        screenBounds: { x: 300, y: 300, width: 100, height: 100 },
        viewportWidth: 1366,
        viewportHeight: 768,
      },
      global: { plugins: [ui] },
    });
    expect(oneVar.find('[data-testid="token-variant-bar"]').exists()).toBe(false);
    oneVar.unmount();

    const twoVars = mount(TokenVariantBar, {
      props: {
        variants: tok.variants,
        activeVariantId: 'v1',
        resolveSrc: (s) => s,
        screenBounds: { x: 300, y: 300, width: 100, height: 100 },
        viewportWidth: 1366,
        viewportHeight: 768,
      },
      global: { plugins: [ui] },
    });
    expect(twoVars.findAll('[data-variant-id]')).toHaveLength(2);
    await twoVars.get('[data-variant-id="v2"]').trigger('click');
    expect(twoVars.emitted('select')?.[0]?.[0]).toMatchObject({ id: 'v2', name: 'Wolf Form' });
    twoVars.unmount();
  });

  it('renders redesigned Persistent Bottom HUD with SDK TokenHudModel, drawers, variant switcher, and zero Open Sheet/collapse chevron', async () => {
    const model: TokenHudModel = {
      systemId: 'generic',
      subtitle: 'Fighter · Lv. 2',
      ac: { value: 19, tooltip: 'AC 19' },
      speeds: [{ label: 'Land', value: 25 }],
      perception: {
        id: 'perception',
        label: 'Perception',
        shortLabel: 'Per',
        value: '+7',
        formula: '1d20+7',
        kind: 'check',
        clickable: true,
      },
      saves: [
        {
          id: 'save-fortitude',
          label: 'Fortitude',
          shortLabel: 'Fort',
          value: '+8',
          formula: '1d20+8',
          kind: 'save',
          clickable: true,
        },
        {
          id: 'save-reflex',
          label: 'Reflex',
          shortLabel: 'Ref',
          value: '+5',
          formula: '1d20+5',
          kind: 'save',
          clickable: true,
        },
        {
          id: 'save-will',
          label: 'Will',
          shortLabel: 'Will',
          value: '+6',
          formula: '1d20+6',
          kind: 'save',
          clickable: true,
        },
      ],
      resources: [
        {
          id: 'hero-points',
          label: 'Hero',
          value: 2,
          max: 3,
          icon: 'sparkles',
          tone: 'accent',
          actionId: 'cycle-hero-point',
        },
      ],
      toggles: [
        { id: 'toggle-raise-shield', label: 'Raise Shield', active: false, icon: 'shield' },
      ],
      drawers: [
        {
          id: 'actions',
          label: 'Действия',
          icon: 'swords',
          sections: [
            {
              title: 'Strikes',
              items: [
                {
                  id: 'strike-sword',
                  label: 'Longsword',
                  subtitle: '1d8+4',
                  kind: 'strike',
                  formula: '1d20+10',
                  mapButtons: [
                    { label: '+10', formula: '1d20+10' },
                    { label: '+5', formula: '1d20+5' },
                    { label: '+0', formula: '1d20' },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const hud = mount(CanvasActionHud, {
      props: {
        tokenId: 'tok-1',
        tokenName: 'Seelah',
        hpCurrent: 34,
        hpMax: 34,
        canEdit: true,
        model,
        variants: [
          {
            id: 'a',
            name: 'Armored',
            src: 'a.png',
            assetHash: null,
            scaleX: 1,
            scaleY: 1,
            width: null,
            height: null,
            subjectSrc: null,
            ringColor: null,
          },
          {
            id: 'b',
            name: 'Camp',
            src: 'b.png',
            assetHash: null,
            scaleX: 1,
            scaleY: 1,
            width: null,
            height: null,
            subjectSrc: null,
            ringColor: null,
          },
        ],
        activeVariantId: 'a',
      },
      global: { plugins: [makeUi('ru')] },
    });
    expect(hud.find('.sheet-btn').exists()).toBe(false);
    expect(hud.find('.collapse-btn').exists()).toBe(false);
    expect(hud.find('[data-testid="persistent-hud-ac"]').text()).toContain('19');
    expect(hud.find('[data-testid="persistent-hud-variants"]').exists()).toBe(true);
    expect(hud.find('[data-testid="persistent-hud-shortcuts"]').exists()).toBe(true);
    expect(hud.find('[data-testid="persistent-hud-hero-points"]').exists()).toBe(true);
    await hud.get('[data-testid="persistent-hud-tab-actions"]').trigger('click');
    expect(hud.find('[data-testid="persistent-hud-drawer"]').text()).toContain('Longsword');
    hud.unmount();

    // Interactive on-canvas Token HUD for GM/Owner opens sidebars with their own tabs and emits stat rolls
    const ownerTok = createDocument('Token', { name: 'Seelah', disposition: 'friendly' });
    const tokenHud = mount(TokenActionHud, {
      props: {
        data: {
          token: ownerTok,
          portrait: '',
          hpCurrent: 34,
          hpMax: 34,
          hpTemp: 0,
          shieldCurrent: null,
          shieldMax: null,
          isOwner: true,
          model,
          screenBounds: { x: 250, y: 200, width: 100, height: 100 },
        },
        viewportWidth: 1366,
        viewportHeight: 768,
      },
      global: { plugins: [makeUi('ru')] },
    });
    expect(tokenHud.find('[data-testid="token-hud-sidebars"]').exists()).toBe(true);
    await tokenHud.get('[data-testid="token-hud-tab-actions"]').trigger('click');
    expect(tokenHud.find('[data-testid="persistent-hud-drawer"]').text()).toContain('Longsword');
    expect(tokenHud.find('[data-testid="token-hud-sidebar-tabs"]').findAll('button')).toHaveLength(
      model.drawers!.length,
    );

    // Enter commits a relative HP change exactly once.
    const input = tokenHud.get<HTMLInputElement>('.ex-hp-cell input');
    document.body.appendChild(tokenHud.element);
    input.element.focus();
    await input.setValue('-5');
    await input.trigger('keydown', { key: 'Enter' });
    expect(tokenHud.emitted('commit-hp')).toEqual([['-5']]);
    tokenHud.unmount();
  });
});

describe('what the system adds to an edit', () => {
  const venom = createDocument('Item', { id: 'venom', name: 'Venom', type: 'affliction' });
  const rope = createDocument('Item', { id: 'rope', name: 'Rope', type: 'equipment' });
  const actor = createDocument('Actor', {
    name: 'Bandit',
    type: 'npc',
    items: [venom, rope],
    system: { hp: { value: 9, max: 9 }, conditions: { prone: true, frightened: 1 } },
  });
  const entered = { ...venom, system: { status: { stage: 2 } } };
  const additions = additionsOf(actor, [
    { systemPatch: { hp: { value: 5 } }, conditions: { frightened: null } },
    { systemPatch: { persistentDamage: [] }, conditions: { sickened: 1 }, items: [entered] },
  ]);

  it('goes into the actor', () => {
    const { system, items } = actorWithAdditions(actor, additions);
    expect(system).toMatchObject({ hp: { value: 5, max: 9 }, persistentDamage: [] });
    expect(system.conditions).toEqual({ prone: true, sickened: 1 });
    expect(items).toEqual([entered, rope]);
  });

  it('goes into the differences of an unlinked token, and only there', () => {
    const token = createDocument('Token', {
      name: 'Bandit',
      actorId: actor.id,
      actorLink: false,
      delta: { system: { hp: { value: 7 } } },
    });
    const { delta, statusEffects } = tokenWithAdditions(token, actor, additions);
    expect(delta).toMatchObject({
      system: { hp: { value: 5 }, conditions: { prone: true, sickened: 1 } },
      items: [entered],
    });
    expect(statusEffects).toEqual(expect.arrayContaining(['prone', 'sickened:1']));
    expect(statusEffects).toHaveLength(2);
    const names = resolveEffectiveTokenActor({ ...token, delta }, actor, (it) => it)!.items;
    expect(names.map((it) => it.name)).toEqual(['Venom', 'Rope']);
  });

  it('leaves conditions and items alone when it has none', () => {
    const plain = additionsOf(actor, [{ systemPatch: {} }]);
    const token = createDocument('Token', { name: 'Bandit', actorId: actor.id });
    expect(tokenWithAdditions(token, actor, plain)).toEqual({ delta: { system: {} } });
    expect(actorWithAdditions(actor, plain).items).toEqual(actor.items);
  });
});

describe('items of an unlinked token', () => {
  const gear = (id: string, name: string) =>
    createDocument('Item', { id, name, type: 'equipment', system: { quantity: 1 } });

  it('what the token gave away does not come back from its actor', () => {
    const rope = gear('01HZZZZZZZZZZZZZZZZZZZZZZ1', 'Rope');
    const torch = gear('01HZZZZZZZZZZZZZZZZZZZZZZ2', 'Torch');
    const gem = gear('01HZZZZZZZZZZZZZZZZZZZZZZ3', 'Gem');
    const base = createDocument('Actor', { name: 'Bandit', type: 'npc', items: [rope, torch] });
    const token = createDocument('Token', { name: 'Bandit', actorId: base.id, actorLink: false });

    const sold = { ...token, delta: { ...deltaOfItems(base, [torch, gem]) } };
    const names = (tok: typeof token) =>
      resolveEffectiveTokenActor(tok, base, mockPrepareActor)?.items.map((it) => it.name);
    expect(names(sold)).toEqual(['Torch', 'Gem']);

    // Undoing the sale gives the rope back
    const undone = { ...token, delta: { ...deltaOfItems(base, [rope, torch]) } };
    expect(undone.delta.deletedItemIds).toEqual([]);
    expect(names(undone)).toEqual(['Rope', 'Torch']);
  });
});
