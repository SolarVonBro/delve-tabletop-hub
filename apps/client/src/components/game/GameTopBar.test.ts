// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { createDocument, type SceneDocument } from '@delve/shared';
import { closeMenu, createDelveUi, DuiOverlayRoot } from '@delve/ui';
import { appMessagesRu } from '../../i18n/appMessages';
import { phase17MessagesRu } from '../../i18n/phase17Messages';
import GameTopBar from './GameTopBar.vue';

enableAutoUnmount(afterEach);
afterEach(() => closeMenu());

const open = { default: 2, users: {} } as const;
const SCENES: readonly SceneDocument[] = [
  createDocument('Scene', { id: 'yard', name: 'Двор', navOrder: 20, ownership: open }),
  createDocument('Scene', { id: 'hall', name: 'Зал', navOrder: 10, ownership: open }),
  createDocument('Scene', { id: 'lair', name: 'Логово', navOrder: 30 }),
  createDocument('Scene', { id: 'attic', name: 'Чердак', navOrder: 5, navigation: false }),
].map((scene) => ({ ...scene, navigation: scene.id !== 'attic' }));

function bar(props: Partial<InstanceType<typeof GameTopBar>['$props']> = {}) {
  const ui = createDelveUi();
  for (const messages of [appMessagesRu, phase17MessagesRu])
    ui.i18n.registerMessages('ru', messages);
  const wrapper = mount(GameTopBar, {
    props: {
      scenes: SCENES,
      viewedSceneId: 'hall',
      activeSceneId: 'hall',
      isGm: true,
      hasNotes: ({ id }: SceneDocument) => id === 'yard',
      paused: false,
      canUndo: false,
      canRedo: false,
      undoCount: 0,
      redoCount: 0,
      connectedPlayersCount: 1,
      networkConnected: false,
      rttMs: null,
      delveConnected: false,
      sidebarOpen: true,
      showDiagnosticsToggle: false,
      diagnosticsVisible: false,
      ...props,
    },
    global: { plugins: [ui] },
    attachTo: document.body,
  });
  mount(DuiOverlayRoot, { global: { plugins: [ui] }, attachTo: document.body });
  const pills = () => wrapper.findAll('.scene-pill');
  const names = () => pills().map((it) => it.text());
  const pill = (name: string) => pills().find((it) => it.text() === name)!;
  const menuOf = async (name: string) => {
    closeMenu();
    await pill(name).trigger('contextmenu');
    return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  };
  return { wrapper, names, pill, menuOf };
}

describe('the bar of scenes', () => {
  it('has them in their order, and the one in view even if it is not on the bar', async () => {
    const { wrapper, names } = bar();
    expect(names()).toEqual(['Зал', 'Двор', 'Логово']);
    await wrapper.setProps({ viewedSceneId: 'attic' });
    expect(names()).toEqual(['Чердак', 'Зал', 'Двор', 'Логово']);
  });

  it('marks for the GM what no player can open', () => {
    const { pill, wrapper } = bar();
    const locked = (name: string) =>
      pill(name).find('[aria-label="Видна только мастеру"]').exists();
    expect(wrapper.html()).not.toMatch(/game\.topBar\./);
    expect([locked('Двор'), locked('Логово')]).toEqual([false, true]);
    expect(bar({ isGm: false }).wrapper.find('[aria-label="Видна только мастеру"]').exists()).toBe(
      false,
    );
  });

  it('is put in another order by dragging', async () => {
    const { wrapper, pill } = bar();
    await pill('Логово').trigger('dragstart');
    await pill('Зал').trigger('dragover');
    await pill('Зал').trigger('drop');
    expect(wrapper.emitted('sort-scenes')).toEqual([[['lair', 'hall', 'yard']]]);
    await pill('Зал').trigger('dragstart');
    await pill('Зал').trigger('drop');
    expect(wrapper.emitted('sort-scenes')).toHaveLength(1);
  });

  it('gives the GM the menu of Foundry', async () => {
    const gm = bar();
    const named = (items: HTMLElement[], label: string) =>
      items.find(({ textContent }) => textContent?.includes(label));
    const active = await gm.menuOf('Зал');
    const toggle = 'Показать или убрать из панели';
    expect(named(active, toggle)?.getAttribute('aria-disabled')).toBe('true');
    expect(named(active, 'Заметки сцены')).toBeUndefined();
    for (const [label, event] of [
      ['Активировать для игроков', 'activate-scene'],
      ['Настроить сцену', 'configure-scene'],
      ['Заметки сцены', 'open-scene-notes'],
      ['Загрузить сцену заранее', 'preload-scene'],
      [toggle, 'toggle-scene-navigation'],
    ] as const) {
      named(await gm.menuOf('Двор'), label)!.click();
      expect(gm.wrapper.emitted(event)).toEqual([['yard']]);
    }
  });

  it('gives a player only the notes of a scene', async () => {
    const player = bar({ isGm: false });
    expect(await player.menuOf('Двор')).toHaveLength(1);
    expect(await player.menuOf('Зал')).toEqual([]);
  });
});
