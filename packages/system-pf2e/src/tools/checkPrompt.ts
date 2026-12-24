import { calculateLevelBasedDC, calculateSimpleDC } from '../actors/index.js';
import type { ProficiencyRank } from '../constants/index.js';

/** The text of a request for a check, after `CheckPromptGenerator` of the system. */

export const DC_ADJUSTMENTS = {
  'incredibly-easy': -10,
  'very-easy': -5,
  easy: -2,
  hard: 2,
  'very-hard': 5,
  'incredibly-hard': 10,
} as const;
export type DcAdjustment = keyof typeof DC_ADJUSTMENTS;

export type PromptDc =
  | { readonly by: 'static'; readonly value: number | null }
  | { readonly by: 'simple'; readonly rank: ProficiencyRank | null }
  | { readonly by: 'level'; readonly level: number };

export interface CheckPrompt {
  readonly dc: PromptDc;
  readonly adjustment: DcAdjustment | null;
  readonly checks:
    | {
        readonly kind: 'skills';
        /** Skills and Perception. */
        readonly types: readonly string[];
        readonly lores: readonly string[];
        readonly actions: readonly string[];
        readonly traits: readonly string[];
        readonly secret: boolean;
      }
    | { readonly kind: 'saves'; readonly types: readonly string[]; readonly basic: boolean };
}

const wordsToSlug = (text: string): string => text.trim().toLowerCase().replace(/\s+/g, '-');

const loreSlug = (text: string): string => {
  const slug = wordsToSlug(text);
  return slug.includes('lore') ? slug : `${slug}-lore`;
};

export function promptDc(
  { dc, adjustment }: Pick<CheckPrompt, 'dc' | 'adjustment'>,
  proficiencyWithoutLevel = false,
): number | null {
  const variant = { proficiencyWithoutLevel };
  const base =
    dc.by === 'static'
      ? dc.value
      : dc.by === 'level'
        ? calculateLevelBasedDC(dc.level, variant)
        : dc.rank === null
          ? null
          : calculateSimpleDC(dc.rank, variant);
  return base === null ? null : base + (adjustment ? DC_ADJUSTMENTS[adjustment] : 0);
}

/** A link for every statistic. */
export function promptChecks(prompt: CheckPrompt, proficiencyWithoutLevel = false): string[] {
  const { checks } = prompt;
  const dc = promptDc(prompt, proficiencyWithoutLevel);
  const isSave = checks.kind === 'saves';
  const types = isSave ? checks.types : [...checks.types, ...checks.lores.map(loreSlug)];
  const traits = isSave
    ? []
    : [
        ...checks.traits.map(wordsToSlug),
        ...checks.actions.map((action) => `action:${wordsToSlug(action).replace(/^action:/, '')}`),
      ];
  if (!isSave && checks.secret && !traits.includes('secret')) traits.push('secret');
  return types.map((type) => {
    const parts = [
      type,
      dc === null ? '' : `dc:${dc}`,
      traits.length > 0 ? `traits:${traits.join(',')}` : '',
      isSave && checks.basic ? 'basic' : '',
    ];
    return `@Check[${parts.filter(Boolean).join('|')}]`;
  });
}
