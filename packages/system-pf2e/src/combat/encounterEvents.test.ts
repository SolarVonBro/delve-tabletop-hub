import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument, type ItemDocument, type TokenDocument } from '@delve/shared';
import type { CombatTurnTickInput, EncounterView } from '@delve/sdk';
import { livePreparation, preparePf2eActor, setLivePreparation } from '../actors/index.js';
import { encounterRollOptions } from '../actors/encounterOptions.js';
import { resolveActorChange } from '../actors/itemEvents.js';
import { mapFoundryDocument } from '../compendium/index.js';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { companionsOf, deathNotes, onEncounterEvent } from './encounterEvents.js';
import { PF2E_COMBAT_AUTOMATION } from './liveAutomation.js';

const withItems = (actor: ActorDocument, ...items: ItemDocument[]): ActorDocument => ({ ...actor, items });
const hero = (): ActorDocument =>
  createPf2eActor('character', 'Ронан', { details: { level: 5 }, attributes: { hp: { value: 20, max: 20 } } });
const formulaEffect = (name: string, badge: Record<string, unknown>, rules: unknown[] = []): ItemDocument =>
  createPf2eItem('effect', name, {
    level: 3,
    duration: { value: -1, unit: 'unlimited' },
    badge: { type: 'formula', value: 1, ...badge },
    rules,
  });
const track = (actor: ActorDocument) =>
  PF2E_COMBAT_AUTOMATION.trackEffects?.({
    actor,
    token: null,
    conditions: [],
    clock: { worldTime: 0, combat: null },
  });

describe('values of effects that are rolled', () => {
  it('rolls the value of a new effect once and says so', () => {
    const actor = withItems(hero(), formulaEffect('Эффект: Удача', { formula: '1d6+10' }));
    const result = track(actor);
    const [settled] = result?.items ?? [];
    const { value } = settled?.system.badge as { value: number };
    expect(settled?.system.badge).toEqual({ type: 'value', value });
    expect(value).toBeGreaterThanOrEqual(11);
    expect(value).toBeLessThanOrEqual(16);
    expect(result?.rolls).toMatchObject([{ label: 'Удача', result: { total: value } }]);
    expect(track(withItems(actor, settled!))).toBeNull();
  });

  it('counts by the levels of the effect and of its maker, names the label', () => {
    const maker = { ...hero(), id: 'maker', system: { ...hero().system, details: { level: 9 } } };
    const before = livePreparation();
    setLivePreparation(() => ({ worldActors: [maker as ActorDocument] }));
    const effect = formulaEffect('Эффект: Молния', { formula: '(1 + floor(@item.origin.level / 4))d1 + @item.level' });
    effect.system.context = { origin: { actor: 'maker' } };
    const labelled = formulaEffect('Стихия', { formula: '1d1', labels: ['Кислота', 'Огонь'] });
    const result = track(withItems(hero(), effect, labelled));
    setLivePreparation(() => before);
    expect(result?.items.map((it) => (it.system.badge as { value: number }).value)).toEqual([6, 1]);
    expect(result?.rolls?.map((r) => r.label)).toEqual(['Молния', 'Стихия (Кислота)']);
  });

  it('stays at one when the formula makes no sense, and is not rolled for ever', () => {
    const result = track(withItems(hero(), formulaEffect('Сбой', { formula: '(@actor.flags.nothing)d8' })));
    expect(result?.items[0]?.system.badge).toMatchObject({ type: 'value' });
  });

  it('gives temporary hit points only when the value is known', () => {
    const rule = { key: 'TempHP', value: '@item.badge.value' };
    const effect = formulaEffect('Валяние', { formula: '1d1+6' }, [rule]);
    const actor = hero();
    const pending = withItems(actor, effect);
    expect(resolveActorChange(actor, pending, preparePf2eActor)).toBeNull();
    const settled = withItems(actor, ...(track(pending)?.items ?? []));
    expect(resolveActorChange(pending, settled, preparePf2eActor)?.hp).toMatchObject({ temp: 7 });
  });

  it('is rolled again at the moment the effect names', () => {
    const effect = formulaEffect('Влияние', { formula: '1d1+3', reevaluate: 'turn-end', labels: ['А', 'Б', 'В', 'Г'] });
    const actor = withItems(hero(), ...(track(withItems(hero(), effect))?.items ?? []));
    expect(actor.items[0]?.system.badge).toMatchObject({ reevaluate: { event: 'turn-end', formula: '1d1+3', initial: 4 } });
    expect(onEncounterEvent({ actor, event: 'turn-start' })).toBeNull();
    expect(onEncounterEvent({ actor, event: 'turn-end' })?.rolls).toMatchObject([{ label: 'Влияние (Г)' }]);
  });

  it('keeps the formula and the death note of the compendium', () => {
    const doc = (type: string, system: object): unknown => ({ _id: 'a'.repeat(16), name: 'X', type, img: '', system: { ...system, publication: { license: 'ORC' } } });
    const badge = { type: 'formula', value: '1d4', evaluate: true, reevaluate: 'turn-end' };
    const effect = mapFoundryDocument(doc('effect', { badge }) as never, { pack: 'feat-effects' } as never);
    expect(effect?.system.badge).toEqual({ type: 'formula', value: 1, formula: '1d4', reevaluate: 'turn-end' });
    const action = mapFoundryDocument(doc('action', { deathNote: true }) as never, { pack: 'actions' } as never);
    expect(action?.system.deathNote).toBe(true);
  });
});

describe('moments of the encounter', () => {
  const ability = (per: string, type: 'action' | 'feat' = 'action'): ItemDocument =>
    createPf2eItem(type, per, { frequency: { value: 0, max: 2, per } });

  it('gives uses back once a turn or a round', () => {
    const actor = withItems(hero(), ability('turn'), ability('round', 'feat'), ability('day'), ability('PT1H'));
    const charged = (event: 'turn-start' | 'other-turn' | 'turn-end'): string[] =>
      onEncounterEvent({ actor, event })?.items.map((it) => it.name) ?? [];
    expect(charged('other-turn')).toEqual(['turn']);
    expect(charged('turn-start')).toEqual(['turn', 'round']);
    expect(charged('turn-end')).toEqual([]);
    expect(onEncounterEvent({ actor, event: 'turn-start' })?.items[0]?.system.frequency).toMatchObject({ value: 2 });
  });

  it('finds the familiar of a character and the notes of the dead', () => {
    const master = hero();
    const familiar = createPf2eActor('familiar', 'Сова', { master: { id: master.id } });
    expect(companionsOf(master, [master, familiar]).map((a) => a.name)).toEqual(['Сова']);
    expect(companionsOf(familiar, [master, familiar])).toEqual([]);
    const note = createPf2eItem('action', 'Взрыв', { deathNote: true });
    expect(deathNotes(withItems(master, note, ability('day')), 'ru').map((c) => c.title)).toEqual(['Взрыв']);
  });
});

describe('our own help with turns', () => {
  const token = (patch: Partial<TokenDocument> = {}): TokenDocument =>
    createDocument('Token', { name: 'Ронан', actorLink: true, statusEffects: ['stunned:1', 'frightened:2'], ...patch });
  const input = (off: boolean, patch: Partial<CombatTurnTickInput> = {}): CombatTurnTickInput => ({
    token: token(),
    actor: hero(),
    locale: 'ru',
    getSetting: (key) => (key === 'turnAutomation' ? !off : undefined),
    ...patch,
  });

  it('works by default and leaves conditions alone when it is off or the turn is passed over', () => {
    const { runTurnStart, runTurnEnd, turnCard } = PF2E_COMBAT_AUTOMATION;
    expect(runTurnStart(input(false)).tokenStatusEffects).toEqual(['frightened:2']);
    expect(runTurnStart(input(true)).tokenStatusEffects).toBeUndefined();
    expect(runTurnStart(input(false, { passed: true })).tokenStatusEffects).toBeUndefined();
    expect(runTurnEnd(input(false)).tokenStatusEffects).toContain('frightened:1');
    expect(runTurnEnd(input(true)).tokenStatusEffects).toBeUndefined();
    expect(turnCard?.(input(true))).toMatchObject({ detail: '', entries: [{}, {}] });
  });

  it('keeps the conditions of a creature from the players when the table hides them', () => {
    const { turnCard } = PF2E_COMBAT_AUTOMATION;
    const secret = (): boolean => true;
    expect(turnCard?.(input(false))?.gmOnly).toBeUndefined();
    expect(turnCard?.(input(false, { hiddenCombatant: true }))?.gmOnly).toBe(true);
    expect(turnCard?.(input(false, { getSetting: secret }))?.gmOnly).toBe(true);
    expect(turnCard?.(input(false, { getSetting: secret, hasPlayerOwner: true }))?.gmOnly).toBeUndefined();
    const silent = (key: string): unknown => key !== 'statusEffectShowCombatMessage' && key !== 'turnAutomation';
    expect(turnCard?.(input(false, { getSetting: silent }))).toBeNull();
  });

  it('does not hurt the dead with persistent damage', () => {
    const actor = { ...hero(), system: { ...hero().system, persistentDamage: [{ formula: '1d6', damageType: 'fire' }] } };
    const { runTurnEnd } = PF2E_COMBAT_AUTOMATION;
    expect(runTurnEnd(input(true, { actor })).rolls).toHaveLength(1);
    expect(runTurnEnd(input(true, { actor, token: token({ overlayEffect: 'dead' }) })).rolls).toHaveLength(0);
  });
});

describe('rules that read the encounter', () => {
  const rogue = hero();
  const thug = createPf2eActor('npc', 'Головорез');
  const view = (round: number, thugInitiative: number, statistic = 'stealth'): EncounterView => ({
    round,
    turn: 0,
    threat: 'moderate',
    combatants: [
      { tokenId: 'r', actorId: rogue.id, linked: true, initiative: 18.5, statistic },
      { tokenId: 't', actorId: thug.id, linked: false, initiative: thugInitiative, statistic: 'perception' },
      { tokenId: 'u', actorId: thug.id, linked: false, initiative: null },
    ],
  });

  it('names the round, the place and the statistic', () => {
    expect(encounterRollOptions(rogue, view(1, 12))).toEqual([
      'encounter',
      'encounter:threat:2',
      'encounter:threat:moderate',
      'encounter:round:1',
      'encounter:turn:1',
      'self:participant:own-turn',
      'self:participant:initiative:roll:18',
      'self:participant:initiative:rank:1',
      'self:participant:initiative:stat:stealth',
    ]);
    expect(encounterRollOptions(thug, view(1, 12), 't')).toContain('self:participant:initiative:rank:2');
    expect(encounterRollOptions(thug, view(1, 12), 't')).not.toContain('self:participant:own-turn');
    expect(encounterRollOptions(thug, view(1, 12), 'u')).toEqual([]);
    expect(encounterRollOptions(rogue, null)).toEqual([]);
    const familiar = createPf2eActor('familiar', 'Сова', { master: { id: rogue.id } });
    expect(encounterRollOptions(familiar, view(2, 12))).toContain('self:participant:initiative:rank:1');
  });
});
