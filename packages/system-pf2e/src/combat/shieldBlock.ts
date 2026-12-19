/**
 * PF2e Remaster Shield Block Reaction Automation:
 * - Verifies shield is raised and not broken.
 * - Subtracts effective Shield Hardness from incoming damage.
 * - Applies remaining damage SIMULTANEOUSLY to both Shield HP and Character HP (TempHP absorbed first).
 * - Automatically flags Shield `broken` (<= BT) and `destroyed` (<= 0 HP).
 */

export interface ShieldBlockInput {
  readonly incomingDamage: number;
  readonly actorHp: number;
  readonly actorTempHp: number;
  readonly shield: {
    readonly hardness: number;
    readonly hp: number;
    readonly maxHp: number;
    readonly brokenThreshold: number;
    readonly raised: boolean;
  };
}

export interface ShieldBlockResult {
  readonly blocked: boolean;
  readonly error?: string;
  readonly preventedDamage: number;
  readonly damageToShield: number;
  readonly damageToActor: number;
  readonly newShieldHp: number;
  readonly shieldBroken: boolean;
  readonly shieldDestroyed: boolean;
  readonly newActorHp: number;
  readonly newActorTempHp: number;
}

export function resolveShieldBlock(input: ShieldBlockInput): ShieldBlockResult {
  const dmg = Math.max(0, Math.trunc(input.incomingDamage));
  const { shield } = input;

  if (!shield.raised) {
    return {
      blocked: false,
      error: 'Щит не поднят (требуется действие Raise a Shield).',
      preventedDamage: 0,
      damageToShield: 0,
      damageToActor: dmg,
      newShieldHp: shield.hp,
      shieldBroken: shield.hp <= shield.brokenThreshold,
      shieldDestroyed: shield.hp <= 0,
      newActorHp: input.actorHp,
      newActorTempHp: input.actorTempHp,
    };
  }

  if (shield.hp <= shield.brokenThreshold || shield.hp <= 0) {
    return {
      blocked: false,
      error: 'Щит сломан и не может использоваться для Блока щитом.',
      preventedDamage: 0,
      damageToShield: 0,
      damageToActor: dmg,
      newShieldHp: shield.hp,
      shieldBroken: true,
      shieldDestroyed: shield.hp <= 0,
      newActorHp: input.actorHp,
      newActorTempHp: input.actorTempHp,
    };
  }

  const preventedDamage = Math.min(dmg, Math.max(0, shield.hardness));
  const remainder = Math.max(0, dmg - preventedDamage);

  // Simultaneous damage to BOTH shield and character
  const newShieldHp = Math.max(0, shield.hp - remainder);
  const shieldBroken = newShieldHp <= shield.brokenThreshold;
  const shieldDestroyed = newShieldHp <= 0;

  // Character absorbs remainder through TempHP first, then real HP
  const tempAbsorbed = Math.min(Math.max(0, input.actorTempHp), remainder);
  const newActorTempHp = Math.max(0, input.actorTempHp - tempAbsorbed);
  const hpLoss = remainder - tempAbsorbed;
  const newActorHp = Math.max(0, input.actorHp - hpLoss);

  return {
    blocked: true,
    preventedDamage,
    damageToShield: remainder,
    damageToActor: remainder,
    newShieldHp,
    shieldBroken,
    shieldDestroyed,
    newActorHp,
    newActorTempHp,
  };
}
