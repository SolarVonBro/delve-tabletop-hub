import { describe, expect, it } from 'vitest';
import type { TokenHudModel, TokenHudViewerContext } from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { preparePf2eActor } from '../actors/index.js';
import { PF2E_TOKEN_HUD_PROVIDER } from './pf2eHudProvider.js';

const token = createDocument('Token', { name: 'T' });
const model = (actor: ActorDocument, viewer?: TokenHudViewerContext): TokenHudModel =>
  PF2E_TOKEN_HUD_PROVIDER.buildHudModel(token, actor, 'en', viewer)!;
const run = (actor: ActorDocument, id: string, viewer?: TokenHudViewerContext) =>
  PF2E_TOKEN_HUD_PROVIDER.onHudAction!(actor, id, 'en', viewer);
function apply(actor: ActorDocument, id: string): ActorDocument {
  const res = run(actor, id);
  expect(res, id).not.toBeNull();
  expect(res!.refused, `${id}: ${res!.message}`).toBeUndefined();
  return {
    ...actor,
    system: res!.actorSystemPatch ?? actor.system,
    items: res!.actorItemsPatch ?? actor.items,
  };
}
const cards = (m: TokenHudModel) => m.drawers!.flatMap((d) => d.sections.flatMap((s) => s.items));
const card = (m: TokenHudModel, id: string) => cards(m).find((it) => it.id === id);
const feat = (name: string, system: Record<string, unknown> = {}, id = name): ItemDocument =>
  createPf2eItem('feat', name, system, { id });
const pc = (items: ItemDocument[] = [], system: Record<string, unknown> = {}): ActorDocument =>
  createPf2eActor(
    'character',
    'Hero',
    { details: { level: 3 }, abilities: { str: 1, dex: 3, con: 2, int: 4, wis: 0 }, ...system },
    items,
  );

describe('Skills sidebar', () => {
  it('lists feat actions only for characters that have the feat', () => {
    const plain = model(pc());
    expect(card(plain, 'skact-diplomacy-bon-mot')).toBeUndefined();
    expect(card(plain, 'skact-nature-treat-wounds')).toBeUndefined();
    const talented = model(pc([feat('Bon Mot'), feat('Natural Medicine')]));
    expect(card(talented, 'skact-diplomacy-bon-mot')).toBeDefined();
    expect(card(talented, 'skact-nature-treat-wounds')).toBeDefined();
    expect(card(plain, 'skact-performance-perform')?.variantChips).toHaveLength(9);
  });

  it('marks untrained actions, unless a feat allows them', () => {
    const id = 'skact-thievery-pick-a-lock';
    expect(card(model(pc()), id)?.proficient).toBe(false);
    expect(card(model(pc([feat('Clever Improviser')])), id)?.proficient).toBe(true);
    expect(card(model(pc([feat('Chirurgeon')])), id)?.proficient).toBe(false);
    expect(card(model(pc([feat('Chirurgeon')])), 'skact-medicine-treat-wounds')?.proficient).toBe(
      true,
    );
  });

  it('lets a chirurgeon roll Crafting for Medicine', () => {
    const profs = { proficiencies: { skills: { crafting: 2 } } };
    const head = (a: ActorDocument, title: string) =>
      model(a)
        .drawers!.find((d) => d.id === 'skills')!
        .sections.find((s) => s.title === title)?.headerMod;
    expect(head(pc([], profs), 'Medicine')).not.toBe(head(pc([], profs), 'Crafting'));
    expect(head(pc([feat('Chirurgeon')], profs), 'Medicine')).toBe(
      head(pc([feat('Chirurgeon')], profs), 'Crafting'),
    );
  });

  it('toggles Follow the Expert as an effect', () => {
    const actor = pc();
    const skill = run(actor, 'toggle-follow-expert')!.dialog!.options![0]!;
    const rank = run(actor, skill.actionId)!.dialog!.options![0]!;
    const on = apply(actor, rank.actionId);
    expect(card(model(on), 'follow-the-expert')?.toggleActive).toBe(true);
    expect(apply(on, 'toggle-follow-expert').items).toHaveLength(0);
  });
});

describe('Feats sidebar', () => {
  it('nests granted feats, and keeps feats that grant each other', () => {
    const linked = (item: ItemDocument, by: string | null, gives: string | null): ItemDocument => ({
      ...item,
      flags: {
        pf2e: {
          ...(by ? { grantedBy: { id: by } } : {}),
          ...(gives ? { itemGrants: { given: { id: gives } } } : {}),
        },
      },
    });
    const actor = pc([
      linked(feat('Parent', { category: 'class' }), null, 'Child'),
      linked(feat('Child', { category: 'skill' }), 'Parent', 'Grandchild'),
      linked(feat('Grandchild'), 'Child', null),
      linked(feat('LoopA'), 'LoopB', 'LoopB'),
      linked(feat('LoopB'), 'LoopA', 'LoopA'),
    ]);
    const drawer = model(actor).drawers!.find((d) => d.id === 'feats')!;
    expect(drawer.sections[0]!.items.map((it) => [it.label, it.depth ?? 0])).toEqual([
      ['Parent', 0],
      ['Child', 1],
      ['Grandchild', 2],
      ['LoopA', 0],
      ['LoopB', 0],
    ]);
  });
});

describe('Extras sidebar', () => {
  const formulaOf = (a: ActorDocument, id: string) => run(a, id)?.rollRequest?.formula;

  it('rolls with the real modifiers', () => {
    const actor = pc();
    expect(formulaOf(actor, 'roll-aid')).toBe(formulaOf(actor, 'roll-initiative:perception'));
    expect(run(actor, 'roll-aid:arcana')?.rollRequest).toMatchObject({ dc: 15, kind: 'skill' });
    expect(formulaOf(actor, 'roll-aid:arcana')).toContain('4');
    expect(run(actor, 'roll-arrest-fall')?.rollRequest?.kind).toBe('save');
    expect(formulaOf(actor, 'roll-grab-edge:athletics')).toContain('1');
    expect(run(actor, 'roll-aid:nonsense')).toBeNull();
  });

  it('gives NPCs a real Escape modifier', () => {
    const npc = createPf2eActor('npc', 'Ogre', { abilities: { str: 5 } });
    expect(formulaOf(npc, 'roll-escape')).toContain('5');
  });

  it('asks for another statistic, DC or penalty before rolling', () => {
    const actor = pc();
    const m = model(actor);
    expect(card(m, 'extra-aid')?.actionId).toBe('alternates:extra:aid');
    const aid = run(actor, 'alternates:extra:aid')?.dialog?.form;
    expect(aid?.fields.map((f) => [f.id, f.value])).toEqual([
      ['statistic', 'perception'],
      ['dc', 15],
    ]);
    const roll = run(actor, `${aid!.actionPrefix}statistic=arcana&dc=20`)?.rollRequest;
    expect(roll).toMatchObject({ dc: 20, kind: 'skill' });
    expect(roll?.notes?.map((n) => n.outcomes)).toEqual([
      ['criticalSuccess'],
      ['success'],
      ['criticalFailure'],
    ]);

    const second = card(m, 'skact-athletics-grapple')!.variantChips![1]!;
    const map = run(actor, second.alternateActionId!)?.dialog?.form;
    expect(map?.fields.map((f) => [f.id, f.value])).toEqual([
      ['statistic', 'athletics'],
      ['map', '1'],
      ['agile', true],
    ]);
    const modifier = (query: string) =>
      run(actor, `${map!.actionPrefix}${query}`)?.rollRequest?.formula;
    expect(modifier('statistic=athletics&map=1&agile=true')).toContain('- 3');
    expect(modifier('statistic=athletics&map=2&agile=false')).toContain('- 9');

    const escape = run(actor, 'alternates:extra:escape:2')?.dialog?.form;
    expect(escape?.fields.map((f) => f.id)).toEqual(['map', 'agile']);
    expect(run(actor, 'alternates:nonsense:seek')).toBeNull();
  });

  it('rolls jumps against their DC and secret actions blind', () => {
    const m = model(pc());
    const jump = card(m, 'skact-athletics-high-jump')!;
    expect(run(pc(), jump.actionId!)?.rollRequest).toMatchObject({ dc: 30, kind: 'skill' });
    expect(card(m, 'skact-stealth-hide')?.rollMode).toBe('blindroll');
    expect(card(m, 'skact-athletics-climb')?.rollMode).toBeUndefined();
  });

  it('shows secret checks by the rights of the roller and the world setting', () => {
    const shown = { getSetting: (key: string) => key === 'metagameSecretChecks' };
    const mode = (viewer?: TokenHudViewerContext) =>
      run(pc(), 'roll-recall-knowledge:arcana', viewer)?.rollRequest?.rollMode;
    expect([mode({}), mode({ isGm: true }), mode(shown)]).toEqual([
      'blindroll',
      'gmroll',
      undefined,
    ]);
    expect(card(model(pc(), shown), 'skact-stealth-hide')?.rollMode).toBeUndefined();
  });

  it('earns income by task level, proficiency and days', () => {
    const actor = pc([], { proficiencies: { skills: { crafting: 2, arcana: 1 } } });
    const form = run(actor, 'earn-income')?.dialog?.form;
    const skills = form?.fields.find((f) => f.id === 'skill')?.options?.map((o) => o.value);
    expect(skills).toEqual(expect.arrayContaining(['crafting', 'arcana']));
    expect(skills).not.toContain('stealth');
    const roll = run(actor, `${form!.actionPrefix}skill=crafting&level=5&days=3`)?.rollRequest;
    expect(roll).toMatchObject({ dc: 20, kind: 'skill' });
    const text = (outcome: string) =>
      roll?.notes?.find((n) => (n.outcomes as readonly string[]).includes(outcome))?.text;
    // Expert: 1 gp a day at level 5; a critical success pays as level 6
    expect(text('success')).toMatch(/3 gp .*1 gp per day/);
    expect(text('criticalSuccess')).toMatch(/6 gp .*2 gp per day/);
    expect(text('failure')).toMatch(/6 sp .*2 sp per day/);
    expect(run(actor, `${form!.actionPrefix}skill=stealth&level=5&days=3`)).toBeNull();
  });

  it('keeps Recall Knowledge secret', () => {
    const lore = { proficiencies: { lore: [] } };
    for (const id of ['roll-recall-knowledge:all', 'roll-recall-knowledge:arcana']) {
      expect(run(pc([], lore), id)?.rollRequest?.rollMode).toBe('blindroll');
    }
    // The totals are added after the roll, with the results against a targeted creature
    expect(run(pc(), 'roll-recall-knowledge:all')?.rollRequest?.check).toEqual({
      action: 'recall-knowledge',
    });
    expect(run(pc(), 'roll-recall-knowledge:all')?.rollRequest?.dc).toBeUndefined();
    const npc = createPf2eActor('npc', 'Ogre', {});
    expect(run(npc, 'roll-recall-knowledge')?.rollRequest?.dc).toBeGreaterThan(0);
    expect(run(npc, 'roll-recall-knowledge:all')?.rollRequest?.dc).toBeUndefined();
  });

  it('stores the initiative statistic', () => {
    const actor = apply(pc(), 'set-initiative-stat:stealth');
    const bar = model(actor).drawers!.find((d) => d.id === 'extras')!.initiativeBar;
    expect(bar?.selected).toBe('stealth');
    expect(run(actor, 'set-initiative-stat:nonsense')).toBeNull();
  });

  it('spends special resources, and a night of rest restores them', () => {
    const source = feat('Panache Pool', {
      rules: [{ key: 'SpecialResource', slug: 'spark', label: 'Sparks', max: 2 }],
    });
    const value = (a: ActorDocument) => card(model(a), 'resource-spark')?.counters?.[0]?.value;
    let actor = pc([source]);
    expect(value(actor)).toBe(2);
    actor = apply(apply(actor, 'adjust-resource:spark:-1'), 'adjust-resource:spark:-1');
    expect(value(actor)).toBe(0);
    expect(run(actor, 'adjust-resource:spark:-1')).toBeNull();
    expect(value(apply(actor, 'rest-for-night:confirmed'))).toBe(2);
  });

  it('follows the rest rules for conditions and frequencies', () => {
    const ability = (id: string, per: string) =>
      createPf2eItem('action', id, { frequency: { value: 0, max: 1, per } }, { id });
    const actor = apply(
      pc([ability('daily', 'day'), ability('weekly', 'week')], {
        attributes: { hp: { value: 1, temp: 4 } },
        conditions: { fatigued: true, drained: 2, doomed: 1, wounded: 1 },
      }),
      'rest-for-night:confirmed',
    );
    expect(actor.system.conditions).toEqual({ drained: 1, wounded: 1 });
    expect(actor.system.attributes).toMatchObject({ hp: { value: 7, temp: 4 } });
    const freq = (id: string) =>
      (actor.items.find((it) => it.id === id)!.system as { frequency: { value: number } }).frequency
        .value;
    expect([freq('daily'), freq('weekly')]).toEqual([1, 0]);
  });

  it('asks before a rest, reports it in the chat and heals more with Fast Recovery', () => {
    const fast = feat('Fast Recovery', {
      rules: [
        {
          key: 'ActiveEffectLike',
          mode: 'multiply',
          path: 'system.attributes.hp.recoveryMultiplier',
          value: 2,
        },
      ],
    });
    const potion = createPf2eItem('equipment', 'Infused', { temporary: true }, { id: 'infused' });
    const actor = pc([fast, potion], {
      attributes: { hp: { value: 1 } },
      conditions: { wounded: 1 },
    });
    expect(run(actor, 'rest-for-night')?.dialog?.options?.[0]?.actionId).toBe(
      'rest-for-night:confirmed',
    );
    const rest = run(actor, 'rest-for-night:confirmed')!;
    expect((rest.actorSystemPatch as { attributes: unknown }).attributes).toMatchObject({
      hp: { value: 13 },
    });
    expect(rest.actorItemsPatch!.map((it) => it.id)).not.toContain('infused');
    expect(rest.chatCard?.content).toContain('12');
  });

  it('refuses a recovery check when the character is not dying', () => {
    expect(run(pc(), 'dying-recovery')).toMatchObject({ refused: true });
    expect(run(pc([], { conditions: { dying: 2 } }), 'dying-recovery')?.rollRequest?.dc).toBe(12);
  });

  it('counts the recovery DC and the limit of dying as the feats of the character say', () => {
    const like = (mode: string, path: string, value: number, predicate?: string[]) => ({
      key: 'ActiveEffectLike',
      mode,
      path: `system.attributes.dying.${path}`,
      value,
      ...(predicate ? { predicate } : {}),
    });
    const feat = (id: string, rules: unknown[]) =>
      createPf2eItem('feat', id, { rules, slug: id }, { id });
    const toughness = feat('toughness', [like('subtract', 'recoveryDC', 1)]);
    const stoutness = feat('mountains-stoutness', [
      like('downgrade', 'recoveryDC', 6, ['feat:toughness']),
    ]);
    const diehard = feat('diehard', [like('upgrade', 'max', 5)]);
    const dying = { conditions: { dying: 2 } };
    const dc = (...items: ReturnType<typeof feat>[]) =>
      run(pc(items, dying), 'dying-recovery')?.rollRequest?.dc;
    expect(dc(toughness)).toBe(11);
    expect(dc(stoutness)).toBe(12);
    expect(dc(toughness, stoutness)).toBe(8);

    expect(model(pc([diehard], dying)).dying).toMatchObject({ value: 2, max: 5 });
    const worse = (items: ReturnType<typeof feat>[]) =>
      run(pc(items, { conditions: { dying: 4 } }), 'inc-dying')?.actorSystemPatch;
    expect(worse([])).toMatchObject({ conditions: { dying: 4 } });
    expect(worse([diehard])).toMatchObject({ conditions: { dying: 5 } });
  });

  it('runs only the macros of the viewer', () => {
    const viewer = { macros: [{ id: 'm1', name: 'Torch' }] };
    expect(card(model(pc(), viewer), 'macro-m1')?.label).toBe('Torch');
    expect(run(pc(), 'run-macro:m1', viewer)?.executeMacroId).toBe('m1');
    expect(run(pc(), 'run-macro:m2', viewer)).toBeNull();
  });
});

describe('HUD panel counters', () => {
  it('limits dying by doomed and sets temporary HP', () => {
    let actor = pc([], { conditions: { doomed: 2, dying: 1 } });
    actor = apply(apply(actor, 'inc-dying'), 'inc-dying');
    expect(actor.system.conditions).toMatchObject({ dying: 2 });
    actor = apply(actor, 'set-temp-hp:6');
    expect(model(actor).tempHp).toBe(6);
    expect(run(actor, 'set-stamina:3')).toBeNull();
  });
});

describe('Hazard, vehicle and familiar HUD', () => {
  it('shows a hazard, and its workings only to the GM', () => {
    const hazard = createPf2eActor(
      'hazard',
      'Trap',
      {
        details: { disable: 'Cut the red wire (DC 22 Thievery)' },
        attributes: {
          hardness: 9,
          stealth: { value: null, details: '' },
          saves: { fortitude: 8, reflex: 0, will: null },
        },
      },
      [
        createPf2eItem(
          'melee',
          'Blade',
          { bonus: 14, damageRolls: [{ damage: '2d10' }] },
          { id: 'b' },
        ),
      ],
    );
    const m = model(hazard);
    expect(m).toMatchObject({ hardness: 9, actorType: 'hazard' });
    expect(m.saves?.map((s) => s.value)).toEqual(['+8', '+0']);
    expect(m.quickSkills).toEqual([]);
    expect(card(m, 'npc-strike-b')?.mapButtons?.map((b) => b.label)).toEqual(['+14', '+9', '+4']);
    expect(JSON.stringify(m)).not.toContain('red wire');
    expect(card(model(hazard, { isGm: true }), 'hazard-disable')?.description).toBe(
      'Cut the red wire (DC 22 Thievery)',
    );
  });

  it('shows a vehicle and rolls its collision', () => {
    const cart = createPf2eActor('vehicle', 'Cart', { details: { collisionDamage: '3d8' } });
    expect(model(cart)).toMatchObject({ hardness: 5, speeds: [{ label: 'Land', value: 25 }] });
    expect(run(cart, 'roll-collision-damage')?.rollRequest?.formula).toBe('{(3d8)[bludgeoning]}');
  });

  it('shows the saves, speed, skills, toggles and action abilities of a familiar', () => {
    const master = createPf2eActor(
      'character',
      'Mira',
      { details: { level: 3 }, abilities: { str: 0, dex: 2, con: 1, int: 4, wis: 1, cha: 0 } },
      [],
      { id: 'mira-1' },
    );
    const flier = createPf2eItem('action', 'Flier', {
      category: 'familiar',
      rules: [{ key: 'BaseSpeed', selector: 'fly', value: 25 }],
    });
    const darkvision = createPf2eItem('action', 'Darkvision', {
      category: 'familiar',
      rules: [{ key: 'Sense', selector: 'darkvision' }],
    });
    const luminous = createPf2eItem('action', 'Luminous', {
      category: 'familiar',
      rules: [{ key: 'RollOption', option: 'luminous', toggleable: true }],
    });
    const owl = preparePf2eActor(
      createPf2eActor(
        'familiar',
        'Owl',
        { master: { id: master.id, ability: 'int' }, conditions: { dying: 1 } },
        [flier, darkvision, luminous],
      ),
      { worldActors: [master] },
    );
    const m = model(owl);
    expect(m.saves).toHaveLength(3);
    expect(m.speeds?.map((s) => `${s.label}:${s.value}`)).toEqual(['Land:25', 'Fly:25']);
    expect(m.dying).toMatchObject({ value: 1, max: 4 });
    expect(m.drawers?.map((d) => d.id)).toContain('skills');
    expect(card(m, `act-item-${flier.id}`)?.label).toBe('Flier');
    expect(card(m, 'roll-option-luminous')?.toggleActive).toBe(false);
    expect(m.infoBadges?.some((b) => /darkvision/i.test(b.tooltip ?? ''))).toBe(true);
  });
});
