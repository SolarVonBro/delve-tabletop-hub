<script setup lang="ts">
import { markRaw, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import {
  MemoryStorageAdapter,
  createDocument,
  type StorageAdapter,
  type WorldDocument,
} from '@delve/shared';
import { parseJoinCode } from '@delve/networking';
import { SDK_PACKAGE_VERSION } from '@delve/sdk';
import { DuiOverlayRoot, DuiWindowHost, pushToast, useI18n } from '@delve/ui';
import { detectLanHost } from './desktop/lanJoin';
import { watchOpenedFiles } from './desktop/openFiles';
import { desktopRuntime } from './desktop/runtime';
import { createAppPreferences } from './state/appPreferences';
import { effectiveSignalingUrl } from './state/networkConfig';
import type { ActivePlayerSession, AppScreen, MenuSectionId } from './state/appRouter';
import { DelveAccountService } from './state/delveAccount';
import { PackageHub } from './state/packageHub';
import { WorldRepository } from './state/worldRepository';
import GameScreen from './screens/GameScreen.vue';
import JoinScreen from './screens/JoinScreen.vue';
import MainMenuScreen from './screens/MainMenuScreen.vue';

const { t, locale } = useI18n();

const desktop = desktopRuntime();
const appVersion = desktop?.info.version ?? SDK_PACKAGE_VERSION;
const storage: StorageAdapter = markRaw(desktop?.storage ?? new MemoryStorageAdapter());
const appPrefs = createAppPreferences();
const repo = markRaw(new WorldRepository(storage));
const packageHub = markRaw(new PackageHub({ registryUrl: appPrefs.state.catalogUrl }));
const delveAccount = markRaw(new DelveAccountService(import.meta.env.VITE_DELVE_FIREBASE_API_KEY));

function initialScreenFromUrl(): AppScreen {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const inviteCode =
      parseJoinCode(window.location.hash) ?? parseJoinCode(params.get('join') ?? '');
    if (inviteCode) {
      return {
        kind: 'join',
        roomCode: inviteCode,
        lanHost: null,
        signalingUrl: params.get('signaling') ?? '',
      };
    }
  }
  return { kind: 'menu', section: 'worlds' };
}

const menuRef = ref<InstanceType<typeof MainMenuScreen> | null>(null);
const screen = shallowRef<AppScreen>(initialScreenFromUrl());
let nextSessionKey = 1;
let stopMenuFileWatch: (() => void) | null = null;

function setMenuSection(section: MenuSectionId): void {
  screen.value = { kind: 'menu', section };
}

async function openWorld(world: WorldDocument): Promise<void> {
  await storage.open();
  const touched = (await repo.touchLastPlayed(world.id)) ?? world;
  screen.value = {
    kind: 'game',
    sessionKey: nextSessionKey++,
    world: touched,
    storage,
    mode: desktop ? 'host' : 'trial',
  };
}

async function startBrowserTrial(): Promise<void> {
  await storage.open();
  const existing = await repo.listWorlds();
  const trialWorld =
    existing[0] ??
    (await repo.createWorld({
      title: t('app.common.trialBadge'),
      system: 'pf2e',
      allowGuests: true,
      includeStarterContent: true,
      locale: locale.value === 'en' ? 'en' : 'ru',
    }));
  await openWorld(trialWorld);
}

function openJoinScreen(roomCodeOrUrl: string): void {
  const code = parseJoinCode(roomCodeOrUrl) ?? roomCodeOrUrl.trim();
  screen.value = {
    kind: 'join',
    roomCode: code,
    lanHost: null,
    signalingUrl: '',
  };
}

function enterAsPlayer(session: ActivePlayerSession): void {
  const playerWorld = createDocument('World', {
    title: session.worldTitle || session.roomCode,
    system: session.systemId || 'generic',
  });
  screen.value = {
    kind: 'game',
    sessionKey: nextSessionKey++,
    world: playerWorld,
    storage: markRaw(new MemoryStorageAdapter()),
    mode: 'player',
    playerSession: session,
  };
}

function launchDeveloperDemo(kind: 'tavern' | 'citadel8k'): void {
  const demoWorld = createDocument('World', {
    title: kind === 'tavern' ? t('app.settings.openTavernDemo') : t('app.settings.openCitadelDemo'),
    system: 'generic',
  });
  screen.value = {
    kind: 'game',
    sessionKey: nextSessionKey++,
    world: demoWorld,
    storage: markRaw(new MemoryStorageAdapter()),
    mode: desktop ? 'host' : 'trial',
    devDemo: kind,
  };
}

function returnToMainMenu(): void {
  if (typeof window !== 'undefined' && window.location.hash.startsWith('#join/')) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  screen.value = { kind: 'menu', section: 'worlds' };
}

onMounted(async () => {
  await storage.open();
  void delveAccount.init();

  // If served by a desktop host over LAN, upgrade to JoinScreen with the direct LAN WebSocket.
  const detectedLan = await detectLanHost();
  if (detectedLan && screen.value.kind !== 'game') {
    const params = new URLSearchParams(window.location.search);
    const inviteCode =
      parseJoinCode(window.location.hash) ?? parseJoinCode(params.get('join') ?? '');
    screen.value = {
      kind: 'join',
      roomCode: inviteCode ?? detectedLan.roomCode ?? '',
      lanHost: detectedLan,
      signalingUrl: params.get('signaling') ?? '',
    };
  }

  // Desktop: import `.delveworld` backups opened from the OS even while in the Main Menu.
  if (desktop) {
    stopMenuFileWatch = await watchOpenedFiles(
      desktop.ipc,
      async (opened) => {
        if (screen.value.kind !== 'menu' || opened.kind !== 'delveworld') return;
        try {
          const res = await repo.importWorld(opened.bytes);
          await menuRef.value?.reloadWorlds();
          pushToast({
            tone: 'success',
            title: t('app.worlds.importSuccess', {
              title: res.world.title,
              docs: res.documentsImported,
              assets: res.assetsImported,
            }),
          });
        } catch (err) {
          pushToast({
            tone: 'danger',
            title: t('app.worlds.importError', {
              error: err instanceof Error ? err.message : String(err),
            }),
          });
        }
      },
      (msg) => pushToast({ tone: 'warning', title: msg }),
    ).catch(() => null);
  }
});

onUnmounted(() => {
  stopMenuFileWatch?.();
  stopMenuFileWatch = null;
  appPrefs.dispose();
  repo.dispose();
});
</script>

<template>
  <MainMenuScreen
    v-if="screen.kind === 'menu'"
    ref="menuRef"
    :section="screen.section"
    :repo="repo"
    :packages="packageHub"
    :delve="delveAccount"
    :app-prefs="appPrefs"
    :desktop="desktop"
    :app-version="appVersion"
    @update:section="setMenuSection"
    @open-world="openWorld"
    @start-trial="startBrowserTrial"
    @open-join="openJoinScreen"
    @launch-demo="launchDeveloperDemo"
  />

  <JoinScreen
    v-else-if="screen.kind === 'join'"
    :initial-room-code="screen.roomCode"
    :initial-signaling-url="screen.signalingUrl"
    :default-signaling-url="effectiveSignalingUrl(appPrefs.state.signalingServer)"
    :lan-host="screen.lanHost"
    :delve="delveAccount"
    :packages="packageHub"
    @back-to-menu="returnToMainMenu"
    @joined="enterAsPlayer"
  />

  <GameScreen
    v-else
    :key="screen.sessionKey"
    :world="screen.world"
    :storage="screen.storage"
    :mode="screen.mode"
    :dev-demo="screen.devDemo"
    :player-session="screen.playerSession"
    :app-prefs="appPrefs"
    :packages="packageHub"
    :desktop="desktop"
    :app-version="appVersion"
    :delve="delveAccount"
    @return-to-menu="returnToMainMenu"
    @launch-demo="launchDeveloperDemo"
  />

  <DuiWindowHost />
  <DuiOverlayRoot />
</template>
