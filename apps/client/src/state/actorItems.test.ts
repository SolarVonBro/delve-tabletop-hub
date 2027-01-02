import { describe, expect, it, vi } from 'vitest';
import type { ActorItemsChange, ActorItemsProvider } from '@delve/sdk';
import { createDocument, type ActorDocument, type ItemDocument } from '@delve/shared';
import { createActorItems, withItemsChange, type ItemHolder } from './actorItems';

const item = (name: string): ItemDocument => createDocument('Item', { name, type: 'feat' });
const change = (part: Partial<ActorItemsChange>): ActorItemsChange => ({
  create: [],
  update: [],
  remove: [],
  notices: [],
  ...part,
});
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

function table(provider: Partial<ActorItemsProvider> | null, items: ItemDocument[] = []) {
  let actor: ActorDocument | null = createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    items,
  });
  const notify = vi.fn();
  const onCancelled = vi.fn();
  const onPanel = vi.fn();
  const actions = createActorItems({
    provider: () => provider as ActorItemsProvider | null,
    locale: () => 'en',
    worldItems: () => [],
    notify,
    onCancelled,
    onPanel,
  });
  const holder: ItemHolder = {
    id: 'hero',
    read: () => actor,
    apply: (c) => {
      actor = { ...actor!, items: withItemsChange(actor!.items, c) };
      void actions.refresh(holder);
    },
  };
  return {
    ...actions,
    holder,
    notify,
    onCancelled,
    onPanel,
    names: () => actor?.items.map((it) => it.name),
    leave: () => (actor = null),
  };
}

const asking: Partial<ActorItemsProvider> = {
  addItem: async ({ item: added, choose }) => {
    const question = {
      flag: 'a',
      itemName: added.name,
      prompt: '?',
      img: '',
      choices: [{ value: 1, label: 'One' }],
    };
    if (!(await choose(question))) return null;
    if (!(await choose({ ...question, note: 'again' }))) return null;
    return change({ create: [added, item('Granted')], notices: [{ level: 'info', text: 'done' }] });
  },
};

describe('items of an actor', () => {
  it('shows the questions of an item in one window and applies the difference', async () => {
    const t = table(asking);
    const added = t.add(t.holder, item('Feat'));
    await flush();
    const first = t.questions.value[0]!;
    first.answer({ kind: 'value', value: 1 });
    expect(t.questions.value).toMatchObject([{ id: first.id, busy: true }]);
    // Something else arrives while the window is open
    t.holder.apply(change({ create: [item('Sword')] }));
    await flush();
    expect(t.questions.value).toMatchObject([
      { id: first.id, busy: false, question: { note: 'again' } },
    ]);
    t.questions.value[0]!.answer({ kind: 'value', value: 1 });
    expect((await added)?.name).toBe('Feat');
    expect(t.names()).toEqual(['Sword', 'Feat', 'Granted']);
    expect(t.questions.value).toEqual([]);
    expect(t.notify).toHaveBeenCalledWith('done', 'info');
  });

  it('adds nothing when a window is closed or the actor is gone', async () => {
    const t = table(asking);
    const closed = t.add(t.holder, item('Feat'));
    await flush();
    t.questions.value[0]!.answer(null);
    expect(await closed).toBeNull();
    expect(t.onCancelled).toHaveBeenCalledWith('Feat');
    expect(t.names()).toEqual([]);

    const late = t.add(t.holder, item('Feat'));
    await flush();
    t.questions.value[0]!.answer({ kind: 'none' });
    await flush();
    t.leave();
    t.questions.value[0]!.answer({ kind: 'none' });
    expect(await late).toBeNull();
  });

  it('counts what went into the data of the actor as added, and opens the window it asks for', async () => {
    const panel = { id: 'persistent-damage', arg: '' };
    const fear = table({
      addItem: async () => change({ system: { conditions: { prone: true } } }),
    });
    expect((await fear.add(fear.holder, item('Prone')))?.name).toBe('Prone');
    const damage = table({ addItem: async () => change({ panel }) });
    await damage.add(damage.holder, item('Persistent Damage'));
    expect(damage.onPanel).toHaveBeenCalledWith(damage.holder, panel);
    expect(damage.names()).toEqual([]);
  });

  it('makes what an actor would get without giving it', async () => {
    const t = table(asking);
    const actor = t.holder.read()!;
    const made = t.make(actor, item('Bless'));
    await flush();
    for (let i = 0; i < 2; i++) {
      t.questions.value[0]!.answer({ kind: 'value', value: 1 });
      await flush();
    }
    expect((await made).map(({ name }) => name)).toEqual(['Bless', 'Granted']);
    expect(t.names()).toEqual([]);
    expect(t.questions.value).toEqual([]);

    const refused = t.make(actor, item('Bless'));
    await flush();
    t.questions.value[0]!.answer(null);
    expect(await refused).toEqual([]);

    const source = item('Rock');
    const [plain] = await table(null).make(actor, source);
    expect(plain).toMatchObject({ name: 'Rock' });
    expect(plain!.id).not.toBe(source.id);
  });

  it('adds and removes as is without a game system', async () => {
    const t = table(null);
    const source = item('Rock');
    const added = await t.add(t.holder, source);
    expect(added?.id).not.toBe(source.id);
    expect(t.names()).toEqual(['Rock']);
    expect(t.remove(t.holder, [added!.id])).toBe(true);
    expect(t.names()).toEqual([]);
  });

  it('refreshes one pass at a time, about the actor as it is now', async () => {
    const seen: number[] = [];
    const t = table({
      refreshItems: async ({ actor }) => {
        seen.push(actor.items.length);
        await flush();
        return actor.items.some((it) => it.name === 'Creed')
          ? null
          : change({ create: [item('Creed')] });
      },
    });
    void t.refresh(t.holder);
    t.holder.apply(change({ create: [item('Level up')] }));
    await flush();
    await vi.waitFor(() => expect(t.names()).toEqual(['Level up', 'Creed']));
    await flush();
    await flush();
    expect(t.names()).toEqual(['Level up', 'Creed']);
    expect(seen).toEqual([0, 1, 2]);
  });

  it('asks about what comes with a level and keeps the answer though the actor has changed', async () => {
    let asked = 0;
    const t = table({
      refreshItems: async ({ actor, choose }) => {
        if (actor.items.some((it) => it.name === 'Mastery')) return null;
        asked += 1;
        const question = {
          flag: 'a',
          itemName: 'Mastery',
          prompt: '?',
          img: '',
          choices: [{ value: 1, label: 'One' }],
        };
        await choose!(question);
        return change({ create: [item('Mastery')] });
      },
    });
    const done = t.refresh(t.holder);
    await flush();
    expect(t.questions.value).toMatchObject([{ question: { itemName: 'Mastery' } }]);
    t.holder.apply(change({ create: [item('Sword')] }));
    t.questions.value[0]!.answer({ kind: 'value', value: 1 });
    await done;
    expect(t.names()).toEqual(['Sword', 'Mastery']);
    expect(t.questions.value).toEqual([]);
    expect(asked).toBe(1);
  });

  it('stops when a rule never comes to rest', async () => {
    let calls = 0;
    const t = table({
      refreshItems: async () => {
        calls += 1;
        return change({ create: [item(`Copy ${calls}`)] });
      },
    });
    await t.refresh(t.holder);
    expect(calls).toBe(3);
  });

  it('hands gear over once the other one has it, and copies the rest', async () => {
    const [sword, feat] = [item('Sword'), item('Feat')];
    const system: Partial<ActorItemsProvider> = {
      ...asking,
      isGear: (it) => it.id === sword.id,
      takeItem: ({ actor, id }) => {
        const own = actor.items.find((it) => it.id === id && it.id === sword.id);
        return own ? { given: [{ ...own, id: 'copy' }], left: change({ remove: [id] }) } : null;
      },
    };
    const giver = table(system, [sword, feat]);
    const t = table(system);
    const answer = async (value: number | null): Promise<void> => {
      await flush();
      t.questions.value[0]!.answer(value === null ? null : { kind: 'value', value });
    };
    const refused = t.move(giver.holder, sword.id, t.holder);
    await answer(null);
    expect(await refused).toBeNull();
    expect(giver.names()).toEqual(['Sword', 'Feat']);

    const given = t.move(giver.holder, sword.id, t.holder);
    await answer(1);
    await answer(1);
    expect((await given)?.id).toBe('copy');
    expect(giver.names()).toEqual(['Feat']);

    const copied = t.move(giver.holder, feat.id, t.holder);
    await answer(1);
    await answer(1);
    await copied;
    expect(giver.names()).toEqual(['Feat']);
    expect(t.names()).toEqual(['Sword', 'Granted', 'Feat', 'Granted']);
  });

  it('counts coins that went into the purse as added, so the giver loses them', async () => {
    const coins = item('Gold');
    const system: Partial<ActorItemsProvider> = {
      isGear: () => true,
      takeItem: ({ actor, id }) => {
        const own = actor.items.find((it) => it.id === id);
        return own ? { given: [own], left: change({ remove: [id] }) } : null;
      },
      addItem: async () => change({ system: { coins: { gp: 1 } } }),
    };
    const giver = table(system, [coins]);
    const receiver = table(system);
    const apply = vi.spyOn(receiver.holder, 'apply');
    expect((await receiver.move(giver.holder, coins.id, receiver.holder))?.name).toBe('Gold');
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ system: { coins: { gp: 1 } } }));
    expect(giver.names()).toEqual([]);
  });
});
