import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import { applyDotPathChange } from '../rules/elements/index.js';
import { CONDITION_CATALOG, normalizeConditionSlug } from '../conditions/index.js';
import {
  craftingAbilities,
  missingResourceItems,
  restoreSlots,
  specialResources,
  temporaryItems,
  withResource,
  withoutThings,
} from '../crafting/index.js';
import {
  cloneActorSystem,
  num,
  rec,
  sysOf,
  text,
  withItemSystem,
  type HudLocale,
  type Raw,
} from './shared.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { focusPoolOf } from '../spells/index.js';
import { restoreDailySpells } from './spells.js';

export interface RestOutcome {
  /** Source data to write back, without anything prepared. */
  readonly system: Raw;
  readonly items: ItemDocument[];
  readonly hpRestored: number;
  /** What the night gave back, one line each. */
  readonly statements: readonly string[];
}

const isDaily = (per: unknown): boolean => !/week|month|year|^P\d+[WMY]/i.test(text(per));

/** Slots, uses or charges of a spell source are not full. */
function isSpent(item: ItemDocument): boolean {
  const sys = sysOf(item);
  const pools =
    item.type === 'spellcastingEntry' ? Object.values(rec(sys.slots)) : [sys.uses, sys.charges];
  return pools.map(rec).some((pool) => {
    const max = num(pool.max);
    const expended = Array.isArray(pool.expended) && pool.expended.some(Boolean);
    return expended || num(pool.value, max) < max;
  });
}

/** Feats that make a night heal more: Fast Recovery doubles it, a Hillock Halfling adds to it. */
function recoveryOf(derived: CharacterDerivedData): { multiplier: number; addend: number } {
  const hp = { recoveryMultiplier: 1, recoveryAddend: 0 };
  for (const change of derived.synthetics.activeEffectLikes) {
    const key = /^system\.attributes\.hp\.(recoveryMultiplier|recoveryAddend)$/.exec(
      change.path,
    )?.[1];
    if (key) applyDotPathChange(hp, key, change.mode, change.value);
  }
  return { multiplier: num(hp.recoveryMultiplier, 1), addend: num(hp.recoveryAddend) };
}

/**
 * Loads what the night brings back from the compendium (versatile vials); `null` when nothing has to be
 * loaded. Without it such things do not come back.
 */
export function loadForRest(actor: ActorDocument): Promise<void> | null {
  const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
  const missing = missingResourceItems(specialResources(prepared, 'en'), actor.items);
  return missing.length > 0 ? pf2eEffectLibrary.load(missing) : null;
}

/** Rest for the Night (`scripts/macros/rest-for-the-night.ts`) for the HUD and the sheets alike. */
export function restForTheNight(actor: ActorDocument, locale: HudLocale): RestOutcome | null {
  if (actor.type !== 'character') return null;
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const prepared = actor.system.derived !== undefined ? actor : preparePf2eActor(actor);
  const derived = prepared.system.derived as CharacterDerivedData;
  const sys = cloneActorSystem(actor);
  const statements: string[] = [];

  const attrs = { ...rec(sys.attributes) };
  const hp = rec(attrs.hp);
  const current = num(hp.value, derived.currentHp);
  const { multiplier, addend } = recoveryOf(derived);
  const heal =
    Math.max(1, derived.abilities.con) * Math.max(1, derived.level) * multiplier + addend;
  const hpRestored = Math.max(0, Math.min(derived.maxHp - current, heal));
  if (hpRestored > 0) {
    attrs.hp = { ...hp, value: current + hpRestored };
    statements.push(t(`Восстановлено ОЗ: ${hpRestored}.`, `Hit points restored: ${hpRestored}.`));
  }

  const resources = specialResources(prepared, locale);
  const temporary = temporaryItems(actor.items, resources);
  if (temporary.size > 0) {
    statements.push(t('Временные предметы исчезли.', 'Temporary items expired.'));
  }

  const { stamina } = derived;
  if (stamina) {
    if (num(rec(attrs.sp).value, stamina.max) < stamina.max) {
      statements.push(t('Очки выносливости восстановлены.', 'Stamina points restored.'));
    }
    if (num(rec(attrs.resolve).value, stamina.maxResolve) < stamina.maxResolve) {
      statements.push(t('Очки решимости восстановлены.', 'Resolve restored.'));
    }
    attrs.sp = { ...rec(attrs.sp), value: stamina.max };
    attrs.resolve = { ...rec(attrs.resolve), value: stamina.maxResolve };
  }

  let frequencies = false;
  let slots = false;
  let wands = false;
  const restored = restoreDailySpells(actor).map((it, i) => {
    const before = actor.items[i]!;
    if (it !== before && isSpent(before)) {
      if (it.type === 'consumable') wands = true;
      else slots = true;
    }
    return it;
  });
  const kept = withoutThings(restored, temporary).map((it) => {
    const freq = rec(sysOf(it).frequency);
    const max = num(freq.max);
    if (max === 0 || !isDaily(freq.per) || num(freq.value, max) >= max) return it;
    frequencies = true;
    return withItemSystem(it, { frequency: { ...freq, value: max } });
  });
  if (frequencies) {
    statements.push(t('Ежедневные применения восстановлены.', 'Action frequencies refreshed.'));
  }

  const focus = focusPoolOf(prepared);
  if (focus.max > focus.value) {
    attrs.focusPoints = { ...rec(attrs.focusPoints), value: focus.max };
    statements.push(t('Очки фокусировки восстановлены.', 'Focus points restored.'));
  }
  const abilities = craftingAbilities(prepared, [], locale);
  let night = restoreSlots(
    { ...actor, system: sys as ActorDocument['system'], items: kept },
    abilities,
  );
  if (abilities.some((it) => it.isDailyPrep && it.prepared.some(({ expended }) => expended))) {
    statements.push(t('Ячейки ремесла восстановлены.', 'Crafting slots restored.'));
  }
  for (const res of resources) {
    if (!res.renews) continue;
    const before = night;
    night = withResource(night, res, res.max, locale, { renew: true });
    if (res.value < res.max && night !== before) {
      statements.push(t(`Восстановлено: ${res.label}.`, `${res.label} restored.`));
    }
  }
  if (slots) statements.push(t('Ячейки заклинаний восстановлены.', 'All spell slots restored.'));
  if (wands) statements.push(t('Жезлы перезаряжены.', 'Wands recharged.'));

  const conditions = { ...rec(sys.conditions) };
  const nameOf = (slug: string): string =>
    CONDITION_CATALOG[normalizeConditionSlug(slug) ?? 'fatigued'][locale];
  const removed = ['fatigued', 'doomed', 'drained'].filter(
    (slug) => conditions[slug] && num(conditions[slug]) <= 1,
  );
  if (conditions.wounded && current + hpRestored >= derived.maxHp) removed.push('wounded');
  for (const slug of ['doomed', 'drained']) {
    const value = num(conditions[slug]);
    if (value <= 1) continue;
    conditions[slug] = value - 1;
    statements.push(t(`${nameOf(slug)}: меньше на 1.`, `${nameOf(slug)} reduced by 1.`));
  }
  for (const slug of removed) {
    delete conditions[slug];
    statements.push(t(`Больше нет: ${nameOf(slug)}.`, `No longer ${nameOf(slug)}.`));
  }

  return {
    system: {
      ...night.system,
      attributes: attrs,
      conditions,
      crafting: { ...rec(night.system.crafting), dailyComplete: false },
    },
    items: night.items,
    hpRestored,
    statements,
  };
}

/** Message with the result, as the system posts it. */
export function restCard(
  actor: ActorDocument,
  rest: RestOutcome,
  locale: HudLocale,
): { title: string; content: string } {
  const lines = rest.statements.map(
    (line) => `<li>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</li>`,
  );
  const name = actor.name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const intro =
    locale === 'ru' ? `${name} просыпается после отдыха.` : `${name} awakens well-rested.`;
  return {
    title: locale === 'ru' ? 'Отдых за ночь' : 'Rest for the Night',
    content: `<p>${intro}</p>${lines.length > 0 ? `<ul>${lines.join('')}</ul>` : ''}`,
  };
}
