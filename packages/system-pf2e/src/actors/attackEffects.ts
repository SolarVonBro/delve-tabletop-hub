import type { ActorDocument, ItemDocument } from '@delve/shared';
import { slugifyPf2e } from '../constants/index.js';

/** What a hit of a monster does besides damage: "plus Grab" (`attackEffects` of `foundryvtt/pf2e`). */

type Locale = 'ru' | 'en';

const NAMES: Readonly<Record<string, Readonly<Record<Locale, string>>>> = {
  grab: { ru: 'Хватка', en: 'Grab' },
  'improved-grab': { ru: 'Улучшенная хватка', en: 'Improved Grab' },
  constrict: { ru: 'Сдавливание', en: 'Constrict' },
  'greater-constrict': { ru: 'Улучшенное сдавливание', en: 'Greater Constrict' },
  knockdown: { ru: 'Нокдаун', en: 'Knockdown' },
  'improved-knockdown': { ru: 'Улучшенный нокдаун', en: 'Improved Knockdown' },
  push: { ru: 'Отталкивание', en: 'Push' },
  'improved-push': { ru: 'Улучшенное отталкивание', en: 'Improved Push' },
  trip: { ru: 'Сбивание с ног', en: 'Trip' },
};

/** What an attack can do: the usual effects, and abilities and consumables of the creature itself. */
export function attackEffectOptions(
  actor: ActorDocument | null,
  locale: Locale,
): { readonly value: string; readonly label: string }[] {
  const names = new Map(Object.entries(NAMES).map(([slug, name]) => [slug, name[locale]]));
  for (const { type, name, system } of actor?.items ?? []) {
    if (type !== 'action' && type !== 'consumable') continue;
    const slug = String(system.slug || '') || slugifyPf2e(name);
    if (!names.has(slug)) names.set(slug, name);
  }
  return [...names].map(([value, label]) => ({ value, label }));
}

/** The effect is an ability of the creature itself. */
export function attackEffectItem(actor: ActorDocument, effect: string): ItemDocument | undefined {
  const slug = slugifyPf2e(effect);
  return actor.items.find(
    (it) => it.type !== 'melee' && (String(it.system.slug || '') || slugifyPf2e(it.name)) === slug,
  );
}

export const attackEffectName = (actor: ActorDocument, effect: string, locale: Locale): string =>
  NAMES[slugifyPf2e(effect)]?.[locale] ?? attackEffectItem(actor, effect)?.name ?? effect;

/** The check that the effect lets the creature make against the one it hit. */
const CHECKS: Readonly<Record<string, string>> = {
  grab: 'grapple',
  'improved-grab': 'grapple',
  knockdown: 'trip',
  'improved-knockdown': 'trip',
  trip: 'trip',
  push: 'shove',
  'improved-push': 'shove',
};

/** Action of the HUD behind the effect: its check, or its text. */
export function attackEffectAction(actor: ActorDocument, effect: string): string {
  const slug = slugifyPf2e(effect);
  const check = CHECKS[slug];
  if (check) return `act-link:${check}`;
  const own = attackEffectItem(actor, effect);
  return own ? `item-to-chat:${own.id}` : `action-to-chat:${slug}`;
}
