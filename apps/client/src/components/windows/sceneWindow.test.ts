// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { shallowRef } from 'vue';
import { createDocument, GRID_STYLES, SCENE_WEATHER } from '@delve/shared';
import { VttCanvasEngine } from '@delve/engine';
import { createDelveUi } from '@delve/ui';
import type { SceneFeatureField } from '@delve/sdk';
import { appMessagesRu } from '../../i18n/appMessages';
import { canvasToolMessagesRu } from '../../i18n/canvasToolMessages';
import { phase17MessagesRu } from '../../i18n/phase17Messages';
import SceneConfigWindow from './SceneConfigWindow.vue';
import type { SceneEditorContext } from './editorContext';

enableAutoUnmount(afterEach);
const engines: VttCanvasEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.destroy();
});

const FIELDS: readonly SceneFeatureField[] = [
  {
    key: 'senses',
    label: 'Чувства',
    type: 'choice',
    options: [
      { value: null, label: 'Как в мире' },
      { value: false, label: 'Нет' },
    ],
    default: null,
  },
  {
    key: 'hearing',
    label: 'Слух',
    type: 'number',
    step: 5,
    whenEmpty: 'Без границ',
    default: null,
  },
];

function open() {
  const ui = createDelveUi();
  for (const messages of [appMessagesRu, phase17MessagesRu, canvasToolMessagesRu]) {
    ui.i18n.registerMessages('ru', messages);
  }
  const engine = new VttCanvasEngine({
    container: document.createElement('div'),
    isGm: true,
    viewerId: 'gm',
  });
  engines.push(engine);
  engine.loadScene(createDocument('Scene', { id: 'hall', name: 'Зал', width: 2000, height: 1000 }));
  const revision = shallowRef(0);
  const sound = createDocument('PlaylistSound', { id: 'lute', name: 'Лютня' });
  const page = createDocument('JournalPage', { id: 'p1', name: 'Слухи', type: 'text' });
  const editor = {
    engine,
    isGm: () => true,
    revision,
    getCurrentScene: () => engine.exportSceneDocument(),
    commitSceneChange: () => void (revision.value += 1),
    getPlaylists: () => [
      createDocument('Playlist', { id: 'inn', name: 'Таверна', sounds: [sound] }),
    ],
    getOwnJournals: () => [
      createDocument('JournalEntry', { id: 'log', name: 'Дневник', pages: [page] }),
    ],
    getSceneFields: () => ({ scope: 'sys', fields: FIELDS }),
    pickAsset: (_accept: string, onPick: (ref: string) => void) => onPick('asset:abc'),
    measurePicture: () => Promise.resolve({ width: 1400, height: 700 }),
  } as unknown as SceneEditorContext;
  const wrapper = mount(SceneConfigWindow, {
    props: { editor, windowId: 'w' },
    global: { plugins: [ui] },
    attachTo: document.body,
  });
  const tab = (name: string) =>
    wrapper
      .findAll('[role="tab"]')
      .find((it) => it.text().includes(name))!
      .trigger('click');
  const field = (kind: string, label: string) =>
    wrapper.findAllComponents({ name: kind }).find((it) => it.props('label') === label)!;
  const set = async (kind: string, label: string, value: unknown) => {
    field(kind, label).vm.$emit('update:modelValue', value);
    await flushPromises();
  };
  const press = async (text: string) => {
    await wrapper
      .findAll('button')
      .find((it) => it.text().includes(text) || it.attributes('aria-label') === text)!
      .trigger('click');
    await flushPromises();
  };
  const scene = () => engine.exportSceneDocument()!;
  return { wrapper, engine, tab, field, set, press, scene };
}

describe('the window of a scene', () => {
  it('has a text for everything on every tab', async () => {
    const at = open();
    for (const name of [
      'Основное',
      'Сетка',
      'Освещение',
      'Зрение',
      'Атмосфера',
      'Этажи',
      'Правила',
    ]) {
      await at.tab(name);
      expect(at.wrapper.text()).not.toMatch(/game\.[a-z]+\./i);
    }
    await at.tab('Сетка');
    expect(at.field('DuiSelect', 'Стиль').props('options')).toHaveLength(GRID_STYLES.length);
    await at.tab('Атмосфера');
    const weather = at.field('DuiSelect', 'Погодный эффект').props('options') as {
      label: string;
    }[];
    expect(weather).toHaveLength(SCENE_WEATHER.length);
    expect(weather.map(({ label }) => label)).toContain('Метель');
  });

  it('makes the scene as large as its map, and keeps the proportions', async () => {
    const at = open();
    await at.wrapper.find('[data-testid="scene-pick-background"]').trigger('click');
    await flushPromises();
    expect(at.scene()).toMatchObject({
      width: 1400,
      height: 700,
      background: { src: 'asset:abc', assetHash: 'abc' },
    });
    await at.set('DuiNumberField', 'Ширина (px)', 2800);
    expect(at.scene()).toMatchObject({ width: 2800, height: 1400 });
    await at.press('Сохранять пропорции');
    await at.set('DuiNumberField', 'Высота (px)', 1000);
    expect(at.scene()).toMatchObject({ width: 2800, height: 1000 });
    await at.press('Размер по картинке');
    expect(at.scene()).toMatchObject({ width: 1400, height: 700 });
  });

  it('opens the scene to all players and closes it again', async () => {
    const at = open();
    await at.set('DuiSelect', 'Кому видна', 'all');
    expect(at.scene().ownership).toEqual({ default: 2, users: {} });
    await at.set('DuiSelect', 'Кому видна', 'gm');
    expect(at.scene().ownership).toEqual({ default: 0, users: {} });
    at.engine.updateSceneConfig({ ownership: { default: 0, users: { ann: 2 } } });
    await at.set('DuiTextField', 'Название сцены', 'Двор');
    expect(at.field('DuiSelect', 'Кому видна').props('modelValue')).toBe('some');
  });

  it('takes the view of the GM as the first one for all', async () => {
    const at = open();
    at.engine.camera.setPosition(640.4, 320.2, 0.75);
    await at.press('Взять текущий вид');
    const { x, y, scale } = at.engine.camera.getState();
    expect(at.scene().initialView).toEqual({
      x: Math.round(x),
      y: Math.round(y),
      scale: Math.round(scale * 100) / 100,
    });
    await at.press('Убрать начальный вид');
    expect(at.scene().initialView).toMatchObject({ x: null, y: null });
  });

  it('forgets the page and the track of another journal and playlist', async () => {
    const at = open();
    await at.tab('Атмосфера');
    await at.set('DuiSelect', 'Журнал сцены', 'log');
    await at.set('DuiSelect', 'Страница', 'p1');
    await at.set('DuiSelect', 'Плейлист сцены', 'inn');
    await at.set('DuiSelect', 'Трек', 'lute');
    expect(at.scene()).toMatchObject({ journalPageId: 'p1', playlistSoundId: 'lute' });
    await at.set('DuiSelect', 'Журнал сцены', '');
    await at.set('DuiSelect', 'Плейлист сцены', '');
    expect(at.scene()).toMatchObject({
      journalId: null,
      journalPageId: null,
      playlistId: null,
      playlistSoundId: null,
    });
  });

  it('keeps what the game system wants to know', async () => {
    const at = open();
    await at.tab('Правила');
    await at.set('DuiSelect', 'Чувства', 'false');
    await at.set('DuiNumberField', 'Слух', 32);
    expect(at.scene().flags.sys).toEqual({ senses: false, hearing: 35 });
    await at.set('DuiSelect', 'Чувства', 'null');
    await at.set('DuiNumberField', 'Слух', null);
    expect(at.scene().flags.sys).toEqual({ senses: null, hearing: null });
  });
});
