import { RARITY_DC_ADJUSTMENTS, type Rarity, type SkillSlug } from '../constants/index.js';
import { calculateLevelBasedDC } from './dcMath.js';

/** What it takes to know something about a creature (`recall-knowledge.ts` and `dc.ts` of `foundryvtt/pf2e`). */

/** Skills that identify a creature by its traits. */
const IDENTIFY_SKILLS: Readonly<Record<string, readonly SkillSlug[]>> = {
  aberration: ['occultism'],
  animal: ['nature'],
  astral: ['occultism'],
  beast: ['arcana', 'nature'],
  celestial: ['religion'],
  construct: ['arcana', 'crafting'],
  dragon: ['arcana'],
  dream: ['occultism'],
  elemental: ['arcana', 'nature'],
  ethereal: ['occultism'],
  fey: ['nature'],
  fiend: ['religion'],
  fungus: ['nature'],
  humanoid: ['society'],
  monitor: ['religion'],
  ooze: ['occultism'],
  shade: ['religion'],
  plant: ['nature'],
  spirit: ['occultism'],
  time: ['occultism'],
  undead: ['religion'],
};

/** Every step a DC can be adjusted by, from the easiest to the hardest. */
const DC_ADJUSTMENTS = [
  { slug: 'incredibly-easy', value: -10, ru: 'невероятно просто', en: 'incredibly easy' },
  { slug: 'very-easy', value: -5, ru: 'очень просто', en: 'very easy' },
  { slug: 'easy', value: -2, ru: 'просто', en: 'easy' },
  { slug: 'normal', value: 0, ru: 'базово', en: 'normal' },
  { slug: 'hard', value: 2, ru: 'сложно', en: 'hard' },
  { slug: 'very-hard', value: 5, ru: 'очень сложно', en: 'very hard' },
  { slug: 'incredibly-hard', value: 10, ru: 'невероятно сложно', en: 'incredibly hard' },
] as const;
export type DcAdjustment = (typeof DC_ADJUSTMENTS)[number]['slug'];

/** Attempts the table of a creature has: with every one the DC grows by a step. */
export const KNOWLEDGE_ATTEMPTS = 6;

export interface KnowledgeDc {
  readonly dc: number;
  /** Where on the scale the first attempt is. */
  readonly start: DcAdjustment;
  /** DCs of the first and every further attempt; `null` = nothing more can be learnt. */
  readonly attempts: readonly (number | null)[];
}

export interface CreatureKnowledge {
  readonly skills: readonly SkillSlug[];
  readonly standard: KnowledgeDc;
  /** With a fitting lore: a general one, then one about this very creature. */
  readonly lore: readonly [KnowledgeDc, KnowledgeDc];
}

export const dcAdjustmentLabel = (slug: DcAdjustment, locale: 'ru' | 'en'): string =>
  DC_ADJUSTMENTS.find((it) => it.slug === slug)![locale];

/** `easier`: steps a fitting lore takes off the DC. */
function knowledgeDc(levelDc: number, rarity: Rarity, easier: number): KnowledgeDc {
  const own = DC_ADJUSTMENTS.findIndex((it) => it.value === RARITY_DC_ADJUSTMENTS[rarity]);
  const start = Math.max(0, own - easier);
  const attempts = Array.from({ length: KNOWLEDGE_ATTEMPTS }, (_, i) => {
    const step = DC_ADJUSTMENTS[start + i];
    return step ? levelDc + step.value : null;
  });
  const { slug, value } = DC_ADJUSTMENTS[start]!;
  return { dc: levelDc + value, start: slug, attempts };
}

export function creatureKnowledge(
  level: number,
  rarity: Rarity,
  traits: readonly string[],
  options: { proficiencyWithoutLevel?: boolean } = {},
): CreatureKnowledge {
  const dc = calculateLevelBasedDC(level, options);
  return {
    skills: [...new Set(traits.flatMap((trait) => IDENTIFY_SKILLS[trait] ?? []))],
    standard: knowledgeDc(dc, rarity, 0),
    lore: [knowledgeDc(dc, rarity, 1), knowledgeDc(dc, rarity, 2)],
  };
}
