// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { reactive, shallowRef } from 'vue';
import {
  createDocument,
  MemoryStorageAdapter,
  USER_ROLES,
  type RegionDocument,
} from '@delve/shared';
import { VttCanvasEngine, type RegionStyle } from '@delve/engine';
import { ExtensionRegistry, type RegionBehaviorHandler } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { appMessagesRu } from '../../i18n/appMessages';
import { canvasToolMessagesRu } from '../../i18n/canvasToolMessages';
import { phase17MessagesRu } from '../../i18n/phase17Messages';
import { phase20MessagesRu } from '../../i18n/phase20Messages';
import { regionMessagesRu } from '../../i18n/regionMessages';
import type { RegionTools } from '../../state/regionBehaviors';
import { WorldSettingsService } from '../../state/worldSettings';
import SettingsPermissionsPanel from '../settings/SettingsPermissionsPanel.vue';
import RegionConfigWindow from './RegionConfigWindow.vue';
import RegionListWindow from './RegionListWindow.vue';
import RegionPaletteWindow from './RegionPaletteWindow.vue';
import type { SceneEditorContext } from './editorContext';

enableAutoUnmount(afterEach);

const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

const SWAMP: RegionBehaviorHandler = {
  type: 'swamp',
  label: { ru: 'Болото', en: 'Swamp' },
  isPublic: true,
  fields: [{ key: 'depth', label: { ru: 'Глубина', en: 'Depth' }, type: 'number', default: 1 }],
};

function table(mayAllowScripts = true) {
  const ui = createDelveUi();
  for (const messages of [
    appMessagesRu,
    phase17MessagesRu,
    phase20MessagesRu,
    canvasToolMessagesRu,
    regionMessagesRu,
  ]) {
    ui.i18n.registerMessages('ru', messages);
  }
  const engine = new VttCanvasEngine({
    container: document.createElement('div'),
    isGm: true,
    viewerId: 'gm',
  });
  engines.push(engine);
  const cave = createDocument('Scene', {
    id: 'cave',
    name: 'Пещера',
    regions: [createDocument('Region', { id: 'in', name: 'Вход' })],
  });
  engine.loadScene(createDocument('Scene', { id: 'hall', name: 'Зал' }));
  const revision = shallowRef(0);
  const touch = () => void (revision.value += 1);
  const macro = createDocument('Macro', { id: 'boom', name: 'Взрыв', command: 'api.chat("Бум")' });
  const openRegion = vi.fn();
  const tools: RegionTools = {
    scenes: () => [engine.exportSceneDocument()!, cave],
    macros: () => [macro],
    journals: () => [],
    item: (reference) => Promise.resolve({ name: reference, img: null }),
    dropped: () => 'Item.bless',
    handlers: () => [SWAMP],
    sceneFields: () => ({
      scope: 'sys',
      fields: [
        {
          key: 'terrain',
          label: { ru: 'Местность', en: 'Terrain' },
          type: 'choices',
          options: [{ value: 'forest', label: { ru: 'Лес', en: 'Forest' } }],
          default: [],
          withRegions: true,
        },
        // This one is only in the window of the scene
        { key: 'hearing', label: 'Hearing', type: 'choices', options: [], default: [] },
      ],
    }),
    mayAllowScripts: () => mayAllowScripts,
    openRegion,
  };
  const editor = {
    engine,
    isGm: () => true,
    revision,
    getCurrentScene: () => engine.exportSceneDocument(),
    commitSceneChange: touch,
    touch,
    regions: tools,
    getActors: () => [],
    discardNew: () => undefined,
  } as unknown as SceneEditorContext;
  const region = (id: string, data: Partial<RegionDocument> = {}) =>
    engine.addRegion({
      id,
      name: id,
      shapes: [
        { type: 'rectangle', x: 0, y: 0, width: 100, height: 100, rotation: 0, hole: false },
      ],
      ...data,
    });
  const show = (component: object, props: object): VueWrapper =>
    mount(component, {
      props: { editor, windowId: 'w', ...props },
      global: { plugins: [ui] },
      attachTo: document.body,
    }) as VueWrapper;
  const stored = (id: string) => engine.getRegions().find((it) => it.id === id)!;
  return { ui, engine, editor, tools, region, show, stored, openRegion, macro };
}

/** Chooses in a `DuiSelect` by the test id of the field. */
async function choose(wrapper: VueWrapper, testId: string, value: string): Promise<void> {
  wrapper
    .findAllComponents({ name: 'DuiSelect' })
    .find((it) => it.attributes('data-testid') === testId)!
    .vm.$emit('update:modelValue', value);
  await flushPromises();
}

describe('the window of a region', () => {
  const open = async (at: ReturnType<typeof table>, tab: string) => {
    const wrapper = at.show(RegionConfigWindow, { objectId: 'trap' });
    await wrapper
      .findAll('[role="tab"]')
      .find((it) => it.text().includes(tab))!
      .trigger('click');
    return wrapper;
  };

  it('adds every kind of behavior and opens its parameters', async () => {
    const at = table();
    at.region('trap');
    const wrapper = await open(at, 'Поведения');
    const select = wrapper
      .findAllComponents({ name: 'DuiSelect' })
      .find((it) => it.attributes('data-testid') === 'new-behavior')!;
    const kinds = (select.props('options') as { value: string; label: string }[]).map(
      ({ value, label }) => {
        expect(label).not.toContain('game.');
        return value;
      },
    );
    expect(kinds).toHaveLength(14);
    for (const kind of kinds) {
      await choose(wrapper, 'new-behavior', kind);
      await wrapper.find('[data-testid="add-behavior"]').trigger('click');
    }
    expect(at.stored('trap').behaviors).toHaveLength(14);
    expect(wrapper.findAll('.beh__body')).toHaveLength(14);
    expect(wrapper.text()).not.toMatch(/game\.[a-z]+\./);
    expect(at.stored('trap').behaviors.at(-1)).toMatchObject({
      type: 'custom',
      handlerId: 'swamp',
      isPublic: true,
      config: { depth: 1 },
    });
  });

  it('changes parameters, and the other behaviors stay as they are', async () => {
    const at = table();
    at.region('exit');
    const pause = createDocument('RegionBehavior', { id: 'p', type: 'pauseGame' });
    const portal = createDocument('RegionBehavior', { id: 't', type: 'teleport' });
    const mud = createDocument('RegionBehavior', { id: 'm', type: 'movementCost' });
    at.region('trap', { behaviors: [pause, portal, mud] });
    const wrapper = await open(at, 'Поведения');
    for (const head of wrapper.findAll('.beh header > button[aria-expanded]'))
      await head.trigger('click');
    const places = wrapper
      .findAllComponents({ name: 'PickList' })
      .find((it) => it.attributes('data-testid') === 'teleport-destinations')!;
    const select = places.findComponent({ name: 'DuiSelect' });
    expect((select.props('options') as { label: string }[]).map(({ label }) => label)).toEqual([
      'exit',
      'Пещера: Вход',
    ]);
    select.vm.$emit('update:modelValue', 'cave.in');
    await flushPromises();
    await choose(wrapper, 'ground-cost', '2');
    await choose(wrapper, 'cost-fly', 'closed');
    const [first, second, third] = at.stored('trap').behaviors;
    expect(first).toEqual(pause);
    expect(second).toMatchObject({ destinations: [{ sceneId: 'cave', regionId: 'in' }] });
    expect(third).toMatchObject({ difficulties: { walk: 2, swim: 2, fly: null } });
  });

  it('lets a script run only after it was read, and a macro as it was then', async () => {
    const script = createDocument('RegionBehavior', {
      type: 'executeScript',
      source: 'api.chat("!")',
      disabled: true,
    });
    const macro = createDocument('RegionBehavior', { type: 'executeMacro' });
    const at = table();
    at.region('trap', { behaviors: [script, macro] });
    const wrapper = await open(at, 'Поведения');
    for (const head of wrapper.findAll('.beh header > button[aria-expanded]'))
      await head.trigger('click');
    await wrapper.find('[data-testid="script-approval"] button').trigger('click');
    await choose(wrapper, 'region-macro', 'boom');
    expect(at.stored('trap').behaviors).toMatchObject([
      { trusted: true, disabled: false },
      { macroId: 'boom', approved: at.macro.command },
    ]);

    const noRight = table(false);
    noRight.region('trap', { behaviors: [script] });
    const closed = await open(noRight, 'Поведения');
    await closed.find('.beh header > button[aria-expanded]').trigger('click');
    expect(closed.find('[data-testid="script-approval"] button').exists()).toBe(false);
    expect(
      closed.find('[data-testid="region-script"] textarea, textarea').attributes(),
    ).toHaveProperty('disabled');
  });

  it('outlines the room of the selected walls', async () => {
    const at = table();
    at.region('trap');
    const sides = [
      [0, 0, 400, 0],
      [400, 0, 400, 300],
      [400, 300, 0, 300],
      [0, 300, 0, 0],
    ] as const;
    const walls = sides.map((c, i) => createDocument('Wall', { id: `w${i}`, c: [...c] }));
    await at.engine.addWalls(walls);
    at.engine.setActiveLayer('walls');
    at.engine.selectObjects(walls.map(({ id }) => ({ kind: 'wall', id })));
    const wrapper = await open(at, 'Фигуры');
    await wrapper.find('[data-testid="shapes-from-walls"]').trigger('click');
    const { shapes } = at.stored('trap');
    expect(shapes).toHaveLength(2);
    expect(shapes[1]).toMatchObject({ type: 'polygon', hole: false });
  });
});

describe('the list of regions', () => {
  it('finds regions by name, behavior and floor', async () => {
    const at = table();
    at.region('Болото', { behaviors: [createDocument('RegionBehavior', { type: 'pauseGame' })] });
    at.region('Мост', { elevation: { bottom: 10, top: 20 }, locked: true });
    const wrapper = at.show(RegionListWindow, { tools: at.tools });
    const names = () => wrapper.findAll('[data-region]').map((it) => it.attributes('data-region'));
    expect(names()).toEqual(['Болото', 'Мост']);
    expect(wrapper.text()).toContain('10 – 20');
    await choose(wrapper, 'region-filter', 'pauseGame');
    expect(names()).toEqual(['Болото']);
    await choose(wrapper, 'region-filter', '');
    await wrapper.find('[data-testid="region-search"] input, input').setValue('мос');
    await flushPromises();
    expect(wrapper.text()).not.toMatch(/game\.[a-z]+\./);
  });

  it('selects, opens, locks, orders and creates', async () => {
    const at = table();
    for (const id of ['a', 'b', 'c']) at.region(id);
    const wrapper = at.show(RegionListWindow, { tools: at.tools });
    const row = (id: string) => wrapper.find(`[data-region="${id}"]`);
    await row('a').find('.name').trigger('click');
    await row('c').find('.name').trigger('click', { shiftKey: true });
    expect(at.engine.getSelectedObjects().map(({ id }) => id)).toEqual(['a', 'c']);
    expect(row('c').classes()).toContain('selected');
    await row('b').find('.name').trigger('dblclick');
    expect(at.openRegion).toHaveBeenCalledWith('b');
    await row('b').findAll('button')[1]!.trigger('click');
    expect(at.stored('b').locked).toBe(true);
    await row('c').find('.grip').trigger('dragstart');
    await row('a').trigger('drop');
    expect(at.engine.getRegions().map(({ id }) => id)).toEqual(['c', 'a', 'b']);
    await wrapper.find('[data-testid="create-region"]').trigger('click');
    const made = at.engine.getRegions().at(-1)!;
    expect(made).toMatchObject({ shapes: [], name: 'Регион 4' });
    expect(at.openRegion).toHaveBeenLastCalledWith(made.id);
  });

  it('keeps what the system wants to know about the scene', async () => {
    const at = table();
    const wrapper = at.show(RegionListWindow, { tools: at.tools });
    wrapper
      .findComponent({ name: 'PickList' })
      .findComponent({ name: 'DuiSelect' })
      .vm.$emit('update:modelValue', 'forest');
    await flushPromises();
    expect(at.engine.exportSceneDocument()!.flags).toEqual({ sys: { terrain: ['forest'] } });
  });
});

describe('the palette of regions', () => {
  function palette(at: ReturnType<typeof table>, isDrawing: boolean) {
    const host = reactive({
      isDrawing,
      style: {} as Partial<RegionStyle>,
      change(style: Partial<RegionStyle>) {
        host.style = style;
      },
    });
    return { host, wrapper: at.show(RegionPaletteWindow, { host }) };
  }

  it('sets how the next regions look', async () => {
    const at = table();
    at.region('a');
    at.engine.setActiveLayer('regions');
    at.engine.selectObject({ kind: 'region', id: 'a' });
    const { host, wrapper } = palette(at, true);
    await choose(wrapper, 'palette-visibility', 'always');
    expect(host.style).toEqual({ visibility: 'always' });
    expect(wrapper.find('[data-testid="palette-apply"]').exists()).toBe(false);
    expect(at.stored('a').visibility).not.toBe('always');
  });

  it('changes the selected regions together, when told so', async () => {
    const at = table();
    at.region('a', { visibility: 'gm', color: '#112233' });
    at.region('b', { visibility: 'layer', color: '#445566' });
    at.engine.setActiveLayer('regions');
    at.engine.selectObjects(['a', 'b'].map((id) => ({ kind: 'region', id })));
    const { host, wrapper } = palette(at, false);
    await choose(wrapper, 'palette-visibility', 'always');
    expect(at.stored('a').visibility).toBe('gm');
    await wrapper.find('[data-testid="palette-apply"]').trigger('click');
    expect(['a', 'b'].map((id) => at.stored(id))).toMatchObject([
      { visibility: 'always', color: '#112233' },
      { visibility: 'always', color: '#445566' },
    ]);
    await wrapper.find('[data-testid="palette-clone"]').trigger('click');
    await wrapper.find('[data-testid="palette-apply"]').trigger('click');
    expect(at.stored('a').color).toBe('#445566');
    expect(host.style.color).toBe('#445566');
  });
});

describe('the right to run scripts', () => {
  it('is for assistants only, and everything else is theirs already', async () => {
    const at = table();
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const worldSettings = new WorldSettingsService({
      registry: new ExtensionRegistry(),
      storage,
      worldId: 'w',
      canEditWorld: () => true,
      clientStorage: null,
    });
    await worldSettings.load({ world: true });
    const wrapper = at.show(SettingsPermissionsPanel, { worldSettings, readonly: false });
    const row = (text: string) =>
      wrapper.findAll('tbody tr').find((it) => it.text().includes(text))!;
    const boxes = (text: string) =>
      row(text)
        .findAll('input')
        // The last column is the GM: everything, always
        .slice(0, 3)
        .map((it) => [
          (it.element as HTMLInputElement).checked,
          (it.element as HTMLInputElement).disabled,
        ]);
    expect(boxes('Запускать скрипты в регионах')).toEqual([
      [false, true],
      [false, true],
      [false, false],
    ]);
    expect(boxes('Ставить области и регионы')).toEqual([
      [true, false],
      [true, false],
      [true, true],
    ]);
    await row('Запускать скрипты в регионах').findAll('input')[2]!.setValue(true);
    expect(worldSettings.permissions().regionScript).toEqual([USER_ROLES.ASSISTANT]);
  });
});
