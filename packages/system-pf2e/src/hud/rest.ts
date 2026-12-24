import type { ActorDocument, ItemDocument } from '@delve/shared';
import { preparePf2eActor, type CharacterDerivedData } from '../actors/index.js';
import { applyDotPathChange } from '../rules/elements/index.js';
import { CONDITION_CATALOG, normalizeConditionSlug } from '../conditions/index.js';
import {
  cloneActorSystem,
  num,
  rec,
  slugOf,
  sysOf,
  text,
  withItemSystem,
  type HudLocale,
  type Raw,
} from './shared.js';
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

const isResourceRule = (raw: unknown, slug: string, item: ItemDocument): boolean => {
  const rule = rec(raw);
  return rule.key === 'SpecialResource' && (text(rule.slug) || slugOf(item)) === slug;
};

/** The value of a special resource is stored in the rule of its source item, as in Foundry. */
export function withResourceValue(item: ItemDocument, slug: string, value: number): ItemDocument {
  const rules = Array.isArray(sysOf(item).rules) ? (sysOf(item).rules as unknown[]) : [];
  return rules.some((r) => isResourceRule(r, slug, item))
    ? withItemSystem(item, {
        rules: rules.map((r) => (isResourceRule(r, slug, item) ? { ...rec(r), value } : r)),
      })
    : item;
}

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
    const key = /^system\.attributes\.hp\.(recoveryMultiplier|recoveryAddend)$/.exec(change.path)?.[1];
    if (key) applyDotPathChange(hp, key, change.mode, change.value);
  }
  return { multiplier: num(hp.recoveryMultiplier, 1), addend: num(hp.recoveryAddend) };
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
  const heal = Math.max(1, derived.abilities.con) * Math.max(1, derived.level) * multiplier + addend;
  const hpRestored = Math.max(0, Math.min(derived.maxHp - current, heal));
  if (hpRestored > 0) {
    attrs.hp = { ...hp, value: current + hpRestored };
    statements.push(t(`Восстановлено ОЗ: ${hpRestored}.`, `Hit points restored: ${hpRestored}.`));
  }

  const temporary = new Set(
    actor.items.filter((it) => sysOf(it).temporary === true).map((it) => it.id),
  );
  if (temporary.size > 0) {
    statements.push(t('Временные предметы исчезли.', 'Temporary items expired.'));
  }

  const crafting = rec(sys.crafting);
  const pools = ['versatileVials', 'dailyInfusions'].filter((k) => {
    const pool = rec(crafting[k]);
    return num(pool.max) > num(pool.value);
  });
  if (pools.length > 0) {
    const full = pools.map((k) => [k, { ...rec(crafting[k]), value: num(rec(crafting[k]).max) }]);
    sys.crafting = { ...crafting, ...(Object.fromEntries(full) as Raw) };
    statements.push(t('Алхимические запасы восстановлены.', 'Alchemical supplies restored.'));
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
  let items = restoreDailySpells(actor)
    .filter((it) => !temporary.has(it.id))
    .map((it) => {
      const before = actor.items.find((own) => own.id === it.id);
      if (before && it !== before && isSpent(before)) {
        if (it.type === 'consumable') wands = true;
        else slots = true;
      }
      const freq = rec(sysOf(it).frequency);
      const max = num(freq.max);
      if (max === 0 || !isDaily(freq.per) || num(freq.value, max) >= max) return it;
      frequencies = true;
      return withItemSystem(it, { frequency: { ...freq, value: max } });
    });
  if (frequencies) {
    statements.push(t('Ежедневные применения восстановлены.', 'Action frequencies refreshed.'));
  }

  const focus = rec(attrs.focusPoints);
  if (num(focus.max) > num(focus.value)) {
    attrs.focusPoints = { ...focus, value: num(focus.max) };
    statements.push(t('Очки фокусировки восстановлены.', 'Focus points restored.'));
  }
  for (const res of derived.synthetics.specialResources) {
    if (res.value >= res.max) continue;
    items = items.map((it) => withResourceValue(it, res.slug, res.max));
    const name = /^PF2E\./.test(res.label) ? res.slug : res.label;
    statements.push(t(`Восстановлено: ${name}.`, `${name} restored.`));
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
    system: { ...sys, attributes: attrs, conditions },
    items,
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
  const lines = rest.statements.map((line) => `<li>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</li>`);
  const name = actor.name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const intro = locale === 'ru' ? `${name} просыпается после отдыха.` : `${name} awakens well-rested.`;
  return {
    title: locale === 'ru' ? 'Отдых за ночь' : 'Rest for the Night',
    content: `<p>${intro}</p>${lines.length > 0 ? `<ul>${lines.join('')}</ul>` : ''}`,
  };
}
