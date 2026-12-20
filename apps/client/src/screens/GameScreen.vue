<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import type { StorageAdapter, WorldDocument } from '@delve/shared';
import { DuiDialog, DuiIcon, pushToast, useI18n, useWindows } from '@delve/ui';
import type { DesktopRuntime } from '../desktop/runtime';
import type { AppPreferencesController } from '../state/appPreferences';
import type { ActivePlayerSession } from '../state/appRouter';
import type { PackageHub } from '../state/packageHub';
import GameMenuDialog from '../components/game/GameMenuDialog.vue';
import InvitePlayersDialog from '../components/game/InvitePlayersDialog.vue';
import AppSettingsSection from '../components/menu/AppSettingsSection.vue';
import HelpSection from '../components/menu/HelpSection.vue';
import LegacyCanvasWorkspace from '../components/LegacyCanvasWorkspace.vue';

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
}>();

const emit = defineEmits<{
  returnToMenu: [];
  launchDemo: [kind: 'tavern' | 'citadel8k'];
}>();

const { t, locale } = useI18n();
const windows = useWindows();

const workspaceRef = ref<InstanceType<typeof LegacyCanvasWorkspace> | null>(null);
const gameMenuOpen = ref(false);
const inviteOpen = ref(false);
const settingsOpen = ref(false);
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
  gameMenuOpen.value = !gameMenuOpen.value;
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});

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
      <LegacyCanvasWorkspace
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
        @open-game-menu="gameMenuOpen = true"
        @open-invite="inviteOpen = true"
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
      @settings="settingsOpen = true"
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
      @start-session="handleStartSession"
      @stop-session="handleStopSession"
    />

    <DuiDialog v-model:open="settingsOpen" :title="t('app.settings.title')" size="lg">
      <AppSettingsSection
        :app-prefs="appPrefs"
        :desktop="desktop"
        :app-version="appVersion"
        @launch-demo="handleLaunchDemo"
      />
    </DuiDialog>

    <DuiDialog v-model:open="helpOpen" :title="t('app.help.title')" size="lg">
      <HelpSection :app-version="appVersion" @start-tour="helpOpen = false" />
    </DuiDialog>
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
