import type { ItemDocument } from '@delve/shared';
import type {
  ChatCardFollowUpAction,
  SheetChatCardRequest,
  TokenHudInteractionResult,
} from '@delve/sdk';
import { inspection } from '../checks/inspection.js';
import type { ArmorCategory, WeaponCategory } from '../constants/index.js';
import { formatCoins, getMaterialSpec } from '../inventory/index.js';
import { formatSignedModifier } from '../rules/modifiers/index.js';
import { askFormula } from './crafting.js';
import { makeSelfEffect, splitAnswers } from './effectChoices.js';
import { handleItemAction, isPhysical, usesOf } from './items.js';
import {
  findSpell,
  isCastInActions,
  isSpellConsumable,
  loadSpell,
  spellBaseRank,
  spellPreamble,
} from '../magic/index.js';
import {
  descriptionOf,
  isUnidentifiedItem,
  num,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  sysOf,
  text,
  traitsOf,
  type HudActionContext,
  type HudLocale,
} from './shared.js';
import { spellTemplate } from './spellCards.js';
import { handleSpellAction, showSpell } from './spells.js';

/** Chat cards of items (`Item#toMessage`: `templates/chat/*-card.hbs` and `getChatData` of every type). */

type Labels = readonly [ru: string, en: string];

const WEAPON_CATEGORY_LABELS: Readonly<Record<WeaponCategory, Labels>> = {
  unarmed: ['Безоружная атака', 'Unarmed Attack'],
  simple: ['Простое оружие', 'Simple Weapon'],
  martial: ['Воинское оружие', 'Martial Weapon'],
  advanced: ['Экзотическое оружие', 'Advanced Weapon'],
};
const ARMOR_CATEGORY_LABELS: Readonly<Record<ArmorCategory, Labels>> = {
  unarmored: ['Без брони', 'Unarmored'],
  light: ['Лёгкая броня', 'Light Armor'],
  medium: ['Средняя броня', 'Medium Armor'],
  heavy: ['Тяжёлая броня', 'Heavy Armor'],
};
const GRADE_LABELS: Readonly<Record<string, Labels>> = {
  low: ['низкая проба', 'Low-Grade'],
  standard: ['стандартная проба', 'Standard-Grade'],
  high: ['высокая проба', 'High-Grade'],
};

/** What such a consumable is stays a secret until it is identified, so it cannot be used from the card. */
const REVEALING_CATEGORIES = new Set([
  'other',
  'scroll',
  'spell-gem',
  'talisman',
  'toolkit',
  'wand',
]);
const FEATURE_CATEGORIES = new Set(['ancestryfeature', 'classfeature']);

const pick = (labels: Labels | undefined, locale: HudLocale): string =>
  labels?.[locale === 'ru' ? 0 : 1] ?? '';

/** Rarity comes first, a common one is not named. */
function shownTraits(item: ItemDocument): string[] {
  const rarity = text(rec(sysOf(item).traits).rarity) || text(sysOf(item).rarity) || 'common';
  return [...(rarity === 'common' ? [] : [rarity]), ...traitsOf(item)];
}

export function actionCostOf(item: ItemDocument): string | null {
  const s = sysOf(item);
  const type = text(s.actionType);
  if (type === 'passive') return null;
  if (type === 'reaction' || type === 'free') return type;
  return num(s.actions) > 0 ? String(num(s.actions)) : null;
}

/** Category, reload, range, bonuses: what the type of the item adds to its small print. */
function propertiesOf(item: ItemDocument, locale: HudLocale): string[] {
  const s = sysOf(item);
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const speed = num(s.speedPenalty)
    ? [`${num(s.speedPenalty)} ${t('штраф к скорости', 'Speed Penalty')}`]
    : [];
  const bonus = `${formatSignedModifier(num(s.acBonus))} ${t('бонус КБ', 'AC Bonus')}`;
  switch (item.type) {
    case 'weapon': {
      const reload = text(s.reload);
      const expend = s.expend === null || s.expend === undefined ? 1 : num(s.expend, 1);
      return [
        pick(WEAPON_CATEGORY_LABELS[s.category as WeaponCategory], locale),
        reload === '10'
          ? t('Перезарядка 1 минута', 'Reload 1 min')
          : reload && reload !== '-'
            ? t(`Перезарядка ${reload}`, `Reload ${reload}`)
            : '',
        num(s.range) > 0
          ? t(`Шаг дистанции ${num(s.range)} фт.`, `Range Increment ${num(s.range)} ft.`)
          : '',
        expend === 1 ? '' : t(`Расход ${expend}`, `Expend ${expend}`),
      ].filter(Boolean);
    }
    case 'armor':
      return [
        pick(ARMOR_CATEGORY_LABELS[s.category as ArmorCategory], locale),
        bonus,
        `${num(s.dexCap)} ${t('макс. Лвк', 'Dex Modifier Cap')}`,
        `${num(s.checkPenalty)} ${t('штраф к навыкам', 'Check Penalty')}`,
        ...speed,
      ];
    case 'shield':
      return [bonus, ...speed];
    case 'consumable': {
      const uses = usesOf(item);
      return uses.max > 1 && !isUnidentifiedItem(item)
        ? [`${uses.value}/${uses.max} ${t('использований', 'Uses')}`]
        : [];
    }
    default:
      return [];
  }
}

function materialOf(item: ItemDocument, locale: HudLocale): string {
  const { type, grade } = rec(sysOf(item).material);
  const spec = getMaterialSpec(text(type));
  if (!spec) return '';
  const quality = pick(GRADE_LABELS[text(grade)], locale);
  return quality ? `${spec[locale]} (${quality})` : spec[locale];
}

function physicalCard(
  item: ItemDocument,
  locale: HudLocale,
  isOwned: boolean,
): SheetChatCardRequest {
  const s = sysOf(item);
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const isHidden = isUnidentifiedItem(item);
  const isCoins = item.type === 'treasure' && (s.stackGroup === 'coins' || s.category === 'coin');
  const material = item.type === 'shield' && !isHidden ? materialOf(item, locale) : '';
  const usable =
    item.type === 'consumable' &&
    isOwned &&
    !(isHidden && REVEALING_CATEGORIES.has(text(s.category)));
  const canUse = usesOf(item).value > 0;
  const use: ChatCardFollowUpAction = {
    label: canUse ? t('Использовать', 'Use') : t('Зарядов не осталось', 'No Uses Remain'),
    actionId: `card:consume:${item.id}`,
    ...(canUse ? {} : { disabled: true }),
  };
  return {
    title: publicNameOf(item, locale),
    traits:
      isHidden || item.type === 'treasure'
        ? []
        : [...shownTraits(item), ...(material ? [material] : [])],
    content: isHidden ? '' : descriptionOf(item),
    img: publicImgOf(item),
    footer: isCoins
      ? []
      : [
          t(`Предмет ${num(s.level)}`, `Item ${num(s.level)}`),
          `${t('Цена', 'Price')}: ${formatCoins(rec(rec(s.price).value), locale)}`,
          ...propertiesOf(item, locale),
        ],
    footerHidden: isHidden,
    actions: usable ? [use] : [],
  };
}

/** Card of any item but a spell or a strike. `isOwned` = it lies in the inventory of the speaker. */
export function itemCard(
  item: ItemDocument,
  locale: HudLocale,
  isOwned = false,
): SheetChatCardRequest {
  if (isPhysical(item)) return { ...physicalCard(item, locale, isOwned), itemId: item.id };
  const base: SheetChatCardRequest = {
    itemId: item.id,
    title: publicNameOf(item, locale),
    content: descriptionOf(item),
    img: publicImgOf(item),
  };
  if (item.type === 'effect' || item.type === 'condition') return base;
  const s = sysOf(item);
  const level = num(s.level);
  const isFeat = item.type === 'feat' && !FEATURE_CATEGORIES.has(text(s.category));
  if (item.type === 'spell') {
    // Nobody casts it here, so there is nothing to roll
    const loaded = loadSpell(item, { rank: spellBaseRank(item) });
    return {
      ...base,
      content: spellPreamble(loaded, locale, { traditions: !isOwned }) + descriptionOf(item),
      traits: loaded.traits,
      actionCost: isCastInActions(loaded.time) ? loaded.time : null,
      template: spellTemplate(loaded, locale) ?? null,
    };
  }
  return {
    ...base,
    traits: shownTraits(item),
    actionCost: item.type === 'action' || item.type === 'feat' ? actionCostOf(item) : null,
    footer: isFeat && level > 0 ? [locale === 'ru' ? `Черта ${level}` : `Feat ${level}`] : [],
  };
}

/**
 * An action used from the sheet (`createUseActionMessage`). Its own effect waits for the button of the card;
 * the sidebar of `pf2e-hud` applies it at once.
 */
function useActionCard(
  item: ItemDocument,
  locale: HudLocale,
  applied?: string,
): SheetChatCardRequest {
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const hasEffect = Boolean(text(rec(sysOf(item).selfEffect).uuid));
  return {
    ...itemCard(item, locale, true),
    collapsed: hasEffect,
    ...(hasEffect ? { inspect: inspection('self-effect', [], []) } : {}),
    actions:
      hasEffect && !applied
        ? [
            {
              label: t('Применить эффект', 'Apply Effect'),
              actionId: `card:apply-effect:${item.id}`,
            },
          ]
        : [],
    ...(applied
      ? { notes: [{ text: t(`Применён «${applied}».`, `${applied} was applied.`) }] }
      : {}),
  };
}

function useOnSheet(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult {
  const frequency = rec(sysOf(item).frequency);
  const max = num(frequency.max);
  const left = Math.min(max, num(frequency.value, max));
  if (max > 0 && left <= 0) {
    return refuse(ctx.t(`Использования исчерпаны: ${item.name}`, `No uses left: ${item.name}`));
  }
  const crafts = askFormula(ctx, item);
  if (crafts) return crafts;
  return {
    ...(max > 0
      ? {
          actorItemsPatch: replaceItem(ctx.actor, item.id, {
            frequency: { ...frequency, max, value: left - 1 },
          }),
        }
      : {}),
    chatCard: useActionCard(item, ctx.locale),
  };
}

function applyEffectOfCard(
  ctx: HudActionContext,
  item: ItemDocument,
  answers: ReturnType<typeof splitAnswers>['answers'],
): TokenHudInteractionResult {
  const made = makeSelfEffect(ctx, item, `card:apply-effect:${item.id}`, answers, traitsOf(item));
  if ('result' in made) return made.result;
  const effect = 'items' in made ? made.items[0] : undefined;
  if (!('items' in made) || !effect) {
    return refuse(
      ctx.t(
        `Эффект «${item.name}» не найден в компендиуме и не применён`,
        `The effect of "${item.name}" is not in the compendium and was not applied`,
      ),
    );
  }
  return {
    actorItemsPatch: [...ctx.actor.items, ...made.items],
    chatCard: useActionCard(item, ctx.locale, effect.name),
    replacesCard: true,
  };
}

/** Returns `undefined` when `actionId` belongs to another module. */
export function handleItemCard(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const match = /^(item-to-chat|use-on-sheet|card:consume|card:apply-effect):(.+)$/.exec(actionId);
  if (!match) return undefined;
  const { id: target, answers } = splitAnswers(match[2]!);
  // A spell is shown at the rank it stands at
  const [id = '', rank] = target.split(':');
  const item = ctx.actor.items.find((it) => it.id === id) ?? findSpell(ctx.actor.items, id);
  if (!item) return refuse(ctx.t('Этого предмета больше нет', 'This item is gone'));
  const usesAction = item.type === 'action' || item.type === 'feat';
  switch (match[1]) {
    case 'card:consume':
      return isSpellConsumable(item)
        ? handleSpellAction(ctx, `cast-item:${id}`)
        : handleItemAction(ctx, `use-consumable:${id}`);
    case 'use-on-sheet':
      return usesAction ? useOnSheet(ctx, item) : null;
    case 'card:apply-effect':
      return usesAction ? applyEffectOfCard(ctx, item, answers) : null;
    default:
      return item.type === 'spell'
        ? showSpell(ctx, item, rank ? Number(rank) : undefined)
        : { chatCard: itemCard(item, ctx.locale, true) };
  }
}
