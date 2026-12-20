// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { HostSessionInfo, LobbyPlayerInfo } from '@delve/networking';
import { createDelveUi } from '@delve/ui';
import { appMessagesEn, appMessagesRu } from '../i18n/appMessages';
import { phase22MessagesEn, phase22MessagesRu } from '../i18n/phase22Messages';
import { createAppPreferences } from '../state/appPreferences';
import { DelveAccountService } from '../state/delveAccount';
import { checkSignalingServer, effectiveSignalingUrl } from '../state/networkConfig';
import { PackageHub } from '../state/packageHub';
import ConnectionIndicator from '../components/game/ConnectionIndicator.vue';
import InvitePlayersDialog from '../components/game/InvitePlayersDialog.vue';
import AppSettingsSection from '../components/menu/AppSettingsSection.vue';
import JoinScreen from './JoinScreen.vue';

function makeUi() {
  const ui = createDelveUi();
  for (const [ru, en] of [
    [appMessagesRu, appMessagesEn],
    [phase22MessagesRu, phase22MessagesEn],
  ] as const) {
    ui.i18n.registerMessages('ru', ru);
    ui.i18n.registerMessages('en', en);
  }
  return ui;
}

function player(over: Partial<LobbyPlayerInfo>): LobbyPlayerInfo {
  return {
    peerId: 'peer_1',
    userId: 'u1',
    name: 'Мира',
    role: 1,
    color: '#6b9ed9',
    authMethod: 'guest',
    characterId: null,
    online: true,
    transportKind: 'webrtc-p2p',
    rttMs: 48,
    lastSeenAt: 0,
    ...over,
  } as LobbyPlayerInfo;
}

/** A WebSocket stand-in for the browser global: `reply` answers each client frame. */
function fakeSocketClass(opts: { fail?: boolean; reply?: (msg: { type: string }) => unknown }) {
  return class FakeSocket {
    readyState = 0;
    binaryType = 'arraybuffer';
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    static urls: string[] = [];
    constructor(url: string) {
      FakeSocket.urls.push(url);
      queueMicrotask(() => {
        if (opts.fail) {
          this.readyState = 3;
          this.onerror?.(new Error('connection refused'));
          this.onclose?.({});
          return;
        }
        this.readyState = 1;
        this.onopen?.({});
      });
    }
    send(data: string) {
      const answer = opts.reply?.(JSON.parse(data) as { type: string });
      if (answer) queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(answer) }));
    }
    close() {
      this.readyState = 3;
    }
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('connection indicator', () => {
  it('shows bars by quality and says the route in words', () => {
    const wrapper = mount(ConnectionIndicator, {
      props: { quality: 'fair', route: 'turn', rttMs: 230, showLabel: true },
      global: { plugins: [makeUi()] },
    });
    expect(wrapper.findAll('rect.on')).toHaveLength(2);
    expect(wrapper.attributes('title')).toBe('Связь средняя · Через TURN · 230 мс');
    expect(wrapper.text()).toBe('Через TURN');
  });
});

describe('invite dialog', () => {
  const info: HostSessionInfo = {
    roomCode: 'DLV-8F2K',
    joinUrl: 'https://solarvonbro.github.io/delve-tabletop-hub/#join/DLV-8F2K',
    lanUrl: null,
    hasPassword: false,
    hasTurn: false,
    iceProvider: 'stun-only',
    internet: true,
    signalingConnected: true,
  };

  it('needs no server settings when one is built in, and warns when there is none', async () => {
    const ui = makeUi();
    const props = {
      open: true,
      worldTitle: 'Мост',
      isDesktop: false,
      hostInfo: null,
      lanUrls: [],
      players: [],
      busy: false,
      error: '',
      defaultSignalingUrl: 'wss://delve-signal.example.workers.dev',
    };
    const wrapper = mount(InvitePlayersDialog, {
      props,
      global: { plugins: [ui] },
      attachTo: document.body,
    });
    await flushPromises();
    const reach = document.body.querySelector('[data-testid="invite-reach"]');
    expect(reach?.textContent).toContain('из любой сети');
    expect(reach?.textContent).toContain('delve-signal.example.workers.dev');
    [...document.body.querySelectorAll<HTMLButtonElement>('.invite-body button')]
      .find((b) => b.textContent?.includes('Открыть доступ'))
      ?.click();
    await flushPromises();
    expect(wrapper.emitted('startSession')?.[0]?.[0]).toEqual({
      password: '',
      signalingUrl: 'wss://delve-signal.example.workers.dev',
    });

    await wrapper.setProps({ defaultSignalingUrl: '' });
    expect(document.body.querySelector('[data-testid="invite-lan-only"]')).not.toBeNull();
    wrapper.unmount();
  });

  it('shows reachability, TURN and every player connection once open', async () => {
    const wrapper = mount(InvitePlayersDialog, {
      props: {
        open: true,
        worldTitle: 'Мост',
        isDesktop: false,
        hostInfo: info,
        lanUrls: [],
        players: [
          player({
            peerId: 'host',
            userId: 'gm',
            name: 'Мастер',
            transportKind: 'memory',
            rttMs: 0,
            quality: 'good',
          }),
          player({ quality: 'good' }),
          player({
            peerId: 'p2',
            userId: 'u2',
            name: 'Ронан',
            transportKind: 'relay',
            rttMs: 520,
            quality: 'poor',
          }),
        ],
        busy: false,
        error: '',
        defaultSignalingUrl: 'wss://delve-signal.example.workers.dev',
      },
      global: { plugins: [makeUi()] },
      attachTo: document.body,
    });
    await flushPromises();
    const status = document.body.querySelector('[data-testid="invite-status"]')!;
    expect(status.textContent).toContain('Доступна через интернет');
    expect(status.textContent).toContain('Без TURN');
    const routes = [...document.body.querySelectorAll('.player-row .conn-indicator')].map((el) =>
      el.getAttribute('data-route'),
    );
    expect(routes).toEqual(['host', 'direct', 'relay']);
    expect(document.body.textContent).toContain('520 мс');

    await wrapper.setProps({ hostInfo: { ...info, signalingConnected: false } });
    expect(status.textContent).toContain('восстанавливается');
    wrapper.unmount();
  });
});

describe('join screen over the internet', () => {
  function mountJoin(defaultSignalingUrl: string) {
    return mount(JoinScreen, {
      props: {
        initialRoomCode: 'DLV-8F2K',
        initialSignalingUrl: '',
        defaultSignalingUrl,
        lanHost: null,
        delve: new DelveAccountService(undefined),
        packages: new PackageHub({ storage: null }),
      },
      global: { plugins: [makeUi()] },
    });
  }

  it('opens an invite with the built-in server and explains a closed game', async () => {
    const Socket = fakeSocketClass({
      reply: (msg) =>
        msg.type === 'peer.join'
          ? { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Session DLV-8F2K was not found.' }
          : null,
    });
    vi.stubGlobal('WebSocket', Socket);
    const wrapper = mountJoin('wss://delve-signal.example.workers.dev');
    await flushPromises();
    await new Promise((r) => setTimeout(r, 10));
    await flushPromises();
    expect(Socket.urls[0]).toBe('wss://delve-signal.example.workers.dev/ws/DLV-8F2K');
    expect(wrapper.text()).toContain('Игра с этим кодом сейчас не открыта');
    // The server stays folded: the person did nothing wrong with settings.
    expect(wrapper.find('[data-testid="join-server"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('opens the server field when the server cannot be reached', async () => {
    vi.stubGlobal('WebSocket', fakeSocketClass({ fail: true }));
    const wrapper = mountJoin('wss://down.example');
    await flushPromises();
    await new Promise((r) => setTimeout(r, 10));
    await flushPromises();
    expect(wrapper.text()).toContain('Сервер связи не отвечает');
    expect(wrapper.find('[data-testid="join-server"]').exists()).toBe(false);
    expect(wrapper.find('input[type="url"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it('asks for a server when the build has none', async () => {
    const wrapper = mountJoin('');
    await flushPromises();
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.text()).toContain('нужен сервер связи');
    wrapper.unmount();
  });
});

describe('internet play settings', () => {
  it('stores an own server per device and checks it', async () => {
    const store = new Map<string, string>();
    const prefs = createAppPreferences({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    });
    const fetchMock = vi.fn(
      async (_url: string) =>
        new Response(JSON.stringify({ ok: true, turnConfigured: true, version: '1.8.0' }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = mount(AppSettingsSection, {
      props: { appPrefs: prefs, desktop: null, appVersion: '1.8.0', embedded: true },
      global: { plugins: [makeUi()] },
    });
    const input = wrapper.find('[data-testid="settings-signaling"] input');
    await input.setValue('my-signal.example.com');
    await input.trigger('keydown', { key: 'Enter' });
    expect(prefs.state.signalingServer).toBe('my-signal.example.com');
    expect(effectiveSignalingUrl(prefs.state.signalingServer)).toBe('wss://my-signal.example.com');

    const check = wrapper
      .findAll('[data-testid="settings-internet"] button')
      .find((b) => b.text().includes('Проверить'))!;
    await check.trigger('click');
    await flushPromises();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://my-signal.example.com/health');
    expect(wrapper.find('[data-testid="settings-signaling-result"]').text()).toContain(
      'TURN включён',
    );
    wrapper.unmount();
  });

  it('reports an unreachable server without throwing', async () => {
    const res = await checkSignalingServer('wss://down.example', async () => {
      throw new Error('Failed to fetch');
    });
    expect(res).toMatchObject({ ok: false, error: 'Failed to fetch' });
  });
});
