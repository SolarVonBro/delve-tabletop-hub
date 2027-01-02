// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { MemoryStorageAdapter } from '@delve/shared';
import { createDelveUi } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { phase21MessagesEn, phase21MessagesRu } from '../i18n/phase21Messages';
import { AssetLibrary } from '../state/assetLibrary';
import { readDragPayload } from '../state/dragDrop';
import { MENU_TOUR_STEPS } from '../state/tourSteps';
import GuidedTour from '../components/tour/GuidedTour.vue';
import FileBrowserWindow from '../components/windows/FileBrowserWindow.vue';
import SceneFromImageWindow from '../components/windows/SceneFromImageWindow.vue';
import HelpSection from '../components/menu/HelpSection.vue';

function makeUi() {
  const ui = createDelveUi();
  for (const [ru, en] of [
    [appMessagesRu, appMessagesEn],
    [phase21MessagesRu, phase21MessagesEn],
  ] as const) {
    ui.i18n.registerMessages('ru', ru);
    ui.i18n.registerMessages('en', en);
  }
  return ui;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

describe('guided tour', () => {
  it('walks the steps, highlights targets and reports finish or skip', async () => {
    const target = document.createElement('button');
    target.setAttribute('data-tour', 'menu-nav-worlds');
    target.getBoundingClientRect = () =>
      ({ left: 10, top: 20, width: 100, height: 30, right: 110, bottom: 50 }) as DOMRect;
    document.body.appendChild(target);

    const wrapper = mount(GuidedTour, {
      props: { open: true, steps: MENU_TOUR_STEPS.slice(0, 3), titleKey: 'tour.menuTitle' },
      global: { plugins: [makeUi()] },
      attachTo: document.body,
    });
    await flushPromises();
    const card = () => document.body.querySelector('[data-testid="guided-tour"]');
    expect(card()?.textContent).toContain('Добро пожаловать');
    expect(wrapper.emitted('step')?.[0]?.[1]).toBe(0);

    (document.body.querySelector('[data-testid="tour-next"]') as HTMLButtonElement).click();
    await flushPromises();
    await new Promise((r) => setTimeout(r, 40));
    expect(card()?.textContent).toContain('Миры');
    expect(document.body.querySelector('.tour-spot')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await flushPromises();
    expect(wrapper.emitted('finish')).toHaveLength(1);
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);

    await wrapper.setProps({ open: true });
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(wrapper.emitted('skip')).toHaveLength(1);
    wrapper.unmount();
    target.remove();
  });
});

/** The test browser loads no pictures. */
class LoadedImage {
  naturalWidth = 320;
  naturalHeight = 200;
  onload: (() => void) | null = null;
  set src(_url: string) {
    queueMicrotask(() => this.onload?.());
  }
}

describe('file library window', () => {
  beforeEach(() => void vi.stubGlobal('Image', LoadedImage));
  afterEach(() => void vi.unstubAllGlobals());

  it('uploads files into the current folder and returns an asset reference in pick mode', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const library = new AssetLibrary(storage, 'w1');
    const onPick = vi.fn();
    const onCreateScene = vi.fn();
    const wrapper = mount(FileBrowserWindow, {
      props: {
        windowId: 'files:picker',
        accept: 'image',
        onPick,
        host: {
          library,
          objectUrl: async () => null,
          isGm: true,
          onCreateScene,
        },
      },
      global: { plugins: [makeUi()], stubs: { Teleport: true } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('Папка пуста');

    const input = wrapper.find('[data-testid="file-browser-input"]');
    const file = new File([PNG], 'карта.png', { type: 'image/png' });
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true });
    await input.trigger('change');
    for (let i = 0; i < 5; i++) await flushPromises();

    expect(library.snapshot().files).toMatchObject([{ width: 320, height: 200 }]);
    expect(wrapper.text()).toContain('карта.png');
    await wrapper.find('[data-testid="file-browser-create-scene"]').trigger('click');
    expect(onCreateScene).toHaveBeenCalledWith(expect.objectContaining({ name: 'карта.png' }));
    await wrapper.find('[data-testid="file-browser-pick"]').trigger('click');
    expect(onPick).toHaveBeenCalledWith(
      `asset:${library.snapshot().files[0]!.hash}`,
      expect.objectContaining({ mimeType: 'image/png' }),
    );
  });

  it('gives the map pictures and videos with the size of their squares', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const library = new AssetLibrary(storage, 'w1');
    await library.addFiles(
      [
        { name: 'roof.png', type: 'image/png', bytes: PNG },
        { name: 'rain.mp3', type: 'audio/mpeg', bytes: new Uint8Array([1, 2, 3]) },
      ],
      null,
    );
    const place = vi.fn();
    const wrapper = mount(FileBrowserWindow, {
      props: {
        windowId: 'files:tiles',
        accept: 'picture',
        tiles: { tileSize: 50, setTileSize: vi.fn(), place },
        host: { library, objectUrl: async () => null, isGm: true, onCreateScene: vi.fn() },
      },
      global: { plugins: [makeUi()], stubs: { Teleport: true } },
    });
    await flushPromises();
    const files = wrapper.findAll('[draggable="true"]');
    expect(files.map((file) => file.text())).toEqual(['roof.png']);

    const event = new Event('dragstart') as DragEvent;
    Object.defineProperty(event, 'dataTransfer', { value: new DataTransfer() });
    files[0]!.element.dispatchEvent(event);
    expect(readDragPayload(event)).toMatchObject({ kind: 'File', name: 'roof.png', tileSize: 50 });
    await files[0]!.trigger('dblclick');
    expect(place).toHaveBeenCalledWith(expect.objectContaining({ name: 'roof.png' }));
    wrapper.unmount();
  });

  it('players browse without upload controls', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const wrapper = mount(FileBrowserWindow, {
      props: {
        windowId: 'files:browser',
        host: {
          library: new AssetLibrary(storage, 'w1'),
          objectUrl: async () => null,
          isGm: false,
          onCreateScene: () => undefined,
        },
      },
      global: { plugins: [makeUi()], stubs: { Teleport: true } },
    });
    await flushPromises();
    expect(wrapper.find('[data-testid="file-browser-upload"]').exists()).toBe(false);
  });
});

describe('scene from image window', () => {
  it('creates a scene with the calibrated grid', async () => {
    const createScene = vi.fn();
    const wrapper = mount(SceneFromImageWindow, {
      props: {
        windowId: 'files:scene:x',
        file: {
          hash: 'a'.repeat(64),
          name: 'tavern.webp',
          mimeType: 'image/webp',
          size: 10,
          folderId: null,
          addedAt: 0,
          width: 2100,
          height: 1400,
        },
        host: { objectUrl: async () => 'blob:x', createScene },
      },
      global: { plugins: [makeUi()], stubs: { Teleport: true } },
    });
    await flushPromises();
    expect(wrapper.text()).toContain('2100 × 1400');
    await wrapper.find('[data-testid="scene-from-image-create"]').trigger('click');
    expect(createScene).toHaveBeenCalledTimes(1);
    const req = createScene.mock.calls[0]![0];
    expect(req).toMatchObject({ name: 'tavern', width: 2100, height: 1400, distance: 5 });
    expect(req.grid.size).toBe(100);
    expect(req.grid.columns).toBe(21);
  });
});

describe('help section', () => {
  it('filters articles offline and offers the tour', async () => {
    const wrapper = mount(HelpSection, {
      props: { appVersion: '1.7.0' },
      global: { plugins: [makeUi()], stubs: { Teleport: true } },
    });
    const count = () => wrapper.findAll('.article-card').length;
    const all = count();
    expect(all).toBeGreaterThanOrEqual(13);
    await wrapper.find('input').setValue('калибровка');
    expect(count()).toBe(1);
    expect(wrapper.text()).toContain('Библиотека файлов и сцены из карт');
    await wrapper.find('button.v-primary, button').trigger('click');
    expect(wrapper.emitted('startTour')).toBeTruthy();
  });
});
