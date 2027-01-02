import { shallowRef, type ShallowRef } from 'vue';
import type {
  ActorItemAnswer,
  ActorItemQuestion,
  ActorItemsChange,
  ActorItemsProvider,
} from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';

/**
 * The one way items get on and off an actor: sheets, the directory, drops on tokens, the HUD and
 * the hotbar all come here. The game system says what else changes (questions, granted items, one
 * class in place of another); without a system the item is added as it is.
 */

/** An actor or an unlinked token that holds items. */
export interface ItemHolder {
  readonly id: string;
  /** Stored actor without derived data; `null` when it is gone. */
  read(): ActorDocument | null;
  apply(change: ActorItemsChange): void;
}

/** Window with a question; it stays while the answer is checked. */
export interface OpenItemQuestion {
  readonly id: number;
  readonly question: ActorItemQuestion;
  readonly busy: boolean;
  /** `null` = the window was closed. */
  readonly answer: (answer: ActorItemAnswer | null) => void;
}

export interface ActorItemsOptions {
  readonly provider: () => ActorItemsProvider | null;
  readonly locale: () => 'ru' | 'en';
  readonly worldItems: () => readonly ItemDocument[];
  readonly notify: (text: string, level: 'info' | 'warning') => void;
  /** Opens the window where the user goes on with what was added. */
  readonly onPanel?: (holder: ItemHolder, panel: NonNullable<ActorItemsChange['panel']>) => void;
  /** Says that a question was closed and nothing was added. */
  readonly onCancelled: (itemName: string) => void;
}

/** The items after a change; new versions stay where the old ones were. */
export function withItemsChange(
  items: readonly ItemDocument[],
  { create, update, remove }: ActorItemsChange,
): ItemDocument[] {
  const next = new Map(update.map((it) => [it.id, it]));
  const gone = new Set(remove);
  return [...items.filter((it) => !gone.has(it.id)).map((it) => next.get(it.id) ?? it), ...create];
}

/** A rule that is met, unmet and met again would never come to rest. */
const MAX_REFRESHES = 3;

const isEmpty = ({ create, update, remove, system }: ActorItemsChange): boolean =>
  !system && create.length + update.length + remove.length === 0;

export interface AddOptions {
  /** Place on the sheet the item was dropped on; the system knows what it means. */
  readonly targetSlot?: string | null;
  /** Container of the actor the item was dropped into. */
  readonly containerId?: string | null;
  /** The item comes from another actor, together with these. */
  readonly companions?: readonly ItemDocument[];
  /** An item from another actor stays apart from the same ones. */
  readonly newStack?: boolean;
  /** Told of an added item that the system itself has said nothing about. */
  readonly announce?: (item: ItemDocument) => void;
}

export interface MoveOptions extends AddOptions {
  /** Pieces of a stack; all by default. */
  readonly quantity?: number;
  /** The giver keeps what it had. */
  readonly copy?: boolean;
}

export function createActorItems(options: ActorItemsOptions): {
  readonly questions: ShallowRef<readonly OpenItemQuestion[]>;
  add: (
    holder: ItemHolder,
    item: ItemDocument,
    options?: AddOptions,
  ) => Promise<ItemDocument | null>;
  move: (
    giver: ItemHolder,
    itemId: string,
    receiver: ItemHolder,
    options?: MoveOptions,
  ) => Promise<ItemDocument | null>;
  make: (actor: ActorDocument, item: ItemDocument) => Promise<readonly ItemDocument[]>;
  remove: (holder: ItemHolder, ids: readonly string[]) => boolean;
  refresh: (holder: ItemHolder) => Promise<void>;
} {
  const { provider, locale, worldItems } = options;
  const questions = shallowRef<readonly OpenItemQuestion[]>([]);
  let lastId = 0;

  const close = (id: number): void => {
    questions.value = questions.value.filter((q) => q.id !== id);
  };
  const ask = (id: number, question: ActorItemQuestion): Promise<ActorItemAnswer | null> =>
    new Promise((resolve) => {
      const set = (entry: OpenItemQuestion): void => {
        const known = questions.value.some((q) => q.id === id);
        questions.value = known
          ? questions.value.map((q) => (q.id === id ? entry : q))
          : [...questions.value, entry];
      };
      const open: OpenItemQuestion = {
        id,
        question,
        busy: false,
        answer: (answer) => {
          set({ ...open, busy: true, answer: () => undefined });
          resolve(answer);
        },
      };
      set(open);
    });

  const say = (change: ActorItemsChange): void => {
    for (const { text, level } of change.notices) options.notify(text, level);
  };

  /** Adds an item; `null` when it was refused or a question was closed. */
  async function add(
    holder: ItemHolder,
    item: ItemDocument,
    { targetSlot, containerId, companions, newStack, announce }: AddOptions = {},
  ): Promise<ItemDocument | null> {
    const actor = holder.read();
    if (!actor) return null;
    const system = provider();
    if (!system) {
      const copy = createDocument('Item', { ...structuredClone(item), id: undefined });
      holder.apply({ create: [copy, ...(companions ?? [])], update: [], remove: [], notices: [] });
      announce?.(copy);
      return copy;
    }
    const id = ++lastId;
    try {
      const change = await system.addItem({
        actor,
        item,
        targetSlot,
        containerId,
        companions,
        newStack,
        locale: locale(),
        worldItems: worldItems(),
        choose: (question) => ask(id, question),
      });
      if (!change) {
        options.onCancelled(item.name);
        return null;
      }
      say(change);
      // The actor may have been deleted while the question was open
      if (change.panel && holder.read()) options.onPanel?.(holder, change.panel);
      if (isEmpty(change) || !holder.read()) return null;
      holder.apply(change);
      // Pieces of a stack have joined another one, coins have gone into the purse
      const added = change.create[0] ?? change.update[0] ?? (change.system ? item : null);
      if (added && change.notices.length === 0) announce?.(added);
      return added;
    } finally {
      close(id);
    }
  }

  /**
   * What the actor would get with this item: the item as the system makes it, then what it grants.
   * Nothing is changed yet; empty when a question was closed.
   */
  async function make(actor: ActorDocument, item: ItemDocument): Promise<readonly ItemDocument[]> {
    const system = provider();
    if (!system) return [createDocument('Item', { ...structuredClone(item), id: undefined })];
    const id = ++lastId;
    try {
      const change = await system.addItem({
        actor,
        item,
        locale: locale(),
        worldItems: worldItems(),
        choose: (question) => ask(id, question),
      });
      return change?.create ?? [];
    } finally {
      close(id);
    }
  }

  /**
   * Hands an item over with everything that belongs to it. The giver loses it only when the other one
   * has got it, and whatever is not gear (feats, spells) is copied.
   */
  async function move(
    giver: ItemHolder,
    itemId: string,
    receiver: ItemHolder,
    { quantity, copy, ...rest }: MoveOptions = {},
  ): Promise<ItemDocument | null> {
    const system = provider();
    const take = (): ReturnType<NonNullable<ActorItemsProvider['takeItem']>> => {
      const actor = giver.read();
      return (
        actor && (system?.takeItem?.({ actor, locale: locale(), id: itemId, quantity }) ?? null)
      );
    };
    const [item, ...companions] = take()?.given ?? [];
    if (!item) {
      const own = giver.read()?.items.find((it) => it.id === itemId);
      return own && !system?.isGear?.(own) ? add(receiver, own, rest) : null;
    }
    const added = await add(receiver, item, { ...rest, companions });
    // A question may have been open for a while: the giver has what it has now
    const left = added && !copy ? take()?.left : null;
    if (left) giver.apply(left);
    return added;
  }

  /** Removes items with everything that goes away together with them. */
  function remove(holder: ItemHolder, ids: readonly string[]): boolean {
    const actor = holder.read();
    if (!actor) return false;
    const change = provider()?.removeItems({ actor, ids, locale: locale() }) ?? {
      create: [],
      update: [],
      remove: ids,
      notices: [],
    };
    say(change);
    if (isEmpty(change)) return false;
    holder.apply(change);
    return true;
  }

  const running = new Set<string>();
  const changed = new Set<string>();
  /** Lets items that follow the state of the actor come and go after it has changed. */
  async function refresh(holder: ItemHolder): Promise<void> {
    const system = provider();
    if (!system?.refreshItems) return;
    // One pass at a time: two of them would give the same item twice
    changed.add(holder.id);
    if (running.has(holder.id)) return;
    running.add(holder.id);
    try {
      for (let applied = 0; applied < MAX_REFRESHES && changed.delete(holder.id);) {
        const actor = holder.read();
        if (!actor) return;
        const id = ++lastId;
        let asked = false;
        const change = await system
          .refreshItems({
            actor,
            locale: locale(),
            worldItems: worldItems(),
            choose: (question) => {
              asked = true;
              return ask(id, question);
            },
          })
          .finally(() => close(id));
        // The actor has changed in the meantime, so the answer is about the past. Answers of the user
        // are kept: the next pass goes on from them.
        if (!change || (changed.has(holder.id) && !asked) || !holder.read()) continue;
        applied += 1;
        say(change);
        holder.apply(change);
      }
    } finally {
      running.delete(holder.id);
      changed.delete(holder.id);
    }
  }

  return { questions, add, move, make, remove, refresh };
}
