import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { createPf2eActor, createPf2eItem } from '../schemas/index.js';
import { PF2E_COMBAT_AUTOMATION } from './liveAutomation.js';

describe('Phase 26 — Live PF2e Combat Automation Provider', () => {
  it('evaluates Flanking (-2 Target AC), Cover (+2 AC), and Hidden/Stupefied Flat Checks', () => {
    const hero = createPf2eActor('character', 'Ролан');
    const ally = createPf2eActor('character', 'Элара');
    const goblin = createPf2eActor('npc', 'Гоблин', {
      attributes: {
        ac: 18,
        hp: { value: 20, max: 20, temp: 0 },
        perception: 5,
      },
    });

    // Place hero at (100,100), goblin at (200,100), ally directly opposite at (300,100) -> Flanking!
    const heroTok = createDocument('Token', {
      name: 'Ролан',
      actorId: hero.id,
      actorLink: true,
      disposition: 'friendly',
      x: 100,
      y: 100,
      width: 1,
      height: 1,
      statusEffects: ['stupefied:2'],
    });
    const goblinTok = createDocument('Token', {
      name: 'Гоблин',
      actorId: goblin.id,
      actorLink: false,
      disposition: 'hostile',
      x: 200,
      y: 100,
      width: 1,
      height: 1,
      statusEffects: ['hidden'],
    });
    const allyTok = createDocument('Token', {
      name: 'Элара',
      actorId: ally.id,
      actorLink: true,
      disposition: 'friendly',
      x: 300,
      y: 100,
      width: 1,
      height: 1,
    });

    const meleeCtx = PF2E_COMBAT_AUTOMATION.evaluateAttackContext({
      attackerToken: heroTok,
      attackerActor: hero,
      targetToken: goblinTok,
      targetActor: goblin,
      allTokens: [heroTok, goblinTok, allyTok],
      gridSize: 100,
      gridDistance: 5,
      isMelee: true,
    });

    expect(meleeCtx.flanking).toBe(true);
    expect(meleeCtx.targetAc).toBe(16); // 18 - 2 Off-Guard from flanking
    expect(meleeCtx.flatChecks.some((fc) => fc.dc === 11)).toBe(true); // Hidden DC 11

    const spellCtx = PF2E_COMBAT_AUTOMATION.evaluateAttackContext({
      attackerToken: heroTok,
      attackerActor: hero,
      targetToken: goblinTok,
      targetActor: goblin,
      allTokens: [heroTok, goblinTok, allyTok],
      gridSize: 100,
      gridDistance: 5,
      isSpell: true,
      coverLevel: 'standard',
    });

    expect(spellCtx.flanking).toBe(false);
    expect(spellCtx.coverBonus).toBe(2);
    expect(spellCtx.targetAc).toBe(20); // 18 + 2 standard cover
    expect(spellCtx.flatChecks.some((fc) => fc.dc === 7)).toBe(true); // Stupefied 2 -> DC 7
  });

  it('applies IWR (Weakness / Resistance / Immunity), Shield Block, Healing, and preserves sibling actor data', () => {
    const shield = createPf2eItem('shield', 'Стальной щит', {
      hardness: 5,
      hp: { value: 20, max: 20, brokenThreshold: 10 },
      equipped: true,
      carryType: 'held',
    });
    const hero = createPf2eActor('character', 'Страж', {
      details: { level: 3 },
      attributes: {
        hp: { value: 30, max: 32, temp: 0 },
        heroPoints: { value: 2, max: 3 },
        iwr: {
          weaknesses: [{ type: 'fire', value: 5 }],
          resistances: [{ type: 'cold', value: 4 }],
          immunities: [{ type: 'poison' }],
        },
      },
    });
    hero.items = [shield];

    const heroTok = createDocument('Token', {
      name: 'Страж',
      actorId: hero.id,
      actorLink: true,
      disposition: 'friendly',
    });

    // Fire 10 + Weakness 5 = 15 final damage
    const fireHit = PF2E_COMBAT_AUTOMATION.applyDamage({
      token: heroTok,
      actor: hero,
      rawAmount: 10,
      damageType: 'fire',
      locale: 'ru',
    });
    expect(fireHit.hpBefore).toBe(30);
    expect(fireHit.hpAfter).toBe(15);
    expect(fireHit.iwrSummary).toContain('слабость +5');
    // The chat line is for everyone
    expect(fireHit.summaryLine).not.toContain('слабость');
    expect(fireHit.actorSystemPatch).toBeDefined();
    expect((fireHit.actorSystemPatch as Record<string, unknown>)['details']).toBeDefined();

    // Poison immunity -> 0 damage
    const poisonHit = PF2E_COMBAT_AUTOMATION.applyDamage({
      token: heroTok,
      actor: hero,
      rawAmount: 12,
      damageType: 'poison',
      locale: 'en',
    });
    expect(poisonHit.hpAfter).toBe(30);
    expect(poisonHit.iwrSummary).toContain('immune');

    // Dead at 0 HP: twice the maximum at once, or a death effect; the text never tells the totals
    const hit = (rawAmount: number, traits?: string[]) =>
      PF2E_COMBAT_AUTOMATION.applyDamage({ token: heroTok, actor: hero, rawAmount, traits });
    expect(hit(40).instantDeath).toBe(false);
    expect(hit(40, ['death']).instantDeath).toBe(true);
    expect(hit(10, ['death']).instantDeath).toBe(false);
    expect(hit(200).instantDeath).toBe(true);
    expect(hit(40).summaryLine).toBe('Страж: −40 ОЗ');

    // Shield Block against 12 slashing: hardness 5 blocks 5, remaining 7 hits both hero (30->23) and shield (20->13)
    const blocked = PF2E_COMBAT_AUTOMATION.applyDamage({
      token: heroTok,
      actor: hero,
      rawAmount: 12,
      damageType: 'slashing',
      useShieldBlock: true,
      locale: 'ru',
    });
    expect(blocked.shieldBlocked).toBe(5);
    expect(blocked.hpAfter).toBe(23);
    expect(blocked.shieldBefore).toBe(20);
    expect(blocked.shieldAfter).toBe(13);
    expect(blocked.actorItemsPatch).toBeDefined();

    // Hero Point spend 2 -> 1
    const spent1 = PF2E_COMBAT_AUTOMATION.spendHeroPoint!(hero);
    expect(spent1.ok).toBe(true);
    expect(spent1.remaining).toBe(1);
  });

  it('automates Turn-Start (Slowed action budget) and Turn-End (Frightened decay & Persistent Damage)', () => {
    const hero = createPf2eActor('character', 'Ролан', {
      attributes: { hp: { value: 25, max: 25, temp: 0 } },
    });
    (hero.system as Record<string, unknown>)['persistentDamage'] = [
      { id: 'bleed-1', formula: '1d4', damageType: 'bleed', dc: 15 },
    ];
    const tok = createDocument('Token', {
      name: 'Ролан',
      actorId: hero.id,
      actorLink: true,
      disposition: 'friendly',
      statusEffects: ['slowed:1', 'frightened:2'],
    });

    const startRes = PF2E_COMBAT_AUTOMATION.runTurnStart({ token: tok, actor: hero, locale: 'ru' });
    expect(startRes.messages.some((m) => m.detail.includes('2'))).toBe(true);

    const endRes = PF2E_COMBAT_AUTOMATION.runTurnEnd({ token: tok, actor: hero, locale: 'ru' });
    expect(endRes.tokenStatusEffects).toContain('frightened:1');
    expect(endRes.messages.some((m) => m.title.includes('Тикающий урон'))).toBe(true);
    expect(endRes.messages.some((m) => m.detail.includes('frightened 2→1'))).toBe(true);
  });
});
