import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { Pf2eCompendiumEntry } from '../compendium/index.js';
import { SKILL_SLUGS } from '../constants/index.js';
import { buildEffectItems, isMadeFrom, type EffectBuildResult } from './effectInstance.js';

/**
 * "Effect: Follow The Expert" of `foundryvtt/pf2e` (`packs/pf2e/other-effects/effect-follow-the-expert.json`).
 * It is a rule of the game that every creature can use, so it does not depend on the built compendium.
 */
const SKILL_FLAG = 'followTheExpertSkill';
export const FOLLOW_RANK_FLAG = 'followTheExpertProficiency';
const SKILL_SELECTOR = `{item|flags.system.rulesSelections.${SKILL_FLAG}}`;

const FOLLOW_THE_EXPERT: Pf2eCompendiumEntry = {
  id: 'fvtt-VCSpuc3Tf3XWMkd3',
  slug: 'effect-follow-the-expert',
  documentType: 'Item',
  category: 'effect',
  nameEn: 'Effect: Follow The Expert',
  nameRu: 'Эффект: Следовать за экспертом',
  descEn:
    '<p>You can add your level as a proficiency bonus to the associated skill check, even if you’re untrained. Additionally, you gain a circumstance bonus to your skill check based on your ally’s proficiency.</p>',
  descRu:
    '<p>Вы добавляете свой уровень как бонус мастерства к связанной проверке навыка, даже если не обучены. Кроме того, вы получаете бонус обстоятельства к этой проверке, зависящий от мастерства союзника.</p>',
  level: 1,
  rarity: 'common',
  traits: [],
  source: 'Pathfinder Player Core',
  img: 'systems/pf2e/icons/spells/favorable-review.webp',
  rules: [
    {
      key: 'ChoiceSet',
      flag: SKILL_FLAG,
      choices: [
        ...SKILL_SLUGS.map((slug) => ({
          label: `PF2E.Skill.${slug.charAt(0).toUpperCase()}${slug.slice(1)}`,
          value: slug,
        })),
        { label: 'PF2E.SkillLore', value: 'lore' },
      ],
    },
    {
      key: 'ChoiceSet',
      flag: FOLLOW_RANK_FLAG,
      actorFlag: true,
      rollOption: 'follow-the-expert:proficiency:rank',
      choices: [2, 3, 4].map((rank) => ({ label: `PF2E.ProficiencyLevel${rank}`, value: rank })),
    },
    {
      key: 'FlatModifier',
      selector: SKILL_SELECTOR,
      slug: 'follow-the-expert-proficiency',
      type: 'proficiency',
      value: '@actor.level',
    },
    {
      key: 'FlatModifier',
      selector: SKILL_SELECTOR,
      slug: 'follow-the-expert-circumstance',
      type: 'circumstance',
      value: `@item.flags.system.rulesSelections.${FOLLOW_RANK_FLAG}`,
    },
  ],
  system: {
    level: 1,
    duration: { value: -1, unit: 'unlimited', expiry: 'turn-start', sustained: false },
    tokenIconShow: false,
  },
};

export const followEffectsOf = (actor: ActorDocument): ItemDocument[] =>
  actor.items.filter((it) => isMadeFrom(it, FOLLOW_THE_EXPERT));

export function followChoicesOf(effect: ItemDocument): Record<string, unknown> {
  const flags = effect.flags as { pf2e?: { rulesSelections?: Record<string, unknown> } };
  return { ...flags.pf2e?.rulesSelections };
}

/** `actor` needs derived data. Without both choices the answer is the next question. */
export function buildFollowTheExpert(
  actor: ActorDocument,
  locale: 'ru' | 'en',
  choices: Readonly<Record<string, unknown>>,
): EffectBuildResult {
  return buildEffectItems({
    entry: FOLLOW_THE_EXPERT,
    ref: 'Compendium.pf2e.other-effects.Item.Effect: Follow The Expert',
    actor,
    locale,
    choices,
  });
}
