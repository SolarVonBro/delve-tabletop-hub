<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, watch } from 'vue';
import type { StorageAdapter, WorldDocument } from '@delve/shared';
import { DuiDialog, DuiIcon, pushToast, useI18n, useWindows } from '@delve/ui';
import type { DesktopRuntime } from '../desktop/runtime';
import type { AppPreferencesController } from '../state/appPreferences';
import type { ActivePlayerSession } from '../state/appRouter';
import type { DelveAccountService } from '../state/delveAccount';
import type { PackageHub } from '../state/packageHub';
import { effectiveSignalingUrl } from '../state/networkConfig';
import { WorldRepository } from '../state/worldRepository';
import GameMenuDialog from '../components/game/GameMenuDialog.vue';
import InvitePlayersDialog from '../components/game/InvitePlayersDialog.vue';
import HelpSection from '../components/menu/HelpSection.vue';
import SettingsDialog, { type SettingsTabId } from '../components/settings/SettingsDialog.vue';
import GameWorkspace from '../components/game/GameWorkspace.vue';
import GuidedTour from '../components/tour/GuidedTour.vue';
import { GAME_TOUR_STEPS, tourStepsFor } from '../state/tourSteps';

const props = defineProps<{
  world: WorldDocument;
  storage: StorageAdapter;
  mode: 'host' | 'trial' | 'player';
  devDemo?: 'tavern' | 'citadel8k';
  playerSession?: ActivePlayerSession;
  appPrefs: AppPreferencesController;
  packages: PackageHub;
  desktop: DesktopRuntime | null;
  appVersion: string;
  delve?: DelveAccountService | null;
}>();

const emit = defineEmits<{
  returnToMenu: [];
  launchDemo: [kind: 'tavern' | 'citadel8k'];
}>();

const { t, locale } = useI18n();
const windows = useWindows();

const workspaceRef = ref<InstanceType<typeof GameWorkspace> | null>(null);
const gameMenuOpen = ref(false);
const inviteOpen = ref(false);
const settingsOpen = ref(false);
/** The tab the settings open on; `undefined`: the first one. */
const settingsTab = ref<SettingsTabId>();
function openSettings(tab?: SettingsTabId): void {
  settingsTab.value = tab;
  settingsOpen.value = true;
}
const helpOpen = ref(false);
const leaving = ref(false);

const systemName = computed(
  () => props.packages.getDisplayInfo(props.world.system, locale.value).name,
);

watch(
  () => props.appPrefs.state.performanceProfile,
  (next) => {
    workspaceRef.value?.setPerformanceProfile(next);
  },
);

/** The GM manages the world's players in its storage; a joined player has none. */
const worldRepo = props.mode === 'player' ? null : markRaw(new WorldRepository(props.storage));
const settingsHost = computed(() => workspaceRef.value?.settingsHost ?? null);

// Client settings that live in app preferences: rebound keys, volume, heavy window limit.
let offHotkeys: (() => void) | null = null;
watch(
  settingsHost,
  (host) => {
    offHotkeys?.();
    offHotkeys = null;
    if (!host) return;
    host.hotkeys.applyOverrides(props.appPrefs.state.hotkeyOverrides);
    offHotkeys = host.hotkeys.onChange(() => {
      props.appPrefs.patch({ hotkeyOverrides: host.hotkeys.exportOverrides() });
    });
    host.setMasterVolume(props.appPrefs.state.masterVolume);
  },
  { immediate: true },
);
watch(
  () => props.appPrefs.state.masterVolume,
  (volume) => settingsHost.value?.setMasterVolume(volume),
);
watch(
  () => props.appPrefs.state.heavyWindowLimit,
  (limit) => windows.stack.setHeavyLimit(limit),
  { immediate: true },
);

function openInviteFromSettings(): void {
  settingsOpen.value = false;
  inviteOpen.value = true;
}

function onKeyDown(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape' || ev.defaultPrevented) return;
  const active = document.activeElement as HTMLElement | null;
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT' ||
      active.isContentEditable)
  ) {
    active.blur();
    return;
  }
  // Close topmost dialog or floating window before toggling the game menu.
  if (settingsOpen.value || helpOpen.value || inviteOpen.value) return;
  if (windows.stack.list().length > 0) return;
  if (workspaceRef.value?.hasOpenLegacyModal()) {
    workspaceRef.value.closeTopLegacyModal();
    ev.preventDefault();
    return;
  }
  ev.preventDefault();
  if (!gameMenuOpen.value && workspaceRef.value?.dismissCanvasUi()) return;
  gameMenuOpen.value = !gameMenuOpen.value;
}

// Game screen tour: starts by itself on the first world entry, replayable from Help.
const gameTourOpen = ref(false);
const gameTourSteps = computed(() => tourStepsFor(GAME_TOUR_STEPS, props.mode !== 'player'));
let tourTimer: ReturnType<typeof setTimeout> | null = null;

function startGameTour(): void {
  helpOpen.value = false;
  gameMenuOpen.value = false;
  gameTourOpen.value = true;
}

function finishGameTour(): void {
  props.appPrefs.patch({ tourSeenGame: true });
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (!props.devDemo && !props.appPrefs.state.tourSeenGame) {
    // Let the canvas, layers and sidebar mount first: the tour highlights them.
    tourTimer = setTimeout(startGameTour, 900);
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  offHotkeys?.();
  if (tourTimer) clearTimeout(tourTimer);
});

/** Signaling server this device uses for internet games ('' = LAN only). */
const defaultSignalingUrl = computed(() =>
  effectiveSignalingUrl(props.appPrefs.state.signalingServer),
);

async function handleStartSession(payload: {
  password: string;
  signalingUrl: string;
}): Promise<void> {
  await workspaceRef.value?.openHostSession({
    worldTitle: props.world.title,
    password: payload.password,
    signalingUrl: payload.signalingUrl,
  });
  const info = workspaceRef.value?.hostInfo;
  if (info) {
    pushToast({ tone: 'success', title: t('app.invite.openSuccess', { code: info.roomCode }) });
  }
}

function handleStopSession(): void {
  workspaceRef.value?.closeActiveSessions();
  pushToast({ tone: 'info', title: t('app.invite.closeSuccess') });
}

async function handleReturnToMenu(): Promise<void> {
  if (leaving.value) return;
  leaving.value = true;
  try {
    await workspaceRef.value?.saveAndClose();
    gameMenuOpen.value = false;
    emit('returnToMenu');
  } finally {
    leaving.value = false;
  }
}

async function handleExitApp(): Promise<void> {
  if (!props.desktop || leaving.value) return;
  leaving.value = true;
  try {
    await workspaceRef.value?.saveAndClose();
    await props.desktop.exitApp();
  } finally {
    leaving.value = false;
  }
}

function handleLaunchDemo(kind: 'tavern' | 'citadel8k'): void {
  settingsOpen.value = false;
  void (async () => {
    await workspaceRef.value?.saveAndClose();
    emit('launchDemo', kind);
  })();
}
</script>

<template>
  <div class="game-screen">
    <div v-if="mode === 'trial'" class="trial-strip" role="status">
      <DuiIcon name="triangle-alert" :size="15" />
      <span>{{ t('app.trial.inGameWarning') }}</span>
    </div>

    <div class="workspace-slot">
      <GameWorkspace
        ref="workspaceRef"
        :world="world"
        :storage="storage"
        :mode="mode"
        :dev-demo="devDemo"
        :initial-profile="appPrefs.state.performanceProfile"
        :lan-port="appPrefs.state.lanPort"
        :lan-adapter="appPrefs.state.lanAdapter"
        :player-session="playerSession"
        :package-hub="packages"
        :show-action-hud="appPrefs.state.showActionHud"
        :show-check-dialogs="appPrefs.state.showCheckDialogs"
        :show-damage-dialogs="appPrefs.state.showDamageDialogs"
        :show-dice-panel="appPrefs.state.showDicePanel"
        :show-tool-clips="appPrefs.state.showToolClips"
        @update:show-check-dialogs="appPrefs.patch({ showCheckDialogs: $event })"
        @update:show-damage-dialogs="appPrefs.patch({ showDamageDialogs: $event })"
        @open-game-menu="gameMenuOpen = true"
        @open-invite="inviteOpen = true"
        @open-settings="openSettings"
      />
    </div>

    <GameMenuDialog
      v-model:open="gameMenuOpen"
      :world-title="world.title"
      :system-name="systemName"
      :mode="mode"
      :is-desktop="Boolean(desktop)"
      :leaving="leaving"
      @invite="inviteOpen = true"
      @settings="openSettings()"
      @help="helpOpen = true"
      @return-to-menu="handleReturnToMenu"
      @exit-app="handleExitApp"
    />

    <InvitePlayersDialog
      v-model:open="inviteOpen"
      :world-title="world.title"
      :is-desktop="Boolean(desktop)"
      :host-info="workspaceRef?.hostInfo ?? null"
      :lan-urls="workspaceRef?.lanUrls ?? []"
      :players="workspaceRef?.lobbyPlayers ?? []"
      :busy="workspaceRef?.lobbyBusy ?? false"
      :error="workspaceRef?.lobbyError ?? ''"
      :default-signaling-url="defaultSignalingUrl"
      @start-session="handleStartSession"
      @stop-session="handleStopSession"
    />

    <SettingsDialog
      v-model:open="settingsOpen"
      :initial-tab="settingsTab"
      :host="settingsHost"
      :world="world"
      :system-name="systemName"
      :app-prefs="appPrefs"
      :desktop="desktop"
      :app-version="appVersion"
      :repo="worldRepo"
      :delve="delve ?? null"
      @launch-demo="handleLaunchDemo"
      @invite="openInviteFromSettings"
    />

    <DuiDialog v-model:open="helpOpen" :title="t('app.help.title')" size="lg">
      <HelpSection :app-version="appVersion" @start-tour="startGameTour" />
    </DuiDialog>

    <GuidedTour
      v-model:open="gameTourOpen"
      :steps="gameTourSteps"
      title-key="tour.gameTitle"
      @finish="finishGameTour"
      @skip="finishGameTour"
    />
  </div>
</template>

<style scoped>
.game-screen {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--dui-bg);
}

.trial-strip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-1) var(--dui-space-4);
  background: var(--dui-warning-soft);
  color: var(--dui-warning);
  border-bottom: 1px solid var(--dui-border);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-medium);
  flex: none;
}

.workspace-slot {
  flex: 1;
  min-height: 0;
  display: flex;
}

.workspace-slot :deep(.vtt-shell) {
  height: 100%;
  width: 100%;
}
</style>
