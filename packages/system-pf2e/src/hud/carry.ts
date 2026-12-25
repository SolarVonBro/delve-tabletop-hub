import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { TokenHudInteractionResult } from '@delve/sdk';
import type { CharacterDerivedData } from '../actors/index.js';
import {
  acceptsAttachment,
  attachItem,
  canBeInvested,
  carryPatch,
  containerOf,
  containersFor,
  detachItem,
  duplicateItem,
  handsHeld,
  hasInvestedTrait,
  isAttachable,
  isEquipped,
  isInSlot,
  isInsideOf,
  isInvested,
  mergeStacks,
  requiredHands,
  sortBeside,
  stowItem,
  stowsItems,
  subitemsOf,
  usageOf,
  wornSlotOf,
  type WornSlot,
} from '../inventory/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { lowerShield } from './auxiliary.js';
import {
  publicImgOf,
  publicNameOf,
  refuse,
  replaceItem,
  sysOf,
  text,
  withItemSystem,
  type HudActionContext,
  type HudLocale,
} from './shared.js';
import { getStatistic } from './stats.js';

/**
 * Where the gear is and how it is worn, for the sheet and the HUD alike: `carry-type.hbs`,
 * `CreaturePF2e#changeCarryType`, `CharacterPF2e#toggleInvested`, `ItemAttacher` of `foundryvtt/pf2e`.
 */

const SLOT_NAMES: Readonly<Record<WornSlot, readonly [ru: string, en: string]>> = {
  amulet: ['амулет', 'Amulet'],
  anklets: ['на щиколотках', 'Anklets'],
  armbands: ['на предплечьях', 'Armbands'],
  armor: ['доспех', 'Armor'],
  backpack: ['за спиной', 'Backpack'],
  barding: ['попона', 'Barding'],
  belt: ['пояс', 'Belt'],
  beltpouch: ['поясная сумка', 'Belt Pouch'],
  bracelet: ['браслет', 'Bracelet'],
  bracers: ['наручи', 'Bracers'],
  circlet: ['обруч', 'Circlet'],
  cloak: ['плащ', 'Cloak'],
  clothing: ['одежда', 'Clothing'],
  collar: ['ошейник', 'Collar'],
  crown: ['корона', 'Crown'],
  epaulet: ['эполет', 'Epaulet'],
  eyeglasses: ['очки', 'Eyeglasses'],
  eyepiece: ['на глазах', 'Eyepiece'],
  footwear: ['обувь', 'Footwear'],
  garment: ['облачение', 'Garment'],
  gloves: ['перчатки', 'Gloves'],
  headwear: ['головной убор', 'Headwear'],
  horseshoes: ['подковы', 'Horseshoes'],
  mask: ['маска', 'Mask'],
  necklace: ['ожерелье', 'Necklace'],
  onbelt: ['на поясе', 'On Belt'],
  ring: ['кольцо', 'Ring'],
  saddle: ['седло', 'Saddle'],
  shoes: ['туфли', 'Shoes'],
  wrist: ['на запястьях', 'On Wrists'],
};

export interface CarryOption {
  /** What `set-carry:<item>:` takes. */
  readonly value: string;
  readonly label: string;
  /** Lucide icon of the design system. */
  readonly icon: string;
  readonly selected: boolean;
}

const carryTypeOf = (item: ItemDocument): string => text(sysOf(item).carryType) || 'worn';

/** The ways to carry the item, in the order of the reference. */
export function carryOptions(
  items: readonly ItemDocument[],
  item: ItemDocument,
  locale: HudLocale,
): CarryOption[] {
  const t = (ru: string, en: string): string => (locale === 'ru' ? ru : en);
  const carryType = carryTypeOf(item);
  const slot = wornSlotOf(item) as WornSlot | null;
  const inSlot = isInSlot(item);
  const canStow = items.some(
    (it) =>
      it.type === 'backpack' &&
      stowsItems(it) &&
      !containerOf(items, it) &&
      !isInsideOf(items, it.id, item.id),
  );
  const held = (hands: 1 | 2): CarryOption => ({
    value: `held=${hands}`,
    label: hands === 1 ? t('В одной руке', 'Held 1H') : t('В двух руках', 'Held 2H'),
    icon: 'hand',
    selected: carryType === 'held' && handsHeld(item) === hands,
  });
  const other = (value: string, label: string, icon: string, selected: boolean): CarryOption => ({
    value,
    label,
    icon,
    selected,
  });
  return [
    ...(isAttachable(item)
      ? [other('attached', t('Закрепить на предмете', 'Attached'), 'paperclip', false)]
      : []),
    held(1),
    held(2),
    ...(usageOf(item).type === 'implanted'
      ? [other('implanted', t('Вживлено', 'Implanted'), 'plug', carryType === 'implanted')]
      : []),
    ...(slot
      ? [
          other(
            'slot',
            `${t('Надето', 'Worn')} (${SLOT_NAMES[slot][locale === 'ru' ? 0 : 1]})`,
            'shirt',
            inSlot,
          ),
        ]
      : []),
    other(
      'worn',
      slot ? t('При себе', 'Worn') : t('Надето', 'Worn'),
      'shirt',
      carryType === 'worn' && !inSlot,
    ),
    ...(canStow || carryType === 'stowed'
      ? [other('stowed', t('Убрано', 'Stowed'), 'package', carryType === 'stowed')]
      : []),
    other('dropped', t('Брошено', 'Dropped'), 'grip-horizontal', carryType === 'dropped'),
  ];
}

export function setCarry(
  ctx: HudActionContext,
  item: ItemDocument,
  target: string,
): TokenHudInteractionResult | null {
  const { actor, t } = ctx;
  if (target === 'attached') return attachDialog(ctx, item);
  if (target === 'stowed' || target.startsWith('in=')) {
    const free = containersFor(actor.items, item);
    const current = containerOf(actor.items, item);
    const container = target.startsWith('in=')
      ? actor.items.find((it) => it.id === target.slice(3) && it.type === 'backpack')
      : free.filter(stowsItems).find((it) => it.id !== current?.id);
    if (!container) {
      return target === 'stowed' && !current
        ? refuse(t('Некуда убрать: нет контейнера', 'There is no container to stow it in'))
        : null;
    }
    if (!free.includes(container)) {
      return refuse(
        t('Контейнер нельзя положить в самого себя', 'A container cannot be placed inside itself'),
      );
    }
    const items = stowItem(actor.items, item.id, container);
    return { actorItemsPatch: item.type === 'shield' ? lowerShield(items) : items };
  }
  const [value = '', hands] = target.split('=');
  const inSlot = value === 'slot';
  if (!['held', 'worn', 'slot', 'dropped', 'implanted'].includes(value)) return null;
  const patch = carryPatch(item, inSlot ? 'worn' : value, {
    hands: hands === '2' ? 2 : hands === '1' ? 1 : 0,
    inSlot,
  });
  const isDonned = item.type === 'armor' && patch.equipped === true;
  const items = actor.items.map((it) => {
    if (it.id === item.id) return withItemSystem(it, patch);
    // Only one armor can be worn
    return isDonned && it.type === 'armor' && isEquipped(it)
      ? withItemSystem(it, { equipped: false })
      : it;
  });
  return {
    actorItemsPatch: item.type === 'shield' && value !== 'held' ? lowerShield(items) : items,
  };
}

/** Investing an item puts it on first; how many may be invested depends on the character. */
export function toggleInvested(
  ctx: HudActionContext,
  item: ItemDocument,
): TokenHudInteractionResult | null {
  const { actor, prepared, t } = ctx;
  if (!hasInvestedTrait(item)) return null;
  if (!canBeInvested(item)) {
    return refuse(
      t(
        'Инвестировать можно только предмет под рукой',
        'Only an item within reach can be invested',
      ),
    );
  }
  if (isInvested(item)) {
    return { actorItemsPatch: replaceItem(actor, item.id, { invested: false }) };
  }
  const usage = usageOf(item);
  const carryType = usage.type === 'carried' ? 'worn' : usage.type;
  const place = isEquipped(item)
    ? null
    : setCarry(
        ctx,
        item,
        carryType === 'held' ? `held=${requiredHands(item)}` : usage.where ? 'slot' : carryType,
      );
  const base = place?.actorItemsPatch ?? actor.items;
  const items = base.map((it) => (it.id === item.id ? withItemSystem(it, { invested: true }) : it));
  const { bulk } = (prepared.system.derived ?? {}) as Partial<CharacterDerivedData>;
  const max = bulk?.investedMax ?? 10;
  const count = items.filter((it) => isInvested(it)).length;
  return {
    actorItemsPatch: items,
    message:
      count > max
        ? t(`Инвестировано больше ${max} предметов`, `More than ${max} items invested`)
        : undefined,
  };
}

// -------------------------------------------------------------------------
// Attachments
// -------------------------------------------------------------------------
function attachDialog(ctx: HudActionContext, item: ItemDocument): TokenHudInteractionResult | null {
  const { actor, locale, t, viewer } = ctx;
  if (!isAttachable(item)) return null;
  const targets = actor.items
    .filter((it) => acceptsAttachment(it, item))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  const name = publicNameOf(item, locale);
  if (targets.length === 0) {
    return refuse(
      t(
        `Не к чему прикрепить «${name}»`,
        `No item was found that can accept ${name} as an attachment.`,
      ),
    );
  }
  return {
    dialog: {
      title: `${t('Прикрепить', 'Attach')}: ${name}`,
      img: publicImgOf(item),
      form: {
        fields: [
          {
            id: 'target',
            label: t('К чему', 'Attach to'),
            type: 'select',
            value: targets[0]!.id,
            options: targets.map((it) => ({ value: it.id, label: publicNameOf(it, locale) })),
          },
          ...(getStatistic(ctx.prepared, 'crafting', locale)
            ? [
                {
                  id: 'check',
                  label: t('Проверка Ремесла', 'Crafting Check'),
                  type: 'checkbox' as const,
                  value: viewer.isGm !== true,
                },
              ]
            : []),
        ],
        actionPrefix: `attach-item:${item.id}:`,
        confirmLabel: t('Прикрепить', 'Attach'),
      },
    },
  };
}

/** `attach-item:<item>:target=<id>&check=true`: the check comes first, its card finishes the work. */
export function attachTo(
  ctx: HudActionContext,
  item: ItemDocument,
  query: string,
): TokenHudInteractionResult | null {
  const { actor, locale, t } = ctx;
  const params = new URLSearchParams(query);
  const target = actor.items.find((it) => it.id === params.get('target'));
  if (!target) return null;
  const items = attachItem(actor.items, item.id, target.id);
  const [name, onto] = [publicNameOf(item, locale), publicNameOf(target, locale)];
  if (!items) return refuse(t(`«${name}» сюда не крепится`, `${name} cannot be attached there`));
  const crafting = params.get('check') === 'true' && getStatistic(ctx.prepared, 'crafting', locale);
  if (!crafting) {
    return {
      actorItemsPatch: items,
      message: t(`«${name}» закреплено на «${onto}»`, `${name} is now attached to ${onto}.`),
    };
  }
  return {
    rollRequest: {
      label: `${t('Прикрепить', 'Attach')}: ${name}`,
      formula: formatCheckFormula(crafting.mod),
      kind: 'skill',
      check: { action: 'attach', statistic: 'crafting' },
      dc: 10,
      img: publicImgOf(item),
      actions: [
        {
          label: t(`Закрепить на «${onto}»`, `Attach to ${onto}`),
          actionId: `card:attach-item:${item.id}:${target.id}`,
          outcomes: ['criticalSuccess', 'success'],
        },
      ],
    },
  };
}

export function detachFrom(
  ctx: HudActionContext,
  parent: ItemDocument,
  subitemId: string,
): TokenHudInteractionResult | null {
  const items = detachItem(ctx.actor.items, parent.id, subitemId);
  return items && { actorItemsPatch: items };
}

export const attachmentsOf = (item: ItemDocument): ItemDocument[] => subitemsOf(item);

// -------------------------------------------------------------------------
// Rows of the list
// -------------------------------------------------------------------------
/** Dropped onto another row: equal things make one stack, others stand beside it. */
export function stackOrSort(
  { actor }: HudActionContext,
  item: ItemDocument,
  arg: string,
): TokenHudInteractionResult | null {
  const [besideId = '', place = ''] = arg.split(':');
  const items =
    place === 'stack'
      ? mergeStacks(actor.items, item.id, besideId)
      : sortBeside(moveBeside(actor.items, item, besideId), item.id, besideId, place === 'after');
  return items && { actorItemsPatch: items };
}

/** An item sorted into the list of another container moves there. */
function moveBeside(
  items: ActorDocument['items'],
  item: ItemDocument,
  besideId: string,
): ItemDocument[] {
  const beside = items.find((it) => it.id === besideId);
  const holder = beside ? containerOf(items, beside) : null;
  if (!beside || holder?.id === containerOf(items, item)?.id) return [...items];
  if (holder && isInsideOf(items, holder.id, item.id)) return [...items];
  return stowItem(items, item.id, holder);
}

export function duplicate(
  { actor }: HudActionContext,
  item: ItemDocument,
): TokenHudInteractionResult | null {
  const items = duplicateItem(actor.items, item.id);
  return items && { actorItemsPatch: items };
}
