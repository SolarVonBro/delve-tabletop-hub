import { describe, expect, it } from 'vitest';
import { CombatTrackerEngine, type TurnChange } from '@delve/shared';
import { InitiativeWatch, turnSteps, turnTakers } from './turnEvents';

function fight(): { tracker: CombatTrackerEngine; id: string; ids: Record<string, string> } {
  const tracker = new CombatTrackerEngine();
  const { id } = tracker.createCombat({ activate: true });
  const ids: Record<string, string> = {};
  for (const [name, initiative] of [['А', 20], ['Б', 15], ['В', 10]] as const) {
    const combatant = tracker.addCombatant(id, { name, initiative });
    ids[name] = combatant!.id;
  }
  return { tracker, id, ids };
}

const told = (change: TurnChange | null): string[] =>
  turnSteps(change!).map((step) =>
    step.kind === 'time'
      ? 'time'
      : `${step.kind === 'event' ? step.event : step.kind} ${step.combatant.name}${'passed' in step && step.passed ? ' (passed)' : ''}`,
  );

describe('a new turn', () => {
  it('is for whoever it came to on the way forward', () => {
    const { tracker, id, ids } = fight();
    const takers = (change: TurnChange | null): string[] => turnTakers(change!).map((c) => c.name);
    expect(takers(tracker.move(id, 'start'))).toEqual(['А']);
    expect(takers(tracker.move(id, { to: ids['В']! }))).toEqual(['Б', 'В']);
    expect(takers(tracker.move(id, 'previousTurn'))).toEqual([]);
    // The same turn once more: they move from where they are
    expect(takers(tracker.move(id, 'nextTurn'))).toEqual(['В']);
    expect(takers(tracker.move(id, 'nextRound'))).toEqual(['А']);
    expect(takers(tracker.removeCombatant(id, ids['А']!))).toEqual(['Б']);
  });
});

describe('events of a turn', () => {
  it('ends the old turn, lets time pass, then begins the new one', () => {
    const { tracker, id } = fight();
    expect(told(tracker.move(id, 'start'))).toEqual(['time', 'card А', 'start А', 'other-turn Б', 'other-turn В']);
    expect(told(tracker.move(id, 'nextTurn'))).toEqual([
      'end А',
      'time',
      'card Б',
      'start Б',
      'other-turn А',
      'other-turn В',
    ]);
  });

  it('begins the turns that are passed over, without ending them', () => {
    const { tracker, id, ids } = fight();
    tracker.move(id, 'start');
    tracker.updateCombatant(id, ids['Б']!, { defeated: true });
    expect(told(tracker.move(id, 'nextTurn'))).toEqual([
      'end А',
      'time',
      'card В',
      'start Б (passed)',
      'start В',
      'other-turn А',
    ]);
  });

  it('only names the conditions after a step back', () => {
    const { tracker, id } = fight();
    tracker.move(id, 'start');
    tracker.move(id, 'nextTurn');
    expect(told(tracker.move(id, 'previousTurn'))).toEqual(['time', 'card А']);
  });
});

describe('new initiative', () => {
  it('is told once for each roll, not for a loaded encounter', () => {
    const { tracker, id, ids } = fight();
    const watch = new InitiativeWatch();
    const seen = (): string[] => watch.update(id, tracker.getCombat(id)).map((c) => c.name);
    expect(seen()).toEqual([]);
    tracker.setInitiative(id, ids['Б']!, 17);
    expect(seen()).toEqual(['Б']);
    expect(seen()).toEqual([]);
    tracker.updateCombatant(id, ids['Б']!, { initiative: null });
    expect(seen()).toEqual([]);
    tracker.addCombatant(id, { name: 'Г', initiative: 3 });
    expect(seen()).toEqual(['Г']);
  });
});
