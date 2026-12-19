import {
  ATTRIBUTE_LABELS,
  MAGIC_TRADITION_LABELS,
  PROFICIENCY_RANK_LABELS,
  calculateProficiencyBonus,
  type AttributeSlug,
  type DamageType,
  type MagicTradition,
  type ProficiencyRank,
  type SaveType,
  type SpellcastingType,
} from '../constants/index.js';
import {
  inspectStatistic,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';

/**
 * PF2e Remaster Spell Heightening & Spellcasting Statistics Engine:
 * - Automatic cantrip & focus spell rank scaling (`ceil(actorLevel / 2)`).
 * - Exact interval heightening (`+1`, `+2`, `+3`) and fixed-rank heightening (`3rd`, `5th`, `7th`, `9th`, etc.)
 *   for damage/healing formulas, targets, duration, and area radius!
 * - Spell Attack & Spell DC derived strictly through `StatisticModifier` & `RollInspectionReport`.
 */

export interface SpellHeighteningInterval {
  readonly type: 'interval';
  readonly interval: number; // +1, +2, +3
  /** Dice/flat added per interval step, e.g. `2d6`, `1d8 + 8`, `1d4`. */
  readonly damageDelta?: string;
  readonly healingDelta?: string;
  readonly targetsDelta?: number;
  readonly areaDeltaFt?: number;
}

export interface SpellHeighteningFixedEntry {
  readonly damageFormula?: string;
  readonly healingFormula?: string;
  readonly targets?: string;
  readonly areaFt?: number;
  readonly duration?: string;
  readonly notes?: string;
}

export interface SpellHeighteningFixed {
  readonly type: 'fixed';
  readonly levels: Readonly<Record<number, SpellHeighteningFixedEntry>>;
}

export type SpellHeighteningConfig = SpellHeighteningInterval | SpellHeighteningFixed;

export interface SpellDefinitionInput {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly baseRank: number;
  readonly traditions: readonly MagicTradition[];
  readonly traits?: readonly string[];
  readonly time?: string;
  readonly range?: string;
  readonly targets?: string;
  readonly area?: {
    readonly type: 'burst' | 'cone' | 'emanation' | 'line' | 'square';
    readonly value: number;
  } | null;
  readonly duration?: string;
  readonly sustained?: boolean;
  readonly defenseSave?: SaveType | null;
  readonly basicSave?: boolean;
  readonly isCantrip?: boolean;
  readonly isFocus?: boolean;
  readonly isRitual?: boolean;
  readonly damageFormula?: string;
  readonly damageType?: DamageType | null;
  readonly healingFormula?: string;
  readonly heightening?: SpellHeighteningConfig | null;
}

export interface HeightenedSpellResult {
  readonly spellId: string;
  readonly name: string;
  readonly baseRank: number;
  readonly castRank: number;
  readonly heightenSteps: number;
  readonly damageFormula: string;
  readonly damageType: DamageType | null;
  readonly healingFormula: string;
  readonly area: SpellDefinitionInput['area'];
  readonly targets: string;
  readonly duration: string;
  readonly notes: readonly string[];
}

interface ParsedSimpleFormula {
  dice: number;
  die: string | null;
  flat: number;
}

/**
 * Parses clean additive dice formulas like `6d6`, `2d8 + 8`, `1d10 - 2`, `4` so heightened
 * intervals combine neatly (`6d6` + 2×`2d6` -> `10d6`; `1d8 + 8` + 2×`1d8 + 8` -> `3d8 + 24`).
 */
function parseSimpleDiceFormula(raw: string): ParsedSimpleFormula | null {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return { dice: 0, die: null, flat: 0 };

  const match = /^(?:(\d+)d(\d+))?(?:([+-]?\d+))?$/i.exec(cleaned);
  if (!match) return null;
  const dice = match[1] ? Number(match[1]) : 0;
  const die = match[2] ? `d${match[2]}` : null;
  const flat = match[3] ? Number(match[3]) : 0;
  if (!Number.isFinite(dice) || !Number.isFinite(flat)) return null;
  return { dice, die, flat };
}

function formatSimpleDiceFormula(f: ParsedSimpleFormula): string {
  const parts: string[] = [];
  if (f.dice > 0 && f.die) parts.push(`${f.dice}${f.die}`);
  if (f.flat > 0) parts.push(parts.length > 0 ? `+ ${f.flat}` : `${f.flat}`);
  else if (f.flat < 0) parts.push(parts.length > 0 ? `- ${Math.abs(f.flat)}` : `${f.flat}`);
  return parts.join(' ') || '0';
}

export function scaleFormulaBySteps(
  baseFormula: string,
  deltaPerStep: string,
  steps: number,
): string {
  if (steps <= 0 || !deltaPerStep.trim()) return baseFormula.trim();
  const base = parseSimpleDiceFormula(baseFormula);
  const delta = parseSimpleDiceFormula(deltaPerStep);

  if (base && delta && (!base.die || !delta.die || base.die === delta.die)) {
    return formatSimpleDiceFormula({
      dice: base.dice + delta.dice * steps,
      die: base.die ?? delta.die,
      flat: base.flat + delta.flat * steps,
    });
  }

  // Fallback for complex multi-die formulas
  const repeated = Array.from({ length: steps }, () => deltaPerStep.trim()).join(' + ');
  return baseFormula.trim() ? `${baseFormula.trim()} + ${repeated}` : repeated;
}

/**
 * Exact PF2e auto-heightened rank for Cantrips, Focus spells, and Kineticist impulses: `ceil(level / 2)` (1..10).
 */
export function calculateAutoHeightenedRank(actorLevel: number): number {
  return Math.max(1, Math.min(10, Math.ceil(Math.max(1, Math.trunc(actorLevel)) / 2)));
}

/**
 * Computes heightened damage, healing, area, targets, and duration for any PF2e spell cast at `castRank`.
 */
export function heightenSpell(
  spell: SpellDefinitionInput,
  requestedRank?: number,
  actorLevel = 1,
): HeightenedSpellResult {
  const autoRank =
    spell.isCantrip || spell.isFocus ? calculateAutoHeightenedRank(actorLevel) : spell.baseRank;
  const castRank = Math.max(spell.baseRank, Math.min(10, Math.trunc(requestedRank ?? autoRank)));

  let damageFormula = spell.damageFormula ?? '';
  let healingFormula = spell.healingFormula ?? '';
  let area = spell.area ? { ...spell.area } : null;
  let targets = spell.targets ?? '';
  let duration = spell.duration ?? '';
  const notes: string[] = [];
  let steps = 0;

  const h = spell.heightening;
  if (h && castRank > spell.baseRank) {
    if (h.type === 'interval') {
      const interval = Math.max(1, Math.trunc(h.interval));
      steps = Math.floor((castRank - spell.baseRank) / interval);
      if (steps > 0) {
        if (h.damageDelta) {
          damageFormula = scaleFormulaBySteps(damageFormula, h.damageDelta, steps);
        }
        if (h.healingDelta) {
          healingFormula = scaleFormulaBySteps(healingFormula, h.healingDelta, steps);
        }
        if (h.areaDeltaFt && area) {
          area = { ...area, value: area.value + h.areaDeltaFt * steps };
        }
        if (h.targetsDelta) {
          notes.push(`+${h.targetsDelta * steps} к числу целей`);
        }
      }
    } else if (h.type === 'fixed') {
      const applicableRanks = Object.keys(h.levels)
        .map(Number)
        .filter((r) => Number.isFinite(r) && r <= castRank && r > spell.baseRank)
        .sort((a, b) => a - b);

      steps = applicableRanks.length;
      for (const r of applicableRanks) {
        const entry = h.levels[r]!;
        if (entry.damageFormula) damageFormula = entry.damageFormula;
        if (entry.healingFormula) healingFormula = entry.healingFormula;
        if (entry.targets) targets = entry.targets;
        if (entry.areaFt !== undefined && area) area = { ...area, value: entry.areaFt };
        if (entry.duration) duration = entry.duration;
        if (entry.notes) notes.push(entry.notes);
      }
    }
  }

  return {
    spellId: spell.id,
    name: spell.name,
    baseRank: spell.baseRank,
    castRank,
    heightenSteps: steps,
    damageFormula,
    damageType: spell.damageType ?? null,
    healingFormula,
    area,
    targets,
    duration,
    notes,
  };
}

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
  extraAttackModifiers?: readonly Pf2eModifierInput[];
  extraDcModifiers?: readonly Pf2eModifierInput[];
  rollOptions?: ReadonlySet<string>;
}): SpellcastingStatistics {
  const profBonus = calculateProficiencyBonus(input.actorLevel, input.proficiencyRank, {
    proficiencyWithoutLevel: input.proficiencyWithoutLevel,
  });
  const opts = input.rollOptions ?? new Set<string>();

  const baseMods: Pf2eModifierInput[] = [
    {
      slug: `ability-${input.attribute}`,
      label: ATTRIBUTE_LABELS[input.attribute].ru,
      labelRu: ATTRIBUTE_LABELS[input.attribute].ru,
      labelEn: ATTRIBUTE_LABELS[input.attribute].en,
      type: 'ability',
      ability: input.attribute,
      modifier: input.attributeMod,
    },
    {
      slug: `proficiency-spellcasting-${input.tradition}`,
      label: PROFICIENCY_RANK_LABELS[input.proficiencyRank].ru,
      labelRu: PROFICIENCY_RANK_LABELS[input.proficiencyRank].ru,
      labelEn: PROFICIENCY_RANK_LABELS[input.proficiencyRank].en,
      type: 'proficiency',
      modifier: profBonus,
    },
  ];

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
  };
}
