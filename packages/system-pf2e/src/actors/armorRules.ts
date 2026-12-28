import type { ItemDocument } from '@delve/shared';
import type { SkillSlug } from '../constants/index.js';
import type { ModifierAdjustmentEntry } from '../rules/elements/index.js';
import {
  buildRollOptions,
  type Pf2eModifierInput,
  type RawPredicate,
} from '../rules/modifiers/index.js';
import type { ArmorSystemData, ShieldSystemData } from '../schemas/index.js';

/** The wearer is strong enough: the check penalty of the armor does not count, its Speed penalty is less. */
export const STRENGTH_MET = 'armor:strength-requirement-met';

/** What the worn armor tells rules, all of it as `armor:*` (`ArmorPF2e#getRollOptions`). */
export function wornArmorOptions(item: ItemDocument): string[] {
  const { strength, runes } = item.system as unknown as ArmorSystemData;
  return [
    ...[...buildRollOptions({ item })].flatMap((option) =>
      option.startsWith('item:') ? [`armor:${option.slice('item:'.length)}`] : [],
    ),
    ...(typeof strength === 'number' ? [`armor:strength:${strength}`] : []),
    ...(runes.potency > 0 ? ['armor:rune:potency'] : []),
    ...(runes.resilient ? ['armor:rune:resilient'] : []),
  ];
}

/** Only an armor with a threshold can have it met: one without it never lessens its penalties. */
export const meetsStrength = (armor: ArmorSystemData, str: number): boolean =>
  typeof armor.strength === 'number' && str >= armor.strength;

const untyped = (
  slug: string,
  [labelRu, labelEn]: readonly [string, string],
  modifier: number,
  predicate: RawPredicate = [],
): Pf2eModifierInput => ({
  slug,
  label: labelRu,
  labelRu,
  labelEn,
  type: 'untyped',
  modifier,
  ...(predicate.length > 0 ? { predicate, hideIfDisabled: true } : {}),
});

/** The check penalty of a Strength or Dexterity skill; whether it counts is known for each roll. */
export function armorCheckModifier(
  armor: ArmorSystemData,
  skill: SkillSlug,
): Pf2eModifierInput | null {
  if (typeof armor.strength !== 'number' || armor.checkPenalty >= 0) return null;
  const isNoisy = skill === 'stealth' && armor.traits.value.includes('noisy');
  return untyped(
    'armor-check-penalty',
    ['Штраф проверки брони', 'Armor Check Penalty'],
    armor.checkPenalty,
    [
      { nor: ['attack', 'armor:ignore-check-penalty'] },
      skill === 'acrobatics' || skill === 'athletics'
        ? { nor: [STRENGTH_MET, 'armor:trait:flexible'] }
        : isNoisy
          ? { nand: [STRENGTH_MET, 'armor:ignore-noisy-penalty'] }
          : { not: STRENGTH_MET },
    ],
  );
}

/** Penalties of the armor and the shield to every Speed (`prepareMovementData`). */
export function gearSpeedModifiers(
  armor: ArmorSystemData | null,
  armorPenalty: number,
  shield: ShieldSystemData | null,
): Pf2eModifierInput[] {
  return [
    ...(armorPenalty < 0
      ? [
          untyped(
            'armor-speed-penalty',
            ['Штраф скорости брони', 'Armor Speed Penalty'],
            armorPenalty,
            [{ nor: ['armor:ignore-speed-penalty'] }],
          ),
        ]
      : []),
    ...(shield && shield.speedPenalty < 0
      ? [
          untyped(
            'shield-speed-penalty',
            ['Штраф скорости щита', 'Shield Speed Penalty'],
            shield.speedPenalty,
            [{ not: 'self:shield:ignore-speed-penalty' }],
          ),
        ]
      : []),
    // Separate from the Speed penalty: neither Strength nor abilities lessen it
    ...(armor?.traits.value.includes('hindering')
      ? [untyped('hindering', ['Мешающий', 'Hindering'], -5)]
      : []),
  ];
}

/** Bulwark: +3 instead of Dexterity on Reflex saves against damage. */
export const BULWARK_MODIFIER: Pf2eModifierInput = untyped('bulwark', ['Защитный', 'Bulwark'], 3, [
  'damaging-effect',
]);
export const BULWARK_ADJUSTMENT: ModifierAdjustmentEntry = {
  slug: 'bulwark',
  selector: 'reflex',
  targetSlug: 'ability-dex',
  mode: 'suppress',
  suppress: true,
  predicate: ['damaging-effect'],
  source: 'bulwark',
};
