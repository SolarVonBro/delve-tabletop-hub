// @vitest-environment happy-dom
import { defineComponent, h, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  deriveUserPasswordVerifier,
} from '@delve/shared';
import { createDelveUi } from '@delve/ui';
import App from '../App.vue';
import GameMenuDialog from '../components/game/GameMenuDialog.vue';
import InvitePlayersDialog from '../components/game/InvitePlayersDialog.vue';
import QrCodeSvg from '../components/game/QrCodeSvg.vue';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { createAppPreferences } from '../state/appPreferences';
import { DelveAccountService } from '../state/delveAccount';
import { PackageHub } from '../state/packageHub';
import { WorldRepository } from '../state/worldRepository';
import GameScreen from './GameScreen.vue';
import JoinScreen from './JoinScreen.vue';
import MainMenuScreen from './MainMenuScreen.vue';

async function waitForText(
  wrapper: { text(): string },
  substring: string,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await flushPromises();
    if (wrapper.text().includes(substring)) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  await flushPromises();
}

function makeUi(locale: 'ru' | 'en' = 'ru') {
  const ui = createDelveUi({ preferences: { locale, theme: 'dark' } });
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  return ui;
}

describe('Phase 16 application shell (Main Menu, Worlds, Join Screen, Routing)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('offline', { status: 503 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('renders Main Menu sections, shows PF2e pre-installed, hides demos until developer mode, searches offline help', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const repo = new WorldRepository(storage);
    await repo.createWorld({
      title: 'Тени Грейдир',
      system: 'pf2e',
      allowGuests: false,
      includeStarterContent: true,
      locale: 'ru',
    });
    const appPrefs = createAppPreferences(null);
    const packages = new PackageHub({ storage: null });
    const delve = new DelveAccountService(undefined);
    const ui = makeUi('ru');

    const wrapper = mount(MainMenuScreen, {
      props: {
        section: 'worlds',
        repo,
        packages,
        delve,
        appPrefs,
        desktop: null,
        appVersion: '1.2.0',
      },
      global: { plugins: [ui] },
    });
    await flushPromises();

    // Worlds section displays our created world card + browser trial banner
    expect(wrapper.text()).toContain('Тени Грейдир');
    expect(wrapper.text()).toContain('Попробовать без установки');

    // Switch to Systems section: PF2e is pre-installed
    await wrapper.setProps({ section: 'systems' });
    await flushPromises();
    expect(wrapper.text()).toContain('Pathfinder 2e Remaster');
    expect(wrapper.text()).toContain('Универсальная (без системы)');

    // Switch to Settings: technical demo buttons hidden until developer mode is toggled on
    await wrapper.setProps({ section: 'settings' });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Цитадель 8K');
    appPrefs.state.developerMode = true;
    await flushPromises();
    expect(wrapper.text()).toContain('Цитадель 8K');

    // Switch to Help: offline articles searchable
    await wrapper.setProps({ section: 'help' });
    await flushPromises();
    expect(wrapper.text()).toContain('Первые шаги и создание мира');
    const searchInput = wrapper.find('input[type="search"]');
    await searchInput.setValue('клавиши');
    await flushPromises();
    expect(wrapper.text()).toContain('Основные горячие клавиши');
    expect(wrapper.text()).not.toContain('Первые шаги и создание мира');

    wrapper.unmount();
    appPrefs.dispose();
    repo.dispose();
  });

  it('probes host on JoinScreen, rejects wrong password, and authenticates world user via PBKDF2/HMAC', async () => {
    const world = createDocument('World', {
      title: 'Крепость Заката',
      description: 'Сессия в пятницу',
      system: 'pf2e',
      allowGuests: false,
    });
    const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const host = new HostStateEngine({ world, gmUser: gm, batchWindowMs: 0 });
    const aliceId = 'user-alice-1';
    const alice = createDocument('User', {
      id: aliceId,
      name: 'Алиса',
      role: USER_ROLES.PLAYER,
      passwordHash: await deriveUserPasswordVerifier('руна-7', world.id, aliceId),
    });
    const hero = createDocument('Actor', {
      name: 'Ронан из Серого Брода',
      type: 'character',
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    });
    host.upsertDocument('User', alice, { broadcast: false });
    host.upsertDocument('Actor', hero, { broadcast: false });

    const packages = new PackageHub({ storage: null });
    const delve = new DelveAccountService(undefined);
    const ui = makeUi('ru');

    const wrapper = mount(JoinScreen, {
      props: {
        initialRoomCode: 'DLV-4K9P',
        initialSignalingUrl: '',
        lanHost: null,
        delve,
        packages,
        connectLinkFactory: async () => {
          const pair = createMemoryTransportPair(`join_${Date.now()}`);
          host.attachPeer(pair.hostLink);
          return pair.clientLink;
        },
      },
      global: { plugins: [ui] },
    });
    await flushPromises();

    // Host probed: world title, online badge, and selectable player appear
    expect(wrapper.text()).toContain('Крепость Заката');
    expect(wrapper.text()).toContain('Мастер в сети');
    expect(wrapper.text()).toContain('Алиса');

    // Submit with wrong password -> localized BAD_PASSWORD error
    const pwInput = wrapper.find('input[type="password"]');
    await pwInput.setValue('wrong-pass');
    await wrapper.find('form').trigger('submit');
    await waitForText(wrapper, 'Неверный пароль');
    expect(wrapper.text()).toContain('Неверный пароль');
    expect(wrapper.emitted('joined')).toBeUndefined();

    // Submit with correct password -> enters character picker -> emits joined session
    await pwInput.setValue('руна-7');
    await wrapper.find('form').trigger('submit');
    await waitForText(wrapper, 'Выберите персонажа');
    expect(wrapper.text()).toContain('Выберите персонажа');
    expect(wrapper.text()).toContain('Ронан из Серого Брода');

    const enterBtn = wrapper.findAll('button').find((b) => b.text().includes('Открыть стол'))!;
    await enterBtn.trigger('click');
    await flushPromises();

    const emitted = wrapper.emitted('joined');
    expect(emitted).toHaveLength(1);
    const session = emitted![0]![0] as {
      roomCode: string;
      worldTitle: string;
      controller: { disconnect(): void };
    };
    expect(session.worldTitle).toBe('Крепость Заката');
    expect(session.roomCode).toBe('DLV-4K9P');

    session.controller.disconnect();
    wrapper.unmount();
    host.dispose();
  });

  it('routes #join/DLV-XXXX directly to JoinScreen instead of opening a map', async () => {
    window.location.hash = '#join/DLV-9A2B';
    const ui = makeUi('ru');
    const wrapper = mount(App, { global: { plugins: [ui] } });
    await flushPromises();
    expect(wrapper.findComponent(JoinScreen).exists()).toBe(true);
    expect(wrapper.findComponent(MainMenuScreen).exists()).toBe(false);
    wrapper.unmount();

    // Without an invite hash, App opens on the Main Menu
    window.location.hash = '';
    const wrapperMenu = mount(App, { global: { plugins: [makeUi('ru')] } });
    await flushPromises();
    expect(wrapperMenu.findComponent(MainMenuScreen).exists()).toBe(true);
    expect(wrapperMenu.findComponent(JoinScreen).exists()).toBe(false);
    wrapperMenu.unmount();
  });

  it('opens a world, opens Game Menu & Invite QR dialog, returns to menu cleanly, and opens another world without restarting', async () => {
    const closedWorlds: string[] = [];
    const StubWorkspace = defineComponent({
      name: 'LegacyCanvasWorkspace',
      props: {
        world: { type: Object, required: true },
      },
      emits: ['openGameMenu', 'openInvite'],
      setup(props, { emit, expose }) {
        const hostInfo = ref({
          roomCode: 'DLV-77AA',
          joinUrl: 'https://play.delve.app/#join/DLV-77AA',
          lanUrl: 'ws://192.168.1.5:30120/ws',
          hasPassword: false,
          hasTurn: false,
          signalingConnected: false,
        });
        const lanUrls = ref(['http://192.168.1.5:30120/']);
        const lobbyPlayers = ref([]);
        const lobbyBusy = ref(false);
        const lobbyError = ref('');
        expose({
          saveAndClose: async () => {
            closedWorlds.push((props.world as { title: string }).title);
          },
          openHostSession: async () => {},
          closeActiveSessions: () => {},
          setPerformanceProfile: () => {},
          hasOpenLegacyModal: () => false,
          closeTopLegacyModal: () => false,
          hostInfo,
          lanUrls,
          lobbyPlayers,
          lobbyBusy,
          lobbyError,
        });
        return () =>
          h('div', { class: 'stub-workspace' }, [
            h('span', { class: 'stub-title' }, (props.world as { title: string }).title),
            h('button', { class: 'stub-menu-btn', onClick: () => emit('openGameMenu') }, 'menu'),
            h('button', { class: 'stub-invite-btn', onClick: () => emit('openInvite') }, 'invite'),
          ]);
      },
    });

    window.location.hash = '';
    const wrapper = mount(App, {
      global: {
        plugins: [makeUi('ru')],
        stubs: { LegacyCanvasWorkspace: StubWorkspace, Teleport: true },
      },
    });
    await flushPromises();

    // Create two worlds directly in the app's WorldRepository via WorldsSection -> WorldRepository
    const menuComp = wrapper.findComponent(MainMenuScreen);
    const repo = menuComp.props('repo') as WorldRepository;
    const w1 = await repo.createWorld({
      title: 'Первый мир',
      system: 'pf2e',
      allowGuests: false,
      includeStarterContent: true,
      locale: 'ru',
    });
    const w2 = await repo.createWorld({
      title: 'Второй мир',
      system: 'generic',
      allowGuests: true,
      includeStarterContent: false,
      locale: 'ru',
    });
    await menuComp.vm.reloadWorlds();
    await flushPromises();

    // Open World 1
    menuComp.vm.$emit('openWorld', w1);
    await flushPromises();
    expect(wrapper.findComponent(GameScreen).exists()).toBe(true);
    expect(wrapper.find('.stub-title').text()).toBe('Первый мир');

    // Open Invite dialog and verify QR SVG renders for the LAN link
    await wrapper.find('.stub-invite-btn').trigger('click');
    await flushPromises();
    const inviteDlg = wrapper.findComponent(InvitePlayersDialog);
    expect(inviteDlg.props('open')).toBe(true);
    expect(inviteDlg.findComponent(QrCodeSvg).find('svg path').exists()).toBe(true);
    inviteDlg.vm.$emit('update:open', false);
    await flushPromises();

    // Open Game Menu and return to Main Menu -> triggers saveAndClose() cleanly
    await wrapper.find('.stub-menu-btn').trigger('click');
    await flushPromises();
    const gameMenu = wrapper.findComponent(GameMenuDialog);
    expect(gameMenu.props('open')).toBe(true);
    gameMenu.vm.$emit('returnToMenu');
    await flushPromises();

    expect(closedWorlds).toEqual(['Первый мир']);
    expect(wrapper.findComponent(MainMenuScreen).exists()).toBe(true);

    // Open World 2 without restarting the app
    wrapper.findComponent(MainMenuScreen).vm.$emit('openWorld', w2);
    await flushPromises();
    expect(wrapper.findComponent(GameScreen).exists()).toBe(true);
    expect(wrapper.find('.stub-title').text()).toBe('Второй мир');

    wrapper.unmount();
  });
});
