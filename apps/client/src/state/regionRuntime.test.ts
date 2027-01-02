import { beforeEach, describe, expect, it } from 'vitest';
import type { RegionNotice, RegionQuestion } from '@delve/networking';
import {
  createDocument,
  type ItemDocument,
  type RegionBehaviorDocument,
  type RegionDocument,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';
import { RegionRuntime, hasJumped, type RegionWorld } from './regionRuntime';

const behavior = (data: object): RegionBehaviorDocument =>
  createDocument('RegionBehavior', data as Partial<RegionBehaviorDocument>);
const region = (id: string, x: number, ...behaviors: object[]): RegionDocument =>
  createDocument('Region', {
    id,
    name: id,
    shapes: [{ type: 'rectangle', x, y: 0, width: 200, height: 100 }],
    behaviors: behaviors.map(behavior),
  });
const hero = createDocument('Token', {
  id: 'hero',
  name: 'Мерисиэль',
  actorId: 'pc',
  actorLink: true,
});
const sceneOf = (data: Partial<SceneDocument>): SceneDocument => {
  const scene = createDocument('Scene', { id: 'hall', name: 'Зал', tokens: [hero], ...data });
  return { ...scene, grid: { ...scene.grid, type: 'square', size: 100, distance: 5 } };
};

/** A table without a screen: what the regions ask for is written down. */
class Table implements RegionWorld {
  readonly log: string[] = [];
  readonly scenes = new Map<string, SceneDocument>();
  readonly items: ItemDocument[] = [];
  readonly asked: RegionQuestion[] = [];
  answer: string | null | undefined = undefined;
  command = 'api.chat("Бум")';
  readonly runtime = new RegionRuntime(this);

  constructor(...scenes: SceneDocument[]) {
    for (const scene of scenes) {
      this.scenes.set(scene.id, scene);
      this.runtime.remember(scene);
    }
  }
  scene = (id: string) => this.scenes.get(id) ?? null;
  change(id: string, how: (scene: SceneDocument) => SceneDocument, step: string | null): void {
    const next = how(this.scenes.get(id)!);
    if (step) this.log.push(`step ${step}`);
    this.put(next);
  }
  isGm = (userId: string) => userId === 'assistant';
  pause = () => void this.log.push('pause');
  ask(userId: string | null, question: RegionQuestion): Promise<string | null> {
    this.asked.push(question);
    this.log.push(`ask ${userId ?? 'gm'}`);
    const { answer = question.options[0]!.id } = this;
    return Promise.resolve(answer);
  }
  showText = (_s: string, _t: string, { text }: { text: string }, audience: string) =>
    void this.log.push(`text ${text} ${audience}`);
  announce = (_s: string, { text }: RegionNotice, gmOnly: boolean) =>
    void this.log.push(`notice ${text}${gmOnly ? ' gm' : ''}`);
  itemsOf = () => this.items;
  changeItems(_token: TokenDocument, add: ItemDocument[], gone: string[]): void {
    for (const id of gone)
      this.items.splice(
        this.items.findIndex((it) => it.id === id),
        1,
      );
    this.items.push(...add);
  }
  makeEffect = (uuid: string) =>
    Promise.resolve([
      createDocument('Item', { name: uuid, type: 'effect' }),
      createDocument('Item', { name: 'granted', type: 'effect' }),
    ]);
  macro = (id: string) => createDocument('Macro', { id, name: 'Ловушка', command: this.command });
  run = (
    { command }: { command: string },
    { name, tokenName }: { name: string; tokenName: string | null },
  ) => void this.log.push(`run ${command} ${name} ${tokenName}`);
  refused = (id: string) => void this.log.push(`refused ${id}`);
  invoke = ({ handlerId }: { handlerId: string }, { event }: { event: string }) =>
    void this.log.push(`${handlerId} ${event}`);
  follow = (userId: string | null, from: string, to: string) =>
    void this.log.push(`follow ${userId ?? 'gm'} ${from}>${to}`);
  showFloor = (_s: string, { elevation }: TokenDocument) =>
    void this.log.push(`floor ${elevation}`);
  wait = () => Promise.resolve();

  put(scene: SceneDocument, more: Parameters<RegionRuntime['changed']>[1] = {}): void {
    this.scenes.set(scene.id, scene);
    this.runtime.changed(scene, more);
  }
  /** The hero walks along the upper row. */
  async walk(x: number, userId: string | null = 'player', forced = false): Promise<void> {
    const scene = this.scenes.get('hall')!;
    const tokens = scene.tokens.map((token) => (token.id === 'hero' ? { ...token, x } : token));
    const paths = new Map([['hero', { waypoints: [], forced }]]);
    this.put({ ...scene, tokens }, { userId, paths });
    await this.settle();
  }
  settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  hero = (sceneId = 'hall') => this.scenes.get(sceneId)?.tokens.find(({ id }) => id === 'hero');
}

const inHall = (...behaviors: object[]): Table =>
  new Table(sceneOf({ regions: [region('trap', 300, ...behaviors)] }));

describe('what regions do on the side of the GM', () => {
  it('pauses for players only, and once if it is set so', async () => {
    const table = inHall({ type: 'pauseGame', once: true });
    await table.walk(300, 'assistant');
    await table.walk(0, null);
    await table.walk(300, null);
    await table.walk(0, 'player');
    await table.walk(300, 'player', true);
    await table.walk(0, 'player');
    expect(table.log).toEqual([]);
    await table.walk(300, 'player');
    await table.walk(0, 'player');
    await table.walk(300, 'player');
    expect(table.log).toEqual(['pause']);
  });

  it('answers the chosen events', async () => {
    const table = inHall(
      { type: 'scrollingText', text: 'Скрип', visibility: 'observer', events: ['tokenMoveIn'] },
      { type: 'notify', message: 'Вышел', gmOnly: true, events: ['tokenMoveOut'] },
      { type: 'scrollingText', text: 'Огонь', events: ['tokenTurnStart'] },
    );
    await table.walk(300);
    await table.walk(400);
    await table.walk(600);
    expect(table.log).toEqual(['text Скрип observer', 'notice Вышел gm']);
    table.runtime.turn('tokenTurnStart', ['hero']);
    await table.settle();
    expect(table.log).toHaveLength(2);
    await table.walk(300);
    table.log.length = 0;
    table.runtime.turn('tokenTurnStart', ['hero']);
    table.runtime.turn('tokenTurnEnd', ['hero']);
    await table.settle();
    expect(table.log).toEqual(['text Огонь anyone']);
  });

  describe('teleport', () => {
    const to = (sceneId: string, regionId: string) => ({ sceneId, regionId });
    const portal = { type: 'teleport', destinations: [to('hall', 'exit')], placement: 'center' };

    it('puts the token into another region of the scene, and it does not come back at once', async () => {
      const back = { ...portal, destinations: [to('hall', 'trap')] };
      const table = new Table(
        sceneOf({ regions: [region('trap', 300, portal), region('exit', 1000, back)] }),
      );
      const before = table.hero()!;
      await table.walk(300, null);
      expect(table.hero()).toMatchObject({ y: 0 });
      expect(table.hero()!.x).toBeGreaterThanOrEqual(1000);
      expect(hasJumped(before, table.hero()!)).toBe(true);
      expect(table.log).toEqual(['step teleport', 'follow gm hall>hall']);
    });

    it('takes the token with its id to another scene together with its player', async () => {
      const cave = sceneOf({
        id: 'cave',
        name: 'Пещера',
        tokens: [],
        regions: [
          region('in', 500, { type: 'notify', message: 'Холодно', events: ['tokenEnter'] }),
        ],
      });
      const table = new Table(
        sceneOf({
          regions: [region('trap', 300, { ...portal, destinations: [to('cave', 'in')] })],
        }),
        cave,
      );
      await table.walk(300);
      expect(table.hero()).toBeUndefined();
      expect(table.hero('cave')!.x).toBeGreaterThanOrEqual(500);
      expect(table.log).toEqual(['follow player hall>cave', 'notice Холодно']);
    });

    it('asks the one who moves, tells only what it may, and takes no for an answer', async () => {
      const ask = { ...portal, choice: true };
      const table = new Table(
        sceneOf({ regions: [region('trap', 300, ask), region('exit', 1000)] }),
      );
      table.answer = null;
      await table.walk(300);
      expect(table.log).toEqual(['ask player']);
      expect(table.asked[0]).toMatchObject({ kind: 'teleport', options: [{ label: '' }] });
      expect(table.hero()).toMatchObject({ x: 300 });

      const open = new Table(
        sceneOf({
          regions: [region('trap', 300, { ...ask, revealed: true }), region('exit', 1000)],
        }),
      );
      await open.walk(300, null);
      expect(open.asked[0]!.options).toMatchObject([{ label: 'exit' }]);
      expect(open.hero()!.x).toBeGreaterThanOrEqual(1000);
    });
  });

  it('raises a token, and lets it choose a floor', async () => {
    const stairs = inHall({ type: 'elevation', mode: 'add', targetElevation: 10 });
    await stairs.walk(300);
    expect(stairs.hero()).toMatchObject({ elevation: 10, x: 300 });
    expect(stairs.log).toEqual(['floor 10']);

    const levels = [0, 10, 20].map((bottom) => ({
      id: `f${bottom}`,
      name: `Этаж ${bottom}`,
      bottom,
      top: bottom + 10,
      visibleByDefault: true,
    }));
    const tower = new Table(
      sceneOf({ levels, regions: [region('trap', 300, { type: 'changeLevel' })] }),
    );
    tower.answer = 'f20';
    await tower.walk(300);
    expect(tower.asked[0]!.options.map(({ id }) => id)).toEqual(['f10', 'f20']);
    expect(tower.hero()).toMatchObject({ elevation: 20 });
  });

  it('gives an effect while the token is inside, also to one that is put there', async () => {
    const table = inHall({ type: 'applyEffect', effects: ['Item.bless'] });
    table.items.push(createDocument('Item', { name: 'Item.bless', type: 'effect' }));
    await table.walk(300, null, true);
    expect(table.items).toHaveLength(3);
    await table.walk(400);
    expect(table.items).toHaveLength(3);
    await table.walk(0);
    expect(table.items).toHaveLength(1);
  });

  it('runs only what the GM has allowed', async () => {
    const script = { type: 'executeScript', source: 'api.notify("!")', events: ['tokenEnter'] };
    const macro = { type: 'executeMacro', macroId: 'm', events: ['tokenEnter'] };
    const closed = inHall(script, macro);
    await closed.walk(300);
    expect(closed.log).toEqual(['refused trap', 'refused trap']);

    const open = inHall({ ...script, trusted: true }, { ...macro, approved: 'api.chat("Бум")' });
    await open.walk(300);
    expect(open.log).toEqual([
      'run api.notify("!") tokenEnter Мерисиэль',
      'run api.chat("Бум") tokenEnter Мерисиэль',
    ]);
    // Somebody has changed the macro since
    open.command = 'api.chat("Другое")';
    open.log.length = 0;
    await open.walk(0);
    await open.walk(300);
    expect(open.log[1]).toBe('refused trap');
  });

  it('switches behaviors, and switches that start each other come to an end', async () => {
    const pause = { id: 'pause', type: 'pauseGame', disabled: true };
    const table = inHall(
      { type: 'toggleBehavior', enable: ['pause'], events: ['tokenExit'] },
      pause,
    );
    await table.walk(300);
    await table.walk(0);
    expect(table.log).toEqual([]);
    await table.walk(300);
    expect(table.log).toEqual(['pause']);

    const flip = (id: string, other: string, disabled: boolean) => ({
      id,
      type: 'toggleBehavior',
      disabled,
      events: ['behaviorActivated', 'tokenEnter'],
      enable: [other],
      disable: [id],
    });
    const loop = inHall(flip('a', 'b', false), flip('b', 'a', true));
    await loop.walk(300);
    await loop.settle();
    const { behaviors } = loop.scenes.get('hall')!.regions[0]!;
    expect(behaviors.filter(({ disabled }) => !disabled)).toHaveLength(1);
  });

  describe('of the game system', () => {
    let table: Table;
    beforeEach(() => {
      table = inHall({ type: 'custom', handlerId: 'swamp' });
    });
    it('hears everything that happens there', async () => {
      await table.walk(300);
      expect(table.log).toEqual(['swamp tokenEnter', 'swamp tokenMoveIn', 'swamp tokenAnimateIn']);
      expect(table.runtime.regionsOf('hero').map(({ id }) => id)).toEqual(['trap']);
    });
    it('hears when the GM opens and closes the scene', async () => {
      table.runtime.viewed(null, 'hall');
      table.runtime.viewed('hall', 'other');
      await table.settle();
      expect(table.log).toEqual(['swamp behaviorViewed', 'swamp behaviorUnviewed']);
    });
  });
});
