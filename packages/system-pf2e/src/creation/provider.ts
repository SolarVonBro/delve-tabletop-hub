import type { ActorItemsProvider } from '@delve/sdk';
import type { ActorDocument } from '@delve/shared';
import type { FeatSettings } from '../feats/index.js';
import {
  changeGear,
  findGear,
  isPhysicalItem,
  takeItem,
  transferQuestion,
} from '../inventory/index.js';
import { addItem, refreshGrants, removeItems } from './addItem.js';
import { createActorLootProvider } from './loot.js';
import { createActorTradeProvider } from './trade.js';

/** Items of an actor for the client: the only way items get on and off an actor. */
export function createActorItemsProvider(options: {
  readonly prepare: (actor: ActorDocument) => ActorDocument;
  /** World settings that say how many classes and feat slots there are. */
  readonly settings: () => FeatSettings;
  /** World setting `reachEnforcement`: whose things only those get who reach them. */
  readonly checksReach?: (kind: 'corpses' | 'loot' | 'merchants') => boolean;
  /** World setting `lootableNPCs`. */
  readonly lootsCreatures?: () => boolean;
}): ActorItemsProvider {
  const { prepare, settings, checksReach = () => false, lootsCreatures = () => true } = options;
  return {
    trade: createActorTradeProvider({
      prepare,
      settings,
      checksReach: () => checksReach('merchants'),
    }),
    loot: createActorLootProvider({ prepare, settings, checksReach, lootsCreatures }),
    addItem: ({ item, choose, ...request }) =>
      addItem({
        ...request,
        source: item,
        settings: settings(),
        prepare,
        choose: ({ effectName, ...question }) => choose({ ...question, itemName: effectName }),
      }),
    isGear: isPhysicalItem,
    askQuantity: ({ actor, item, containerId }) => transferQuestion(actor.items, item, containerId),
    findNested: (actor, id) => findGear(actor.items, id) ?? null,
    replaceNested: (items, item) => changeGear(items, item.id, () => item),
    takeItem: ({ actor, id, quantity }) => {
      const taken = takeItem(actor.items, id, quantity);
      return (
        taken && {
          given: taken.given,
          left: {
            create: [],
            update: taken.left ? [taken.left] : [],
            remove: taken.gone,
            notices: [],
          },
        }
      );
    },
    removeItems: ({ actor, ids, locale }) => removeItems(actor, ids, locale),
    refreshItems: ({ actor, locale, worldItems, choose }) =>
      refreshGrants({
        actor,
        locale,
        worldItems,
        settings: settings(),
        prepare,
        choose:
          choose &&
          (({ effectName, ...question }) => choose({ ...question, itemName: effectName })),
      }),
  };
}
