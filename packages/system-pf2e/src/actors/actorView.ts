import type { ActorDocument, ActorView, ItemDocument } from '@delve/shared';
import {
  BIOGRAPHY_SECTIONS,
  CharacterSystemSchema,
  type BiographySection,
  type CharacterBiography,
} from '../schemas/actors.js';

const SECTION_FIELDS: Record<BiographySection, readonly (keyof CharacterBiography)[]> = {
  appearance: ['appearance'],
  backstory: ['backstory', 'birthPlace'],
  personality: ['attitude', 'beliefs', 'edicts', 'anathema', 'likes', 'dislikes', 'catchphrases'],
  campaign: ['campaignNotes', 'allies', 'enemies', 'organizations'],
};

/** Height and weight are told together with the appearance. */
const APPEARANCE_DETAILS = ['height', 'weight'] as const;

/** Shown on the effects tab; the rest of the items stays with the owner. */
const VISIBLE_EFFECTS = new Set(['effect', 'condition', 'affliction']);
const NAMED_ONLY = new Set(['ancestry', 'class']);

const isUnidentified = (item: ItemDocument): boolean => item.system.unidentified === true;

function withoutRules(item: ItemDocument): ItemDocument {
  const system = { ...item.system };
  delete system.rules;
  delete system.customModifiers;
  return { ...item, system };
}

/**
 * What a player who does not own the character receives. The sheet of `foundryvtt/pf2e` hides the
 * closed sections of a biography on the screen only; here the host does not send them at all.
 */
export function pf2eActorView(
  actor: ActorDocument,
  access: 'limited' | 'observer',
): ActorView | null {
  if (actor.type === 'npc' && access === 'limited') {
    // Players may trade with those who are not their enemies; a secret side stays a secret
    const { alliance } = (actor.system.details ?? {}) as { alliance?: unknown };
    const isSecret = actor.prototypeToken.disposition === 'secret';
    return alliance === undefined || isSecret
      ? null
      : { system: { details: { alliance } }, items: [] };
  }
  if (actor.type !== 'character') return null;
  const parsed = CharacterSystemSchema.safeParse(actor.system ?? {});
  if (!parsed.success) return access === 'limited' ? null : { system: {}, items: [] };
  const { details, conditions } = parsed.data;

  const { visibility } = details.biography;
  const open = BIOGRAPHY_SECTIONS.filter((section) => visibility[section]);
  const biography: Record<string, unknown> = { visibility };
  for (const field of open.flatMap((section) => SECTION_FIELDS[section])) {
    biography[field] = details.biography[field];
  }
  const looks = Object.fromEntries(
    APPEARANCE_DETAILS.map((key) => [key, visibility.appearance ? details[key] : '']),
  );

  if (access === 'observer') {
    return {
      system: { ...actor.system, details: { ...details, ...looks, biography } },
      items: actor.items,
    };
  }
  return {
    system: {
      details: {
        level: details.level,
        gender: details.gender,
        alliance: details.alliance,
        ...looks,
        biography,
      },
      conditions,
    },
    items: actor.items.flatMap((item) => {
      if (NAMED_ONLY.has(item.type)) return [{ ...item, system: {}, effects: [] }];
      return VISIBLE_EFFECTS.has(item.type) && !isUnidentified(item) ? [withoutRules(item)] : [];
    }),
  };
}
