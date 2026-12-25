import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudEffectBadge, TokenHudInteractionResult } from '@delve/sdk';
import { afflictionSaveButton, afflictionSaveRoll } from '../combat/afflictions.js';
import {
  conditionTimers,
  remainingSeconds,
  removeWithGrants,
  rulesForBadge,
  timedConditionOf,
} from '../effects/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { itemCard } from './itemCards.js';
import {
  descriptionOf,
  num,
  rec,
  replaceItem,
  sysOf,
  text,
  traitsOf,
  type HudLocale,
} from './shared.js';

/**
 * Effects panel data and interactions, matching `foundryvtt/pf2e`
 * (`src/module/apps/effects-panel.ts`, `item/effect/document.ts`, `item/affliction/document.ts`).
 */

interface EffectBadgeState {
  readonly type: 'counter' | 'formula' | 'value';
  readonly value: number | string;
  readonly min: number;
  readonly max: number;
  readonly loop: boolean;
  readonly label: string | null;
}

function badgeOf(item: ItemDocument): EffectBadgeState | null {
  const raw = rec(sysOf(item).badge);
  const type = raw.type;
  if (raw.value === undefined || raw.value === null) return null;
  const labels = Array.isArray(raw.labels) ? raw.labels.map(String) : null;
  const min = num(raw.min, 1);
  const value =
    type === 'formula'
      ? text(raw.formula)
      : typeof raw.value === 'number'
        ? raw.value
        : text(raw.value);
  return {
    type: type === 'formula' || type === 'value' ? type : 'counter',
    value,
    min,
    max: labels?.length || num(raw.max, Number.POSITIVE_INFINITY),
    loop: raw.loop === true && labels !== null,
    label: labels && typeof value === 'number' ? labels[value - 1]?.trim() || null : null,
  };
}

/** Number or its label for effects that count something; `null` = nothing is counted. */
export function effectCounterOf(item: ItemDocument): string | number | null {
  const badge = badgeOf(item);
  return badge?.type === 'counter' ? (badge.label ?? badge.value) : null;
}

export function isUnidentifiedEffect(item: ItemDocument): boolean {
  return item.type === 'effect' && sysOf(item).unidentified === true;
}

/** Same rule as `ConditionPF2e#isLocked`: held by a parent item or by a grant that restricts deletion. */
export function isLockedEffect(actor: ActorDocument, item: ItemDocument): boolean {
  const parentId = text(rec(rec(sysOf(item).references).parent).id);
  if (parentId && actor.items.some((it) => it.id === parentId)) return true;
  const granterId = text(rec(rec(rec(item.flags).pf2e).grantedBy).id);
  const granter = granterId ? actor.items.find((it) => it.id === granterId) : undefined;
  if (!granter) return false;
  return Object.values(rec(rec(rec(granter.flags).pf2e).itemGrants)).some(
    (g) => rec(g).id === item.id && rec(g).onDelete === 'restrict',
  );
}

/** Localized label with the thresholds of Foundry's `getRemainingDurationLabel`. */
export function getRemainingDurationLabel(
  item: ItemDocument,
  locale: HudLocale,
  worldTime?: number,
): string {
  const ru = locale === 'ru';
  const s = sysOf(item);
  const dur = rec(s.duration);
  const expired = ru ? 'Истёк' : 'Expired';
  if (s.expired === true) return expired;
  if (dur.unit === 'encounter') return ru ? 'До конца столкновения' : 'Until encounter ends';
  const remaining = remainingSeconds(item, worldTime);
  if (remaining === null) return ru ? 'Без ограничения' : 'Unlimited duration';
  const left = (n: number, ruUnit: string, enUnit: string): string =>
    ru ? `Осталось ${ruUnit}: ${n}` : `${n} ${enUnit} remaining`;
  if (remaining >= 63_072_000) return left(Math.floor(remaining / 31_536_000), 'лет', 'years');
  if (remaining >= 31_536_000) return ru ? 'Остался 1 год' : '1 year remaining';
  if (remaining >= 1_209_600) return left(Math.floor(remaining / 604_800), 'недель', 'weeks');
  if (remaining > 604_800) return ru ? 'Осталась 1 неделя' : '1 week remaining';
  if (remaining >= 172_800) return left(Math.floor(remaining / 86_400), 'дней', 'days');
  if (remaining > 7_200) return left(Math.floor(remaining / 3_600), 'часов', 'hours');
  if (remaining > 120) return left(Math.floor(remaining / 60), 'минут', 'minutes');
  if (remaining >= 12) return left(Math.floor(remaining / 6), 'раундов', 'rounds');
  if (remaining >= 6) return ru ? 'Остался 1 раунд' : '1 round remaining';

  const initiative = num(rec(s.start).initiative, 0);
  if (dur.expiry === 'turn-end') {
    return ru
      ? `Осталось 0 раундов, истекает в конце хода с инициативой ${initiative}`
      : `0 rounds remaining, expires end of initiative ${initiative}`;
  }
  if (dur.expiry === 'round-end') {
    return ru
      ? 'Осталось 0 раундов, истекает в конце раунда'
      : '0 rounds remaining, expires end of the round';
  }
  return ru
    ? `Осталось 0 раундов, истекает в начале хода с инициативой ${initiative}`
    : `0 rounds remaining, expires start of initiative ${initiative}`;
}

/** Compact duration for the small effect chips. */
function shortDuration(
  item: ItemDocument,
  locale: HudLocale,
  worldTime?: number,
): string | undefined {
  const left = remainingSeconds(item, worldTime);
  if (left === null) return undefined;
  const ru = locale === 'ru';
  if (left >= 172_800) return `${Math.floor(left / 86_400)}${ru ? 'д' : 'd'}`;
  if (left > 7_200) return `${Math.floor(left / 3_600)}${ru ? 'ч' : 'h'}`;
  if (left > 120) return `${Math.floor(left / 60)}${ru ? 'м' : 'm'}`;
  return `${Math.max(0, Math.ceil(left / 6))}${ru ? 'р' : 'r'}`;
}

/** How long the conditions last that end by themselves. */
export function conditionDurations(
  actor: ActorDocument,
  locale: HudLocale,
  worldTime?: number,
): Record<string, string> {
  return Object.fromEntries(
    conditionTimers(actor).map(({ slug, item }) => [
      slug,
      getRemainingDurationLabel(item, locale, worldTime),
    ]),
  );
}

function stageOf(item: ItemDocument): number {
  return Math.max(0, num(sysOf(item).stage, 1));
}

function maxStageOf(item: ItemDocument): number {
  const stages = sysOf(item).stages;
  return Array.isArray(stages) && stages.length > 0 ? stages.length : 1;
}

export function extractActiveEffects(
  actor: ActorDocument,
  locale: HudLocale,
  worldTime?: number,
): TokenHudEffectBadge[] {
  const ru = locale === 'ru';
  const out: TokenHudEffectBadge[] = [];
  for (const it of actor.items) {
    if (it.type !== 'effect' && it.type !== 'affliction') continue;
    // Shown with the condition it measures
    if (timedConditionOf(it)) continue;
    const s = sysOf(it);
    const isAffliction = it.type === 'affliction';
    const badge = isAffliction ? null : badgeOf(it);
    const stage = stageOf(it);
    const locked = isLockedEffect(actor, it);
    const expired = s.expired === true;
    const duration = shortDuration(it, locale, worldTime);
    const rules = Array.isArray(s.rules) ? s.rules : [];
    const canIncrease = !locked && !expired && (isAffliction || badge?.type === 'counter');
    out.push({
      id: it.id,
      itemId: it.id,
      label: it.name,
      img: resolvePf2eIcon(it.img, it.type),
      group: isAffliction ? 'affliction' : 'effect',
      badge: isAffliction
        ? stage > 0
          ? `${ru ? 'Ст.' : 'S'}${stage}`
          : undefined
        : badge
          ? (badge.label ?? String(badge.value))
          : undefined,
      badgeType: isAffliction ? 'counter' : badge?.type,
      description: descriptionOf(it),
      duration,
      remaining: isAffliction ? undefined : getRemainingDurationLabel(it, locale, worldTime),
      expired,
      unidentified: isUnidentifiedEffect(it),
      isAura: rules.some((r) => rec(r).key === 'Aura'),
      locked,
      sustained: rec(s.duration).sustained === true,
      isCondition: false,
      tooltip: duration ? `${it.name} (${duration})` : it.name,
      removeActionId: locked ? undefined : `remove-effect:${it.id}`,
      increaseActionId: canIncrease ? `increase-effect:${it.id}` : undefined,
      decreaseActionId: locked ? undefined : `decrease-effect:${it.id}`,
      chatActionId: `effect-to-chat:${it.id}`,
    });
  }
  return out;
}

const EFFECT_ACTION =
  /^(increase-effect|decrease-effect|effect-to-chat|remove-effect|toggle-unidentified|(?:card:)?affliction-save):(.+)$/;

/** Handles effect actions. Returns `undefined` when `actionId` is not an effect action. */
export function handleEffectAction(
  actor: ActorDocument,
  actionId: string,
  locale: HudLocale,
  isGm = false,
): TokenHudInteractionResult | null | undefined {
  const match = EFFECT_ACTION.exec(actionId);
  if (!match) return undefined;
  const [, verb, itemId] = match as unknown as [string, string, string];
  const ru = locale === 'ru';
  const item = actor.items.find(
    (it) => it.id === itemId && (it.type === 'effect' || it.type === 'affliction'),
  );
  if (!item) return null;

  if (verb === 'effect-to-chat') {
    if (isUnidentifiedEffect(item)) {
      return {
        chatCard: {
          title: ru ? 'Неопознанный эффект' : 'Unidentified Effect',
          content: '',
          img: resolvePf2eIcon(null, 'effect'),
        },
      };
    }
    if (item.type === 'effect') return { chatCard: itemCard(item, locale) };
    return {
      chatCard: {
        title: item.name,
        subtitle: `${ru ? 'Стадия' : 'Stage'} ${stageOf(item)}`,
        traits: traitsOf(item),
        content: descriptionOf(item),
        img: resolvePf2eIcon(item.img, item.type),
        actions: [afflictionSaveButton(item, locale)],
      },
    };
  }

  if (verb.endsWith('affliction-save')) {
    return item.type === 'affliction' ? { rollRequest: afflictionSaveRoll(item, locale) } : null;
  }

  if (verb === 'toggle-unidentified') {
    return isGm && item.type === 'effect'
      ? {
          actorItemsPatch: replaceItem(actor, itemId, {
            unidentified: !isUnidentifiedEffect(item),
          }),
        }
      : null;
  }

  if (isLockedEffect(actor, item)) {
    return {
      message: ru
        ? 'Эффект удерживается другим предметом и не может быть изменён'
        : 'This effect is held by another item and cannot be changed',
    };
  }

  const removed: TokenHudInteractionResult = {
    actorItemsPatch: removeWithGrants(actor.items, [itemId]),
    message: ru ? 'Эффект снят' : 'Effect removed',
  };
  if (verb === 'remove-effect') return removed;

  const step = verb === 'increase-effect' ? 1 : -1;

  if (item.type === 'affliction') {
    const stage = stageOf(item);
    const next = stage + step;
    if (next <= 0) return removed;
    if (next > maxStageOf(item)) return null;
    return { actorItemsPatch: replaceItem(actor, itemId, { stage: next }) };
  }

  const badge = badgeOf(item);
  const isCounter =
    badge?.type === 'counter' && typeof badge.value === 'number' && sysOf(item).expired !== true;
  if (!isCounter) return step > 0 ? null : removed;
  const value = badge.value as number;
  if (step < 0 && value + step < badge.min) return removed;
  const next =
    step > 0 && badge.loop && value >= badge.max ? badge.min : Math.min(badge.max, value + step);
  if (next === value) return null;
  const rules = rulesForBadge(item, next);
  return {
    actorItemsPatch: replaceItem(actor, itemId, {
      badge: { ...rec(sysOf(item).badge), value: next },
      ...(rules ? { rules } : {}),
    }),
  };
}
