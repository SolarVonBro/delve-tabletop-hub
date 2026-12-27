import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { livePreparation } from '../actors/livePreparation.js';
import {
  MAGIC_TRADITION_LABELS,
  type AttributeSlug,
  type MagicTradition,
  type ProficiencyRank,
} from '../constants/index.js';
import { applyModifierAdjustments } from '../rules/elements/applySynthetics.js';
import type { SpecialStatisticEntry } from '../rules/elements/types.js';
import {
  buildRollOptions,
  collectBySelector,
  evaluatePredicate,
  inspectStatistic,
  modifierInputsOf,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import { computeSpellcastingStatistics } from './heightening.js';

/**
 * Spellcasting that scrolls and wands are used with and that has no entry on the sheet: what a rule gives
 * (`ItemSpellcasting`: a thaumaturge reads any scroll) and Trick Magic Item (`TrickMagicItemEntry`).
 */

export interface ItemCasting {
  readonly entryId: string;
  readonly name: { readonly ru: string; readonly en: string };
  /** `null`: the rule names none. */
  readonly tradition: MagicTradition | null;
  readonly attribute: AttributeSlug;
  readonly spellAttack: RollInspectionReport;
  readonly spellDC: RollInspectionReport;
  readonly counteract: RollInspectionReport;
}

type Derived = CharacterDerivedData | NpcDerivedData;

const derivedOf = (actor: ActorDocument): Derived | null =>
  actor.type === 'character' || actor.type === 'npc'
    ? ((actor.system.derived as Derived | undefined) ?? null)
    : null;

/** What the rules add to a statistic of the creature. */
const modifiersOf = (
  { domainModifiers, synthetics, rollOptions }: Derived,
  selector: string,
  attribute: AttributeSlug,
): Pf2eModifierInput[] =>
  applyModifierAdjustments(
    selector,
    collectBySelector(domainModifiers, selector, { attribute }),
    synthetics.modifierAdjustments,
    new Set(rollOptions),
  );

const isTradition = (value: string | null): value is MagicTradition =>
  value !== null && value in MAGIC_TRADITION_LABELS;

const isSame = (a: Pf2eModifierInput, b: Pf2eModifierInput): boolean =>
  a.slug === b.slug && a.type === b.type && a.modifier === b.modifier && a.label === b.label;

/** What the statistic consists of before anything is known about spells. */
interface Base {
  readonly attribute: AttributeSlug;
  readonly check: readonly Pf2eModifierInput[];
  readonly dc: readonly Pf2eModifierInput[];
  readonly counteract: readonly Pf2eModifierInput[];
}

function baseOf(actor: ActorDocument, special: SpecialStatisticEntry): Base | null {
  const derived = derivedOf(actor)!;
  const own = special.attribute;
  if (actor.type === 'npc') {
    const { mod, check, dc } = special.baseModifier ?? {};
    const { adjustmentDeltas, adjustment } = derived as NpcDerivedData;
    const delta = adjustmentDeltas.statDelta;
    const parts = (value: number): Pf2eModifierInput[] => [
      {
        slug: 'base',
        label: 'Модификатор',
        labelRu: 'Модификатор',
        labelEn: 'Modifier',
        type: 'untyped',
        modifier: value,
      },
      ...(delta === 0
        ? []
        : [
            {
              slug: `npc-template-${adjustment}`,
              label: delta > 0 ? 'Шаблон: Элитный' : 'Шаблон: Слабый',
              labelRu: delta > 0 ? 'Шаблон: Элитный' : 'Шаблон: Слабый',
              labelEn: delta > 0 ? 'Elite Adjustment' : 'Weak Adjustment',
              type: 'untyped' as const,
              modifier: delta,
            },
          ]),
    ];
    const attack = parts((mod ?? 0) + (check ?? 0));
    return {
      attribute: own ?? 'cha',
      check: attack,
      dc: parts((mod ?? 0) + (dc === undefined ? 0 : dc - 10)),
      // A creature has no proficiency of its own: its attack modifier counts
      counteract: attack,
    };
  }
  const { classDCs, skills } = derived as CharacterDerivedData;
  const classDc = classDCs.find((it) => it.slug === special.extends);
  const report =
    classDc?.report ??
    Object.entries(skills).find(([slug]) => slug === special.extends)?.[1].inspector;
  if (!report) return null;
  const parts = modifierInputsOf(report);
  return {
    attribute: own ?? classDc?.attribute ?? parts.find((it) => it.ability)?.ability ?? 'cha',
    check: parts,
    dc: parts,
    counteract: parts.filter((it) => it.type === 'ability' || it.type === 'proficiency'),
  };
}

function ruleCasting(actor: ActorDocument, special: SpecialStatisticEntry): ItemCasting | null {
  const derived = derivedOf(actor);
  const base = derived && baseOf(actor, special);
  if (!derived || !base) return null;
  const report = (
    selector: string,
    parts: readonly Pf2eModifierInput[],
    baseValue?: number,
  ): RollInspectionReport => {
    // What changes every check is in the statistic already
    const more = modifiersOf(derived, selector, base.attribute).filter(
      (mod) => !parts.some((part) => isSame(part, mod)),
    );
    return inspectStatistic(
      selector,
      special.labelRu,
      [...parts, ...more],
      derived.rollOptions,
      baseValue === undefined ? {} : { baseValue },
    );
  };
  const tradition = special.itemCasting?.tradition ?? null;
  return {
    entryId: special.slug,
    name: { ru: special.labelRu, en: special.labelEn },
    tradition: isTradition(tradition) ? tradition : null,
    attribute: base.attribute,
    spellAttack: report('spell-attack-roll', base.check),
    spellDC: report('spell-dc', base.dc, 10),
    counteract: report('counteract', base.counteract),
  };
}

const spellOptions = (spell: ItemDocument): string[] =>
  [...buildRollOptions({ item: spell })].map((option) => option.replace(/^item:/, 'spell:'));

/** What the rules let the creature cast the spell of this item with. */
export function ruleCastingsFor(
  actor: ActorDocument,
  spell: ItemDocument,
  origin: ItemDocument,
): ItemCasting[] {
  const derived = derivedOf(actor);
  const specials = derived?.synthetics.specialStatistics.filter((it) => it.itemCasting) ?? [];
  if (!derived || specials.length === 0) return [];
  const options = new Set([
    ...derived.rollOptions,
    ...buildRollOptions({ item: origin }),
    ...spellOptions(spell),
  ]);
  return specials
    .filter((it) => evaluatePredicate(it.itemCasting!.predicate, options))
    .flatMap((it) => ruleCasting(actor, it) ?? []);
}

/** The tradition whose items each skill tricks. */
export const TRICK_SKILLS = {
  arcana: 'arcane',
  nature: 'primal',
  occultism: 'occult',
  religion: 'divine',
} as const satisfies Record<string, MagicTradition>;
export type TrickSkill = keyof typeof TRICK_SKILLS;

const TRICK_PREFIX = 'trick-';
export const TRICK_MAGIC_ITEM = {
  slug: 'trick-magic-item',
  ru: 'Обман магического предмета',
  en: 'Trick Magic Item',
} as const;

export const isTrickSkill = (value: unknown): value is TrickSkill =>
  typeof value === 'string' && value in TRICK_SKILLS;
export const trickEntryId = (skill: TrickSkill): string => `${TRICK_PREFIX}${skill}`;

/** Without spells of its own the character tricks the item with the best of three attributes. */
export function trickCasting(actor: ActorDocument, skill: TrickSkill): ItemCasting | null {
  const derived = derivedOf(actor);
  if (!derived || actor.type !== 'character') return null;
  const { abilities, level, skills, baseSpellcasting, rollOptions } =
    derived as CharacterDerivedData;
  const attribute = (['int', 'wis', 'cha'] as const).reduce((best, next) =>
    abilities[next] > abilities[best] ? next : best,
  );
  const tradition = TRICK_SKILLS[skill];
  const skillRank = skills[skill].rank;
  // Casters use their own spellcasting proficiency, others fall back on the skill
  const rank = Math.max(
    baseSpellcasting.rank,
    skillRank >= 4 ? 2 : skillRank === 3 ? 1 : 0,
  ) as ProficiencyRank;
  const { spellAttack, spellDC, counteract } = computeSpellcastingStatistics({
    entryId: trickEntryId(skill),
    name: TRICK_MAGIC_ITEM.ru,
    tradition,
    preparedType: 'items',
    attribute,
    attributeMod: abilities[attribute],
    proficiencyRank: rank,
    actorLevel: level,
    proficiencyWithoutLevel: livePreparation().proficiencyWithoutLevel,
    untrainedAddsLevel: true,
    extraAttackModifiers: modifiersOf(derived, 'spell-attack-roll', attribute),
    extraDcModifiers: modifiersOf(derived, 'spell-dc', attribute),
    extraCounteractModifiers: modifiersOf(derived, 'counteract', attribute),
    rollOptions: new Set(rollOptions),
  });
  return {
    entryId: trickEntryId(skill),
    name: TRICK_MAGIC_ITEM,
    tradition,
    attribute,
    spellAttack,
    spellDC,
    counteract,
  };
}

/** Spellcasting without an entry by the id that a chat card remembers. */
export function itemCastingById(
  actor: ActorDocument,
  id: string | null | undefined,
): ItemCasting | null {
  if (!id) return null;
  const skill = id.startsWith(TRICK_PREFIX) ? id.slice(TRICK_PREFIX.length) : '';
  if (isTrickSkill(skill)) return trickCasting(actor, skill);
  const special = derivedOf(actor)?.synthetics.specialStatistics.find(
    (it) => it.slug === id && it.itemCasting,
  );
  return special ? ruleCasting(actor, special) : null;
}
