import type { ActorItemsChange, ActorTradeProvider, TradeGood, TradeOffer } from '@delve/sdk';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import { baseReachFt } from '../combat/tokenGeometry.js';
import type { FeatSettings } from '../feats/index.js';
import { publicImgOf, publicNameOf } from '../hud/shared.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  EMPTY_COINS,
  addCoins,
  ejectContents,
  isPhysicalItem,
  isStowed,
  itemQuantity,
  normalizeCoins,
  takeItem,
  type Coins,
} from '../inventory/index.js';
import { receiveGear, type CreationInput } from './addItem.js';
import { rec } from './itemRules.js';

/** Exchange of things between two creatures (`TradeDialog` of `foundryvtt/pf2e`). */

type Alliance = 'party' | 'opposition' | null;

const TRADERS: ReadonlySet<string> = new Set(['character', 'npc']);

function allianceOf(actor: ActorDocument): Alliance {
  const { alliance } = rec(actor.system.details);
  if (alliance === undefined) return actor.type === 'character' ? 'party' : 'opposition';
  return alliance === 'party' || alliance === 'opposition' ? alliance : null;
}

// -------------------------------------------------------------------------
// Goods
// -------------------------------------------------------------------------
/** Coins are things in Foundry; here they are the purse of the creature, one entry for each kind. */
const COINS = {
  pp: { ru: 'Платиновые монеты', en: 'Platinum Pieces', icon: 'platinum' },
  gp: { ru: 'Золотые монеты', en: 'Gold Pieces', icon: 'gold' },
  sp: { ru: 'Серебряные монеты', en: 'Silver Pieces', icon: 'silver' },
  cp: { ru: 'Медные монеты', en: 'Copper Pieces', icon: 'copper' },
} as const;
type Coin = keyof typeof COINS;
const COIN_KEYS = Object.keys(COINS) as Coin[];
const COIN_PREFIX = 'coins:';

export const coinOf = (goodId: string): Coin | undefined =>
  COIN_KEYS.find((key) => goodId === `${COIN_PREFIX}${key}`);

export const purseOf = (actor: ActorDocument): Coins =>
  normalizeCoins(rec(actor.system.coins) as Partial<Coins>);

export function goodsOf(actor: ActorDocument): TradeGood[] {
  const purse = purseOf(actor);
  return [
    ...COIN_KEYS.filter((key) => purse[key] > 0).map((key) => {
      const { ru, en, icon } = COINS[key];
      return {
        id: `${COIN_PREFIX}${key}`,
        name: { ru, en },
        img: resolvePf2eIcon(`equipment/treasure/currency/${icon}-pieces.webp`, 'treasure'),
        quantity: purse[key],
        stowed: false,
      };
    }),
    ...actor.items
      .filter((item) => isPhysicalItem(item) && itemQuantity(item) > 0)
      .map((item) => ({
        id: item.id,
        name: { ru: publicNameOf(item, 'ru'), en: publicNameOf(item, 'en') },
        img: publicImgOf(item),
        quantity: itemQuantity(item),
        stowed: isStowed(actor.items, item),
      })),
  ];
}

// -------------------------------------------------------------------------
// Exchange
// -------------------------------------------------------------------------
interface Taken {
  /** The giver without what it has given. */
  readonly actor: ActorDocument;
  readonly bundles: readonly (readonly ItemDocument[])[];
  readonly coins: Coins;
  readonly updated: ReadonlyMap<string, ItemDocument>;
  readonly gone: ReadonlySet<string>;
}

/** `null` = there is less of something than was offered. */
function takeOffer({ actor, marked }: TradeOffer): Taken | null {
  const purse = { ...purseOf(actor) };
  const coins = { ...EMPTY_COINS };
  const bundles: ItemDocument[][] = [];
  const updated = new Map<string, ItemDocument>();
  const gone = new Set<string>();
  for (const [id, count] of Object.entries(marked)) {
    if (count <= 0) continue;
    const coin = coinOf(id);
    if (coin) {
      if (purse[coin] < count) return null;
      purse[coin] -= count;
      coins[coin] += count;
      continue;
    }
    const item = actor.items.find((it) => it.id === id);
    const taken =
      item && itemQuantity(item) >= count
        ? takeItem(actor.items, id, count, { contents: false })
        : null;
    if (!taken) return null;
    bundles.push(taken.given);
    if (taken.left) updated.set(id, taken.left);
    for (const goneId of taken.gone) gone.add(goneId);
  }
  // What lay in a bag that is given away stays, unless it was offered as well
  const rest = actor.items.map((it) => updated.get(it.id) ?? it);
  for (const item of ejectContents(rest, gone)) updated.set(item.id, item);
  return {
    actor: {
      ...actor,
      items: rest.filter((it) => !gone.has(it.id)).map((it) => updated.get(it.id) ?? it),
      system: { ...actor.system, coins: purse },
    },
    bundles,
    coins,
    updated,
    gone,
  };
}

async function settle(
  left: Taken,
  received: Taken,
  input: Omit<CreationInput, 'actor'>,
): Promise<ActorItemsChange> {
  const change = await receiveGear({ ...input, actor: left.actor }, received.bundles);
  const updated = new Map([...left.updated, ...change.update.map((it) => [it.id, it] as const)]);
  // Coins that lay among the things have gone into the purse
  const purse = rec(change.system).coins ?? left.actor.system.coins;
  return {
    create: change.create,
    update: [...updated.values()],
    remove: [...left.gone],
    system: { coins: addCoins(purse as Coins, received.coins) },
    notices: [],
  };
}

// -------------------------------------------------------------------------
// Provider
// -------------------------------------------------------------------------
export function createActorTradeProvider(options: {
  readonly prepare: (actor: ActorDocument) => ActorDocument;
  readonly settings: () => FeatSettings;
  /** World setting `reachEnforcement`: traders have to be within reach of each other. */
  readonly checksReach: () => boolean;
}): ActorTradeProvider {
  const { prepare, settings, checksReach } = options;
  return {
    relation(self, other) {
      if (!TRADERS.has(self.type) || !TRADERS.has(other.type)) return null;
      const theirs = allianceOf(other);
      if (theirs === null) return 'neutral';
      return allianceOf(self) === theirs ? 'ally' : null;
    },
    checksReach,
    reach: (actor, token) =>
      baseReachFt(token, actor.system.derived ? actor : prepare(actor), 'manipulate'),
    goods: goodsOf,
    async exchange([a, b], locale) {
      const [ours, theirs] = [takeOffer(a), takeOffer(b)];
      if (!ours || !theirs) return null;
      const input = { locale, prepare, settings: settings() };
      return [await settle(ours, theirs, input), await settle(theirs, ours, input)];
    },
    card({ giver, receiver, good }, locale) {
      const ru = locale === 'ru';
      const interact = ru ? 'Взаимодействие' : 'Interact';
      const common = { traits: ['manipulate'] };
      if (!good) {
        return {
          ...common,
          title: `${interact}: ${ru ? 'Обмен предметами' : 'Exchange Items'}`,
          content: ru
            ? `${giver} и ${receiver} обмениваются предметами.`
            : `${giver} and ${receiver} exchange items.`,
          img: resolvePf2eIcon('actions/interact/trade.webp', 'action'),
          actionCost: '2',
        };
      }
      const name = good.name[locale];
      return {
        ...common,
        title: `${interact}: ${ru ? 'Передать предмет' : 'Give Item'}`,
        content: ru
          ? `${giver} передаёт «${name}» персонажу ${receiver}.`
          : `${giver} gives ${name} to ${receiver}.`,
        img: good.img,
        actionCost: '1',
      };
    },
  };
}
