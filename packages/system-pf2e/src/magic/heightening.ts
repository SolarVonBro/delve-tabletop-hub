import {
  ATTRIBUTE_LABELS,
  MAGIC_TRADITION_LABELS,
  PROFICIENCY_RANK_LABELS,
  calculateProficiencyBonus,
  type AttributeSlug,
  type MagicTradition,
  type ProficiencyRank,
  type SpellcastingType,
} from '../constants/index.js';
import {
  inspectStatistic,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';

// ---------------------------------------------------------------------------
// Spellcasting Entry Statistics (Spell Attack & Spell DC)
// ---------------------------------------------------------------------------
export interface SpellcastingStatistics {
  readonly entryId: string;
  readonly name: string;
  readonly tradition: MagicTradition;
  readonly traditionLabelRu: string;
  readonly traditionLabelEn: string;
  readonly preparedType: SpellcastingType;
  readonly attribute: AttributeSlug;
  readonly proficiencyRank: ProficiencyRank;
  readonly spellAttack: RollInspectionReport;
  readonly spellDC: RollInspectionReport;
  /** The entry's attribute and proficiency (trained at least) in a counteract check. */
  readonly counteract: RollInspectionReport;
}

export function computeSpellcastingStatistics(input: {
  entryId: string;
  name: string;
  tradition: MagicTradition;
  preparedType: SpellcastingType;
  attribute: AttributeSlug;
  attributeMod: number;
  proficiencyRank: ProficiencyRank;
  actorLevel: number;
  proficiencyWithoutLevel?: boolean;
  /** Who has no proficiency still adds the level (Trick Magic Item). */
  untrainedAddsLevel?: boolean;
  extraAttackModifiers?: readonly Pf2eModifierInput[];
  extraDcModifiers?: readonly Pf2eModifierInput[];
  extraCounteractModifiers?: readonly Pf2eModifierInput[];
  rollOptions?: ReadonlySet<string>;
}): SpellcastingStatistics {
  const addsLevel =
    input.untrainedAddsLevel === true &&
    input.proficiencyRank === 0 &&
    !input.proficiencyWithoutLevel;
  const proficiency = (rank: ProficiencyRank): Pf2eModifierInput => ({
    slug: `proficiency-spellcasting-${input.tradition}`,
    label: PROFICIENCY_RANK_LABELS[rank].ru,
    labelRu: PROFICIENCY_RANK_LABELS[rank].ru,
    labelEn: PROFICIENCY_RANK_LABELS[rank].en,
    type: 'proficiency',
    modifier: addsLevel
      ? input.actorLevel
      : calculateProficiencyBonus(input.actorLevel, rank, {
          proficiencyWithoutLevel: input.proficiencyWithoutLevel,
        }),
  });
  const opts = input.rollOptions ?? new Set<string>();

  const attribute: Pf2eModifierInput = {
    slug: `ability-${input.attribute}`,
    label: ATTRIBUTE_LABELS[input.attribute].ru,
    labelRu: ATTRIBUTE_LABELS[input.attribute].ru,
    labelEn: ATTRIBUTE_LABELS[input.attribute].en,
    type: 'ability',
    ability: input.attribute,
    modifier: input.attributeMod,
  };
  const baseMods = [attribute, proficiency(input.proficiencyRank)];

  const spellAttack = inspectStatistic(
    'spell-attack-roll',
    `Атака заклинанием (${input.name})`,
    [...baseMods, ...(input.extraAttackModifiers ?? [])],
    opts,
  );
  const spellDC = inspectStatistic(
    'spell-dc',
    `КС заклинаний (${input.name})`,
    [...baseMods, ...(input.extraDcModifiers ?? [])],
    opts,
    { baseValue: 10 },
  );
  const counteract = inspectStatistic(
    'counteract',
    `Нейтрализация (${input.name})`,
    [
      attribute,
      proficiency(addsLevel ? 0 : input.proficiencyRank || 1),
      ...(input.extraCounteractModifiers ?? []),
    ],
    opts,
  );

  return {
    entryId: input.entryId,
    name: input.name,
    tradition: input.tradition,
    traditionLabelRu: MAGIC_TRADITION_LABELS[input.tradition].ru,
    traditionLabelEn: MAGIC_TRADITION_LABELS[input.tradition].en,
    preparedType: input.preparedType,
    attribute: input.attribute,
    proficiencyRank: input.proficiencyRank,
    spellAttack,
    spellDC,
    counteract,
  };
}
