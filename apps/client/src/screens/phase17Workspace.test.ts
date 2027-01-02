// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import { createDocument, type WorldPermissionKey } from '@delve/shared';
import { VttCanvasEngine, type CanvasToolParams, type SceneObjectKind } from '@delve/engine';
import { createDelveUi, DuiWindowHost } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { canvasToolMessagesEn, canvasToolMessagesRu } from '../i18n/canvasToolMessages';
import { phase17MessagesEn, phase17MessagesRu } from '../i18n/phase17Messages';
import SceneLayersPanel from '../components/game/SceneLayersPanel.vue';
import ToolParamsBar from '../components/game/ToolParamsBar.vue';
import PlayersDock from '../components/game/PlayersDock.vue';
import CanvasActionHud from '../components/game/CanvasActionHud.vue';
import {
  openObjectConfigWindow,
  openSceneConfigWindow,
  type SceneEditorContext,
} from '../components/windows';
import { SceneHistoryManager } from '../state/sceneHistory';
import { defaultDrawingStyle } from '../state/drawingDefaults';
import { getVisibleSceneLayers, SCENE_LAYERS, type LayerToolAction } from '../state/sceneLayers';
import { buildCanvasContextMenu } from '../state/canvasContextMenus';

function makeUi() {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.registerMessages('ru', phase17MessagesRu);
  ui.i18n.registerMessages('en', phase17MessagesEn);
  ui.i18n.registerMessages('ru', canvasToolMessagesRu);
  ui.i18n.registerMessages('en', canvasToolMessagesEn);
  return ui;
}

const toolParams: CanvasToolParams = {
  snapToVertices: false,
  wallPreset: 'normal',
  fogBrushRadiusPx: 180,
  drawingStyle: defaultDrawingStyle('#c9b07a'),
  drawInterface: false,
  tileForeground: false,
  regionHole: false,
  templateMode: false,
  regionStyle: {},
};

function createHostContainer(): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 720,
      width: 1280,
      height: 720,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  return el;
}

describe('Tools of the light', () => {
  const lightTools = (viewer: Partial<Parameters<typeof getVisibleSceneLayers>[0]>) =>
    getVisibleSceneLayers({ isGm: true, may: () => true, ...viewer })
      .find(({ id }) => id === 'lighting')!
      .tools.map(({ id }) => id);
  const darkness = ['darknessAdjuster', 'transitionDay', 'transitionNight'];

  it('are gone while something else decides about the darkness or the global light', () => {
    expect(lightTools({})).toEqual(expect.arrayContaining([...darkness, 'toggleGlobalLight']));
    const fixed = lightTools({ darknessFixed: true });
    expect(fixed.filter((id) => darkness.includes(id))).toEqual([]);
    expect(fixed).toContain('toggleGlobalLight');
    expect(lightTools({ globalLightManaged: true })).not.toContain('toggleGlobalLight');
  });
});

describe('Phase 17 — Game screen layers, params bar, players dock, floating windows & context menus', () => {
  it('shows all 8 layers to GM and restricts players to non-editor layers', async () => {
    const ui = makeUi();
    const gmWrapper = mount(SceneLayersPanel, {
      props: {
        layers: getVisibleSceneLayers({ isGm: true, may: () => false }),
        activeLayer: 'tokens',
        activeToolMode: 'select',
        params: toolParams,
      },
      global: { plugins: [ui] },
    });
    expect(gmWrapper.findAll('[data-layer-id]')).toHaveLength(8);

    const layersOf = (...rights: WorldPermissionKey[]) =>
      getVisibleSceneLayers({ isGm: false, may: (key) => rights.includes(key) });
    const playerWrapper = mount(SceneLayersPanel, {
      props: {
        layers: layersOf('drawingCreate', 'regionCreate'),
        activeLayer: 'tokens',
        activeToolMode: 'select',
        params: toolParams,
      },
      global: { plugins: [ui] },
    });
    const playerLayerIds = playerWrapper
      .findAll('[data-layer-id]')
      .map((el) => el.attributes('data-layer-id'));
    expect(playerLayerIds).toEqual(['tokens', 'drawings', 'regions', 'notes']);
    const toolsOf = (id: string, ...rights: WorldPermissionKey[]) =>
      layersOf(...rights)
        .find((layer) => layer.id === id)
        ?.tools.map((tool) => tool.id);
    expect(toolsOf('drawings')).toBeUndefined();
    expect(toolsOf('regions')).toBeUndefined();
    expect(toolsOf('drawings', 'drawingCreate')).not.toContain('clearDrawings');
    expect(toolsOf('notes')).toEqual(['noteSelect', 'toggleMapNotes']);
    expect(toolsOf('notes', 'noteCreate')).toEqual(['noteSelect', 'notePlace', 'toggleMapNotes']);

    const on = (action: LayerToolAction) => new Set([action]);
    // Phase 23: Foundry layer controls present on notes/walls/tiles/lighting layers
    await gmWrapper.setProps({ activeLayer: 'notes', toggles: on('toggleMapNotes') });
    const mapNotesBtn = gmWrapper.find('[data-tool-id="toggleMapNotes"]');
    expect(mapNotesBtn.exists()).toBe(true);
    expect(mapNotesBtn.classes()).toContain('active');

    await gmWrapper.setProps({ activeLayer: 'walls' });
    expect(gmWrapper.find('[data-tool-id="closeAllDoors"]').exists()).toBe(true);

    await gmWrapper.setProps({ activeLayer: 'tiles', toggles: on('toggleOverheadTiles') });
    expect(gmWrapper.find('[data-tool-id="toggleOverheadTiles"]').classes()).toContain('active');

    await gmWrapper.setProps({
      activeLayer: 'lighting',
      toggles: on('toggleGlobalLight'),
    });
    expect(gmWrapper.find('[data-tool-id="transitionDay"]').exists()).toBe(true);
    expect(gmWrapper.find('[data-tool-id="transitionNight"]').exists()).toBe(true);
    expect(gmWrapper.find('[data-tool-id="toggleGlobalLight"]').classes()).toContain('active');
  });

  it('CanvasActionHud never renders hardcoded fake attacks/fireballs, removes redundant Open Sheet/chevron, and renders PF2e HUD stats & real actions', () => {
    const ui = makeUi();
    // Unlinked token with no real actions/model/HP -> stays hidden
    const emptyWrapper = mount(CanvasActionHud, {
      props: { tokenName: 'Crate', canEdit: false },
      global: { plugins: [ui] },
    });
    expect(emptyWrapper.find('.pf2e-persistent-hud').exists()).toBe(false);

    // Linked actor with real actions -> shows persistent HUD without redundant Open Sheet or collapse chevron
    const withRealActions = mount(CanvasActionHud, {
      props: {
        tokenId: 'tok-1',
        tokenName: 'Ronan',
        hpCurrent: 28,
        hpMax: 34,
        canEdit: true,
        actions: [
          {
            id: 'strike-sword',
            category: 'attacks',
            kind: 'strike',
            label: 'Longsword',
            img: './systems/pf2e/icons/default-icons/weapon.webp',
            formula: '1d20+9',
          },
        ],
      },
      global: { plugins: [ui] },
    });
    expect(withRealActions.find('.pf2e-persistent-hud').exists()).toBe(true);
    expect(withRealActions.find('.sheet-btn').exists()).toBe(false);
    expect(withRealActions.find('.collapse-btn').exists()).toBe(false);
    expect(withRealActions.text()).not.toContain(ui.i18n.t('game.hud.actionFireball'));
    expect(withRealActions.text()).not.toContain(ui.i18n.t('sheets.openSheet'));
    expect(withRealActions.find('[data-testid="persistent-hud-tab-actions"]').exists()).toBe(true);
  });

  it('has the tools of Foundry in its order and those of Delve after a line', async () => {
    const own = SCENE_LAYERS.map(({ tools }) => tools.map((tool) => Boolean(tool.own)));
    for (const flags of own)
      expect(flags).toEqual([...flags].sort((a, b) => Number(a) - Number(b)));
    const ids = (id: string) =>
      SCENE_LAYERS.find((layer) => layer.id === id)!
        .tools.filter((tool) => !tool.own)
        .map((tool) => tool.id);
    expect(ids('walls')).toEqual([
      'wallSelect',
      'walls',
      'wallTerrain',
      'wallInvisible',
      'wallEthereal',
      'wallDoor',
      'wallSecret',
      'wallWindow',
      'wallClone',
      'snap',
      'closeAllDoors',
      'clearWalls',
    ]);

    const ui = makeUi();
    for (const locale of ['ru', 'en'] as const) {
      ui.i18n.setLocale(locale);
      for (const tool of SCENE_LAYERS.flatMap(({ tools }) => tools)) {
        expect(ui.i18n.t(tool.labelKey), tool.id).not.toBe(tool.labelKey);
        for (const item of tool.clip ?? []) {
          expect(ui.i18n.t(`game.clips.${item}.how`), item).not.toContain('game.clips');
        }
      }
    }

    const wrapper = mount(SceneLayersPanel, {
      props: {
        layers: getVisibleSceneLayers({ isGm: true, may: () => true }),
        activeLayer: 'walls',
        activeToolMode: 'walls',
        params: { ...toolParams, wallPreset: 'terrain' },
      },
      global: { plugins: [ui] },
    });
    const active = () =>
      wrapper.findAll('.tool-btn.active').map((button) => button.attributes('data-tool-id'));
    expect(active()).toEqual(['wallTerrain']);
    await wrapper.find('[data-tool-id="wallWindow"]').trigger('click');
    expect(wrapper.emitted('select-tool')![0]).toMatchObject([
      { mode: 'walls', params: { wallPreset: 'window' } },
    ]);
    // The clock of the world is there only for those who may see it
    expect(wrapper.find('[data-tool-id="worldClock"]').exists()).toBe(false);
  });

  it('offers fewer shapes for areas of effects than for regions', () => {
    const shapes = (templateMode: boolean) =>
      getVisibleSceneLayers({ isGm: false, may: () => true, templateMode })
        .find(({ id }) => id === 'regions')!
        .tools.map(({ id }) => id);
    const all = shapes(false);
    expect(all).toEqual([
      'regionSelect',
      'regionRect',
      'regionCircle',
      'regionEllipse',
      'regionCone',
      'regionRing',
      'regionLine',
      'regionEmanation',
      'regionPolygon',
      'regionHoles',
      'snap',
      'regionPalette',
      'templateMode',
      'clearRegions',
      'autoTarget',
    ]);
    const plain = ['regionEllipse', 'regionPolygon', 'regionHoles', 'regionPalette'];
    expect(shapes(true)).toEqual(all.filter((id) => !plain.includes(id)));
  });

  it('shows what a tool does beside it, unless the person has switched that off', async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(SceneLayersPanel, {
        props: {
          layers: getVisibleSceneLayers({ isGm: true, may: () => true }),
          activeLayer: 'drawings',
          activeToolMode: 'drawSelect',
          params: toolParams,
        },
        global: { plugins: [makeUi()] },
      });
      const card = () => wrapper.find('[data-testid="tool-clip"]');
      await wrapper.find('[data-tool-id="drawPolygon"]').trigger('mouseenter');
      expect(card().exists()).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
      expect(card().text()).toContain('Правый щелчок');
      await wrapper.find('.tool-col').trigger('mouseleave');
      expect(card().exists()).toBe(false);

      await wrapper.setProps({ showClips: false });
      await wrapper.find('[data-tool-id="drawPolygon"]').trigger('mouseenter');
      await vi.advanceTimersByTimeAsync(500);
      expect(card().exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the bar at the top for the floors and the fog brush', async () => {
    const wrapper = mount(ToolParamsBar, {
      props: { activeToolMode: 'walls', params: toolParams, levels: [], activeLevelId: null },
      global: { plugins: [makeUi()] },
    });
    const bar = () => wrapper.find('[data-testid="tool-params"]');
    expect(bar().exists()).toBe(false);
    await wrapper.setProps({ activeToolMode: 'fogReveal' });
    await bar().find('input').setValue('240');
    expect(wrapper.emitted('patch-params')).toEqual([[{ fogBrushRadiusPx: 240 }]]);
    await wrapper.setProps({
      activeToolMode: 'select',
      levels: [{ id: 'l1', name: 'Cellar', bottom: -10, top: 0, visibleByDefault: true }],
    });
    expect(bar().text()).toContain('Cellar');
  });

  it('edits several walls at once', async () => {
    const ui = makeUi();
    const engine = new VttCanvasEngine({ container: createHostContainer(), isGm: true });
    engine.loadScene(createDocument('Scene', { name: 'Hall' }));
    await engine.addWalls([
      createDocument('Wall', { c: [0, 0, 100, 0], elevation: { bottom: 0, top: 10 } }),
      createDocument('Wall', { c: [0, 50, 100, 50], elevation: { bottom: 10, top: 20 } }),
    ]);
    engine.setActiveLayer('walls');
    engine.selectAllObjects();
    const commitSceneChange = vi.fn();
    const editor = {
      engine,
      revision: shallowRef(0),
      commitSceneChange,
      getCurrentScene: () => null,
    } as unknown as SceneEditorContext;
    const host = mount(DuiWindowHost, { global: { plugins: [ui] } });
    openObjectConfigWindow(ui.windows, editor, engine.getSelectedObject()!, ui.i18n);
    await nextTick();
    const window = host.findComponent({ name: 'WallConfigWindow' });
    expect(window.text()).toContain('Выбрано стен: 2');
    const { patchWall } = window.vm.$.setupState as {
      patchWall: (patch: unknown) => void;
    };
    patchWall({ door: 'door' });
    patchWall(({ elevation }: { elevation: object }) => ({ elevation: { ...elevation, top: 30 } }));
    expect(engine.getWalls().map(({ door, elevation }) => [door, elevation])).toEqual([
      ['door', { bottom: 0, top: 30 }],
      ['door', { bottom: 10, top: 30 }],
    ]);
    expect(commitSceneChange).toHaveBeenCalledTimes(2);
    host.unmount();
    engine.destroy();
  });

  it('lists players without a duplicate character card in PlayersDock', async () => {
    const ui = makeUi();
    const wrapper = mount(PlayersDock, {
      props: {
        players: [
          {
            id: 'p1',
            name: 'Aria',
            color: '#6b9ed9',
            isGm: false,
            characterName: 'Brana',
            status: 'connected',
            rttMs: 22,
            quality: 'good',
            route: 'direct',
            speaking: true,
          },
        ],
      },
      global: { plugins: [ui] },
    });

    expect(wrapper.find('[data-testid="pinned-character-card"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Aria');
    expect(wrapper.text()).toContain('Brana');
  });

  it('opens all 9 floating object config windows, live-edits objects, and undoes cleanly', async () => {
    const ui = makeUi();
    const engine = new VttCanvasEngine({
      container: createHostContainer(),
      isGm: true,
      viewerId: 'gm-1',
    });

    const scene = createDocument('Scene', { name: 'Empty Sanctum', width: 2000, height: 1400 });
    engine.loadScene(scene);

    const token = engine.addToken({ name: 'Mira', x: 200, y: 200 });
    const wall = createDocument('Wall', { c: [100, 100, 500, 100], door: 'door', ds: 'closed' });
    await engine.addWalls([wall]);
    const light = engine.addLight({ x: 300, y: 300 });
    const sound = engine.addSound({ x: 340, y: 340, radius: 25, volume: 0.5 });
    const region = engine.addRegion({
      name: 'Ward',
      shapes: [
        { type: 'rectangle', x: 100, y: 100, width: 200, height: 200, rotation: 0, hole: false },
      ],
    });
    const tile = engine.addTile({ x: 150, y: 150, width: 200, height: 200 });
    const note = engine.addNote({ x: 260, y: 260, text: 'Clue' });
    const drawing = engine.addDrawing({
      x: 420,
      y: 220,
      shape: { type: 'rect', width: 100, height: 80, points: [] },
      text: 'Mark',
    });

    const history = new SceneHistoryManager();
    history.reset(engine.exportSceneDocument());
    const revision = shallowRef(0);

    const editor: SceneEditorContext = {
      engine,
      isGm: () => true,
      revision,
      getActors: () => [],
      discardNew: vi.fn(),
      getOwnJournals: () => [],
      getPlaylists: () => [],
      commitSceneChange: (label, key) => {
        const snap = engine.exportSceneDocument();
        if (snap) history.commit(snap, label, { coalesceKey: key });
        revision.value += 1;
      },
      resetFog: async () => undefined,
      startGridCalibration: () => undefined,
      deleteAndClose: (kind, id, winId) => {
        engine.selectObject({ kind, id });
        engine.deleteSelectedObject();
        void ui.windows.close(winId, { force: true });
      },
      getCurrentScene: () => engine.exportSceneDocument(),
    };

    const host = mount(DuiWindowHost, { global: { plugins: [ui] } });

    // Open Scene window + all 8 object config windows
    openSceneConfigWindow(ui.windows, editor, ui.i18n);
    const refs: Array<{ kind: SceneObjectKind; id: string }> = [
      { kind: 'token', id: token.id },
      { kind: 'wall', id: wall.id },
      { kind: 'light', id: light.id },
      { kind: 'sound', id: sound.id },
      { kind: 'region', id: region.id },
      { kind: 'tile', id: tile.id },
      { kind: 'note', id: note.id },
      { kind: 'drawing', id: drawing.id },
    ];
    for (const ref of refs) {
      openObjectConfigWindow(ui.windows, editor, ref, ui.i18n);
    }
    await nextTick();
    expect(ui.windows.stack.list()).toHaveLength(9);

    // Live edit via engine & history commit, then undo -> verify revert
    engine.updateNote(note.id, { text: 'Updated Clue' });
    editor.commitSceneChange('edit note');
    expect(engine.getNotes()[0]!.text).toBe('Updated Clue');

    const undone = history.undo();
    expect(undone).not.toBeNull();
    engine.applySceneSnapshot(undone!.scene);
    revision.value += 1;
    await nextTick();
    expect(engine.getNotes()[0]!.text).toBe('Clue');

    host.unmount();
    engine.destroy();
  });

  it('builds context menus for all 8 object kinds and empty canvas', async () => {
    const ui = makeUi();
    const engine = new VttCanvasEngine({
      container: createHostContainer(),
      isGm: true,
      viewerId: 'gm-1',
    });
    engine.loadScene(createDocument('Scene', { name: 'Hall' }));

    const token = engine.addToken({ name: 'Selva', x: 100, y: 100 });
    const wall = createDocument('Wall', { c: [0, 0, 200, 0], door: 'door', ds: 'closed' });
    await engine.addWalls([wall]);
    const light = engine.addLight({ x: 120, y: 120 });
    const sound = engine.addSound({ x: 140, y: 140 });
    const region = engine.addRegion({ name: 'Pit', shapes: [] });
    const tile = engine.addTile({ x: 10, y: 10 });
    const note = engine.addNote({ x: 50, y: 50 });
    const drawing = engine.addDrawing({ x: 80, y: 80 });

    const handlers = {
      engine,
      isGm: true,
      canUndo: true,
      canRedo: false,
      i18n: ui.i18n,
      onConfigureScene: vi.fn(),
      onConfigureObject: vi.fn(),
      onDuplicateObject: vi.fn(),
      onDeleteObject: vi.fn(),
      onPreviewSound: vi.fn(),
      onAddNote: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onMutated: vi.fn(),
    };

    const emptyEntries = buildCanvasContextMenu(
      { ref: null, worldPoint: { x: 200, y: 200 }, clientX: 10, clientY: 10 },
      handlers,
    );
    expect(emptyEntries.some((e) => 'id' in e && e.id === 'ctx-add-light')).toBe(true);
    expect(emptyEntries.some((e) => 'id' in e && e.id === 'ctx-add-sound')).toBe(true);
    expect(emptyEntries.some((e) => 'id' in e && e.id === 'ctx-undo')).toBe(true);

    const refs = [
      { kind: 'token' as const, id: token.id },
      { kind: 'wall' as const, id: wall.id },
      { kind: 'light' as const, id: light.id },
      { kind: 'sound' as const, id: sound.id },
      { kind: 'region' as const, id: region.id },
      { kind: 'tile' as const, id: tile.id },
      { kind: 'note' as const, id: note.id },
      { kind: 'drawing' as const, id: drawing.id },
    ];
    for (const ref of refs) {
      const entries = buildCanvasContextMenu(
        { ref, worldPoint: { x: 100, y: 100 }, clientX: 10, clientY: 10 },
        handlers,
      );
      expect(entries.some((e) => 'id' in e && e.id === 'ctx-configure')).toBe(true);
      expect(entries.some((e) => 'id' in e && e.id === 'ctx-delete')).toBe(true);
    }

    // A player changes their own drawings and, with the right to it, map pins
    engine.setViewerIsGm(false);
    const foreign = engine.addDrawing({ x: 1, y: 1, author: 'somebody-else' });
    const configurable = (ref: { kind: SceneObjectKind; id: string }) =>
      buildCanvasContextMenu(
        { ref, worldPoint: { x: 100, y: 100 }, clientX: 10, clientY: 10 },
        { ...handlers, isGm: false },
      ).some((e) => 'id' in e && e.id === 'ctx-configure');
    expect(configurable({ kind: 'drawing', id: drawing.id })).toBe(true);
    expect(configurable({ kind: 'drawing', id: foreign.id })).toBe(false);
    expect(configurable({ kind: 'note', id: note.id })).toBe(false);
    engine.setNoteRights(() => true);
    expect(configurable({ kind: 'note', id: note.id })).toBe(true);
    expect(configurable({ kind: 'light', id: light.id })).toBe(false);

    engine.destroy();
  });
});
