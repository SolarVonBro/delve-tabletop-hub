import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import type { SelectOption } from '@delve/ui';
import { MODIFIER_TYPES } from '../../../rules/modifiers/index.js';
import { fieldValue, type RawRule } from '../../../rules/elements/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';

/** What every form of a rule element gets. */
export interface RuleFormProps {
  readonly rule: RawRule;
  readonly item: ItemDocument;
  readonly ctx: SheetContext<ItemDocument>;
  readonly locale: Pf2eLocale;
}

/** New values of fields by their paths; `undefined` leaves a field out. */
export type RuleChanges = Record<string, unknown>;
export interface RuleFormEmits {
  change: [changes: RuleChanges];
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Forms made from the fields of the rule (`autogenForms`), and the fields such a form does not show. */
const GENERATED = [
  'BaseSpeed',
  'DamageAlteration',
  'DexterityModifierCap',
  'MultipleAttackPenalty',
  'Note',
  'TokenMark',
  'TokenName',
];
const UNSHOWN = [
  'key',
  'priority',
  'spinoff',
  'predicate',
  'ignored',
  'requiresEquipped',
  'requiresInvestment',
  'removeUponCreate',
  'battleForm',
];
export const isGenerated = (key: string): boolean => GENERATED.includes(key);
export const isShown = (key: string, field: string): boolean =>
  !UNSHOWN.includes(field) &&
  !(['DamageAlteration', 'Note'].includes(key) && ['label', 'slug'].includes(field));

export const stringsOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((it): it is string => typeof it === 'string');

export const asNumber = (value: unknown, otherwise: number): number =>
  typeof value === 'number' ? value : otherwise;

/** Values that are dealt as damage have a type and a category of damage. */
export const isDamageSelector = (selector: string): boolean =>
  selector === 'damage' || selector.endsWith('-damage');

/** Types of a modifier: "untyped" first, "potency" only where bonuses come by themselves. */
export function modifierTypeOptions(t: Translate, hasPotency: boolean): SelectOption<string>[] {
  const named = [...MODIFIER_TYPES, ...(hasPotency ? ['potency'] : [])]
    .filter((value) => value !== 'untyped')
    .map((value) => ({ value, label: t(`pf2e.rules.modifierTypes.${value}`) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: 'untyped', label: t('pf2e.rules.modifierTypes.untyped') }, ...named];
}

/** Changes that go with a new type of a modifier (`FlatModifierForm.updateObject`). */
export function modifierTypeChanges(rule: RawRule, type: string): RuleChanges {
  if (type === 'ability') return { type, value: undefined, ability: rule.ability ?? 'str' };
  return rule.type === 'ability' ? { type, value: 0, ability: undefined } : { type };
}

/** Changes that go with new selectors: only damage has a type, a category and a critical part. */
export const selectorChanges = (selector: readonly string[]): RuleChanges => ({
  selector,
  ...(selector.some(isDamageSelector)
    ? {}
    : { damageType: undefined, damageCategory: undefined, critical: undefined }),
});

/** Turns the text of a predicate or of an object into data; an empty one is left out. */
export function parseJson(text: string): unknown {
  return text.trim() === '' ? undefined : (JSON.parse(text) as unknown);
}

/** How a value stands in its text field. */
export function shownText(rule: RawRule, path: string): string {
  const value = fieldValue(rule, path);
  if (value === undefined || value === null) return '';
  if (Array.isArray(value) && value.length === 0) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
