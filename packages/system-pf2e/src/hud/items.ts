import { generateId, type ActorDocument, type ItemDocument } from '@delve/shared';
import type {
  TokenHudDrawerGroup,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudInteractionResult,
  TokenHudItemControl,
  TokenHudItemCounter,
} from '@delve/sdk';
import { itemDamageFormula } from '../damage/index.js';
import type { CharacterDerivedData } from '../actors/index.js';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { identifyDialog, postIdentifyChecks } from './identify.js';
import {
  damageTypeOf,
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
  withItemSystem,
  type HudActionContext,
  type HudLocale,
  type Raw,
} from './shared.js';
import { getStatistic } from './stats.js';

/** Items sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/items/**` and `templates/sidebar/items.hbs`. */

const CATEGORIES: ReadonlyArray<{ types: readonly string[]; ru: string; en: string }> = [
  { types: ['weapon'], ru: 'Оружие', en: 'Weapons' },
  { types: ['armor', 'shield'], ru: 'Броня и щиты', en: 'Armor & Shields' },
  { types: ['consumable'], ru: 'Расходники', en: 'Consumables' },
  { types: ['equipment', 'backpack'], ru: 'Снаряжение', en: 'Equipment' },
  { types: ['treasure'], ru: 'Сокровища', en: 'Treasure' },
];
const PHYSICAL_TYPES = new Set(CATEGORIES.flatMap((c) => c.types));
const CARRY_ORDER = ['held', 'worn', 'stowed', 'dropped'] as const;
const MAX_INVESTED = 10;

export const isPhysical = (item: ItemDocument): boolean => PHYSICAL_TYPES.has(item.type);

const quantityOf = (item: ItemDocument): number =>
  Math.max(0, Math.trunc(num(sysOf(item).quantity, 1)));

const carryOf = (item: ItemDocument): string => text(sysOf(item).carryType) || 'worn';

export function usesOf(item: ItemDocument): { value: number; max: number; autoDestroy: boolean } {
  const u = rec(sysOf(item).uses);
  const max = Math.max(1, num(u.max, 1));
  return { value: Math.max(0, num(u.value, max)), max, autoDestroy: u.autoDestroy !== false };
}

/** Id of the container that really holds the item, or `null` when it lies loose. */
function containerOf(actor: ActorDocument, item: ItemDocument): string | null {
  const id = text(sysOf(item).containerId);
  return id && id !== item.id && actor.items.some((it) => it.id === id && it.type === 'backpack')
    ? id
    : null;
}

/** True when `containerId` is the item itself or lies somewhere inside it. */
function isInside(actor: ActorDocument, containerId: string, itemId: string): boolean {
  let current: string | null = containerId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    if (current === itemId) return true;
    seen.add(current);
    const parent = actor.items.find((it) => it.id === current);
    current = parent ? containerOf(actor, parent) : null;
  }
  return false;
}

export const isAmmoLike = (item: ItemDocument): boolean => sysOf(item).category === 'ammo';
export const isSpellConsumable = (item: ItemDocument): boolean =>
  item.type === 'consumable' && ['scroll', 'wand'].includes(text(sysOf(item).category));

const priceInGp = (item: ItemDocument): number => {
  const price = rec(sysOf(item).price);
  const v = rec(price.value);
  const gp = num(v.pp) * 10 + num(v.gp) + num(v.sp) * 0.1 + num(v.cp) * 0.01;
  return (gp * quantityOf(item)) / Math.max(1, num(price.per, 1));
};

export function buildItemsDrawer(
  actor: ActorDocument,
  locale: HudLocale,
  isGm: boolean,
  bulkInfo?: CharacterDerivedData['bulk'],
): TokenHudDrawerGroup {
  const ru = locale === 'ru';
  const t = (r: string, e: string): string => (ru ? r : e);
  const isCreature = actor.type === 'character' || actor.type === 'npc';
  const containers = actor.items.filter((it) => it.type === 'backpack');

  const card = (it: ItemDocument, depth: number): TokenHudDrawerItem => {
    const s = sysOf(it);
    const hidden = isUnidentifiedItem(it);
    const isContainer = it.type === 'backpack';
    const qty = quantityOf(it);
    const carry = carryOf(it);
    const hp = rec(s.hp);
    const uses = it.type === 'consumable' ? usesOf(it) : null;
    const rarity = rec(s.traits).rarity;
    const controls: TokenHudItemControl[] = [];

    if (it.type === 'consumable' && !isAmmoLike(it)) {
      controls.push({
        id: 'use',
        label: t('Использовать', 'Use'),
        icon: 'play',
        actionId: `use-consumable:${it.id}`,
        disabled: qty < 1 || uses?.value === 0,
      });
    }
    if (isCreature && traitsOf(it).includes('invested') && carry === 'worn') {
      controls.push({
        id: 'invest',
        label: t('Инвестировать', 'Invest'),
        icon: 'gem',
        actionId: `toggle-invested:${it.id}`,
        active: s.invested === true,
      });
    }
    if (isContainer) {
      const open = s.collapsed !== true;
      controls.push({
        id: 'container',
        label: open ? t('Закрыть', 'Close') : t('Открыть', 'Open'),
        icon: open ? 'folder-open' : 'folder',
        actionId: `toggle-container:${it.id}`,
        active: open,
      });
    }
    if (num(hp.max) > 0 && num(hp.value) < num(hp.max)) {
      controls.push({
        id: 'repair',
        label: `${t('Починить', 'Repair')} (${num(hp.value)}/${num(hp.max)})`,
        icon: 'hammer',
        actionId: `repair-item:${it.id}`,
      });
    }
    if (qty > 1) {
      controls.push({
        id: 'split',
        label: t('Разделить стопку', 'Split stack'),
        icon: 'scissors',
        actionId: `split-item:${it.id}`,
      });
    }
    if (isGm) {
      controls.push({
        id: 'identify',
        label: hidden ? t('Опознать', 'Identify') : t('Сделать неопознанным', 'Mystify'),
        icon: 'circle-help',
        actionId: `toggle-identified:${it.id}`,
        active: hidden,
      });
    }
    if (isGm || !hidden) {
      controls.push({
        id: 'edit',
        label: t('Открыть лист предмета', 'Open item sheet'),
        icon: 'pencil',
        actionId: `edit-item:${it.id}`,
      });
    }
    controls.push({
      id: 'delete',
      label: t('Удалить', 'Delete'),
      icon: 'trash-2',
      actionId: `delete-item:${it.id}`,
      tone: 'danger',
      confirm: true,
    });

    const counters: TokenHudItemCounter[] = [];
    if (!isContainer) {
      counters.push({
        id: 'quantity',
        label: t('Количество', 'Quantity'),
        value: qty,
        decActionId: `adjust-quantity:${it.id}:-1`,
        incActionId: `adjust-quantity:${it.id}:1`,
      });
    }
    if (uses && uses.max > 1) {
      counters.push({
        id: 'uses',
        label: t('Заряды', 'Uses'),
        value: uses.value,
        max: uses.max,
        decActionId: `adjust-uses:${it.id}:-1`,
        incActionId: `adjust-uses:${it.id}:1`,
      });
    }

    const inContainer = containerOf(actor, it);
    const subtitle = [
      isGm && hidden ? it.name : '',
      s.invested === true ? t('инвестировано', 'invested') : '',
    ].filter(Boolean);
    return {
      id: `item-${it.id}`,
      label: publicNameOf(it, locale),
      subtitle: subtitle.join(' · ') || undefined,
      img: publicImgOf(it),
      rarity:
        !hidden && (rarity === 'uncommon' || rarity === 'rare' || rarity === 'unique')
          ? rarity
          : 'common',
      bulkText: typeof s.bulk === 'string' || typeof s.bulk === 'number' ? String(s.bulk) : undefined,
      kind: 'item',
      itemId: it.id,
      actorId: actor.id,
      chatActionId: `item-to-chat:${it.id}`,
      depth: depth > 0 ? depth : undefined,
      inactive: qty === 0 || undefined,
      traits: hidden ? undefined : traitsOf(it),
      description: hidden ? undefined : descriptionOf(it),
      controls,
      counters: counters.length > 0 ? counters : undefined,
      selects: isCreature
        ? [
            {
              id: 'carry',
              label: t('Где находится', 'Carry type'),
              selected: inContainer ? `in=${inContainer}` : carry,
              options: [
                { value: 'held', label: t('В руках', 'Held') },
                { value: 'worn', label: t('Надето', 'Worn') },
                { value: 'stowed', label: t('Убрано', 'Stowed') },
                ...containers
                  .filter((c) => !isInside(actor, c.id, it.id))
                  .map((c) => ({
                    value: `in=${c.id}`,
                    label: `${t('В', 'In')}: ${publicNameOf(c, locale)}`,
                  })),
                { value: 'dropped', label: t('Брошено', 'Dropped') },
              ],
              actionPrefix: `set-carry:${it.id}:`,
            },
          ]
        : undefined,
    };
  };

  const branch = (it: ItemDocument, depth: number, path: ReadonlySet<string>): TokenHudDrawerItem[] => {
    const own = card(it, depth);
    if (it.type !== 'backpack' || sysOf(it).collapsed === true || path.has(it.id)) return [own];
    const nextPath = new Set([...path, it.id]);
    return [
      own,
      ...actor.items
        .filter((child) => isPhysical(child) && containerOf(actor, child) === it.id)
        .flatMap((child) => branch(child, depth + 1, nextPath)),
    ];
  };

  const sections: TokenHudDrawerSection[] = [];
  for (const cat of CATEGORIES) {
    const items = actor.items
      .filter((it) => cat.types.includes(it.type) && containerOf(actor, it) === null)
      .flatMap((it) => branch(it, 0, new Set()));
    if (items.length > 0) sections.push({ title: ru ? cat.ru : cat.en, items });
  }

  const coins = rec(actor.system.coins);
  const coinsGp =
    num(coins.pp) * 10 + num(coins.gp) + num(coins.sp) * 0.1 + num(coins.cp) * 0.01;
  const itemsGp = actor.items.filter(isPhysical).reduce((acc, it) => acc + priceInGp(it), 0);
  const gp = (v: number): string => `${Math.round(v * 10) / 10} ${t('зм', 'gp')}`;

  return {
    id: 'items',
    label: t('Предметы', 'Items'),
    icon: 'backpack',
    columns: 2,
    disabled: sections.length === 0,
    wealth: { coinsGp: gp(coinsGp), totalGp: gp(coinsGp + itemsGp) },
    bulkBar: bulkInfo
      ? {
          carried: ru ? bulkInfo.formattedRu : bulkInfo.formattedEn,
          encumberedAfter: bulkInfo.encumberedAfter,
          max: bulkInfo.maxBulk,
          pct: Math.min(100, Math.round((bulkInfo.carriedBulk / Math.max(1, bulkInfo.maxBulk)) * 100)),
          isEncumbered: bulkInfo.isEncumbered,
          isOverMax: bulkInfo.isOverLimit,
        }
      : undefined,
    sections,
  };
}

/** System patch that moves an item; the same rules as in the character sheet. */
function carryPatch(item: ItemDocument, carryType: string, containerId: string | null): Raw {
  const patch: Raw = {
    carryType,
    containerId,
    // A sheathed weapon is not ready to strike; armor and gear work while worn
    equipped: carryType === 'held' || (carryType === 'worn' && item.type !== 'weapon'),
  };
  if (item.type === 'shield' && carryType !== 'held') patch.raised = false;
  if (carryType !== 'worn' && sysOf(item).invested === true) patch.invested = false;
  return patch;
}

function setCarry(
  ctx: HudActionContext,
  item: ItemDocument,
  target: string,
): TokenHudInteractionResult | null {
  const { actor, t } = ctx;
  if (target.startsWith('in=')) {
    const containerId = target.slice(3);
    if (!actor.items.some((it) => it.id === containerId && it.type === 'backpack')) return null;
    if (isInside(actor, containerId, item.id)) {
      return refuse(
        t('Контейнер нельзя положить в самого себя', 'A container cannot be placed inside itself'),
      );
    }
    return { actorItemsPatch: replaceItem(actor, item.id, carryPatch(item, 'stowed', containerId)) };
  }
  if (!(CARRY_ORDER as readonly string[]).includes(target)) return null;
  return { actorItemsPatch: replaceItem(actor, item.id, carryPatch(item, target, null)) };
}

function deleteItem(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult {
  const parentId = containerOf(ctx.actor, item);
  return {
    // The contents of a deleted container are kept: they move one level up
    actorItemsPatch: ctx.actor.items
      .filter((it) => it.id !== item.id)
      .map((it) =>
        sysOf(it).containerId === item.id ? withItemSystem(it, { containerId: parentId }) : it,
      ),
    message: ctx.t(
      `Удалено: ${publicNameOf(item, ctx.locale)}`,
      `Deleted: ${publicNameOf(item, ctx.locale)}`,
    ),
  };
}

/** Spends one use of a consumable: uses first, then quantity, then the item itself. */
export function spendConsumable(actor: ActorDocument, item: ItemDocument): ActorDocument['items'] | null {
  const qty = quantityOf(item);
  const uses = usesOf(item);
  if (qty < 1 || uses.value < 1) return null;
  const rawUses = rec(sysOf(item).uses);
  if (uses.value > 1) {
    return replaceItem(actor, item.id, { uses: { ...rawUses, value: uses.value - 1 } });
  }
  if (!uses.autoDestroy) return replaceItem(actor, item.id, { uses: { ...rawUses, value: 0 } });
  if (qty > 1) {
    return replaceItem(actor, item.id, { quantity: qty - 1, uses: { ...rawUses, value: uses.max } });
  }
  return actor.items.filter((it) => it.id !== item.id);
}

function useConsumable(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult | null {
  const { actor, locale, t } = ctx;
  if (item.type !== 'consumable' || isAmmoLike(item)) return null;
  const patch = spendConsumable(actor, item);
  const name = publicNameOf(item, locale);
  if (!patch) return refuse(t(`Нечего использовать: ${name}`, `Nothing left to use: ${name}`));
  const uses = usesOf(item);
  const hidden = isUnidentifiedItem(item);
  const left = uses.value - 1;
  const spent =
    uses.max > 1
      ? left < 1
        ? t(`${name} истощено`, `Exhausted ${name}`)
        : t(`Использует ${name}, осталось ${left}`, `Uses ${name}, ${left} remain`)
      : t(`Использует ${name}`, `Uses ${name}`);
  const damage = itemDamageFormula(item);
  // Like `ConsumablePF2e#consume`: a potion is drunk and heals at once
  if (damage) {
    const type = damageTypeOf(item);
    return {
      actorItemsPatch: patch,
      rollRequest: {
        kind: 'damage',
        label: spent,
        title: name,
        formula: damage,
        damageType: type,
        traits: hidden ? undefined : traitsOf(item),
        img: publicImgOf(item),
      },
    };
  }
  return {
    actorItemsPatch: patch,
    chatCard: {
      title: spent,
      content: hidden ? '' : descriptionOf(item),
      traits: hidden ? undefined : traitsOf(item),
      img: publicImgOf(item),
    },
  };
}

/** Handles the Items sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleItemAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const match =
    /^(card:repair-restore|card:repair-damage|card:repair-roll-damage|identify-dcs|identify-post|set-carry|cycle-carry|toggle-invested|adjust-quantity|set-quantity|adjust-uses|split-item|toggle-container|repair-item|toggle-identified|edit-item|delete-item|use-consumable):([^:]+)(?::(.*))?$/.exec(
      actionId,
    );
  if (!match) return undefined;
  const [, verb, itemId, arg = ''] = match as unknown as [string, string, string, string | undefined];
  const { actor, t, locale } = ctx;
  const item = actor.items.find((it) => it.id === itemId && isPhysical(it));
  if (!item) return null;
  const s = sysOf(item);
  const patch = (system: Raw): TokenHudInteractionResult => ({
    actorItemsPatch: replaceItem(actor, itemId, system),
  });

  switch (verb) {
    case 'card:repair-restore':
    case 'card:repair-damage': {
      const hp = rec(s.hp);
      const max = num(hp.max);
      const before = Math.min(max, num(hp.value));
      const amount = Math.max(0, Math.trunc(num(arg)));
      const name = publicNameOf(item, locale);
      const title = `${t('Починка', 'Repair')}: ${name}`;
      if (max <= 0) return null;
      if (verb === 'card:repair-restore') {
        const after = Math.min(max, before + amount);
        return {
          ...patch({ hp: { ...hp, value: after } }),
          chatCard: {
            title,
            content: t(
              `Восстановлено прочности: ${after - before}. Теперь ${after} из ${max}.`,
              `Restored ${after - before} Hit Points. It now has ${after} of ${max}.`,
            ),
            img: publicImgOf(item),
          },
        };
      }
      const hardness = Math.max(0, num(s.hardness));
      const damage = Math.max(0, amount - hardness);
      const after = Math.max(0, before - damage);
      return {
        ...(damage > 0 ? patch({ hp: { ...hp, value: after } }) : {}),
        chatCard: {
          title,
          content:
            damage > 0
              ? t(
                  `Урон предмету: ${before - after} (Твёрдость ${hardness}). Осталось ${after} из ${max}.`,
                  `The item takes ${before - after} damage (Hardness ${hardness}). ${after} of ${max} left.`,
                )
              : t(
                  `Твёрдость ${hardness} полностью поглотила урон.`,
                  `Hardness ${hardness} absorbed all the damage.`,
                ),
          img: publicImgOf(item),
        },
      };
    }
    case 'card:repair-roll-damage':
      return {
        rollRequest: {
          label: `${t('Урон предмету', 'Damage to the item')}: ${publicNameOf(item, locale)}`,
          formula: '2d6',
          kind: 'damage',
          img: publicImgOf(item),
          suppressDamageButtons: true,
          content: `${t('Твёрдость', 'Hardness')} ${Math.max(0, num(s.hardness))}`,
          actions: [
            {
              label: t('Нанести урон предмету', 'Deal the damage to the item'),
              actionId: `card:repair-damage:${itemId}:{total}`,
            },
          ],
        },
      };
    case 'set-carry':
      return setCarry(ctx, item, arg);
    case 'cycle-carry': {
      const i = CARRY_ORDER.indexOf(carryOf(item) as (typeof CARRY_ORDER)[number]);
      return setCarry(ctx, item, CARRY_ORDER[(i + 1) % CARRY_ORDER.length]!);
    }
    case 'toggle-invested': {
      if (!traitsOf(item).includes('invested')) return null;
      const next = s.invested !== true;
      if (next && carryOf(item) !== 'worn') {
        return refuse(t('Инвестировать можно только надетый предмет', 'Only a worn item can be invested'));
      }
      const count = actor.items.filter((it) => sysOf(it).invested === true).length + (next ? 1 : 0);
      return {
        ...patch({ invested: next }),
        message:
          next && count > MAX_INVESTED
            ? t(`Инвестировано больше ${MAX_INVESTED} предметов`, `More than ${MAX_INVESTED} items invested`)
            : undefined,
      };
    }
    case 'adjust-quantity':
    case 'set-quantity': {
      const current = quantityOf(item);
      const next = Math.max(0, Math.trunc(verb === 'set-quantity' ? num(arg, current) : current + num(arg)));
      return next === current ? null : patch({ quantity: next });
    }
    case 'adjust-uses': {
      if (item.type !== 'consumable') return null;
      const uses = usesOf(item);
      const value = Math.max(0, Math.min(uses.max, uses.value + num(arg)));
      return value === uses.value ? null : patch({ uses: { ...rec(s.uses), value } });
    }
    case 'split-item': {
      const qty = quantityOf(item);
      const take = Math.trunc(Number(arg.replace(/^amount=/, '')) || 0);
      if (qty < 2 || (arg && (take < 1 || take >= qty))) {
        return refuse(t('Такую стопку нельзя разделить', 'This stack cannot be split'));
      }
      if (!arg) {
        return {
          dialog: {
            title: `${t('Разделить стопку', 'Split stack')}: ${publicNameOf(item, locale)}`,
            img: publicImgOf(item),
            form: {
              fields: [
                {
                  id: 'amount',
                  label: t('Сколько отделить', 'Amount to split off'),
                  type: 'number',
                  value: Math.floor(qty / 2),
                  min: 1,
                  max: qty - 1,
                  slider: true,
                },
              ],
              actionPrefix: `split-item:${itemId}:`,
              confirmLabel: t('Разделить', 'Split'),
            },
          },
        };
      }
      const copy: ItemDocument = { ...withItemSystem(item, { quantity: take }), id: generateId() };
      const items = replaceItem(actor, itemId, { quantity: qty - take });
      const at = items.findIndex((it) => it.id === itemId);
      return { actorItemsPatch: [...items.slice(0, at + 1), copy, ...items.slice(at + 1)] };
    }
    case 'toggle-container':
      return item.type === 'backpack' ? patch({ collapsed: s.collapsed !== true }) : null;
    case 'repair-item': {
      const hp = rec(s.hp);
      if (num(hp.max) <= 0 || num(hp.value) >= num(hp.max)) {
        return refuse(t('Предмет не повреждён', 'The item is not damaged'));
      }
      const crafting = getStatistic(ctx.prepared, 'crafting', locale);
      const rank = crafting?.rank ?? 0;
      const restore = (outcome: 'criticalSuccess' | 'success', amount: number) => ({
        label: t(`Восстановить прочность: ${amount}`, `Restore ${amount} Hit Points`),
        actionId: `card:repair-restore:${itemId}:${amount}`,
        outcomes: [outcome],
      });
      return {
        rollRequest: {
          label: `${t('Починка', 'Repair')}: ${publicNameOf(item, locale)}`,
          formula: formatCheckFormula(crafting?.mod ?? 0),
          kind: 'skill',
          check: { action: 'repair', statistic: 'crafting' },
          dc: calculateLevelBasedDC(num(s.level), {
            proficiencyWithoutLevel: ctx.viewer.getSetting?.('proficiencyWithoutLevel') === true,
          }),
          traits: ['exploration', 'manipulate'],
          img: publicImgOf(item),
          actions: [
            restore('criticalSuccess', 10 + rank * 10),
            restore('success', 5 + rank * 5),
            {
              label: t('Бросить урон предмету: 2d6', 'Roll 2d6 damage to the item'),
              actionId: `card:repair-roll-damage:${itemId}`,
              outcomes: ['criticalFailure'],
            },
          ],
        },
      };
    }
    case 'toggle-identified': {
      if (ctx.viewer.isGm !== true) {
        return refuse(t('Опознать предмет может только мастер', 'Only the GM can identify an item'));
      }
      if (!isUnidentifiedItem(item)) return patch({ identified: false, unidentified: true });
      if (arg === 'now') return patch({ identified: true, unidentified: false });
      return identifyDialog(ctx, item);
    }
    case 'identify-dcs':
      return ctx.viewer.isGm === true ? identifyDialog(ctx, item, arg) : null;
    case 'identify-post':
      return ctx.viewer.isGm === true ? postIdentifyChecks(ctx, item, arg) : null;
    case 'edit-item':
      if (ctx.viewer.isGm !== true && isUnidentifiedItem(item)) {
        return refuse(t('Предмет не опознан', 'The item is not identified'));
      }
      return { openItemSheet: { itemId, actorId: actor.id } };
    case 'delete-item':
      return deleteItem(ctx, item);
    case 'use-consumable':
      return useConsumable(ctx, item);
    default:
      return null;
  }
}
