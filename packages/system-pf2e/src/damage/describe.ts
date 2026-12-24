import { damageFormulaParts } from '@delve/shared';
import { DAMAGE_TYPE_LABELS, type DamageType } from '../constants/index.js';
import type { RuleElementSynthetics } from '../rules/elements/index.js';
import { damageModifierOf } from './damageRules.js';
import { createDamageFormula, type DamageFormulaOptions } from './formula.js';
import { strikeDamage, type StrikeDamageSource } from './strikeDamage.js';
import { PERSISTENT_LABEL, PF2E_DAMAGE_VOCABULARY, damageCategoryOptions } from './values.js';

/** `1d8 + 1[splash]` for people: "1d8 + 1 (splash)". */
const nameCategories = (formula: string, locale: 'ru' | 'en'): string =>
  damageCategoryOptions(locale).reduce(
    (text, { value, label }) => text.replaceAll(`[${value}]`, ` (${label.toLowerCase()})`),
    formula,
  );

/** `{(1d8 + 4)[slashing],1d6[fire]}` for people: "1d8 + 4 slashing + 1d6 fire". */
export const describeDamage = (typed: string, locale: 'ru' | 'en'): string =>
  damageFormulaParts(typed, PF2E_DAMAGE_VOCABULARY)
    .map(({ type, persistent, formula }) => {
      const label = type === 'untyped' ? '' : (DAMAGE_TYPE_LABELS[type as DamageType]?.[locale] ?? type);
      // Bleed is never anything else
      const lasting = persistent && type !== 'bleed' ? PERSISTENT_LABEL[locale] : '';
      return [nameCategories(formula, locale), lasting.toLowerCase(), label.toLowerCase()].filter(Boolean).join(' ');
    })
    .join(' + ');

/** Typed formula of an attack without a target; empty when it deals nothing. */
export function strikeFormula(
  source: StrikeDamageSource,
  synthetics: RuleElementSynthetics | undefined,
  options: DamageFormulaOptions,
): string {
  const parts = strikeDamage(source, synthetics, []);
  if (!parts) return '';
  const { base, dice, maxIncreases } = parts;
  const modifiers = parts.modifiers.map((mod) => damageModifierOf(mod, options.locale ?? 'ru'));
  return createDamageFormula({ base, dice, modifiers, maxIncreases }, options)?.formula ?? '';
}
