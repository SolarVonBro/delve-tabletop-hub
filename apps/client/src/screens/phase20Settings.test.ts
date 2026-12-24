// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import {
  DEFAULT_WORLD_PERMISSIONS,
  HotkeyManager,
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  type WorldDocument,
} from '@delve/shared';
import { ExtensionRegistry } from '@delve/sdk';
import { createDelveUi } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { phase17MessagesEn, phase17MessagesRu } from '../i18n/phase17Messages';
import { phase18MessagesEn, phase18MessagesRu } from '../i18n/phase18Messages';
import { phase20MessagesEn, phase20MessagesRu } from '../i18n/phase20Messages';
import { createAppPreferences } from '../state/appPreferences';
import type { DelveAccountService } from '../state/delveAccount';
import { WorldRepository } from '../state/worldRepository';
import { WorldSettingsService } from '../state/worldSettings';
import SettingsDialog from '../components/settings/SettingsDialog.vue';
import type { GameSettingsHost } from '../components/settings/settingsHost';

function makeUi() {
  const ui = createDelveUi();
  for (const [ru, en] of [
    [appMessagesRu, appMessagesEn],
    [phase17MessagesRu, phase17MessagesEn],
    [phase18MessagesRu, phase18MessagesEn],
    [phase20MessagesRu, phase20MessagesEn],
  ] as const) {
    ui.i18n.registerMessages('ru', ru);
    ui.i18n.registerMessages('en', en);
  }
  // A system registers its own setting names (PF2e does it on activation).
  ui.i18n.registerMessages('ru', {
    pf2e: { settings: { proficiencyWithoutLevel: { name: 'Мастерство без уровня' } } },
  });
  return ui;
}

async function makeHost(isGm: boolean) {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const registry = new ExtensionRegistry();
  registry.registerSetting('pf2e', {
    key: 'proficiencyWithoutLevel',
    name: 'pf2e.settings.proficiencyWithoutLevel.name',
    scope: 'world',
    type: 'boolean',
    default: false,
  });
  const worldSettings = new WorldSettingsService({
    registry,
    storage,
    worldId: 'w1',
    canEditWorld: () => isGm,
    clientStorage: null,
  });
  await worldSettings.load({ world: isGm });
  const hotkeys = new HotkeyManager();
  let paused = false;
  const published: Array<Partial<WorldDocument>> = [];
  const host: GameSettingsHost = {
    registry,
    worldSettings,
    hotkeys,
    worldId: 'w1',
    systemId: 'pf2e',
    isGm,
    get paused() {
      return paused;
    },
    setPaused: (next) => {
      paused = next;
    },
    modules: [],
    setModuleEnabled: async () => {},
    openHealthStatus: () => undefined,
    openPrototypeOverrides: () => undefined,
    openModuleManager: () => {},
    diagnostics: null,
    pluginErrors: [],
    actors: [],
    layerLabelKeys: ['docs.tabs.chat'],
    onlineUserIds: new Set<string>(),
    setMasterVolume: () => {},
    publishUsers: () => {},
    publishWorld: (patch) => published.push(patch),
  };
  return { host, registry, worldSettings, hotkeys, storage, published };
}

function mountDialog(host: GameSettingsHost, repo: WorldRepository | null) {
  const world = createDocument('World', { id: 'w1', title: 'Test world', system: 'pf2e' });
  return mount(SettingsDialog, {
    props: {
      open: true,
      host,
      world,
      systemName: 'Pathfinder 2e',
      appPrefs: createAppPreferences(null),
      desktop: null,
      appVersion: '1.6.0',
      repo,
      delve: { state: { user: null } } as unknown as DelveAccountService,
    },
    global: { plugins: [makeUi()], stubs: { Teleport: true } },
  });
}

function tabLabels(wrapper: ReturnType<typeof mountDialog>): string[] {
  return wrapper.findAll('[role="tab"]').map((tab) => tab.text());
}

async function openTab(wrapper: ReturnType<typeof mountDialog>, label: string): Promise<void> {
  const tab = wrapper.findAll('[role="tab"]').find((el) => el.text() === label);
  expect(tab, label).toBeTruthy();
  await tab!.trigger('click');
  await flushPromises();
}

describe('Phase 20 — one Settings window', () => {
  it('shows the GM every section and a player only what is theirs to change', async () => {
    const gm = await makeHost(true);
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const gmWrapper = mountDialog(gm.host, new WorldRepository(storage));
    await flushPromises();
    expect(tabLabels(gmWrapper)).toEqual([
      'Мир',
      'Система',
      'Модули',
      'Клиент',
      'Управление',
      'Игроки',
      'Права',
      'Для разработчиков',
    ]);
    expect(gmWrapper.find('[data-settings-tab="world"]').exists()).toBe(true);

    const player = await makeHost(false);
    const playerWrapper = mountDialog(player.host, null);
    await flushPromises();
    expect(tabLabels(playerWrapper)).toEqual([
      'Система',
      'Клиент',
      'Управление',
      'Для разработчиков',
    ]);
    // The system's rules are visible to players but read-only.
    await openTab(playerWrapper, 'Система');
    const pwl = playerWrapper.find('[data-setting="pf2e.proficiencyWithoutLevel"] input');
    expect(pwl.attributes('disabled')).toBeDefined();
    expect(playerWrapper.text()).toContain('Мастерство без уровня');
  });

  it('changes world and system settings, and the permission matrix, through the registry', async () => {
    const { host, registry, worldSettings, published } = await makeHost(true);
    const wrapper = mountDialog(host, null);
    await flushPromises();

    const vision = wrapper.find('[data-setting="core.tokenVisionDefault"] input');
    await vision.setValue(false);
    expect(worldSettings.get('tokenVisionDefault')).toBe(false);

    await wrapper.find('[data-testid="allow-guests"] input').setValue(false);
    expect(published).toEqual([{ allowGuests: false }]);

    await openTab(wrapper, 'Система');
    await wrapper.find('[data-setting="pf2e.proficiencyWithoutLevel"] input').setValue(true);
    expect(registry.getSetting('pf2e', 'proficiencyWithoutLevel')).toBe(true);

    await openTab(wrapper, 'Права');
    const doorForPlayers = wrapper.find(
      `[data-permission="doorToggle"] [data-role="${USER_ROLES.PLAYER}"] input`,
    );
    expect((doorForPlayers.element as HTMLInputElement).checked).toBe(true);
    await doorForPlayers.setValue(false);
    expect(worldSettings.permissions().doorToggle).toEqual([USER_ROLES.TRUSTED]);
    expect(worldSettings.permissions().pingMap).toEqual(DEFAULT_WORLD_PERMISSIONS.pingMap);
  });

  it('rebinds keys by recording them, flags conflicts and searches actions', async () => {
    const { host, hotkeys } = await makeHost(true);
    const wrapper = mountDialog(host, null);
    await flushPromises();
    await openTab(wrapper, 'Управление');

    const fitCombo = wrapper.find('[data-action="canvas.fit"] [data-testid="hotkey-combo"]');
    await fitCombo.trigger('click');
    expect(fitCombo.text()).toContain('Нажмите клавиши');
    await fitCombo.trigger('keydown', { key: 'Shift', shiftKey: true });
    await fitCombo.trigger('keydown', { key: 'к', code: 'KeyK', ctrlKey: true });
    await nextTick();
    expect(hotkeys.comboOf('canvas.fit')).toBe('Ctrl+K');
    expect(wrapper.find('[data-action="canvas.fit"]').classes()).toContain('conflict');
    expect(wrapper.find('[data-action="canvas.fit"]').text()).toContain('Быстрый поиск');
    expect(wrapper.text()).toContain('Конфликтов: 1');
    // Layer hotkeys carry the layer's name.
    expect(wrapper.find('[data-action="layer.1"]').text()).toContain('Слой 1: Чат');

    const search = wrapper.find('input[type="search"]');
    await search.setValue('отмен');
    expect(wrapper.findAll('[data-action]').map((row) => row.attributes('data-action'))).toEqual([
      'edit.undo',
    ]);

    await search.setValue('');
    await wrapper
      .find('[data-action="canvas.fit"] button[aria-label="По умолчанию"]')
      .trigger('click');
    expect(hotkeys.comboOf('canvas.fit')).toBe('F');
    expect(hotkeys.findConflicts()).toEqual([]);
  });
});
