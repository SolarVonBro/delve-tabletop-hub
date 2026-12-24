import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument, type TokenDocument } from '@delve/shared';
import { PluginManager } from '@delve/sdk';
import { createPf2eSystemPlugin } from '../plugin/pf2ePlugin.js';

function applyTokenDeltaToActor(token: TokenDocument, baseActor: ActorDocument): ActorDocument {
  if (token.actorLink) return baseActor;
  const delta = (token.delta ?? {}) as Record<string, unknown>;
  const deltaSys = (delta.system ?? {}) as Record<string, unknown>;
  const baseSys = (baseActor.system ?? {}) as Record<string, unknown>;
  const mergedSys: Record<string, unknown> = { ...baseSys, ...deltaSys };
  if (deltaSys.conditions && typeof deltaSys.conditions === 'object') {
    mergedSys.conditions = {
      ...((baseSys.conditions as Record<string, unknown> | undefined) ?? {}),
      ...(deltaSys.conditions as Record<string, unknown>),
    };
  }
  const mergedItems = Array.isArray(delta.items)
    ? (delta.items as ActorDocument['items'])
    : baseActor.items;
  return {
    ...baseActor,
    name: token.name || baseActor.name,
    system: mergedSys,
    items: mergedItems,
  };
}

describe('PF2e Token & Actor Parity (Conditions Rules, Synthetic NPCs, PF2e HUD Provider)', () => {
  it('applies PF2e condition rules on PC and synthetic NPC tokens (Encumbered -> Clumsy 1 -> -1 AC & -10ft speed, Hidden -> DC 11 flat check, embedded effect Rule Elements)', async () => {
    const pm = new PluginManager({ coreVersion: '1.16.0' });
    pm.installPlugin(createPf2eSystemPlugin());
    await pm.enablePlugin('delve.system.pf2e');

    const pc = createDocument('Actor', {
      name: 'Valeros',
      type: 'character',
      system: {
        details: { level: 3, keyAttribute: 'str', ancestryHp: 8, classHp: 10 },
        abilities: { str: 4, dex: 2, con: 2, int: 0, wis: 1, cha: 0 },
        attributes: { hp: { value: 44, max: 44, temp: 0 }, speed: { land: 25 } },
        proficiencies: { defenses: { unarmored: 1, light: 1, medium: 1, heavy: 1 } },
      },
    });

    const basePrep = pm.registry.runPrepareActorData(pc);
    const baseAc = (basePrep.system.derived as { ac: { totalModifier: number } }).ac.totalModifier;
    const baseSpeed = (basePrep.system.derived as { speeds: { land: number } }).speeds.land;

    const encPc: ActorDocument = {
      ...pc,
      system: { ...pc.system, conditions: { encumbered: true } },
    };
    const encPrep = pm.registry.runPrepareActorData(encPc);
    const encAc = (encPrep.system.derived as { ac: { totalModifier: number } }).ac.totalModifier;
    const encSpeed = (encPrep.system.derived as { speeds: { land: number } }).speeds.land;
    expect(encAc).toBe(baseAc - 1);
    expect(encSpeed).toBe(baseSpeed - 10);

    // Unlinked NPC copies with independent delta conditions & embedded effects
    const goblinBase = createDocument('Actor', {
      name: 'Goblin Warrior',
      type: 'npc',
      system: {
        details: { level: -1, adjustment: 'normal' },
        attributes: { ac: 16, hp: { value: 6, max: 6, temp: 0 } },
      },
    });
    const pcToken = createDocument('Token', {
      name: 'Valeros',
      actorId: pc.id,
      actorLink: true,
      disposition: 'friendly',
    });
    const gob1 = createDocument('Token', {
      name: 'Goblin #1',
      actorId: goblinBase.id,
      actorLink: false,
      disposition: 'hostile',
      statusEffects: ['frightened:2', 'hidden'],
      delta: {
        system: { conditions: { frightened: 2, hidden: true } },
      },
    });
    const gob2 = createDocument('Token', {
      name: 'Goblin #2',
      actorId: goblinBase.id,
      actorLink: false,
      disposition: 'hostile',
    });

    const effGob1 = pm.registry.runPrepareActorData(applyTokenDeltaToActor(gob1, goblinBase));
    const effGob2 = pm.registry.runPrepareActorData(applyTokenDeltaToActor(gob2, goblinBase));

    expect((effGob1.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(14);
    expect((effGob2.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(16);

    // Attacking hidden + frightened Goblin #1 triggers automatic DC 11 flat check and uses AC 14
    const combatAuto = pm.registry.getCombatAutomation()!;
    const atkCtx = combatAuto.evaluateAttackContext({
      attackerActor: basePrep,
      attackerToken: pcToken,
      targetActor: effGob1,
      targetToken: gob1,
      allTokens: [pcToken, gob1, gob2],
      gridSize: 100,
      gridDistance: 5,
    });
    expect(atkCtx.targetAc).toBe(14);
    expect(atkCtx.flatChecks.some((fc) => fc.dc === 11)).toBe(true);

    // Off-guard does NOT double-subtract -2 AC when already applied in preparedTarget derived AC
    const offGuardGob = createDocument('Token', {
      name: 'Goblin #3',
      actorId: goblinBase.id,
      actorLink: false,
      disposition: 'hostile',
      statusEffects: ['off-guard'],
      delta: { system: { conditions: { 'off-guard': true } } },
    });
    const effOffGuard = pm.registry.runPrepareActorData(
      applyTokenDeltaToActor(offGuardGob, goblinBase),
    );
    expect((effOffGuard.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(
      14,
    );
    const ogCtx = combatAuto.evaluateAttackContext({
      attackerActor: basePrep,
      attackerToken: pcToken,
      targetActor: effOffGuard,
      targetToken: offGuardGob,
      allTokens: [pcToken, offGuardGob],
      gridSize: 100,
      gridDistance: 5,
    });
    expect(ogCtx.targetAc).toBe(14);

    // Embedded effect item inside token.delta grants Rule Element +2 status AC
    const shieldEffect = createDocument('Item', {
      name: 'Blessing of Protection',
      type: 'effect',
      system: {
        rules: [{ key: 'FlatModifier', selector: 'ac', type: 'status', value: 2 }],
      },
    });
    const gob1Buffed: TokenDocument = {
      ...gob1,
      delta: {
        ...(gob1.delta as Record<string, unknown>),
        items: [...goblinBase.items, shieldEffect],
      },
    };
    const prepBuffed = pm.registry.runPrepareActorData(
      applyTokenDeltaToActor(gob1Buffed, goblinBase),
    );
    // Base 16 - 2 (frightened) + 2 (status bonus) = 16
    expect((prepBuffed.system.derived as { ac: { totalModifier: number } }).ac.totalModifier).toBe(
      16,
    );
  });

  it('builds PF2e HUD model via SDK (AC, perception, saves, MAP strikes, skills, Raise Shield toggle, conditions drawer)', async () => {
    const pm = new PluginManager({ coreVersion: '1.16.0' });
    pm.installPlugin(createPf2eSystemPlugin());
    await pm.enablePlugin('delve.system.pf2e');

    const pc = createDocument('Actor', {
      name: 'Seelah',
      type: 'character',
      items: [
        createDocument('Item', {
          name: 'Longsword',
          type: 'weapon',
          system: {
            category: 'martial',
            carryType: 'held',
            damage: { dice: 1, die: 'd8', damageType: 'slashing', bonus: 0, splash: 0 },
          },
        }),
        createDocument('Item', {
          name: 'Steel Shield',
          type: 'shield',
          system: {
            equipped: true,
            acBonus: 2,
            hardness: 5,
            hp: { value: 20, max: 20 },
            raised: false,
          },
        }),
      ],
      system: {
        details: { level: 2, keyAttribute: 'str', ancestryHp: 10, classHp: 10 },
        abilities: { str: 4, dex: 1, con: 2, int: 0, wis: 1, cha: 2 },
        attributes: { hp: { value: 34, max: 34, temp: 0 }, heroPoints: { value: 2, max: 3 } },
        proficiencies: {
          perception: 1,
          saves: { fortitude: 2, reflex: 1, will: 2 },
          attacks: { unarmed: 1, simple: 1, martial: 2, advanced: 0 },
          defenses: { unarmored: 1, light: 1, medium: 1, heavy: 2 },
        },
      },
    });
    const tok = createDocument('Token', { name: 'Seelah', actorId: pc.id, actorLink: true });
    const prepared = pm.registry.runPrepareActorData(pc);
    const model = pm.registry.buildTokenHudModel(tok, prepared, 'ru')!;

    expect(model).not.toBeNull();
    expect(model.systemId).toBe('pf2e');
    expect(model.ac?.value).toBeGreaterThan(10);
    expect(model.perception?.clickable).toBe(true);
    expect(model.saves).toHaveLength(3);
    expect(model.resources?.some((r) => r.id === 'hero-points')).toBe(true);
    expect(model.toggles?.some((t) => t.id === 'toggle-raise-shield')).toBe(true);
    const actionsDrawer = model.drawers?.find((d) => d.id === 'actions');
    expect(actionsDrawer).toBeDefined();
    const strikeItem = actionsDrawer?.sections
      .flatMap((s) => s.items)
      .find((i) => i.label.includes('Longsword'));
    expect(strikeItem).toBeDefined();
    expect(strikeItem?.mapButtons?.length).toBeGreaterThanOrEqual(3);
    // Level 2 Fighter with Str +4 & Expert (+4 + 2 = +6) = +10 / +5 / +0 (NOT raw MAP offsets +0/-5/-10!)
    expect(strikeItem?.mapButtons?.[0]?.label).toBe('+10');
    expect(strikeItem?.mapButtons?.[1]?.label).toBe('+5');
    expect(strikeItem?.mapButtons?.[2]?.label).toBe('+0');
    expect(model.drawers?.some((d) => d.id === 'skills')).toBe(true);
    expect(model.drawers?.some((d) => d.id === 'feats')).toBe(true);
    expect(model.drawers?.some((d) => d.id === 'extras')).toBe(true);

    // Every quick stat has a colored minimalist icon (exact reonZ/pf2e-hud parity)
    expect(model.perception?.icon).toBe('eye');
    expect(model.perception?.color).toBeTruthy();
    expect(model.saves?.every((s) => Boolean(s.icon && s.color))).toBe(true);
    expect(model.quickSkills?.every((s) => Boolean(s.icon && s.color))).toBe(true);

    // Skills & ALL 52 official PF2e Skill Actions are unified in the Skills drawer with Foundry action icons
    const skillsDrawer = model.drawers?.find((d) => d.id === 'skills');
    expect(skillsDrawer?.columns).toBe(3);
    expect(skillsDrawer?.supportsHideUntrained).toBe(true);
    const skillActionItems = skillsDrawer?.sections.flatMap((s) => s.items) ?? [];
    expect(skillActionItems.length).toBeGreaterThanOrEqual(52);
    expect(skillActionItems.some((i) => i.img?.includes('/icons/actions/'))).toBe(true);
    // Athletics Grapple has MAP variantChips (+10/+5/+0 style) & Deception Create a Diversion has sub-action chips
    const athleticsSec = skillsDrawer?.sections.find((s) => s.title === 'Атлетика');
    const grappleItem = athleticsSec?.items.find((i) => i.id.includes('grapple'));
    expect(grappleItem?.variantChips?.length).toBe(3);

    // Extras drawer has Initiative selector + all 7 extra actions and ZERO duplicate conditions
    const extrasDrawer = model.drawers?.find((d) => d.id === 'extras');
    expect(extrasDrawer?.initiativeBar).toBeDefined();
    const extraItems = extrasDrawer?.sections.flatMap((s) => s.items) ?? [];
    expect(extraItems.length).toBeGreaterThanOrEqual(7);
    expect(extraItems.some((i) => i.kind === 'condition')).toBe(false);
  });

  it('builds complete NPC PF2e HUD with melee strikes, NPC actions/reactions/passives, all 17 skills + 52 actions, and Recall Knowledge extras', async () => {
    const pm = new PluginManager({ coreVersion: '1.16.0' });
    pm.installPlugin(createPf2eSystemPlugin());
    await pm.enablePlugin('delve.system.pf2e');

    const npc = createDocument('Actor', {
      name: 'Captain Corvin',
      type: 'npc',
      items: [
        createDocument('Item', {
          name: 'Halberd',
          type: 'melee',
          system: {
            bonus: 11,
            damageRolls: [{ damage: '1d10+4', damageType: 'slashing' }],
            traits: { value: ['reach', 'versatile-s'], rarity: 'common' },
          },
        }),
        createDocument('Item', {
          name: 'Reactive Strike',
          type: 'action',
          system: {
            actionType: 'reaction',
            actions: null,
            traits: { value: ['attack'], rarity: 'common' },
            description: 'Trigger: A creature within reach uses a manipulate or move action.',
          },
        }),
        createDocument('Item', {
          name: 'Command the Guard',
          type: 'action',
          system: {
            actionType: 'action',
            actions: 1,
            traits: { value: ['auditory', 'concentrate'], rarity: 'common' },
            description: 'Allies within 30 feet gain +1 circumstance bonus to attack rolls.',
          },
        }),
        createDocument('Item', {
          name: 'Shield Block',
          type: 'action',
          system: {
            actionType: 'passive',
            actions: null,
            description: 'Hardness 5.',
          },
        }),
      ],
      system: {
        details: { level: 3 },
        traits: { value: ['human', 'humanoid'], rarity: 'common', size: 'med' },
        attributes: {
          ac: 19,
          hp: { value: 45, max: 45, temp: 0 },
          speed: { land: 25 },
          perception: 9,
          saves: { fortitude: 11, reflex: 8, will: 9 },
        },
        skills: { athletics: 10, intimidation: 9 },
      },
    });
    const tok = createDocument('Token', {
      name: 'Captain Corvin',
      actorId: npc.id,
      actorLink: false,
      disposition: 'hostile',
    });
    const prepared = pm.registry.runPrepareActorData(npc);
    const model = pm.registry.buildTokenHudModel(tok, prepared, 'ru')!;

    expect(model.actorType).toBe('npc');
    expect(model.npcExtras?.recallKnowledgeDc).toBeGreaterThanOrEqual(14);
    // Traits read in the user's language, while the model keeps the slugs for rules
    expect(model.npcExtras?.traitsTooltip).toBe('Человек, Гуманоид');
    expect(pm.registry.buildTokenHudModel(tok, prepared, 'en')!.npcExtras?.traitsTooltip).toBe(
      'Human, Humanoid',
    );
    const traited = (model.drawers ?? [])
      .flatMap((d) => d.sections.flatMap((s) => s.items))
      .filter((i) => i.traits?.length);
    expect(traited.length).toBeGreaterThan(0);
    expect(traited.every((i) => i.traitLabels?.length === i.traits!.length)).toBe(true);

    // NPC Actions drawer includes BOTH melee strikes AND action/reaction/passive abilities!
    const actionsDrawer = model.drawers?.find((d) => d.id === 'actions');
    const actionItems = actionsDrawer?.sections.flatMap((s) => s.items) ?? [];
    expect(actionItems.some((i) => i.label === 'Halberd' && i.mapButtons?.length === 3)).toBe(true);
    expect(actionItems.some((i) => i.label === 'Reactive Strike')).toBe(true);
    expect(actionItems.some((i) => i.label === 'Command the Guard')).toBe(true);
    expect(actionItems.some((i) => i.label === 'Shield Block')).toBe(true);

    // NPC Skills drawer includes all 17 statistics + 52 skill actions!
    const skillsDrawer = model.drawers?.find((d) => d.id === 'skills');
    expect(skillsDrawer?.sections.length).toBeGreaterThanOrEqual(17);
    const npcSkillActions = skillsDrawer?.sections.flatMap((s) => s.items) ?? [];
    expect(npcSkillActions.length).toBeGreaterThanOrEqual(52);
  });
});
