import type { TokenHudViewerContext } from '@delve/sdk';
import type { ActorDocument } from '@delve/shared';
import type {
  CharacterDerivedData,
  FamiliarDerivedData,
  NpcDerivedData,
} from '../actors/index.js';
import { SAVE_LABELS, SKILL_DEFINITIONS, type SaveType, type SkillSlug } from '../constants/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import { num, rec, type HudLocale } from './shared.js';

export interface HudStatistic {
  readonly slug: string;
  readonly mod: number;
  /** Proficiency rank 0..4, or `null` for actors without ranks. */
  readonly rank: number | null;
  readonly label: string;
  /** Where the modifier comes from; a familiar has bare numbers only. */
  readonly report?: RollInspectionReport;
}

const isSave = (slug: string): slug is SaveType => slug in SAVE_LABELS;

/** Resolves perception, saves, skills and lores of a PREPARED actor (`Actor#getStatistic`). */
export function getStatistic(
  actor: ActorDocument,
  slug: string,
  locale: HudLocale,
): HudStatistic | null {
  const ru = locale === 'ru';
  const derived = actor.system.derived;
  if (!derived) return null;
  const def = SKILL_DEFINITIONS[slug as SkillSlug] as { ru: string; en: string; attribute: string } | undefined;
  const label = isSave(slug)
    ? ru
      ? SAVE_LABELS[slug].ru
      : SAVE_LABELS[slug].en
    : slug === 'perception'
      ? ru
        ? 'Внимание'
        : 'Perception'
      : def
        ? ru
          ? def.ru
          : def.en
        : slug;

  if (actor.type === 'character') {
    const d = derived as CharacterDerivedData;
    const profs = rec(actor.system.proficiencies);
    if (slug === 'perception') {
      return {
        slug,
        mod: d.perception.totalModifier,
        rank: num(profs.perception, 1),
        label,
        report: d.perception,
      };
    }
    if (isSave(slug)) {
      return {
        slug,
        mod: d.saves[slug].totalModifier,
        rank: num(rec(profs.saves)[slug], 1),
        label,
        report: d.saves[slug],
      };
    }
    const lore = d.loreSkills.find((l) => l.slug === slug);
    if (lore) {
      return {
        slug,
        mod: lore.totalModifier,
        rank: num(lore.rank, 1),
        label: ru ? lore.labelRu : lore.labelEn,
        report: lore.inspector,
      };
    }
    const skill = d.skills[slug as SkillSlug] as CharacterDerivedData['skills'][SkillSlug] | undefined;
    if (!skill) return null;
    return {
      slug,
      mod: skill.totalModifier,
      rank: num(skill.rank, num(rec(profs.skills)[slug])),
      label,
      report: skill.inspector,
    };
  }

  if (actor.type === 'npc') {
    const d = derived as NpcDerivedData;
    if (slug === 'perception') return { slug, mod: d.perception.totalModifier, rank: null, label, report: d.perception };
    if (isSave(slug)) {
      return { slug, mod: d.saves[slug].totalModifier, rank: null, label, report: d.saves[slug] };
    }
    const skill = d.skills[slug];
    if (skill) {
      return {
        slug,
        mod: skill.totalModifier,
        rank: null,
        label: def ? label : skill.label || slug,
        report: skill,
      };
    }
    // Untrained NPC skills fall back to the bare attribute modifier, as in Foundry
    return def
      ? { slug, mod: num(rec(actor.system.abilities)[def.attribute]), rank: null, label }
      : null;
  }

  // A hazard or a vehicle has only the saves its entry names
  if (actor.type === 'hazard' || actor.type === 'vehicle') {
    const mod = isSave(slug) ? rec(rec(actor.system.attributes).saves)[slug] : undefined;
    return typeof mod === 'number' ? { slug, mod, rank: null, label } : null;
  }

  if (actor.type === 'familiar') {
    const d = derived as FamiliarDerivedData;
    if (slug === 'perception') return { slug, mod: d.perception, rank: null, label };
    if (isSave(slug)) return { slug, mod: d.saves[slug], rank: null, label };
    if (!def) return null;
    return { slug, mod: d.skills[slug as SkillSlug], rank: null, label };
  }
  return null;
}

/** Who sees a roll with the Secret trait (`check.ts`); the setting makes it an ordinary roll. */
export const secretRollMode = (viewer: TokenHudViewerContext): 'gmroll' | 'blindroll' | undefined =>
  viewer.getSetting?.('metagameSecretChecks') === true
    ? undefined
    : viewer.isGm
      ? 'gmroll'
      : 'blindroll';
