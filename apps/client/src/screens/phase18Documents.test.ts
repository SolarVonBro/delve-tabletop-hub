// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';
import {
  DelveMusicRoomController,
  FolderTreeManager,
  GlobalSearchIndex,
  JournalController,
  MacroController,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type OwnershipConfig,
} from '@delve/shared';
import { createDelveUi, DuiWindowHost } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { phase17MessagesEn, phase17MessagesRu } from '../i18n/phase17Messages';
import { phase18MessagesEn, phase18MessagesRu } from '../i18n/phase18Messages';
import { PackageHub } from '../state/packageHub';
import { CARD_DECKS_MODULE_ID, ROLL_TABLES_MODULE_ID } from '../state/builtinModules';
import {
  DELVE_DRAG_MIME,
  dragPayloadToHotbarBinding,
  readDragPayload,
  writeDragPayload,
  type DelveDragPayload,
} from '../state/dragDrop';
import GameSidebar from '../components/sidebar/GameSidebar.vue';
import DocumentDirectory from '../components/sidebar/DocumentDirectory.vue';
import GameHotbar from '../components/game/GameHotbar.vue';
import JournalWindow, { type JournalWindowHostApi } from '../components/windows/JournalWindow.vue';
import CompendiumBrowserWindow, {
  type CompendiumBrowserHostApi,
} from '../components/windows/CompendiumBrowserWindow.vue';
import MacroEditorWindow from '../components/windows/MacroEditorWindow.vue';
import { openOwnershipWindow } from '../components/windows';

function makeUi() {
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.registerMessages('ru', phase17MessagesRu);
  ui.i18n.registerMessages('en', phase17MessagesEn);
  ui.i18n.registerMessages('ru', phase18MessagesRu);
  ui.i18n.registerMessages('en', phase18MessagesEn);
  return ui;
}

function createFakeDataTransfer(): DataTransfer {
  const store = new Map<string, string>();
  return {
    effectAllowed: 'all',
    dropEffect: 'copy',
    setData(format: string, value: string) {
      store.set(format, value);
    },
    getData(format: string) {
      return store.get(format) ?? '';
    },
  } as unknown as DataTransfer;
}

describe('Phase 18 — Right sidebar, directories, ownership, TipTap journal, drag-and-drop & built-in modules', () => {
  it('renders the 10 core sidebar tabs in exact order and toggles optional SDK module tabs live', async () => {
    const ui = makeUi();
    const hub = new PackageHub({ storage: null });
    const worldId = 'world-phase18';
    const delveRoom = new DelveMusicRoomController().getState();

    // Optional built-in modules are installed but disabled by default
    expect(hub.manager.registry.getSidebarTabs()).toHaveLength(0);

    const baseProps = {
      collapsed: false,
      activeTab: 'chat' as const,
      isGm: true,
      coreVersion: '1.4.0',
      messages: [],
      rollMode: 'public' as const,
      combats: [],
      activeCombat: null,
      combatRows: [],
      mayPing: true,
      scenes: [],
      activeSceneId: '',
      actors: [],
      items: [],
      journals: [],
      playlists: [],
      macros: [],
      folders: [],
      packs: [],
      tables: [],
      cardStacks: [],
      mixer: {
        masterVolume: 0.8,
        masterMuted: false,
        channels: {
          music: { volume: 0.7, muted: false },
          environment: { volume: 0.7, muted: false },
          interface: { volume: 0.7, muted: false },
        },
      },
      delveRoom,
      sdkTabs: hub.manager.registry.getSidebarTabs(),
      installedModules: hub.listInstalledByKind('module'),
      enabledModuleIds: [] as string[],
      chatContext: { isGm: true },
      getModuleDisplayName: (_id: string, fallback: string) => fallback,
      getModuleDescription: (_id: string, fallback: string) => fallback,
    };

    const wrapper = mount(GameSidebar, {
      props: baseProps,
      global: { plugins: [ui] },
    });

    const coreIds = wrapper
      .findAll('[data-sidebar-tab]')
      .map((el) => el.attributes('data-sidebar-tab'));
    expect(coreIds).toEqual([
      'chat',
      'combat',
      'scenes',
      'actors',
      'items',
      'journals',
      'compendiums',
      'playlists',
      'macros',
      'settings',
    ]);

    // Enable both built-in optional modules without restart
    await hub.manager.enablePlugin(ROLL_TABLES_MODULE_ID, worldId);
    await hub.manager.enablePlugin(CARD_DECKS_MODULE_ID, worldId);
    await wrapper.setProps({
      sdkTabs: hub.manager.registry.getSidebarTabs(),
      enabledModuleIds: [ROLL_TABLES_MODULE_ID, CARD_DECKS_MODULE_ID],
    });

    const expandedIds = wrapper
      .findAll('[data-sidebar-tab]')
      .map((el) => el.attributes('data-sidebar-tab'));
    expect(expandedIds).toEqual([...coreIds, 'tables', 'cards']);

    // Disable Roll Tables again — tab disappears cleanly
    await hub.manager.disablePlugin(ROLL_TABLES_MODULE_ID, worldId);
    await wrapper.setProps({
      sdkTabs: hub.manager.registry.getSidebarTabs(),
      enabledModuleIds: [CARD_DECKS_MODULE_ID],
    });
    expect(
      wrapper.findAll('[data-sidebar-tab]').map((el) => el.attributes('data-sidebar-tab')),
    ).toEqual([...coreIds, 'cards']);
  });

  it('supports nested folders, ё=е cross-folder search, Delve sync badge, and drag payload helpers', async () => {
    const ui = makeUi();
    const folderMgr = new FolderTreeManager();
    const rootFolder = folderMgr.createFolder({
      name: 'Экспедиция',
      type: 'Actor',
      color: '#c9b07a',
    });
    const childFolder = folderMgr.createFolder({
      name: 'Союзники',
      type: 'Actor',
      parentId: rootFolder.id,
      color: '#6b9ed9',
    });

    const items = [
      {
        id: 'act-1',
        name: 'Зелёный страж',
        folder: childFolder.id,
        sort: 1,
        updatedAt: 200,
        subtitle: 'character',
        delveSynced: true,
      },
      {
        id: 'act-2',
        name: 'Каменный голем',
        folder: null,
        sort: 2,
        updatedAt: 100,
        subtitle: 'npc',
        delveSynced: false,
      },
    ];

    const wrapper = mount(DocumentDirectory, {
      props: {
        documentKind: 'Actor',
        icon: 'user',
        items,
        folders: folderMgr.listFolders('Actor'),
        isGm: true,
        acceptDropItem: true,
      },
      global: { plugins: [ui] },
    });

    expect(wrapper.text()).toContain('Экспедиция');
    expect(wrapper.text()).toContain('Союзники');
    expect(wrapper.text()).toContain('Зелёный страж');
    expect(wrapper.text()).toContain('Каменный голем');

    // Cross-folder search with Russian ё=е folding
    const searchInput = wrapper.find('input');
    await searchInput.setValue('зелен');
    await nextTick();
    expect(wrapper.text()).toContain('Зелёный страж');
    expect(wrapper.text()).not.toContain('Каменный голем');

    // Drag payload round-trip + hotbar binding mapping
    const dt = createFakeDataTransfer();
    const dragEvent = { dataTransfer: dt } as DragEvent;
    const payload: DelveDragPayload = {
      kind: 'Actor',
      id: 'act-1',
      name: 'Зелёный страж',
      img: 'portrait.webp',
    };
    writeDragPayload(dragEvent, payload);
    expect(dt.getData(DELVE_DRAG_MIME)).toContain('act-1');
    expect(readDragPayload(dragEvent)).toEqual(payload);
    const page: DelveDragPayload = {
      kind: 'JournalEntry',
      id: 'inn',
      name: 'Bar',
      img: null,
      pageId: 'bar',
    };
    writeDragPayload(dragEvent, page);
    expect(readDragPayload(dragEvent)).toEqual(page);
    writeDragPayload(dragEvent, payload);
    expect(dragPayloadToHotbarBinding(payload)).toEqual({
      kind: 'actor',
      targetId: 'act-1',
      label: 'Зелёный страж',
      img: 'portrait.webp',
    });
  });

  it('edits default and per-user document permissions in OwnershipWindow', async () => {
    const ui = makeUi();
    const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const player = createDocument('User', { name: 'Ария', role: USER_ROLES.PLAYER });
    let saved: OwnershipConfig | null = null;

    const host = mount(DuiWindowHost, { global: { plugins: [ui] } });
    openOwnershipWindow(
      ui.windows,
      {
        documentKey: 'JournalEntry:j-1',
        documentName: 'Тайный дневник',
        ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
        users: [gm, player],
        onSave: (next) => {
          saved = next;
        },
      },
      ui.i18n,
    );
    await nextTick();

    // Only non-GM players appear in individual override rows
    expect(host.text()).toContain('Ария');
    expect(host.text()).not.toContain('Мастер');

    // Change default ownership select + player override and save
    const selects = host.findAllComponents({ name: 'DuiSelect' });
    expect(selects.length).toBe(2);
    selects[0]!.vm.$emit('update:modelValue', OWNERSHIP_LEVELS.LIMITED);
    selects[1]!.vm.$emit('update:modelValue', OWNERSHIP_LEVELS.OWNER);
    await nextTick();

    const saveBtn = host
      .findAll('button')
      .find((b) => b.text().includes(ui.i18n.t('docs.ownership.save')));
    expect(saveBtn).toBeDefined();
    await saveBtn!.trigger('click');

    expect(saved).toEqual({
      default: OWNERSHIP_LEVELS.LIMITED,
      users: { [player.id]: OWNERSHIP_LEVELS.OWNER },
    });
  });

  it('renders JournalWindow across all 4 page types, enforces GM secret filtering, and handles inline rolls & Show to Players', async () => {
    const ui = makeUi();
    const journalCtrl = new JournalController();
    const entry = journalCtrl.createEntry({
      name: 'Хроники Абсалома',
      ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
      pages: [
        createDocument('JournalPage', {
          type: 'text',
          name: 'Заметки',
          content:
            '<p>Публичный текст [[/r 1d20+7]]</p><section class="secret"><p>Секрет мастера</p></section>',
        }),
      ],
    });
    journalCtrl.addPage(entry.id, {
      name: 'Карта города',
      type: 'image',
      src: 'https://example.test/map.webp',
      caption: 'Район причалов',
    });
    journalCtrl.addPage(entry.id, {
      name: 'Кодекс',
      type: 'pdf',
      src: 'https://example.test/codex.pdf',
      pageNumber: 3,
    });
    journalCtrl.addPage(entry.id, {
      name: 'Хроника видео',
      type: 'video',
      src: 'https://example.test/clip.webm',
      loop: true,
    });

    const revision = shallowRef(0);
    const onMutated = vi.fn(() => {
      revision.value += 1;
    });
    const onInlineRoll = vi.fn();
    const onOpenOwnership = vi.fn();
    const shownEvents: string[] = [];
    journalCtrl.onShowToPlayers((ev) => shownEvents.push(ev.entryId));

    const makeHost = (isGm: boolean): JournalWindowHostApi => ({
      journalCtrl,
      revision,
      isGm,
      viewerUserId: isGm ? 'gm-1' : 'player-1',
      delveImageUrls: shallowRef({}),
      delveBound: shallowRef(false),
      onMutated,
      onInlineRoll,
      onOpenOwnership,
    });

    // Player view strips <section class="secret">
    const playerWrapper = mount(JournalWindow, {
      props: { host: makeHost(false), entryId: entry.id, windowId: 'win-j-player' },
      global: { plugins: [ui] },
    });
    expect(playerWrapper.text()).toContain('Публичный текст');
    expect(playerWrapper.text()).not.toContain('Секрет мастера');

    // Clicking an inline roll triggers onInlineRoll
    const rollBtn = playerWrapper.find('[data-formula]');
    expect(rollBtn.exists()).toBe(true);
    await rollBtn.trigger('click');
    expect(onInlineRoll).toHaveBeenCalledWith('1d20+7');

    // GM view sees secret blocks, can navigate all 4 page types, and can broadcast Show to Players
    const gmWrapper = mount(JournalWindow, {
      props: { host: makeHost(true), entryId: entry.id, windowId: 'win-j-gm' },
      global: { plugins: [ui] },
    });
    expect(gmWrapper.text()).toContain('Секрет мастера');
    expect(gmWrapper.findAll('.toc-item')).toHaveLength(4);

    // Switch to Image, PDF, and Video pages
    const tocButtons = gmWrapper.findAll('.toc-item');
    await tocButtons[1]!.trigger('click');
    expect(gmWrapper.find('img.media-img').attributes('src')).toBe('https://example.test/map.webp');
    await tocButtons[2]!.trigger('click');
    expect(gmWrapper.find('iframe.pdf-frame').attributes('src')).toBe(
      'https://example.test/codex.pdf#page=3',
    );
    await tocButtons[3]!.trigger('click');
    expect(gmWrapper.find('video.video-player').attributes('src')).toBe(
      'https://example.test/clip.webm',
    );

    // Trigger Show to Players
    const showBtn = gmWrapper
      .findAll('button')
      .find((b) => b.text().includes(ui.i18n.t('docs.journal.showPlayers')));
    expect(showBtn).toBeDefined();
    await showBtn!.trigger('click');
    expect(shownEvents).toEqual([entry.id]);
  });

  it('filters and imports compendium entries, saves macros, and binds documents dropped onto GameHotbar', async () => {
    const ui = makeUi();
    const searchIdx = new GlobalSearchIndex();
    const pack = createDocument('CompendiumPack', {
      label: 'Бестиарий PF2e',
      documentType: 'Actor',
      system: 'pf2e',
    });
    searchIdx.registerPack(pack);
    searchIdx.upsertBatch([
      {
        id: 'goblin-1',
        documentType: 'Actor',
        name: 'Гоблин-воин',
        packId: pack.id,
        source: 'compendium',
        tags: ['goblin', 'humanoid'],
      },
      {
        id: 'sword-1',
        documentType: 'Item',
        name: 'Длинный меч',
        packId: pack.id,
        source: 'compendium',
        tags: ['weapon'],
      },
    ]);

    const imported: string[] = [];
    const compHost: CompendiumBrowserHostApi = {
      searchIdx,
      revision: shallowRef(0),
      isGm: true,
      onImportEntry: (entry) => imported.push(entry.id),
      onOpenWorldEntry: vi.fn(),
    };

    const browser = mount(CompendiumBrowserWindow, {
      props: { host: compHost, windowId: 'win-comp' },
      global: { plugins: [ui] },
    });
    expect(browser.text()).toContain('Гоблин-воин');
    await browser.find('input').setValue('Гоблин');
    await nextTick();
    expect(browser.text()).toContain('Гоблин-воин');
    expect(browser.text()).not.toContain('Длинный меч');

    const importBtn = browser
      .findAll('button')
      .find((b) => b.text().includes(ui.i18n.t('docs.compendium.importToWorld')));
    expect(importBtn).toBeDefined();
    await importBtn!.trigger('click');
    expect(imported).toEqual(['goblin-1']);

    // MacroEditorWindow creates, saves, executes, and binds macro
    const macroCtrl = new MacroController();
    const onSaved = vi.fn();
    const onExecute = vi.fn();
    const onBindHotbar = vi.fn();
    const macroEditor = mount(MacroEditorWindow, {
      props: {
        macroCtrl,
        macroId: null,
        onSaved,
        onExecute,
        onBindHotbar,
        windowId: 'win-macro',
      },
      global: { plugins: [ui] },
    });
    const runBtn = macroEditor
      .findAll('button')
      .find((b) => b.text().includes(ui.i18n.t('docs.macros.runNow')));
    expect(runBtn).toBeDefined();
    await runBtn!.trigger('click');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onExecute).toHaveBeenCalledTimes(1);
    expect(macroCtrl.listMacros()).toHaveLength(1);

    // GameHotbar drop binding
    const hotbar = mount(GameHotbar, {
      props: {
        page: 1,
        totalPages: 5,
        slots: Array.from({ length: 10 }, (_, idx) => ({
          slot: idx + 1,
          hotkey: String((idx + 1) % 10),
          binding: null,
        })),
      },
      global: { plugins: [ui] },
    });

    const dt = createFakeDataTransfer();
    const payload: DelveDragPayload = {
      kind: 'JournalEntry',
      id: 'j-42',
      name: 'Записи таверны',
    };
    writeDragPayload({ dataTransfer: dt } as DragEvent, payload);
    const firstSlot = hotbar.find('[data-hotbar-slot="1"]');
    await firstSlot.trigger('drop', { dataTransfer: dt });
    expect(hotbar.emitted('drop-on-slot')?.[0]?.[0]).toMatchObject({
      slot: 1,
      drag: { kind: 'JournalEntry', id: 'j-42', name: 'Записи таверны' },
    });
  });
});
