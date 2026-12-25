import { describe, expect, it } from 'vitest';
import type { CombatDocument } from '../../documents/index.js';
import { CombatTrackerEngine, orderAfterDrop, type TurnChange } from './index.js';

type Fighter = readonly [name: string, initiative: number | null, isNpc?: boolean];

function fight(fighters: readonly Fighter[], options?: ConstructorParameters<typeof CombatTrackerEngine>[0]) {
  const tracker = new CombatTrackerEngine(options);
  const { id } = tracker.createCombat({ activate: true });
  for (const [name, initiative, isNpc = true] of fighters) {
    tracker.addCombatant(id, { id: name, name, initiative, isNpc });
  }
  const doc = (): CombatDocument => tracker.getCombat(id)!;
  return {
    tracker,
    id,
    doc,
    order: () => doc().combatants.map((c) => `${c.name}${c.initiative ?? '-'}`).join(' '),
    current: () => tracker.getCurrentCombatant(id)?.name ?? null,
  };
}

const events = (change: TurnChange | null): string =>
  [change?.ended && `end ${change.ended.combatant.name}`, change?.started && `start ${change.started.combatant.name}`]
    .filter(Boolean)
    .join(', ');

describe('order of an encounter', () => {
  it('puts the highest initiative first, the opponents before the party, the unrolled last', () => {
    const { order, tracker } = fight([['Mira', null, false], ['Hero', 15, false], ['Orc', 15], ['Rat', 3]]);
    expect(order()).toBe('Orc15 Hero15 Rat3 Mira-');
    tracker.setTieBreaker('pc-first');
    expect(order()).toBe('Hero15 Orc15 Rat3 Mira-');
    tracker.setTieBreaker('alphabetical');
    expect(order()).toBe('Hero15 Orc15 Rat3 Mira-');
  });

  it('gives a dragged combatant the initiative of its new place', () => {
    const list = fight([['A', 20], ['B', 16], ['C', 15], ['D', 9]]);
    const drop = (name: string, to: number) => {
      list.tracker.dropCombatant(list.id, name, to);
      return list.order();
    };
    expect(drop('D', 0)).toBe('D21 A20 B16 C15');
    expect(drop('D', 3)).toBe('A20 B16 C15 D14');
    // Between 16 and 15 there is no room: it shares the initiative of the one above, and goes after it
    expect(drop('D', 2)).toBe('A20 B16 D16 C15');
    expect(drop('A', 1)).toBe('B16 A16 D16 C15');
    // The place given by hand survives a change of somebody else's initiative
    list.tracker.setInitiative(list.id, 'C', 1);
    expect(list.order()).toBe('B16 A16 D16 C1');
  });

  it('does not move who has not rolled, nor below those who have not', () => {
    const list = fight([['A', 20], ['B', 16], ['C', null]]);
    expect(list.tracker.dropCombatant(list.id, 'C', 0)).toBe(false);
    list.tracker.dropCombatant(list.id, 'A', 2);
    expect(list.order()).toBe('B16 A15 C-');
    expect(orderAfterDrop(list.doc().combatants, 'B', 0)).toBeNull();
  });

  it('keeps the turn with whoever has it, and resets it with the initiative', () => {
    const list = fight([['A', 20], ['B', 16, false], ['C', 10]]);
    list.tracker.move(list.id, 'start');
    list.tracker.move(list.id, 'nextTurn');
    list.tracker.setInitiative(list.id, 'B', 30, 'stealth');
    expect(list.current()).toBe('B');
    expect(list.doc().combatants[0]!.initiativeStatistic).toBe('stealth');
    expect(list.tracker.combatantsWithoutInitiative(list.id)).toHaveLength(0);
    list.tracker.resetInitiative(list.id);
    expect(list.tracker.combatantsWithoutInitiative(list.id)).toHaveLength(3);
    expect(list.tracker.combatantsWithoutInitiative(list.id, 'npcs').map((c) => c.name)).toEqual(['A', 'C']);
    expect(list.doc().turn).toBe(0);
  });
});

describe('turns and rounds', () => {
  it('runs the events of a turn once in a round, whichever way the GM goes', () => {
    const { tracker, id, doc, current } = fight([['A', 20], ['B', 16]]);
    expect(events(tracker.move(id, 'start'))).toBe('start A');
    expect(events(tracker.move(id, 'nextTurn'))).toBe('end A, start B');
    expect(events(tracker.move(id, 'previousTurn'))).toBe('');
    expect(current()).toBe('A');
    expect(events(tracker.move(id, 'nextTurn'))).toBe('');
    const round = tracker.move(id, 'nextTurn')!;
    expect(events(round)).toBe('end B, start A');
    expect([round.rounds, doc().round]).toEqual([1, 2]);
    expect(tracker.move(id, 'previousTurn')!.rounds).toBe(-1);
    expect(current()).toBe('B');
  });

  it('goes back to a fight that has not begun', () => {
    const { tracker, id, doc } = fight([['A', 20], ['B', 16]]);
    tracker.move(id, 'start');
    const back = tracker.move(id, 'previousTurn')!;
    expect([back.rounds, doc().started, doc().round, doc().turn]).toEqual([0, false, 0, null]);
    expect(tracker.move(id, 'previousTurn')).toBeNull();
  });

  it('jumps a whole round and to a chosen combatant', () => {
    const { tracker, id, doc, current } = fight([['A', 20], ['B', 16], ['C', 10]]);
    tracker.move(id, 'start');
    const jump = tracker.move(id, { to: 'C' });
    expect(events(jump)).toBe('end A, start C');
    expect(jump!.passed).toMatchObject([{ round: 1, combatant: { id: 'B' } }]);
    expect(events(tracker.move(id, 'nextRound'))).toBe('end C, start A');
    expect(doc().round).toBe(2);
    expect(tracker.move(id, 'nextRound')!.passed.map((turn) => turn.combatant.id)).toEqual(['B', 'C']);
    tracker.move(id, 'previousRound');
    expect(tracker.move(id, 'nextRound')!.passed).toEqual([]);
    tracker.move(id, 'previousRound');
    tracker.move(id, 'previousRound');
    expect([doc().round, current()]).toEqual([1, 'C']);
  });

  it('passes over the defeated, by its own mark or by the skull on the token', () => {
    const dead = new Set(['C']);
    const list = fight([['A', 20], ['B', 16], ['C', 10]], { isDefeated: (c) => dead.has(c.id) });
    const { tracker, id, current } = list;
    tracker.updateCombatant(id, 'B', { defeated: true });
    tracker.move(id, 'start');
    expect(tracker.move(id, 'nextTurn')!.rounds).toBe(1);
    expect(current()).toBe('A');
    tracker.setSkipDefeated(false);
    tracker.move(id, 'nextTurn');
    expect(current()).toBe('B');
    tracker.setSkipDefeated(true);
    dead.add('A');
    expect(tracker.move(id, 'nextTurn')).toMatchObject({ noneRemaining: true, rounds: 1 });
    expect(current()).toBe('A');
  });

  it('passes the turn on when the one who has it leaves', () => {
    const { tracker, id, doc, current } = fight([['A', 20], ['B', 16], ['C', 10]]);
    tracker.move(id, 'start');
    tracker.move(id, 'nextTurn');
    expect(tracker.removeCombatant(id, 'A')).toBeNull();
    expect(current()).toBe('B');
    expect(events(tracker.removeCombatant(id, 'B'))).toBe('start C');
    tracker.addCombatant(id, { id: 'D', name: 'D', initiative: 12 });
    expect(current()).toBe('C');
    expect(tracker.removeCombatant(id, 'C')!.rounds).toBe(1);
    expect([doc().round, current()]).toEqual([2, 'D']);
    tracker.removeCombatant(id, 'D');
    expect(doc().turn).toBeNull();
  });
});

describe('delay', () => {
  it('passes the turn on and brings the combatant back after the current one', () => {
    const { tracker, id, order, current, doc } = fight([['A', 20, false], ['B', 16], ['C', 15]]);
    tracker.move(id, 'start');
    expect(events(tracker.delay(id, 'A'))).toBe('end A, start B');
    expect(doc().combatants[0]!.delayed).toBe(true);
    // Its turn has begun and ended in this round already
    expect(events(tracker.join(id, 'A'))).toBe('end B');
    expect(order()).toBe('B16 A15 C15');
    expect(current()).toBe('A');
    expect(events(tracker.move(id, 'nextTurn'))).toBe('start C');
  });

  it('is over when the next turn of the combatant comes', () => {
    const { tracker, id, doc } = fight([['A', 20], ['B', 16]]);
    tracker.move(id, 'start');
    tracker.delay(id, 'A');
    tracker.move(id, 'nextTurn');
    expect(doc().combatants.some((c) => c.delayed)).toBe(false);
    expect(tracker.join(id, 'A')).toBeNull();
  });

  it('needs an initiative', () => {
    const { tracker, id, doc } = fight([['A', null], ['B', 16]]);
    expect(tracker.delay(id, 'A')).toBeNull();
    expect(doc().combatants.some((c) => c.delayed)).toBe(false);
  });
});

describe('encounters of the world', () => {
  it('shows a linked encounter on its scene only', () => {
    const tracker = new CombatTrackerEngine();
    const everywhere = tracker.createCombat();
    const linked = tracker.createCombat({ sceneId: 's1', activate: true });
    tracker.setViewedScene('s1');
    expect(tracker.getActiveCombat()?.id).toBe(linked.id);
    tracker.setViewedScene('s2');
    expect(tracker.listCombats().map((c) => c.id)).toEqual([everywhere.id]);
    expect(tracker.getActiveCombat()?.id).toBe(everywhere.id);
    tracker.linkToScene(linked.id, null);
    expect(tracker.getActiveCombat()?.id).toBe(linked.id);
  });

  it('keeps the active encounter of every scene', () => {
    const tracker = new CombatTrackerEngine();
    tracker.setViewedScene('s1');
    const first = tracker.createCombat({ sceneId: 's1', activate: true });
    tracker.setViewedScene('s2');
    const second = tracker.createCombat({ sceneId: 's2', activate: true });
    expect(tracker.getActiveCombat()?.id).toBe(second.id);
    expect(tracker.getActiveCombat('s1')).toMatchObject({ id: first.id, active: true });
  });

  it('follows the tokens: new names, new owners, and leaves with them', () => {
    const { tracker, id, doc, current } = fight([['A', 20], ['B', 16], ['C', 16]]);
    tracker.move(id, 'start');
    tracker.updateCombatant(id, 'B', { name: 'Boss', ownName: true });
    const log: string[] = [];
    tracker.onChange((_, next) => log.push(next!.combatants.map((c) => c.name).join()));
    const look = (name: string, isNpc = true) => ({ name, img: '', isNpc });
    expect(tracker.followTokens((c) => look(c.id))).toEqual([]);
    expect(log).toEqual([]);
    tracker.followTokens((c) => (c.id === 'A' ? undefined : look(`${c.id}2`, c.id === 'C')));
    expect(doc().combatants.map((c) => c.name)).toEqual(['A', 'C2', 'Boss']);
    expect(log).toHaveLength(1);
    const [turn] = tracker.followTokens((c) => (c.id === 'A' ? null : undefined));
    expect(events(turn!)).toBe('start C2');
    expect(current()).toBe('C2');
  });

  it('reports every change of its own and none of the host', () => {
    const tracker = new CombatTrackerEngine();
    const log: string[] = [];
    let version = 0;
    tracker.onChange((id, doc) => {
      log.push(doc ? `${doc.round}/${doc.turn}` : `gone ${id}`);
      if (doc) {
        expect(doc.updatedAt).toBeGreaterThan(version);
        version = doc.updatedAt;
      }
    });
    const { id } = tracker.createCombat({ activate: true });
    tracker.addCombatant(id, { name: 'A' });
    tracker.move(id, 'start');
    const remote = tracker.getCombat(id)!;
    expect(log.at(-1)).toBe('1/0');
    tracker.deleteCombat(id);
    expect(log.at(-1)).toBe(`gone ${id}`);
    const known = log.length;
    tracker.applyRemote([remote]);
    expect(tracker.getActiveCombat()?.round).toBe(1);
    tracker.applyRemote([]);
    expect(tracker.getActiveCombat()).toBeNull();
    expect(log).toHaveLength(known);
  });

  it('tells the plugins about the fight in order', () => {
    const { tracker, id } = fight([['A', 20], ['B', 16]]);
    const log: string[] = [];
    for (const event of ['onCombatStart', 'onRoundStart', 'onTurnStart', 'onTurnEnd', 'onCombatEnd'] as const) {
      tracker.on(event, (e) => log.push(`${event.slice(2)} ${e.round} ${e.combatant?.name}`));
    }
    tracker.move(id, 'start');
    tracker.move(id, 'nextRound');
    tracker.deleteCombat(id);
    expect(log).toEqual([
      'CombatStart 1 A',
      'RoundStart 1 A',
      'TurnStart 1 A',
      'TurnEnd 1 A',
      'RoundStart 2 A',
      'TurnStart 2 A',
      'CombatEnd 2 A',
    ]);
  });

  it('tells by its version whether anything has changed', () => {
    const tracker = new CombatTrackerEngine();
    const seen: number[] = [];
    const step = (act: () => unknown): boolean => {
      const before = tracker.version;
      act();
      seen.push(tracker.version);
      return tracker.version !== before;
    };
    const { id } = tracker.createCombat({ activate: true });
    expect(step(() => tracker.addCombatant(id, { name: 'A', initiative: 3 }))).toBe(true);
    expect(step(() => tracker.getActiveCombat())).toBe(false);
    expect(step(() => tracker.move(id, 'start'))).toBe(true);
    expect(step(() => tracker.setViewedScene('s1'))).toBe(true);
    expect(step(() => tracker.setViewedScene('s1'))).toBe(false);
    expect(step(() => tracker.applyRemote([]))).toBe(true);
  });
});
