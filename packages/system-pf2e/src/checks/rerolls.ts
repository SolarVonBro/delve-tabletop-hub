import type { ActorDocument } from '@delve/shared';
import type {
  RerollPayment,
  RerollPaymentInput,
  RerollResource,
  RerollResourceInput,
  SheetModifierEntry,
} from '@delve/sdk';
import { levelOf } from './context.js';

/**
 * Hero Points and Mythic Points of a character (`CharacterPF2e#prepareBaseData`) and what they buy: the
 * same check once more. A character with a mythic calling has Mythic Points instead of Hero Points.
 */

type Settings = ((key: string) => unknown) | undefined;
export type PointSlug = 'hero-points' | 'mythic-points';

export interface PointPool {
  readonly slug: PointSlug;
  readonly value: number;
  readonly max: number;
}

const FIELDS = { 'hero-points': 'heroPoints', 'mythic-points': 'mythicPoints' } as const;
/** Every character starts a session with one Hero Point. */
const INITIAL = { 'hero-points': 1, 'mythic-points': 0 } as const;

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export const isMythic = (actor: ActorDocument, getSetting: Settings): boolean =>
  ['enabled', 'variant-tiers'].includes(String(getSetting?.('mythic'))) &&
  actor.items.some((item) => item.type === 'feat' && item.system.category === 'calling');

export function pointsOf(actor: ActorDocument, slug: PointSlug, getSetting: Settings): PointPool {
  const max =
    actor.type === 'character' && isMythic(actor, getSetting) === (slug === 'mythic-points')
      ? 3
      : 0;
  const stored = Number(rec(rec(actor.system.attributes)[FIELDS[slug]]).value ?? INITIAL[slug]);
  return { slug, max, value: Math.max(0, Math.min(max, Math.trunc(stored) || 0)) };
}

/** The points shown in the header of the sheet and in the panel. */
export const headerPoints = (actor: ActorDocument, getSetting: Settings): PointPool =>
  pointsOf(actor, isMythic(actor, getSetting) ? 'mythic-points' : 'hero-points', getSetting);

/** `attributes` with another number of points. */
export const withPoints = (
  attributes: unknown,
  { slug, max }: Pick<PointPool, 'slug' | 'max'>,
  value: number,
): Record<string, unknown> => ({
  ...rec(attributes),
  [FIELDS[slug]]: {
    ...rec(rec(attributes)[FIELDS[slug]]),
    value: Math.max(0, Math.min(max, Math.trunc(value))),
    max,
  },
});

/** The master pays for a familiar. */
const payerOf = ({ actor, actorOf }: RerollResourceInput): ActorDocument | null => {
  if (actor.type !== 'familiar') return actor;
  const masterId = rec(actor.system.master).id;
  return typeof masterId === 'string' ? actorOf(masterId) : null;
};

const TEXTS = {
  'hero-points': {
    icon: 'sparkles',
    ru: {
      name: 'Очки Героя',
      label: 'Перебросить, потратив Очко Героя',
      button: 'Переброс (ОГ)',
      spent: 'Переброшено за Очко Героя',
    },
    en: {
      name: 'Hero Points',
      label: 'Reroll using a Hero Point',
      button: 'Reroll (HP)',
      spent: 'Rerolled using a Hero Point',
    },
  },
  'mythic-points': {
    icon: 'flame',
    ru: {
      name: 'Мифические очки',
      label: 'Перебросить, потратив Мифическое очко',
      button: 'Переброс (МО)',
      spent: 'Переброшено за Мифическое очко',
    },
    en: {
      name: 'Mythic Points',
      label: 'Reroll using a Mythic Point',
      button: 'Reroll (MP)',
      spent: 'Rerolled using a Mythic Point',
    },
  },
} as const;

export const pointTexts = (
  slug: PointSlug,
  locale: 'ru' | 'en',
): { icon: string; name: string } => ({
  icon: TEXTS[slug].icon,
  name: TEXTS[slug][locale].name,
});

export function rerollResources(input: RerollResourceInput): RerollResource[] {
  const payer = payerOf(input);
  if (payer?.type !== 'character') return [];
  return (
    (['hero-points', 'mythic-points'] as const)
      // Mythic Points of the master are of no use to a familiar
      .filter((slug) => slug === 'hero-points' || payer === input.actor)
      .filter((slug) => pointsOf(payer, slug, input.getSetting).value > 0)
      .map((slug) => {
        const { label, button, spent } = TEXTS[slug][input.locale];
        return { id: slug, icon: TEXTS[slug].icon, label, button, spent, payerId: payer.id };
      })
  );
}

export function payReroll(input: RerollPaymentInput): RerollPayment | null {
  const { payer, resource, getSetting } = input;
  if (resource !== 'hero-points' && resource !== 'mythic-points') return null;
  const pool = pointsOf(payer, resource, getSetting);
  if (pool.value < 1) return null;
  const system = {
    ...structuredClone(payer.system),
    attributes: withPoints(payer.system.attributes, pool, pool.value - 1),
  };
  if (resource === 'hero-points') return { system };
  const mythic = withMythicProficiency(input);
  return mythic && { system, ...mythic };
}

/** A Mythic Point counts the check with mythic proficiency: 10 and the level. */
function withMythicProficiency({
  actor,
  modifiers,
  locale,
  getSetting,
}: RerollPaymentInput): Pick<RerollPayment, 'modifiers' | 'bonus'> | null {
  const at = modifiers.findIndex(
    (m) => m.type === 'proficiency' && m.enabled !== false && !m.suppressed,
  );
  const old = modifiers[at];
  if (!old) return null;
  const value = 10 + (getSetting?.('proficiencyWithoutLevel') === true ? 0 : levelOf(actor));
  const mythic: SheetModifierEntry = {
    slug: old.slug,
    label: locale === 'ru' ? 'Мифический' : 'Mythic',
    type: 'proficiency',
    modifier: value,
  };
  return {
    modifiers: modifiers.flatMap((m, i) =>
      i === at ? [{ ...m, suppressed: true, replaced: true }, mythic] : m,
    ),
    bonus: value - old.modifier,
  };
}
