import { describe, expect, it } from 'vitest';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudViewerContext } from '@delve/sdk';
import { resolveCheckOutcome } from '../actions/checkOutcome.js';
import { preparePf2eActor } from '../actors/index.js';
import { itemCastingById, spellCast, spellSource, trickCasting } from '../magic/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

type Raw = Record<string, unknown>;

const make = (type: string, id: string, system: Raw = {}): ItemDocument =>
  createPf2eItem(type as never, id, system as never, { id });
const gear = (category: 'scroll' | 'wand', traditions: string[], system: Raw = {}): ItemDocument =>
  make('consumable', category, {
    category,
    level: 5,
    carryType: 'held',
    traits: { value: ['magical', category] },
    uses: { value: 1, max: 1, autoDestroy: category === 'scroll' },
    spell: spellSource(
      make('spell', 'fireball', {
        rank: 3,
        traditions,
        time: '2',
        defenseSave: 'reflex',
        basicSave: true,
        damage: { '0': { formula: '6d6', type: 'fire' } },
      }),
      null,
    ),
    ...system,
  });
const FEAT = make('feat', 'Trick Magic Item', { slug: 'trick-magic-item', level: 1 });

const rogue = (items: ItemDocument[], system: Raw = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Rook',
    {
      details: { level: 5 },
      abilities: { int: 2, wis: 1, cha: 3 },
      proficiencies: { skills: { arcana: 1, nature: 3 } },
      ...system,
    } as never,
    items,
  );

const run = (actor: ActorDocument, action: string, viewer: Partial<TokenHudViewerContext> = {}) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, action, 'en', {
    isGm: true,
    ...viewer,
  } as TokenHudViewerContext)!;

const succeed = (actor: ActorDocument, degree: 'success' | 'failure' = 'success') =>
  resolveCheckOutcome({
    check: { action: 'trick-magic-item', statistic: 'arcana', item: 'scroll' },
    actor,
    token: null,
    targetActor: null,
    targetToken: null,
    degree,
    total: 25,
    locale: 'en',
  } as never);

const withItems = (actor: ActorDocument, items: readonly ItemDocument[]): ActorDocument => ({
  ...actor,
  items: [...items],
});

describe('scrolls and wands of somebody who cannot cast them', () => {
  it('stay whole and say why', () => {
    for (const verb of ['cast-item', 'use-consumable', 'card:consume']) {
      const res = run(rogue([gear('scroll', ['arcane'])]), `${verb}:scroll`);
      expect(res).toMatchObject({ refused: true });
      expect(res.message).toContain('lacks the proficiency to use fireball');
      expect(res.actorItemsPatch).toBeUndefined();
    }
  });

  it('are not used before they are identified', () => {
    const res = run(
      rogue([FEAT, gear('scroll', ['arcane'], { identified: false, unidentified: true })]),
      'cast-item:scroll',
    );
    expect(res).toMatchObject({ refused: true });
    expect(res.dialog).toBeUndefined();
  });

  it('are simply used up when nothing is written in them', () => {
    const res = run(rogue([gear('scroll', [], { spell: null })]), 'use-consumable:scroll');
    expect(res.actorItemsPatch).toEqual([]);
    expect(res.chatCard!.title).toContain('Uses');
  });
});

describe('Trick Magic Item', () => {
  const actor = rogue([FEAT, gear('scroll', ['arcane', 'primal'])]);

  it('asks for a skill of the traditions of the spell', () => {
    const { dialog, actorItemsPatch } = run(actor, 'cast-item:scroll');
    expect(actorItemsPatch).toBeUndefined();
    expect(dialog!.options!.map((it) => it.actionId)).toEqual([
      'trick-item:scroll:arcana',
      'trick-item:scroll:nature',
    ]);
    expect(dialog!.options![0]!.label).toBe('Arcana (+9)');
  });

  it('rolls against the level of the item and offers to cast after a success', () => {
    const { rollRequest } = run(actor, 'trick-item:scroll:arcana');
    expect(rollRequest).toMatchObject({
      dc: 20,
      check: { action: 'trick-magic-item', statistic: 'arcana', item: 'scroll' },
      actions: [
        { actionId: 'card:trick-cast:scroll:arcana', outcomes: ['criticalSuccess', 'success'] },
      ],
    });
    expect(rollRequest!.check!.options).toContain('item:category:scroll');
    expect(run(actor, 'trick-item:scroll:religion')).toBeNull();
  });

  it('lets the item work until the end of the turn without another check', () => {
    expect(succeed(actor, 'failure')).toBeNull();
    const [change] = succeed(actor)!.changes;
    const [effect] = change!.addItems!;
    expect(effect!.system).toMatchObject({ duration: { value: 0, expiry: 'turn-end' } });
    const tricked = withItems(actor, [...actor.items, effect!]);
    const cast = run(tricked, 'cast-item:scroll', { inCombat: true });
    expect(cast.chatCard).toMatchObject({ title: 'fireball', item: { name: 'fireball' } });
    expect(cast.actorItemsPatch!.map((it) => it.id)).not.toContain('scroll');
    // The same trick twice leaves one mark
    expect(succeed(tricked)!.changes[0]!.removeItemIds).toEqual([effect!.id]);
    const over = withItems(actor, [
      ...actor.items,
      { ...effect!, system: { ...effect!.system, expired: true } },
    ]);
    expect(run(over, 'cast-item:scroll').dialog).toBeDefined();
  });

  it('casts from the button, in an encounter only while the turn lasts', () => {
    const button = 'card:trick-cast:scroll:arcana';
    expect(run(actor, button, { inCombat: false }).chatCard).toMatchObject({ title: 'fireball' });
    expect(run(actor, button, { inCombat: true })).toMatchObject({ refused: true });
    const [change] = succeed(actor)!.changes;
    const tricked = withItems(actor, [...actor.items, ...change!.addItems!]);
    expect(run(tricked, button, { inCombat: true }).chatCard).toBeDefined();
    expect(run(withItems(actor, [FEAT]), button)).toMatchObject({ refused: true });
  });

  it('uses the best mental attribute and at least the level', () => {
    const prepared = preparePf2eActor(actor);
    // Charisma +3 and level 5 without any proficiency
    const arcana = trickCasting(prepared, 'arcana')!;
    expect(arcana).toMatchObject({ attribute: 'cha', tradition: 'arcane' });
    expect(arcana.spellAttack.totalModifier).toBe(8);
    expect(arcana.spellDC.totalModifier).toBe(18);
    // Mastery of the skill counts as training: 3 + 5 + 2
    expect(trickCasting(prepared, 'nature')!.spellDC.totalModifier).toBe(20);
  });

  it('gives the damage of the card its spell when the scroll is gone', () => {
    const { chatCard } = run(actor, 'card:trick-cast:scroll:nature');
    const gone = preparePf2eActor(withItems(actor, [FEAT]));
    expect(spellCast(gone, chatCard!.damageRef as never)).toBeNull();
    const cast = spellCast(gone, chatCard!.damageRef as never, chatCard!.item)!;
    expect(cast).toMatchObject({ tradition: 'primal', attribute: 'cha' });
    expect(cast.spell.name).toBe('fireball');
  });
});

describe('scrolls and wands that a rule lets one cast', () => {
  const rule = (more: Raw): Raw => ({ key: 'SpecialStatistic', type: 'check', ...more });

  it('a class DC casts any scroll', () => {
    const feat = make('feat', 'Scroll Thaumaturgy', {
      rules: [
        rule({
          slug: 'scroll-thaumaturgy',
          extends: 'thaumaturge',
          itemCasting: { predicate: ['item:category:scroll'] },
        }),
      ],
    });
    const cls = make('class', 'Thaumaturge', {
      slug: 'thaumaturge',
      keyAbility: 'cha',
      classDC: 1,
    });
    const actor = rogue([cls, feat, gear('scroll', ['divine']), gear('wand', ['divine'])]);
    const { classDCs } = preparePf2eActor(actor).system.derived as {
      classDCs: { slug: string; report: { totalModifier: number } }[];
    };
    const own = classDCs.find((it) => it.slug === 'thaumaturge')!.report.totalModifier;
    const { chatCard } = run(actor, 'cast-item:scroll');
    expect(chatCard!.actions![0]).toMatchObject({ dc: own });
    expect(run(actor, 'cast-item:wand')).toMatchObject({ refused: true });
  });

  it('a creature casts with the numbers of its ability', () => {
    const ability = make('action', 'Magic Item Mastery', {
      rules: [
        rule({
          slug: 'magic-item-mastery',
          type: 'attack-roll',
          attribute: 'cha',
          baseModifier: { check: 16, dc: 24 },
          itemCasting: { predicate: [], tradition: 'occult' },
        }),
      ],
    });
    const npc = createPf2eActor('npc', 'Seugathi', {} as never, [
      ability,
      gear('wand', ['occult']),
    ]);
    const casting = itemCastingById(preparePf2eActor(npc), 'magic-item-mastery')!;
    expect(casting.spellAttack.totalModifier).toBe(16);
    expect(casting.spellDC.totalModifier).toBe(24);
    const { chatCard, actorItemsPatch } = run(npc, 'cast-item:wand');
    expect(chatCard).toMatchObject({ title: 'fireball', actions: [{ dc: 24 }] });
    expect(chatCard!.traits).toContain('occult');
    expect(actorItemsPatch!.find((it) => it.id === 'wand')!.system).toMatchObject({
      uses: { value: 0 },
    });
  });
});

describe('a message with the spell of a scroll', () => {
  it('goes on with the variants of the spell', () => {
    const spell = gear('scroll', ['arcane']);
    const actor = rogue([FEAT, spell]);
    const { chatCard } = run(actor, 'card:trick-cast:scroll:arcana');
    const res = run(withItems(actor, [FEAT]), 'card:spell-variant:scroll-spell:3:trick-arcana:', {
      card: { title: 'fireball', traits: [], item: chatCard!.item },
    });
    expect(res).toMatchObject({ replacesCard: true, chatCard: { title: 'fireball' } });
  });
});
