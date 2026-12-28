import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { pushToast, type SelectOption } from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  LANGUAGE_LABELS,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  type BilingualLabel,
} from '../../../constants/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { sorted } from '../physical/physicalForm.js';

/** Choices of the sheets of things that nobody carries: feats, actions, classes, deities and the like. */

type Raw = Record<string, unknown>;

export interface AbstractFormProps {
  ctx: SheetContext<ItemDocument>;
  /** As it is stored, with the defaults of its type. */
  item: ItemDocument;
  /** With everything that its owner and its own rules change. */
  prepared: ItemDocument;
  sys: Raw;
  locale: Pf2eLocale;
}
export interface AbstractFormEmits {
  'patch-system': [patch: Raw];
  'patch-nested': [key: string, patch: Raw];
}

type Labelled = Pick<BilingualLabel, 'ru' | 'en'>;
const optionsOf = (
  slugs: readonly string[],
  labels: Readonly<Record<string, Labelled>>,
  locale: Pf2eLocale,
): SelectOption<string>[] =>
  slugs.map((value) => ({ value, label: labels[value]?.[locale] ?? value }));

export const attributeOptions = (locale: Pf2eLocale): SelectOption<string>[] =>
  optionsOf(ATTRIBUTE_ABBREVIATIONS, ATTRIBUTE_LABELS, locale);
export const skillOptions = (locale: Pf2eLocale): SelectOption<string>[] =>
  sorted(optionsOf(SKILL_SLUGS, SKILL_DEFINITIONS, locale), locale);
export const languageOptions = (locale: Pf2eLocale): SelectOption<string>[] =>
  sorted(optionsOf(Object.keys(LANGUAGE_LABELS), LANGUAGE_LABELS, locale), locale);
export const listedOptions = (
  list: readonly ({ readonly value: string } & Labelled)[],
  locale: Pf2eLocale,
): SelectOption<string>[] =>
  sorted(
    list.map((it) => ({ value: it.value, label: it[locale] })),
    locale,
  );

export const refuseDrop = (title: string): void => {
  pushToast({ tone: 'warning', title });
};
