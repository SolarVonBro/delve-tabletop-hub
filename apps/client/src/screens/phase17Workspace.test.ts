// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import { createDocument } from '@delve/shared';
import { VttCanvasEngine, type SceneObjectKind } from '@delve/engine';
import { createDelveUi, DuiWindowHost } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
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
import { buildCanvasContextMenu } from '../state/canvasContextMenus';

function makeUi() {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.registerMessages('ru', phase17MessagesRu);
  ui.i18n.registerMessages('en', phase17MessagesEn);
  return ui;
}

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

describe('Phase 17 — Game screen layers, params bar, players dock, floating windows & context menus', () => {
  it('shows all 9 layers to GM and restricts players to non-editor layers', async () => {
    const ui = makeUi();
    const gmWrapper = mount(SceneLayersPanel, {
      props: {
        isGm: true,
        activeLayer: 'tokens',
        activeToolMode: 'select',
        pathfindingEnabled: false,
      },
      global: { plugins: [ui] },
    });
    expect(gmWrapper.findAll('[data-layer-id]')).toHaveLength(9);

    const playerWrapper = mount(SceneLayersPanel, {
      props: {
        isGm: false,
        activeLayer: 'tokens',
        activeToolMode: 'select',
        pathfindingEnabled: false,
      },
      global: { plugins: [ui] },
    });
    const playerLayerIds = playerWrapper
      .findAll('[data-layer-id]')
      .map((el) => el.attributes('data-layer-id'));
    expect(playerLayerIds).toEqual(['tokens', 'measure', 'drawings', 'notes']);

    // Phase 23: Foundry layer controls present on notes/walls/tiles/lighting layers
    await gmWrapper.setProps({ activeLayer: 'notes', showMapNotes: true });
    const mapNotesBtn = gmWrapper.find('[data-tool-id="toggleMapNotes"]');
    expect(mapNotesBtn.exists()).toBe(true);
    expect(mapNotesBtn.classes()).toContain('active');

    await gmWrapper.setProps({ activeLayer: 'walls' });
    expect(gmWrapper.find('[data-tool-id="closeAllDoors"]').exists()).toBe(true);

    await gmWrapper.setProps({ activeLayer: 'tiles', overheadTilesMode: true });
    expect(gmWrapper.find('[data-tool-id="toggleOverheadTiles"]').classes()).toContain('active');

    await gmWrapper.setProps({ activeLayer: 'lighting', globalLightEnabled: true });
    expect(gmWrapper.find('[data-tool-id="transitionDay"]').exists()).toBe(true);
    expect(gmWrapper.find('[data-tool-id="transitionNight"]').exists()).toBe(true);
    expect(gmWrapper.find('[data-tool-id="toggleGlobalLight"]').classes()).toContain('active');
  });

  it('CanvasActionHud never renders hardcoded fake attacks/fireballs and only renders real actor actions or sheet link (Phase 23)', () => {
    const ui = makeUi();
    // Unlinked token with no real actions -> stays hidden
    const emptyWrapper = mount(CanvasActionHud, {
      props: { tokenName: 'Crate', canOpenSheet: false },
      global: { plugins: [ui] },
    });
    expect(emptyWrapper.find('.action-hud').exists()).toBe(false);

    // Linked actor without extra actions -> shows only Open Sheet (+ collapse toggle), never fake Fireball/Strike
    const sheetOnly = mount(CanvasActionHud, {
      props: { tokenName: 'Ronan', canOpenSheet: true },
      global: { plugins: [ui] },
    });
    const actionButtons = sheetOnly.findAll('.act-btn');
    expect(actionButtons).toHaveLength(1);
    expect(sheetOnly.text()).toContain(ui.i18n.t('sheets.openSheet'));
    expect(sheetOnly.text()).not.toContain(ui.i18n.t('game.hud.actionFireball'));

    // Real actor actions render with colored icons and draggable chips
    const withRealActions = mount(CanvasActionHud, {
      props: {
        tokenName: 'Ronan',
        canOpenSheet: true,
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
    expect(withRealActions.findAll('.act-btn')).toHaveLength(2);
    expect(withRealActions.find('img.act-img').attributes('src')).toBe(
      './systems/pf2e/icons/default-icons/weapon.webp',
    );
  });

  it('switches ToolParamsBar controls dynamically based on active layer', async () => {
    const ui = makeUi();
    const params = {
      snapToGrid: true,
      wallPreset: 'normal' as const,
      wallDir: 'both' as const,
      templateType: 'cone' as const,
      fogBrushRadiusPx: 180,
      drawStrokeColor: '#e6e4e0',
      drawFillColor: '#c9b07a',
      drawFillAlpha: 0.2,
      drawStrokeWidth: 4,
      drawOverhead: true,
      drawText: '',
      lightBright: 20,
      lightDim: 40,
      lightColor: '#f5b864',
      lightDarknessRank: 2,
      soundRadius: 25,
      soundVolume: 0.6,
      tileOverhead: false,
      tileOcclusionMode: 'fade' as const,
      tileSrc: '',
      regionHole: false,
      regionColor: '#c9b07a',
    };

    const wrapper = mount(ToolParamsBar, {
      props: {
        isGm: true,
        activeLayer: 'walls',
        activeToolMode: 'walls',
        params,
        globalDarkness: 0.2,
        globalLightEnabled: false,
        fogEnabled: true,
        dayHour: 12,
        tokenSpeed: 25,
        levels: [],
        activeLevelId: null,
      },
      global: { plugins: [ui] },
    });
    expect(wrapper.text()).toContain(ui.i18n.t('game.params.wallPreset'));

    await wrapper.setProps({ activeLayer: 'lighting', activeToolMode: 'lightPlace' });
    expect(wrapper.text()).toContain(ui.i18n.t('game.params.globalDarkness'));

    await wrapper.setProps({ activeLayer: 'sounds', activeToolMode: 'soundPlace' });
    expect(wrapper.text()).toContain(ui.i18n.t('game.params.soundRadius'));
  });

  it('renders pinned own character card for players in PlayersDock', async () => {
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
        pinnedCharacter: {
          tokenId: 'tok-1',
          name: 'Brana',
          portraitSrc: null,
          hpCurrent: 32,
          hpMax: 44,
        },
      },
      global: { plugins: [ui] },
    });

    expect(wrapper.find('[data-testid="pinned-character-card"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Brana');
    expect(wrapper.text()).toContain('32 / 44');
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
      revision,
      getActors: () => [],
      getJournals: () => [],
      getPlaylists: () => [],
      commitSceneChange: (label, key) => {
        const snap = engine.exportSceneDocument();
        if (snap) history.commit(snap, label, { coalesceKey: key });
        revision.value += 1;
      },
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

    engine.destroy();
  });
});
