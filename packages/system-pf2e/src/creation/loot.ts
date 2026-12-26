import type {
  ActorItemsChange,
  ActorLootProvider,
  LootChanges,
  LootRefusal,
  LootTransferRequest,
  TradeGood,
} from '@delve/sdk';
import {
  OWNERSHIP_LEVELS,
  type ActorDocument,
  type ItemDocument,
  type TokenDocument,
} from '@delve/shared';
import { openItem } from '../actors/actorView.js';
import type { FeatSettings } from '../feats/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  EMPTY_COINS,
  addCoins,
  coinsToCopper,
  containerOf,
  copperToCoins,
  directContents,
  formatCoins,
  isPhysicalItem,
  itemQuantity,
  priceInCopper,
  removeCoins,
  takeItem,
  transferQuestion,
  type Coins,
} from '../inventory/index.js';
import { LootSystemSchema } from '../schemas/index.js';
import { receiveGear } from './addItem.js';
import { rec, type Locale } from './itemRules.js';
import { coinOf, goodsOf, purseOf } from './trade.js';

/**
 * Things that are open to those who do not own them: chests, shops and dead creatures
 * (`actor/loot`, `actor/item-transfer.ts`, `ActorPF2e#transferItemToActor` of `foundryvtt/pf2e`).
 */

/** A shop with endless goods sells as many pieces at once as the window lets one ask for. */
const ENDLESS_STOCK = 99;
/** Ammunition is bought in tens. */
const AMMO_BUNDLE = 10;

type MarkedToken = Pick<TokenDocument, 'overlayEffect'> | null | undefined;

// -------------------------------------------------------------------------
// Whose things are open
// -------------------------------------------------------------------------
const merchantOf = (actor: ActorDocument) => {
  if (actor.type !== 'loot') return null;
  const { lootSheetType, merchant } = rec(actor.system);
  return lootSheetType === 'Merchant'
    ? LootSystemSchema.parse({ lootSheetType, merchant: merchant ?? undefined }).merchant
    : null;
};

const hasCondition = (actor: ActorDocument, slug: string): boolean =>
  Boolean(rec(actor.system.conditions)[slug]) ||
  actor.items.some((it) => it.type === 'condition' && rec(it.system).slug === slug);

/** `CreaturePF2e#isDead`. */
export function isDeadCreature(actor: ActorDocument, token?: MarkedToken): boolean {
  if (token?.overlayEffect === 'dead' || hasCondition(actor, 'dead')) return true;
  const { value, max } = rec(rec(actor.system.attributes).hp);
  return (
    Number(max) > 0 &&
    Number(value) === 0 &&
    !hasCondition(actor, 'dying') &&
    !hasCondition(actor, 'unconscious')
  );
}

/** What the GM chose for this creature in "Configure"; `null` = as in the world. */
export function lootableChoice(actor: Pick<ActorDocument, 'flags'>): boolean | null {
  const { lootable } = rec(rec(actor.flags).pf2e);
  return typeof lootable === 'boolean' ? lootable : null;
}

// -------------------------------------------------------------------------
// Moving things
// -------------------------------------------------------------------------
interface MoveSettings {
  readonly locale: Locale;
  readonly prepare: (actor: ActorDocument) => ActorDocument;
  readonly settings: FeatSettings;
}

const NO_CHANGE: ActorItemsChange = { create: [], update: [], remove: [], notices: [] };

const withPurse = (change: ActorItemsChange, coins: Coins): ActorItemsChange => ({
  ...change,
  system: { ...change.system, coins },
});

/** Price of so many pieces at the terms of the merchant (`Coins.fromPrice`), in copper. */
const priceOf = (item: ItemDocument, quantity: number, multiplier: number): number =>
  priceInCopper(item, quantity * multiplier);

async function moveThing(
  request: LootTransferRequest,
  { prepare, settings }: MoveSettings,
): Promise<LootChanges | LootRefusal> {
  const { from, to, itemId, isPaid, locale } = request;
  const asked = Math.trunc(request.quantity ?? Infinity);
  if (!(asked >= 1)) return 'gone';

  const [fromPurse, toPurse] = [purseOf(from), purseOf(to)];
  const coin = coinOf(itemId);
  if (coin) {
    const count = Math.min(asked, fromPurse[coin]);
    if (count < 1) return 'gone';
    return [
      withPurse(NO_CHANGE, { ...fromPurse, [coin]: fromPurse[coin] - count }),
      withPurse(NO_CHANGE, addCoins(toPurse, { [coin]: count })),
    ];
  }

  const item = from.items.find((it) => it.id === itemId);
  if (!item || !isPhysicalItem(item) || itemQuantity(item) < 1) return 'gone';
  const seller = isPaid ? merchantOf(from) : null;
  const buyer = isPaid && !seller ? merchantOf(to) : null;
  if (seller && item.type === 'backpack' && directContents(from.items, itemId).length > 0) {
    return 'container';
  }
  const isEndless = seller?.unlimitedStock === true;
  const quantity = Math.min(asked, isEndless ? ENDLESS_STOCK : itemQuantity(item));
  const taken = takeItem(from.items, itemId, quantity);
  if (!taken) return 'gone';
  const [first, ...companions] = taken.given;
  const given = [{ ...first!, system: { ...first!.system, quantity } }, ...companions];

  const price = copperToCoins(
    priceOf(item, quantity, seller?.buyMultiplier ?? buyer?.sellMultiplier ?? 0),
  );
  const paid = buyer?.infiniteFunds ? toPurse : removeCoins(toPurse, price);
  if (!paid) return buyer ? 'merchantFunds' : 'funds';
  const received = await receiveGear({ actor: to, locale, prepare, settings }, [given], {
    containerId: request.containerId ?? null,
    newStack: request.newStack ?? false,
  });
  // Coins that lay among the things have gone into the purse of the receiver
  const pocketed = rec(received.system).coins as Coins | undefined;
  const found = pocketed ? coinsToCopper(pocketed) - coinsToCopper(toPurse) : 0;
  const isDeal = seller !== null || buyer !== null;

  const left: ActorItemsChange = isEndless
    ? NO_CHANGE
    : { ...NO_CHANGE, update: taken.left ? [taken.left] : [], remove: taken.gone };
  return [
    isDeal && !seller?.infiniteFunds ? withPurse(left, addCoins(fromPurse, price)) : left,
    found > 0
      ? withPurse(received, isDeal ? addCoins(paid, copperToCoins(found)) : pocketed!)
      : isDeal
        ? withPurse(received, paid)
        : received,
  ];
}

/** Everything goes over: bags with what is in them, equal things onto one stack, the coins. */
async function moveAll(
  from: ActorDocument,
  to: ActorDocument,
  { locale, prepare, settings }: MoveSettings,
): Promise<LootChanges | null> {
  const loose = from.items.filter(
    (it) => isPhysicalItem(it) && itemQuantity(it) > 0 && !containerOf(from.items, it),
  );
  const taken = loose.flatMap((it) => takeItem(from.items, it.id) ?? []);
  const coins = purseOf(from);
  if (taken.length === 0 && coinsToCopper(coins) === 0) return null;
  const received = await receiveGear(
    { actor: to, locale, prepare, settings },
    taken.map((it) => it.given),
  );
  const purse = (rec(received.system).coins as Coins | undefined) ?? purseOf(to);
  return [
    withPurse({ ...NO_CHANGE, remove: taken.flatMap((it) => it.gone) }, EMPTY_COINS),
    withPurse(received, addCoins(purse, coins)),
  ];
}

// -------------------------------------------------------------------------
// What the table reads
// -------------------------------------------------------------------------
type Message = Parameters<ActorLootProvider['message']>[0];
type Side = Message['from'];
type Kind = 'own' | 'merchant' | 'body' | 'store';

const kindOf = ({ actor, owned }: Side): Kind =>
  merchantOf(actor) ? 'merchant' : owned ? 'own' : actor.type === 'npc' ? 'body' : 'store';

const SUBTITLES = {
  buy: { ru: 'Купить предмет', en: 'Buy item' },
  deposit: { ru: 'Положить предмет', en: 'Deposit item' },
  give: { ru: 'Передать предмет', en: 'Give item' },
  loot: { ru: 'Обыскать тело', en: 'Loot item' },
  plant: { ru: 'Подложить предмет', en: 'Plant Item' },
  sell: { ru: 'Продать предмет', en: 'Sell item' },
  take: { ru: 'Взять предмет', en: 'Take item' },
  transfer: { ru: 'Переложить предмет', en: 'Transfer item' },
} as const;

type Deed = Exclude<keyof typeof SUBTITLES, 'buy'>;

interface Told {
  readonly deed: Deed;
  readonly speaker: string;
  readonly giver: string;
  readonly receiver: string;
}

/** Who did what (`ItemTransfer##sendMessage`). */
function tell({ from, to, requester }: Message, isSale: boolean): Told {
  const [source, target] = [kindOf(from), kindOf(to)];
  const told = (deed: Deed, speaker: string, giver = from.name, receiver = to.name): Told => ({
    deed,
    speaker,
    giver,
    receiver,
  });
  if (source === 'merchant') {
    // Somebody buys a thing and puts it straight into a chest
    return target === 'own' || target === 'merchant'
      ? told('sell', from.name)
      : told('sell', requester, from.name, requester);
  }
  if (target === 'merchant') {
    const giver = source === 'own' ? from.name : requester;
    return told(isSale ? 'sell' : 'give', giver, giver);
  }
  if (source === 'own') return told(target === 'body' ? 'plant' : 'deposit', from.name);
  if (target === 'own') return told(source === 'body' ? 'loot' : 'take', to.name);
  return told('transfer', requester);
}

/** Russian names are not declined, so the other side stands apart from the sentence. */
function sentence({ deed, giver, receiver }: Told, thing: string, who: string, ru: boolean) {
  switch (deed) {
    case 'deposit':
      return ru
        ? `${giver} кладёт: ${thing}. Куда: ${receiver}.`
        : `${giver} deposits ${thing} in ${receiver}.`;
    case 'give':
      return ru
        ? `${giver} отдаёт: ${thing}. Кому: ${receiver}.`
        : `${giver} gives ${thing} to ${receiver}.`;
    case 'loot':
      return ru
        ? `${receiver} забирает: ${thing}. С тела: ${giver}.`
        : `${receiver} loots ${thing} off ${giver}.`;
    case 'plant':
      return ru
        ? `${giver} подкладывает: ${thing}. На тело: ${receiver}.`
        : `${giver} plants ${thing} on ${receiver}.`;
    case 'sell':
      return ru
        ? `${giver} продаёт: ${thing}. Покупатель: ${receiver}.`
        : `${giver} sells ${thing} to ${receiver}.`;
    case 'take':
      return ru
        ? `${receiver} берёт: ${thing}. Откуда: ${giver}.`
        : `${receiver} takes ${thing} from ${giver}.`;
    default:
      return ru
        ? `${who} перекладывает: ${thing}. Откуда: ${giver}. Куда: ${receiver}.`
        : `${who} moves ${thing} from ${giver} to ${receiver}.`;
  }
}

function messageOf(deal: Message, locale: Locale): ReturnType<ActorLootProvider['message']> {
  const { from, to, good, quantity, requester } = deal;
  const ru = locale === 'ru';
  const titled = (deed: keyof typeof SUBTITLES): string =>
    `${ru ? 'Взаимодействие' : 'Interact'}: ${SUBTITLES[deed][locale]}`;
  const common = {
    traits: ['manipulate'],
    actionCost: from.actor.type === 'loot' && to.actor.type === 'loot' ? '2' : '1',
  };
  if (!good) {
    return {
      ...common,
      speaker: to.name,
      title: titled('buy'),
      content: ru
        ? `${to.name} тянется за монетами, но их не хватает!`
        : `${to.name} reaches for their coins but comes up short!`,
      img: to.actor.img ?? resolvePf2eIcon(null, 'action'),
    };
  }
  const told = tell(deal, deal.isPaid && !coinOf(good.id));
  const thing = `${quantity > 1 ? `${quantity} × ` : ''}${good.link ?? good.name[locale]}`;
  return {
    ...common,
    speaker: told.speaker,
    title: titled(told.deed),
    content: sentence(told, thing, requester, ru),
    img: good.img,
  };
}

// -------------------------------------------------------------------------
// Provider
// -------------------------------------------------------------------------
export function createActorLootProvider(options: {
  readonly prepare: (actor: ActorDocument) => ActorDocument;
  readonly settings: () => FeatSettings;
  /** World setting `lootableNPCs`. */
  readonly lootsCreatures: () => boolean;
  /** World setting `reachEnforcement`. */
  readonly checksReach: (kind: 'corpses' | 'loot' | 'merchants') => boolean;
}): ActorLootProvider {
  const { prepare, settings, lootsCreatures, checksReach } = options;
  const isBody = (actor: ActorDocument, token?: MarkedToken): boolean =>
    actor.type === 'npc' &&
    (lootableChoice(actor) ?? lootsCreatures()) &&
    isDeadCreature(actor, token);
  const dealOf: ActorLootProvider['dealOf'] = (from, to) =>
    merchantOf(from) ? 'purchase' : merchantOf(to) ? 'sale' : null;
  const good = (actor: ActorDocument, itemId: string): TradeGood | null =>
    goodsOf(actor).find((it) => it.id === itemId) ?? null;

  return {
    isListed: ({ type }, access) => type !== 'loot' || access >= OWNERSHIP_LEVELS.OBSERVER,
    isOpen: (actor, access, token) =>
      actor.type === 'loot' || actor.type === 'party'
        ? access >= OWNERSHIP_LEVELS.LIMITED
        : isBody(actor, token),
    remains(actor, token) {
      if (!isBody(actor, token)) return null;
      return {
        type: actor.type,
        img: actor.img,
        system: { coins: purseOf(actor) },
        items: actor.items.filter(isPhysicalItem).map(openItem),
      };
    },
    checksReach: (actor) =>
      actor.type === 'party'
        ? false
        : checksReach(actor.type === 'npc' ? 'corpses' : merchantOf(actor) ? 'merchants' : 'loot'),
    dealOf,
    good,
    ask({ from, to, itemId, containerId, locale, mayGive }) {
      const coin = coinOf(itemId);
      if (coin) {
        const max = purseOf(from)[coin];
        return max > 1 ? { quantity: max, max, stackable: false } : null;
      }
      const item = from.items.find((it) => it.id === itemId);
      if (!item || !isPhysicalItem(item)) return null;
      const deal = dealOf(from, to);
      const known = transferQuestion(to.items, item, containerId ?? null);
      const seller = merchantOf(from);
      const max = seller?.unlimitedStock ? ENDLESS_STOCK : itemQuantity(item);
      if (max < 2 && !(deal && mayGive)) return null;
      const multiplier = seller?.buyMultiplier ?? merchantOf(to)?.sellMultiplier ?? 0;
      const isAmmo = rec(item.system).category === 'ammo';
      return {
        quantity: deal === 'purchase' ? Math.min(max, isAmmo ? AMMO_BUNDLE : 1) : max,
        max,
        stackable: known?.stackable ?? false,
        ...(deal
          ? {
              price: (quantity: number) =>
                formatCoins(copperToCoins(priceOf(item, quantity, multiplier)), locale),
            }
          : {}),
      };
    },
    transfer: (request) =>
      moveThing(request, { locale: request.locale, prepare, settings: settings() }),
    transferAll: (from, to, locale) => moveAll(from, to, { locale, prepare, settings: settings() }),
    message: messageOf,
  };
}
