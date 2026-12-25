import { describe, expect, it } from 'vitest';
import { createDocument, type ActorDocument } from '@delve/shared';
import type { EncounterFighter } from '@delve/sdk';
import { analyzeEncounter, describeEncounter } from './encounterMetrics.js';

const actor = (type: string, level: number, derived = {}): ActorDocument =>
  createDocument('Actor', { type, name: type, system: { details: { level }, derived: { level, ...derived } } });
const foe = (level: number, type = 'npc', derived = {}): EncounterFighter => ({
  actor: actor(type, level, derived),
  disposition: 'hostile',
});
const friend = (hero: ActorDocument): EncounterFighter => ({ actor: hero, disposition: 'friendly' });

describe('threat and award of an encounter', () => {
  const party = [3, 3, 3, 3].map((level) => actor('character', level));

  it('follows the experience tables of the rules', () => {
    // Two creatures of the party's level: 80 of 80
    expect(analyzeEncounter([...party.map(friend), foe(3), foe(3)], party)).toEqual({
      threat: 'moderate',
      budget: { spent: 80, max: 80, partyLevel: 3 },
      award: { xp: 80, recipients: 4 },
    });
    expect(analyzeEncounter([foe(7)], party)).toMatchObject({ threat: 'extreme', budget: { spent: 160 } });
    // Differences beyond the table count as its ends
    expect(analyzeEncounter([foe(-1), foe(20)], party)?.budget.spent).toBe(170);
  });

  it('counts simple hazards by their own table', () => {
    const hazards = [foe(3, 'hazard', { isComplex: false }), foe(3, 'hazard', { isComplex: true })];
    expect(analyzeEncounter(hazards, party)?.budget.spent).toBe(48);
  });

  it('knows the variant without level', () => {
    expect(analyzeEncounter([foe(5)], party, true)?.budget.spent).toBe(60);
    expect(analyzeEncounter([foe(12)], party, true)?.budget.spent).toBe(160);
  });

  it('gives the whole party its share when only some fight', () => {
    const metrics = analyzeEncounter([friend(party[0]!), friend(party[1]!), foe(3)], party);
    expect(metrics).toEqual({
      threat: 'moderate',
      budget: { spent: 40, max: 40, partyLevel: 3 },
      award: { xp: 40, recipients: 4 },
    });
  });

  it('needs a party and opponents', () => {
    const neutral: EncounterFighter = { actor: actor('npc', 3), disposition: 'neutral' };
    expect(analyzeEncounter([...party.map(friend), neutral], party)).toBeNull();
    expect(analyzeEncounter([foe(3)], [])).toBeNull();
  });

  it('is told in both languages', () => {
    const three = party.slice(1);
    const metrics = analyzeEncounter([foe(3)], three)!;
    expect(describeEncounter(metrics, 'ru')).toMatchObject({
      threat: { value: 'Лёгкая', tooltip: 'Бюджет: 40/45 ПО (уровень группы 3)' },
      award: { value: '53 ПО', tooltip: '40 × 4 / 3 участников группы' },
    });
    expect(describeEncounter(metrics, 'en').threat).toMatchObject({ label: 'Threat', value: 'Low' });
  });
});
