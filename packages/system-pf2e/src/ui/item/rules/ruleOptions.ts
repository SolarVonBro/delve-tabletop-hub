import type { SelectOption } from '@delve/ui';
import { formatTraitLabel } from '../../../compendium/index.js';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  CREATURE_TRAITS,
} from '../../../constants/index.js';
import { iwrTypeName } from '../../../damage/index.js';
import { IWR_TYPES } from '../../../damage/iwrLabels.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { traitOptions } from '../itemSheet.js';

type Options = SelectOption<string>[];

const sorted = (options: Options, locale: Pf2eLocale): Options =>
  options.sort((a, b) => a.label.localeCompare(b.label, locale));

/** Lists of a language are long and used by every form: each is made once. */
function perLocale(make: (locale: Pf2eLocale) => Options): (locale: Pf2eLocale) => Options {
  const made: Partial<Record<Pf2eLocale, Options>> = {};
  return (locale) => (made[locale] ??= sorted(make(locale), locale));
}

export const creatureTraitOptions = perLocale((locale) =>
  CREATURE_TRAITS.map((value) => {
    const label = formatTraitLabel(value, locale);
    return { value, label: locale === 'ru' ? `${label} (${value})` : label };
  }),
);

/** Traits of spells and of actions (`AuraForm`). */
export const auraTraitOptions = perLocale((locale) => [
  ...new Map(
    ['spell', 'action'].flatMap((type) =>
      traitOptions(type, locale).map((option) => [option.value, option] as const),
    ),
  ).values(),
]);

export const weaknessOptions = perLocale((locale) =>
  IWR_TYPES.weaknesses.map((value) => ({ value, label: iwrTypeName(value, locale) })),
);

export const attributeOptions = (locale: Pf2eLocale): Options =>
  ATTRIBUTE_ABBREVIATIONS.map((value) => ({ value, label: ATTRIBUTE_LABELS[value][locale] }));
