import type { SelectOption } from '@delve/ui';
import { martialLabel } from '../../../actors/characterBuild.js';
import { formatTraitLabel } from '../../../compendium/index.js';
import {
  ARMOR_CATEGORIES,
  ATTRIBUTE_ABBREVIATIONS,
  CLASS_TRAITS,
  SAVE_TYPES,
  SENSE_TYPES,
  WEAPON_CATEGORIES,
  hasFixedAcuity,
  hasRange,
  senseName,
  type AttributeSlug,
  type SaveType,
} from '../../../constants/index.js';
import { rec } from '../../../hud/shared.js';
import type { Subfeatures } from '../../../schemas/index.js';
import { getSaveLabel, type Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { sorted } from '../physical/physicalForm.js';

/** What a feat gives besides its rules (`#getProficiencyOptions`, `#getSenseOptions` of `feat/sheet.ts`). */

export type FeatProficiency = Subfeatures['proficiencies'][string];
export type FeatSense = Subfeatures['senses'][string];

const listed = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

export function readSubfeatures(sys: Record<string, unknown>): Subfeatures {
  const own = rec(sys.subfeatures);
  const languages = rec(own.languages);
  return {
    keyOptions: listed(own.keyOptions) as AttributeSlug[],
    languages: { slots: Number(languages.slots) || 0, granted: listed(languages.granted) },
    proficiencies: rec(own.proficiencies) as Subfeatures['proficiencies'],
    senses: rec(own.senses) as Subfeatures['senses'],
    suppressedFeatures: listed(own.suppressedFeatures),
  };
}

export type ProficiencyGroup = 'other' | 'saves' | 'attacks' | 'defenses' | 'classes';
const GROUPS: Readonly<Record<ProficiencyGroup, readonly string[]>> = {
  other: ['perception', 'spellcasting'],
  saves: SAVE_TYPES,
  attacks: WEAPON_CATEGORIES,
  defenses: ARMOR_CATEGORIES,
  classes: CLASS_TRAITS,
};
export const isClassDc = (slug: string): boolean => CLASS_TRAITS.includes(slug);
export const isKnownProficiency = (slug: string): boolean =>
  Object.values(GROUPS).some((slugs) => slugs.includes(slug));

/** Everything a feat can make its owner better at; the groups stand in their order. */
export function proficiencyOptions(
  locale: Pf2eLocale,
  texts: Readonly<Record<'perception' | 'spellcasting', string>> &
    Readonly<Record<Exclude<ProficiencyGroup, 'other'>, string>>,
): SelectOption<string>[] {
  const nameOf = (group: ProficiencyGroup, slug: string): string => {
    switch (group) {
      case 'other':
        return texts[slug as 'perception' | 'spellcasting'];
      case 'saves':
        return getSaveLabel(slug as SaveType, locale);
      case 'classes':
        return formatTraitLabel(slug, locale);
      default:
        return martialLabel(slug)[locale];
    }
  };
  return (Object.keys(GROUPS) as ProficiencyGroup[]).flatMap((group) =>
    sorted(
      GROUPS[group].map((value) => ({
        value,
        label: nameOf(group, value),
        ...(group === 'other' ? {} : { description: texts[group] }),
      })),
      locale,
    ),
  );
}
/** The DC of a class needs an attribute, too; it is chosen afterwards. */
export const newProficiency = (): FeatProficiency => ({ rank: 1, attribute: null });

export const senseOptions = (locale: Pf2eLocale): SelectOption<string>[] =>
  sorted(
    SENSE_TYPES.map((value) => ({ value, label: senseName(value, locale) })),
    locale,
  );
const SIGHT: ReadonlySet<string> = new Set([
  'low-light-vision',
  'darkvision',
  'greater-darkvision',
]);
export const newSense = (type: string): FeatSense => ({
  acuity: hasFixedAcuity(type) ? 'precise' : 'imprecise',
  range: SIGHT.has(type) || !hasRange(type) ? null : 30,
  special: null,
});

export const SPECIAL_CLAUSES = ['ancestry', 'llv', 'second'] as const;
export type SpecialClause = (typeof SPECIAL_CLAUSES)[number];
/** Low-light vision of the ancestry is low-light vision of any source: only one of the two is asked for. */
export function toggledSpecial(sense: FeatSense, clause: SpecialClause, on: boolean): FeatSense {
  const own = { ancestry: false, llv: false, second: false, ...sense.special, [clause]: on };
  if (on && clause === 'ancestry') own.llv = false;
  if (on && clause === 'llv') own.ancestry = false;
  return { ...sense, special: Object.values(own).some(Boolean) ? own : null };
}

export const isAttributeSlug = (value: unknown): value is AttributeSlug =>
  ATTRIBUTE_ABBREVIATIONS.some((slug) => slug === value);
