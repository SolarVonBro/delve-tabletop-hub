import type { ActorDocument, ItemDocument } from '@delve/shared';
import {
  SKILL_SLUGS,
  isCoreSkillSlug,
  slugifyLoreSkill,
  type AttributeSlug,
  type ProficiencyRank,
  type SkillSlug,
} from '../constants/index.js';
import {
  applyAttributeBoosts,
  preparePf2eActor,
  type Pf2ePrepareOptions,
} from '../actors/index.js';
import type { Pf2eBilingualCompendium, Pf2eCompendiumEntry } from '../compendium/index.js';
import {
  createPf2eActor,
  createPf2eItem,
  type AncestrySystemData,
  type BackgroundSystemData,
  type ClassSystemData,
} from '../schemas/index.js';
import {
  calculateProgressionSlotsForLevel,
  mergeDualClassProfiles,
  type Pf2eVariantRuleFlags,
} from '../variants/index.js';

/**
 * Step-by-Step PF2e Remaster Character Creation & Level-Up Wizard (Levels 1–20):
 * - Applies Ancestry, Heritage, Background, Class (or Dual Class), ABC + Free Boosts + Level Boosts.
 * - Validates Feat prerequisites (`level`, `skill:rank`, `attribute>=N`, `feat:slug`).
 * - Respects Variant Rules (`Free Archetype`, `Ancestry Paragon`, `Dual Class`, `Gradual Ability Boosts`, `Stamina`, `ABP`, `PWL`).
 * - Produces a fully prepared `ActorDocument` + structured validation issues and remaining slot counters.
 */

export interface LevelUpStepInput {
  readonly level: number;
  readonly attributeBoosts?: readonly AttributeSlug[];
  readonly skillIncreases?: readonly SkillSlug[];
  readonly featSlugs?: readonly string[];
}

export interface CharacterBuildPlan {
  readonly name: string;
  readonly level: number;
  readonly ancestrySlug: string;
  readonly heritageSlug?: string;
  readonly backgroundSlug: string;
  readonly classSlug: string;
  readonly dualClassSlug?: string;
  readonly keyAttribute: AttributeSlug;
  readonly deitySlug?: string;
  /** Chosen attribute boosts at Step 1 (Ancestry). */
  readonly ancestryBoosts: readonly AttributeSlug[];
  /** Chosen attribute boosts at Step 2 (Background). */
  readonly backgroundBoosts: readonly AttributeSlug[];
  /** 4 distinct free attribute boosts at Level 1. */
  readonly freeLevel1Boosts: readonly AttributeSlug[];
  /** Initial trained skills selected from Class + INT. */
  readonly initialTrainedSkills?: readonly SkillSlug[];
  /** Feat slugs taken at Level 1. */
  readonly level1FeatSlugs?: readonly string[];
  /** Level-by-level progression steps (2..level). */
  readonly levelSteps?: readonly LevelUpStepInput[];
  /** Starting equipment item slugs. */
  readonly startingEquipmentSlugs?: readonly string[];
  readonly locale?: 'ru' | 'en';
}

export interface BuildValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly step: string;
  readonly messageRu: string;
  readonly messageEn: string;
}

export interface BuiltCharacterResult {
  readonly actor: ActorDocument;
  readonly valid: boolean;
  readonly issues: readonly BuildValidationIssue[];
  readonly totalFeatSlotsExpected: {
    readonly ancestry: number;
    readonly class: number;
    readonly archetype: number;
    readonly skill: number;
    readonly general: number;
  };
}

/**
 * Validates structured PF2e prerequisites on a feat (e.g. `"athletics:1"`, `"athletics:4"`, `"str:2"`, `"feat:power-attack"`).
 */
export function validateFeatPrerequisites(
  feat: Pf2eCompendiumEntry,
  context: {
    level: number;
    abilities: Readonly<Record<AttributeSlug, number>>;
    skills: Readonly<Record<SkillSlug, ProficiencyRank>>;
    takenFeatSlugs: ReadonlySet<string>;
  },
): BuildValidationIssue[] {
  const issues: BuildValidationIssue[] = [];
  if (feat.level > context.level) {
    issues.push({
      severity: 'error',
      step: 'feats',
      messageRu: `Черта «${feat.nameRu}» требует ${feat.level}-й уровень (у персонажа ${context.level}-й).`,
      messageEn: `Feat "${feat.nameEn}" requires level ${feat.level} (character is level ${context.level}).`,
    });
  }

  const prereqs = Array.isArray(feat.system.prerequisites)
    ? (feat.system.prerequisites as string[])
    : [];

  for (const raw of prereqs) {
    const [kind, val] = raw.split(':');
    if (!kind || !val) continue;
    const key = kind.trim().toLowerCase();
    const numVal = Number(val);

    if (isCoreSkillSlug(key) && Number.isFinite(numVal)) {
      if ((context.skills[key] ?? 0) < numVal) {
        issues.push({
          severity: 'error',
          step: 'feats',
          messageRu: `Черта «${feat.nameRu}» требует ранг ${numVal} в навыке ${key}.`,
          messageEn: `Feat "${feat.nameEn}" requires proficiency rank ${numVal} in ${key}.`,
        });
      }
    } else if (key in context.abilities && Number.isFinite(numVal)) {
      if (context.abilities[key as AttributeSlug] < numVal) {
        issues.push({
          severity: 'error',
          step: 'feats',
          messageRu: `Черта «${feat.nameRu}» требует ${key.toUpperCase()} >= +${numVal}.`,
          messageEn: `Feat "${feat.nameEn}" requires ${key.toUpperCase()} >= +${numVal}.`,
        });
      }
    } else if (key === 'feat') {
      if (!context.takenFeatSlugs.has(val.trim().toLowerCase())) {
        issues.push({
          severity: 'error',
          step: 'feats',
          messageRu: `Черта «${feat.nameRu}» требует предварительно взять черту «${val}».`,
          messageEn: `Feat "${feat.nameEn}" requires prerequisite feat "${val}".`,
        });
      }
    }
  }

  return issues;
}

/**
 * Builds and validates a complete Level 1–20 PF2e Remaster character from a step-by-step plan.
 */
export function buildCharacterFromPlan(
  plan: CharacterBuildPlan,
  compendium: Pf2eBilingualCompendium,
  variants: Pf2eVariantRuleFlags = {},
): BuiltCharacterResult {
  const issues: BuildValidationIssue[] = [];
  const locale = plan.locale ?? 'ru';
  const targetLevel = Math.max(1, Math.min(20, Math.trunc(plan.level)));

  const items: ItemDocument[] = [];
  const takenFeatSlugs = new Set<string>();

  const instantiateItem = (
    slug: string,
    cat?: Pf2eCompendiumEntry['category'],
  ): {
    entry: Pf2eCompendiumEntry | null;
    doc: ItemDocument | null;
  } => {
    const entry = compendium.getBySlug(slug, cat);
    if (!entry || entry.documentType !== 'Item') return { entry: null, doc: null };
    return { entry, doc: compendium.instantiateDocument(entry, locale) as ItemDocument };
  };

  // Step 1: Ancestry & Heritage
  const { entry: ancEntry, doc: ancDoc } = instantiateItem(plan.ancestrySlug, 'ancestry');
  if (ancDoc) items.push(ancDoc);
  else {
    issues.push({
      severity: 'error',
      step: 'ancestry',
      messageRu: `Родословная "${plan.ancestrySlug}" не найдена в компендиуме.`,
      messageEn: `Ancestry "${plan.ancestrySlug}" not found in compendium.`,
    });
  }
  const ancSys = (ancDoc?.system as unknown as AncestrySystemData | undefined) ?? null;

  if (plan.heritageSlug) {
    const { doc: herDoc } = instantiateItem(plan.heritageSlug, 'heritage');
    if (herDoc) items.push(herDoc);
  }

  // Step 2: Background
  const { doc: bgDoc } = instantiateItem(plan.backgroundSlug, 'background');
  if (bgDoc) items.push(bgDoc);
  else {
    issues.push({
      severity: 'error',
      step: 'background',
      messageRu: `Предыстория "${plan.backgroundSlug}" не найдена в компендиуме.`,
      messageEn: `Background "${plan.backgroundSlug}" not found in compendium.`,
    });
  }
  const bgSys = (bgDoc?.system as unknown as BackgroundSystemData | undefined) ?? null;

  // Step 3: Class (+ optional Dual Class)
  const { doc: clsDoc } = instantiateItem(plan.classSlug, 'class');
  if (clsDoc) items.push(clsDoc);
  else {
    issues.push({
      severity: 'error',
      step: 'class',
      messageRu: `Класс "${plan.classSlug}" не найден в компендиуме.`,
      messageEn: `Class "${plan.classSlug}" not found in compendium.`,
    });
  }
  const primaryClass = (clsDoc?.system as unknown as ClassSystemData | undefined) ?? null;

  let secondaryClass: ClassSystemData | null = null;
  if (variants.dualClass && plan.dualClassSlug) {
    const { doc: cls2Doc } = instantiateItem(plan.dualClassSlug, 'class');
    if (cls2Doc) {
      items.push(cls2Doc);
      secondaryClass = cls2Doc.system as unknown as ClassSystemData;
    }
  }

  const effectiveClass =
    primaryClass && secondaryClass
      ? mergeDualClassProfiles(primaryClass, secondaryClass)
      : primaryClass;

  // Step 4 & 5 & 6: Chronological Level-by-Level Progression (Level 1 -> targetLevel)
  // Evaluates boosts, skill rank caps (Expert lv 3, Master lv 7, Legendary lv 15),
  // and feat prerequisites strictly at the exact level each feat is selected!
  if (new Set(plan.freeLevel1Boosts).size !== plan.freeLevel1Boosts.length) {
    issues.push({
      severity: 'error',
      step: 'attributes',
      messageRu:
        '4 свободных повышения характеристик на 1-м уровне должны быть в разных характеристиках.',
      messageEn: 'The 4 free attribute boosts at level 1 must apply to distinct attributes.',
    });
  }

  const cumulativeBoosts: AttributeSlug[] = [
    ...plan.ancestryBoosts,
    ...plan.backgroundBoosts,
    plan.keyAttribute,
    ...plan.freeLevel1Boosts,
  ];
  const ancestryFlaws = ancSys?.flaws ?? [];
  let abilities = applyAttributeBoosts(cumulativeBoosts, ancestryFlaws).modifiers;

  const skills = {} as Record<SkillSlug, ProficiencyRank>;
  for (const slug of SKILL_SLUGS) skills[slug] = 0;

  for (const s of bgSys?.trainedSkills ?? []) {
    if (isCoreSkillSlug(s)) skills[s] = Math.max(skills[s], 1) as ProficiencyRank;
  }
  for (const s of plan.initialTrainedSkills ?? []) {
    skills[s] = Math.max(skills[s], 1) as ProficiencyRank;
  }
  if (bgSys?.trainedLore) {
    items.push(
      createPf2eItem('lore', bgSys.trainedLore, {
        slug: slugifyLoreSkill(bgSys.trainedLore),
        proficient: 1,
      }),
    );
  }

  const addFeatSlug = (slug: string, atLevel: number): void => {
    const { entry, doc } = instantiateItem(slug, 'feat');
    if (!entry || !doc) {
      issues.push({
        severity: 'warning',
        step: `level-${atLevel}`,
        messageRu: `Черта "${slug}" не найдена в компендиуме.`,
        messageEn: `Feat "${slug}" not found in compendium.`,
      });
      return;
    }
    const preIssues = validateFeatPrerequisites(entry, {
      level: atLevel,
      abilities,
      skills,
      takenFeatSlugs,
    });
    issues.push(...preIssues);
    items.push(doc);
    takenFeatSlugs.add(entry.slug);
  };

  for (const fSlug of plan.level1FeatSlugs ?? []) addFeatSlug(fSlug, 1);

  const sortedSteps = [...(plan.levelSteps ?? [])]
    .filter((st) => st.level >= 2 && st.level <= targetLevel)
    .sort((a, b) => a.level - b.level);

  for (const step of sortedSteps) {
    if (step.attributeBoosts && step.attributeBoosts.length > 0) {
      if (new Set(step.attributeBoosts).size !== step.attributeBoosts.length) {
        issues.push({
          severity: 'error',
          step: `level-${step.level}`,
          messageRu: `Повышения характеристик на ${step.level}-м уровне не могут повторяться.`,
          messageEn: `Attribute boosts at level ${step.level} must be distinct.`,
        });
      }
      cumulativeBoosts.push(...step.attributeBoosts);
      abilities = applyAttributeBoosts(cumulativeBoosts, ancestryFlaws).modifiers;
    }

    const maxRankForLevel: ProficiencyRank =
      step.level >= 15 ? 4 : step.level >= 7 ? 3 : step.level >= 3 ? 2 : 1;
    for (const sk of step.skillIncreases ?? []) {
      const next = Math.min(4, skills[sk] + 1) as ProficiencyRank;
      if (next > maxRankForLevel) {
        issues.push({
          severity: 'error',
          step: `level-${step.level}`,
          messageRu: `На ${step.level}-м уровне нельзя повысить навык ${sk} выше ранга ${maxRankForLevel}.`,
          messageEn: `Cannot raise skill ${sk} above rank ${maxRankForLevel} at level ${step.level}.`,
        });
      } else {
        skills[sk] = next;
      }
    }

    for (const fSlug of step.featSlugs ?? []) addFeatSlug(fSlug, step.level);
  }

  // Deity & Starting Equipment
  if (plan.deitySlug) {
    const { doc: deityDoc } = instantiateItem(plan.deitySlug, 'deity');
    if (deityDoc) items.push(deityDoc);
  }
  for (const eqSlug of plan.startingEquipmentSlugs ?? []) {
    const { doc: eqDoc } = instantiateItem(eqSlug);
    if (eqDoc) {
      if (eqDoc.type === 'weapon' || eqDoc.type === 'armor' || eqDoc.type === 'shield') {
        eqDoc.system.equipped = true;
      }
      items.push(eqDoc);
    }
  }

  // Compute expected total feat slots across levels 1..targetLevel
  const totalSlots = { ancestry: 0, class: 0, archetype: 0, skill: 0, general: 0 };
  for (let lv = 1; lv <= targetLevel; lv++) {
    const s = calculateProgressionSlotsForLevel(lv, variants);
    totalSlots.ancestry += s.ancestryFeats;
    totalSlots.class += s.classFeats;
    totalSlots.archetype += s.archetypeFeats;
    totalSlots.skill += s.skillFeats;
    totalSlots.general += s.generalFeats;
  }

  const rawActor = createPf2eActor(
    'character',
    plan.name,
    {
      details: {
        level: targetLevel,
        xp: { value: 0, max: 1000 },
        keyAttribute: plan.keyAttribute,
        ancestryHp: ancSys?.hp ?? 8,
        classHp: effectiveClass?.hp ?? 8,
        languages: ancSys?.languages ? [...ancSys.languages] : ['common'],
        biography: '',
        deity: plan.deitySlug ?? '',
      },
      abilities,
      traits: {
        value: ancEntry?.traits ? [...ancEntry.traits] : ['humanoid'],
        rarity: ancEntry?.rarity ?? 'common',
        size: ancSys?.size ?? 'med',
      },
      attributes: {
        hp: { value: 999, temp: 0, flatBonus: 0 },
        sp: { value: 999, max: 0 },
        heroPoints: { value: 1, max: 3 },
        focusPoints: { value: 0, max: 0 },
        speed: { land: ancSys?.speed ?? 25, fly: 0, swim: 0, climb: 0, burrow: 0, notes: '' },
        initiativeStatistic: 'perception',
        iwr: { immunities: [], weaknesses: [], resistances: [] },
      },
      proficiencies: {
        perception: effectiveClass?.perception ?? 1,
        classDC: effectiveClass?.classDC ?? 1,
        saves: effectiveClass?.savingThrows ?? { fortitude: 1, reflex: 1, will: 1 },
        attacks: effectiveClass?.attacks ?? { unarmed: 1, simple: 1, martial: 1, advanced: 0 },
        defenses: effectiveClass?.defenses ?? { unarmored: 1, light: 1, medium: 0, heavy: 0 },
        skills,
      },
      senses: ancSys?.senses ? [...ancSys.senses] : [],
    },
    items,
  );

  const prepOpts: Pf2ePrepareOptions = {
    proficiencyWithoutLevel: variants.proficiencyWithoutLevel,
    automaticBonusProgression: variants.automaticBonusProgression,
    stamina: variants.stamina,
    dualClass: variants.dualClass,
  };
  const prepared = preparePf2eActor(rawActor, prepOpts);

  return {
    actor: prepared,
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    totalFeatSlotsExpected: totalSlots,
  };
}
