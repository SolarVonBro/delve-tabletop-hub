<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  AudioPlaylistController,
  CardsController,
  ChatController,
  CombatTrackerEngine,
  DelveMusicRoomController,
  FolderTreeManager,
  GRID_TYPES,
  GamePauseController,
  GlobalSearchIndex,
  HOTBAR_PAGES,
  HotbarManager,
  HotkeyManager,
  JournalController,
  MacroController,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  PERFORMANCE_PROFILES,
  RollTableController,
  SceneNavController,
  USER_ROLES,
  WindowManager,
  createDocument,
  defaultI18n,
  enrichJournalHtml,
  type CardsDocument,
  type ChatBubbleEvent,
  type ChatMessageDocument,
  type CombatDocument,
  type CompendiumPackDocument,
  type FolderDocument,
  type GridType,
  type JournalEntryDocument,
  type ManagedWindowState,
  type MeasuredTemplateDocument,
  type PerformanceProfile,
  type PlaylistDocument,
  type RollMode,
  type RollTableDocument,
  type SceneDocument,
  type SceneLevel,
  type SceneNavItem,
  type SearchHit,
  type StorageAdapter,
  type UserDocument,
  type WorldDocument,
} from '@delve/shared';
import {
  DICE_3D_THEMES,
  DICE_THEME_PRESETS,
  VttCanvasEngine,
  createBenchmark8kScene,
  createMultiStoryTavernScene,
  type CalibrationResult,
  type CanvasToolMode,
  type Dice3dThemeId,
  type Dice3dType,
  type DiceRollSpec,
  type NoteHoverPreview,
  type RenderDiagnostics,
  type RingStylePreset,
  type StatusIconLayout,
  type WallPresetType,
  createStorageTileLoader,
  sliceImageAssetToPyramid,
  type TilePyramidManifest,
} from '@delve/engine';
import { parseDelveImageRef, sanitizeDelveHtml, type ConflictResolution } from '@delve/delve-sync';
import { DuiBadge, DuiIcon, DuiLogo, usePreferences } from '@delve/ui';
import {
  ClientSessionController,
  HostSessionController,
  createMemoryTransportPair,
  parseJoinCode,
  type AssetTransferProgress,
  type AuthMethod,
  type HostSessionInfo,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type TransportKind,
} from '@delve/networking';
import {
  bindClientToCanvas,
  bindHostToCanvas,
  type SessionCanvasBridge,
} from '../multiplayer/sessionCanvasBridge';
import {
  SDK_PACKAGE_VERSION,
  autoImportFoundryJson,
  createSampleUvttPayload,
  exportWorldBackupZip,
  importUvttScene,
  importWorldBackupZip,
  type DelvePlugin,
  type InstalledPluginRecord,
  type PluginErrorRecord,
  type RuleBuilderConfig,
  type ToolbarToolRegistration,
} from '@delve/sdk';
import CombatMiniCarousel from './CombatMiniCarousel.vue';
import Dice3dOverlay from './Dice3dOverlay.vue';
import FloatingWindow from './FloatingWindow.vue';
import HotbarDock from './HotbarDock.vue';
import LobbyModal from './LobbyModal.vue';
import DelveSyncModal from './DelveSyncModal.vue';
import { DelveClient } from '../delve/delveClient';
import { desktopRuntime, PUBLIC_WEB_CLIENT_URL, type DesktopRuntime } from '../desktop/runtime';
import { watchOpenedFiles } from '../desktop/openFiles';
import { checkDesktopUpdate, type DesktopUpdate } from '../desktop/updater';
import type { ActivePlayerSession } from '../state/appRouter';
import type { PackageHub } from '../state/packageHub';
import ModulesAndImportModal, {
  type ActiveSystemSummary,
  type ImportSummaryReport,
} from './ModulesAndImportModal.vue';
import QuickInsertModal from './QuickInsertModal.vue';
import RightSidebar, { type SidebarTabId } from './RightSidebar.vue';
import RuleBuilderModal from './RuleBuilderModal.vue';
import SceneNavBar from './SceneNavBar.vue';
import TokenActionHud, { type HudCombatAction } from './TokenActionHud.vue';
import TokenMiniHud from './TokenMiniHud.vue';

const props = defineProps<{
  world: WorldDocument;
  storage: StorageAdapter;
  mode: 'host' | 'trial' | 'player';
  devDemo?: 'tavern' | 'citadel8k';
  initialProfile: PerformanceProfile;
  lanPort: number;
  lanAdapter: string;
  playerSession?: ActivePlayerSession;
  packageHub: PackageHub;
}>();

const emit = defineEmits<{
  openGameMenu: [];
  openInvite: [];
}>();

const canvasHost = ref<HTMLElement | null>(null);
const engineRef = shallowRef<VttCanvasEngine | null>(null);
const diagnostics = shallowRef<RenderDiagnostics | null>(null);
const hoveredNote = shallowRef<NoteHoverPreview | null>(null);
const levels = shallowRef<SceneLevel[]>([]);
const activeLevelId = ref<string>('all');

const activeDemo = ref<'tavern' | 'citadel8k'>(props.devDemo ?? 'tavern');
const profile = ref<PerformanceProfile>(props.initialProfile);
const gridType = ref<GridType>('square');
const toolMode = ref<CanvasToolMode>('select');
const wallPreset = ref<WallPresetType>('normal');
const templateType = ref<MeasuredTemplateDocument['t']>('cone');
const usePathfinding = ref(true);
const darknessPct = ref(25);
const fogEnabled = ref(false);
const sharedFog = ref(true);
const statusLayout = ref<StatusIconLayout>('grid');
const isGm = ref(props.mode !== 'player');
// Theme lives in the client preferences of @delve/ui (saved per computer, applied to <html>).
const uiPreferences = usePreferences();
const theme = computed(() => uiPreferences.resolvedTheme());
const showDiagnostics = ref(Boolean(props.devDemo));
const toastText = ref('');

// Phase 7 — Dynamic Rings, 3D Dice, VFX & Smart Token HUD
const dice3dRef = ref<InstanceType<typeof Dice3dOverlay> | null>(null);
const diceTheme = ref<Dice3dThemeId>('delve-brass');
const diceSleeping = ref(true);
const selectedTokenDetail = shallowRef<ReturnType<VttCanvasEngine['getSelectedTokenDetail']>>(null);

// Phase 13 — Delve Platform autosync
const delveSyncOpen = ref(false);
/** `World.worldTime` (seconds): bound to the Delve calendar and the canvas day/night cycle. */
const worldTimeSec = ref(0);
const delveImageUrls = shallowRef<Record<string, string>>({});
const delvePyramids = new Map<string, TilePyramidManifest>();

// Phase 5 — Zero-Config Multiplayer Lobby & Session State
const lobbyOpen = ref(false);
const lobbyInitialTab = ref<'host' | 'join'>('host');
const lobbyInitialJoinCode = ref('');
const lobbyBusy = ref(false);
const lobbyError = ref('');

const currentSceneRef = shallowRef<SceneDocument | null>(null);
const hostSessionRef = shallowRef<HostSessionController | null>(null);
const clientSessionRef = shallowRef<ClientSessionController | null>(null);
/** Session ↔ canvas sync of the open session (host or player), if any. */
let canvasBridge: SessionCanvasBridge | null = null;
const simulatedPeers: ClientSessionController[] = [];

const hostInfo = shallowRef<HostSessionInfo | null>(null);
/** Desktop host: `http://<lan-ip>:<port>/` of the built-in LAN server while a session is open. */
const lanUrls = shallowRef<string[]>([]);
const desktopUpdate = shallowRef<DesktopUpdate | null>(null);
const desktopUpdateProgress = ref<number | null>(null);
const clientConnected = ref(false);
const clientRoomCode = ref('');
const clientTransport = ref<TransportKind>('memory');
const clientRttMs = ref(0);
const lobbyPlayers = shallowRef<LobbyPlayerInfo[]>([]);
const availableCharacters = shallowRef<LobbyCharacterChoice[]>([]);
const selectedCharacterId = ref<string | null>(null);
const assetProgress = shallowRef<AssetTransferProgress | null>(null);
let simPeerCounter = 0;

const activeSessionLabel = computed(() => {
  if (hostInfo.value) {
    return `${hostInfo.value.roomCode} · ${lobbyPlayers.value.length} игр.`;
  }
  if (clientConnected.value) {
    return `${clientRoomCode.value} · ${clientRttMs.value} мс`;
  }
  return 'Лобби / P2P';
});

const GRID_LABELS: Record<GridType, string> = {
  square: 'Квадратная',
  'hex-odd-r': 'Гексы (гориз., нечёт)',
  'hex-even-r': 'Гексы (гориз., чёт)',
  'hex-odd-q': 'Гексы (верт., нечёт)',
  'hex-even-q': 'Гексы (верт., чёт)',
  gridless: 'Без сетки',
};

const TOOL_LABELS: Array<{ id: CanvasToolMode; label: string }> = [
  { id: 'select', label: 'Токены' },
  { id: 'ruler', label: 'Линейка' },
  { id: 'template', label: 'Шаблон' },
  { id: 'draw', label: 'Кисть' },
  { id: 'ping', label: 'Пинг' },
  { id: 'walls', label: 'Стены' },
  { id: 'fogReveal', label: 'Туман +' },
  { id: 'fogHide', label: 'Туман −' },
  { id: 'calibrate', label: 'Калибр.' },
];

const WALL_PRESETS: Array<{ id: WallPresetType; label: string }> = [
  { id: 'normal', label: 'Обычная' },
  { id: 'door', label: 'Дверь' },
  { id: 'secretDoor', label: 'Секретная' },
  { id: 'lockedDoor', label: 'Запертая' },
  { id: 'window', label: 'Окно' },
  { id: 'terrain', label: 'Ландшафт' },
  { id: 'invisible', label: 'Невидимая' },
  { id: 'ethereal', label: 'Эфирная' },
];

const TEMPLATE_LABELS: Array<{ id: MeasuredTemplateDocument['t']; label: string }> = [
  { id: 'cone', label: 'Конус PF2e' },
  { id: 'circle', label: 'Взрыв/Круг' },
  { id: 'ray', label: 'Луч' },
  { id: 'rect', label: 'Квадрат' },
];

const vramMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBytes / (1024 * 1024)).toFixed(1) : '0.0',
);
const vramBudgetMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBudgetBytes / (1024 * 1024)).toFixed(0) : '64',
);

function showToast(msg: string): void {
  toastText.value = msg;
  setTimeout(() => {
    if (toastText.value === msg) toastText.value = '';
  }, 3200);
}

function loadDemoScene(kind: 'tavern' | 'citadel8k'): void {
  activeDemo.value = kind;
  const engine = engineRef.value;
  if (!engine) return;

  const demo = kind === 'tavern' ? createMultiStoryTavernScene() : createBenchmark8kScene(50);
  currentSceneRef.value = demo.scene;
  engine.loadScene(demo.scene, {
    resourcesByTokenId: demo.resourcesByTokenId,
    journalsById: demo.journalsById,
  });
  shareSceneWithPlayers(demo.scene);
  levels.value = engine.levels.getLevels();
  activeLevelId.value = engine.levels.getActiveLevel()?.id ?? 'all';
  darknessPct.value = Math.round(demo.scene.darkness * 100);
  fogEnabled.value = demo.scene.fogExploration;
  sharedFog.value = demo.scene.sharedFog;
  gridType.value = demo.scene.grid.type;
  diagnostics.value = engine.getDiagnostics();
}

function onLevelChange(id: string): void {
  activeLevelId.value = id;
  engineRef.value?.setActiveLevel(id === 'all' ? null : id);
}

function onProfileChange(next: PerformanceProfile): void {
  profile.value = next;
  engineRef.value?.setProfile(next);
}

function onGridChange(next: GridType): void {
  gridType.value = next;
  engineRef.value?.setGridType(next);
}

function onToolChange(next: CanvasToolMode): void {
  toolMode.value = next;
  engineRef.value?.setToolMode(next);
}

function onWallPresetChange(next: WallPresetType): void {
  wallPreset.value = next;
  engineRef.value?.setWallPreset(next);
}

function onTemplateTypeChange(next: MeasuredTemplateDocument['t']): void {
  templateType.value = next;
  engineRef.value?.setTemplateType(next);
}

function togglePathfinding(): void {
  usePathfinding.value = !usePathfinding.value;
  engineRef.value?.setUsePathfinding(usePathfinding.value);
}

function autoTargetTemplates(): void {
  const hits = engineRef.value?.autoTargetActiveTemplates() ?? [];
  showToast(`Выбрано целями по шаблону: ${hits.length}`);
}

function onDarknessChange(val: number): void {
  darknessPct.value = val;
  engineRef.value?.setGlobalDarkness(val / 100);
}

function toggleFog(): void {
  fogEnabled.value = !fogEnabled.value;
  engineRef.value?.setFogEnabled(fogEnabled.value);
}

function resetFog(): void {
  engineRef.value?.resetFog();
}

function toggleRole(): void {
  isGm.value = !isGm.value;
  engineRef.value?.setViewerIsGm(isGm.value);
  syncPluginState();
  refreshWorkspaceState();
}

function toggleStatusLayout(): void {
  statusLayout.value = statusLayout.value === 'grid' ? 'radial' : 'grid';
  engineRef.value?.setStatusIconLayout(statusLayout.value);
}

function toggleTheme(): void {
  uiPreferences.state.theme = theme.value === 'dark' ? 'light' : 'dark';
}

function fitScene(): void {
  engineRef.value?.fitToScene();
}

async function openHostSession(payload: {
  worldTitle?: string;
  roomCode?: string;
  password: string;
  signalingUrl: string;
  lanUrl?: string;
}): Promise<void> {
  lobbyError.value = '';
  lobbyBusy.value = true;
  try {
    closeActiveSessions();
    await syncCurrentWorkspaceToStorage();
    const desktop = desktopRuntime();
    // Desktop: players on the same network join through the built-in LAN server (HTTP + WebSocket).
    const lan = desktop
      ? await desktop.lan
          .start({
            port: props.lanPort,
            bindIp: props.lanAdapter || null,
            onPeer: (link) => hostSessionRef.value?.attachDirectPeer(link),
          })
          .catch((err: unknown) => {
            showToast(
              `LAN-сервер не запустился: ${err instanceof Error ? err.message : String(err)}`,
            );
            return null;
          })
      : null;

    const scene = currentSceneRef.value ?? createMultiStoryTavernScene().scene;
    const storedWorld = await localWorldStorage.getDocument(
      LOCAL_WORLD_ID,
      'World',
      LOCAL_WORLD_ID,
    );
    const world = createDocument('World', {
      ...(storedWorld ?? props.world),
      id: LOCAL_WORLD_ID,
      title: payload.worldTitle?.trim() || storedWorld?.title || props.world.title,
      activeSceneId: scene.id,
    });
    const storedUsers = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User');
    const gmUser =
      storedUsers.find((u) => u.role === USER_ROLES.GM) ??
      createDocument('User', {
        id: `gm_${LOCAL_WORLD_ID}`,
        name: 'Мастер',
        role: USER_ROLES.GM,
        color: '#c9b07a',
      });

    const controller = markRaw(
      new HostSessionController({
        world,
        gmUser,
        storage: localWorldStorage,
        roomCode: payload.roomCode || undefined,
        password: payload.password || null,
        signalingUrl: payload.signalingUrl || null,
        lanUrl:
          payload.lanUrl || (lan?.addresses[0] ? `ws://${lan.addresses[0]}:${lan.port}/ws` : null),
        // Invites from the desktop app point to the hosted web client, not to the app's own origin.
        publicBaseUrl: desktop
          ? PUBLIC_WEB_CLIENT_URL
          : window.location.origin + window.location.pathname,
        // Players who sign in with Delve prove their account before taking a seat of the game roster.
        delveIdentity: delveClient.identityVerifier() ?? undefined,
      }),
    );

    // Seed world users (including PBKDF2 password verifiers for Join Screen login — never sent to peers)
    for (const u of storedUsers) {
      if (u.id === gmUser.id) continue;
      controller.state.upsertDocument('User', u, { broadcast: false });
    }

    // Seed current scene (as it is on the canvas now) + world actors & journals
    controller.state.upsertDocument(
      'Scene',
      { ...sceneAsOnCanvas(scene), active: true },
      { broadcast: false },
    );
    const storedActors = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
    if (storedActors.length > 0) {
      for (const actor of storedActors) {
        controller.state.upsertDocument('Actor', actor, { broadcast: false });
      }
    } else {
      for (const token of scene.tokens.filter((t) => !t.hidden && t.disposition === 'friendly')) {
        const hero = createDocument('Actor', {
          id: token.actorId ?? undefined,
          name: token.name,
          type: 'character',
          ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
        });
        controller.state.upsertDocument('Actor', hero, { broadcast: false });
      }
    }
    for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry')) {
      controller.state.upsertDocument('JournalEntry', j, { broadcast: false });
    }
    await seedDelveIntoHost(controller);

    controller.state.onRosterChange((list) => {
      lobbyPlayers.value = list;
    });

    hostSessionRef.value = controller;
    if (engineRef.value) {
      canvasBridge = bindHostToCanvas({
        host: controller.state,
        canvas: engineRef.value,
        getSceneId: () => currentSceneRef.value?.id ?? null,
      });
    }
    const info = await controller.open();
    hostInfo.value = info;
    if (desktop && lan) {
      lanUrls.value = lan.urls;
      await desktop.lan.setPublicInfo({
        roomCode: info.roomCode,
        worldTitle: world.title,
        worldDescription: world.description,
        worldCover: world.cover,
        systemId: world.system,
        allowGuests: world.allowGuests ?? true,
        hasRoomPassword: info.hasPassword,
        delveWorldId: world.delveWorldId,
      });
    }
    lobbyPlayers.value = controller.getPlayers();
    showToast(`Сессия ${info.roomCode} открыта!`);
  } catch (err) {
    // The session did not open: drop the half-open controller and do not leave the LAN server listening.
    if (hostSessionRef.value && !hostInfo.value) {
      hostSessionRef.value.close();
      hostSessionRef.value = null;
    }
    if (!hostSessionRef.value && desktopRuntime()?.lan.running) void desktopRuntime()?.lan.stop();
    lobbyError.value = err instanceof Error ? err.message : 'Не удалось открыть сессию.';
  } finally {
    lobbyBusy.value = false;
  }
}

/** The Delve table goes to the session: seated players (roster users) and synced Delve documents. */
async function seedDelveIntoHost(controller: HostSessionController): Promise<void> {
  for (const u of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User'))
    if (u.delveUid) seatDelveUser(controller, u, false);
  for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry'))
    if (j.delveSync) controller.state.upsertDocument('JournalEntry', j, { broadcast: false });
  for (const a of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor'))
    if (a.delveSync) controller.state.upsertDocument('Actor', a, { broadcast: false });
}

/** Puts a roster user into the session, keeping what the host owns (resume secret, presence). */
function seatDelveUser(controller: HostSessionController, u: UserDocument, broadcast = true): void {
  const live = controller.state.getDocument('User', u.id);
  if (u.id === controller.state.gmUserId) return;
  controller.state.upsertDocument(
    'User',
    live
      ? { ...live, name: u.name, delveUid: u.delveUid, characterId: u.characterId, flags: u.flags }
      : u,
    { broadcast },
  );
}

/** Joining «через Delve»: the signed-in Delve account answers the host's identity challenge. */
function delveJoinIdentity(method: AuthMethod): {
  delveUid?: string;
  proveDelveIdentity?: (delveWorldId: string, nonce: string) => Promise<void>;
} {
  const uid = delveClient.delveUid;
  if (method !== 'delve') return {};
  if (!uid)
    throw new Error(
      'Чтобы войти через Delve, сначала войдите в аккаунт (кнопка «Delve» на панели).',
    );
  return { delveUid: uid, proveDelveIdentity: (w, n) => delveClient.proveVttIdentity(w, n) };
}

let autosaveTimer: number | null = null;
let onVisibilitySave: (() => void) | null = null;
let unlistenWindowClose: (() => void) | null = null;
let stopFileWatch: (() => void) | null = null;

/**
 * Desktop app: autosave the open world to SQLite, import files opened with the app and
 * offer signed updates. Every handle is disposed on world close / unmount.
 */
async function initDesktopFeatures(desktop: DesktopRuntime): Promise<void> {
  if (props.mode === 'player') return;

  let saving: Promise<void> | null = null;
  const persist = (): Promise<void> => {
    saving ??= syncCurrentWorkspaceToStorage()
      .catch((err: unknown) => console.warn('Delve desktop: autosave failed', err))
      .finally(() => {
        saving = null;
      });
    return saving;
  };
  // Autosave is cheap (SQLite WAL) and rare: every 2 minutes, when hidden and before the window closes.
  autosaveTimer = window.setInterval(() => void persist(), 120_000);
  onVisibilitySave = () => {
    if (document.visibilityState === 'hidden') void persist();
  };
  document.addEventListener('visibilitychange', onVisibilitySave);
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    unlistenWindowClose = await getCurrentWindow().onCloseRequested(async () => {
      await persist();
    });
  } catch (err) {
    console.warn('Delve desktop: close hook unavailable', err);
  }

  stopFileWatch = await watchOpenedFiles(
    desktop.ipc,
    (opened) => {
      const file = new File([opened.bytes.slice().buffer], opened.name);
      sdkModalOpen.value = true;
      if (opened.kind === 'delveworld') void handleImportWorldBackup(file);
      else void handleImportUvttFile(file);
    },
    (message) => showToast(message),
  ).catch((err: unknown) => {
    console.warn('Delve desktop: file associations unavailable', err);
    return null;
  });

  window.setTimeout(() => {
    void checkDesktopUpdate()
      .then((update) => {
        desktopUpdate.value = update;
      })
      .catch(() => undefined);
  }, 8_000);
}

async function installDesktopUpdate(): Promise<void> {
  const update = desktopUpdate.value;
  if (!update) return;
  desktopUpdateProgress.value = 0;
  try {
    await update.install((pct) => {
      desktopUpdateProgress.value = pct;
    });
  } catch (err) {
    desktopUpdateProgress.value = null;
    showToast(`Обновление не установлено: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function addSimulatedPeer(): Promise<void> {
  const host = hostSessionRef.value;
  if (!host || !hostInfo.value) return;
  simPeerCounter += 1;
  const peerStorage = new MemoryStorageAdapter();
  await peerStorage.open();

  const pair = createMemoryTransportPair(`sim_peer_${simPeerCounter}`, {
    oneWayLatencyMs: 8 + (simPeerCounter % 3) * 4,
    transportKind: simPeerCounter % 2 === 0 ? 'webrtc-turn' : 'webrtc-p2p',
  });
  host.attachDirectPeer(pair.hostLink);

  const guest = markRaw(
    new ClientSessionController({
      roomCodeOrUrl: hostInfo.value.roomCode,
      storage: peerStorage,
      directLink: pair.clientLink,
      pingIntervalMs: 0,
      auth: {
        displayName: `Игрок ${simPeerCounter}`,
        authMethod: simPeerCounter % 2 === 0 ? 'delve' : 'guest',
      },
    }),
  );
  await guest.connect();
  const chars = guest.state.getAvailableCharacters();
  if (chars.length > 0) {
    await guest.state.selectCharacter(chars[(simPeerCounter - 1) % chars.length]!.actorId);
  }
  simulatedPeers.push(guest);
  lobbyPlayers.value = host.getPlayers();
  showToast(`Игрок ${simPeerCounter} подключился по P2P`);
}

async function joinMultiplayerSession(payload: {
  roomCodeOrUrl: string;
  signalingUrl: string;
  authMethod: AuthMethod;
  displayName: string;
  email: string;
  password: string;
}): Promise<void> {
  lobbyError.value = '';
  lobbyBusy.value = true;
  try {
    const parsedCode = parseJoinCode(payload.roomCodeOrUrl);
    if (!parsedCode) {
      throw new Error('Введите корректный код формата DLV-XXXX или ссылку #join/DLV-XXXX.');
    }

    const storage = new MemoryStorageAdapter();
    await storage.open();

    // If joining an active local host room in the same tab, connect over loopback P2P directly
    let directLink = undefined;
    if (hostSessionRef.value && hostInfo.value?.roomCode === parsedCode && !payload.signalingUrl) {
      const pair = createMemoryTransportPair(`local_join_${Date.now()}`, {
        oneWayLatencyMs: 6,
        transportKind: 'webrtc-p2p',
      });
      hostSessionRef.value.attachDirectPeer(pair.hostLink);
      directLink = pair.clientLink;
    }

    const client = markRaw(
      new ClientSessionController({
        roomCodeOrUrl: parsedCode,
        signalingUrl: payload.signalingUrl || null,
        directLink,
        storage,
        auth: {
          displayName: payload.displayName,
          authMethod: payload.authMethod,
          email: payload.email || undefined,
          password: payload.password || undefined,
          ...delveJoinIdentity(payload.authMethod),
        },
      }),
    );

    client.state.onRosterChange((players) => {
      lobbyPlayers.value = players;
      availableCharacters.value = client.state.getAvailableCharacters();
    });
    client.assets.onProgress((p) => {
      assetProgress.value = p;
    });

    const status = await client.connect();
    clientSessionRef.value = client;
    clientConnected.value = true;
    clientRoomCode.value = status.roomCode;
    clientTransport.value = status.transportKind;
    clientRttMs.value = status.rttMs;
    lobbyPlayers.value = status.players;
    availableCharacters.value = status.availableCharacters;
    assetProgress.value = status.assetProgress;
    isGm.value = false;
    engineRef.value?.setViewerIsGm(false);
    // A player's canvas shows the GM's scene. Joining one's own room in the same tab (a test of the
    // invite) keeps the GM canvas as it is.
    if (engineRef.value && !hostSessionRef.value) {
      canvasBridge = bindClientToCanvas({
        client: client.state,
        canvas: engineRef.value,
        showScene: showSessionScene,
      });
    }
    showToast(`Подключено к ${status.roomCode} (${status.transportKind})`);
  } catch (err) {
    lobbyError.value = err instanceof Error ? err.message : 'Ошибка подключения к сессии.';
  } finally {
    lobbyBusy.value = false;
  }
}

async function onSelectCharacter(actorId: string | null): Promise<void> {
  if (!clientSessionRef.value) return;
  try {
    await clientSessionRef.value.state.selectCharacter(actorId);
    selectedCharacterId.value = actorId;
    showToast('Персонаж выбран');
  } catch (err) {
    lobbyError.value = err instanceof Error ? err.message : 'Не удалось выбрать персонажа.';
  }
}

function copyJoinLink(url: string): void {
  void navigator.clipboard?.writeText(url).catch(() => {});
  showToast('Ссылка приглашения скопирована');
}

function closeActiveSessions(): void {
  for (const sim of simulatedPeers) sim.disconnect();
  simulatedPeers.length = 0;

  canvasBridge?.dispose();
  canvasBridge = null;
  const wasPlayer = clientSessionRef.value !== null && !hostSessionRef.value;

  clientSessionRef.value?.disconnect();
  clientSessionRef.value = null;
  clientConnected.value = false;
  clientRoomCode.value = '';
  availableCharacters.value = [];
  selectedCharacterId.value = null;
  assetProgress.value = null;

  hostSessionRef.value?.close();
  hostSessionRef.value = null;
  hostInfo.value = null;
  if (desktopRuntime()?.lan.running) void desktopRuntime()?.lan.stop();
  lanUrls.value = [];
  lobbyPlayers.value = [];

  if (wasPlayer) {
    // Back to one's own table after leaving someone else's game.
    isGm.value = true;
    engineRef.value?.setViewerIsGm(true);
    loadDemoScene(activeDemo.value);
  }
}

// ---------------------------------------------------------------------------
// Phase 6 — Full VTT Core Tools (Combat, Chat, Journals, Tables, Cards, Macros, Search, Audio, Windows)
// ---------------------------------------------------------------------------
const viewerUserId = ref('user_gm_local');
const sidebarCollapsed = ref(false);
const sidebarTab = ref<SidebarTabId>('chat');
const chatRollMode = ref<RollMode>('public');
const quickInsertOpen = ref(false);
const quickInsertResults = shallowRef<SearchHit[]>([]);
const quickInsertMs = ref(0);
const quickInsertTotal = ref(0);

const combatCtrl = markRaw(new CombatTrackerEngine());
const chatCtrl = markRaw(new ChatController());
const journalCtrl = markRaw(new JournalController());
const tableCtrl = markRaw(new RollTableController());
const cardsCtrl = markRaw(new CardsController());
const macroCtrl = markRaw(new MacroController());
const hotbarMgr = markRaw(new HotbarManager());
const folderMgr = markRaw(new FolderTreeManager());
const searchIdx = markRaw(new GlobalSearchIndex());
const audioCtrl = markRaw(new AudioPlaylistController());
const delveRoomCtrl = markRaw(new DelveMusicRoomController());
const sceneNavCtrl = markRaw(new SceneNavController());
const pauseCtrl = markRaw(new GamePauseController(false));
const windowMgr = markRaw(new WindowManager());
const hotkeyMgr = markRaw(new HotkeyManager());

const sceneNavItems = shallowRef<SceneNavItem[]>([]);
const gamePaused = ref(false);
const chatMessages = shallowRef<ChatMessageDocument[]>([]);
const activeBubbles = shallowRef<ChatBubbleEvent[]>([]);
const combatsList = shallowRef<CombatDocument[]>([]);
const activeCombat = shallowRef<CombatDocument | null>(null);
const journalsList = shallowRef<JournalEntryDocument[]>([]);
const tablesList = shallowRef<RollTableDocument[]>([]);
const cardStacksList = shallowRef<CardsDocument[]>([]);
const foldersList = shallowRef<FolderDocument[]>([]);
const packsList = shallowRef<CompendiumPackDocument[]>([]);
const playlistsList = shallowRef<PlaylistDocument[]>([]);
const audioMixer = shallowRef(audioCtrl.getMixerState());
const delveRoomState = shallowRef(delveRoomCtrl.getState());
const hotbarPage = ref(1);
const hotbarSlots = shallowRef(hotbarMgr.getCurrentPageSlots());
const managedWindows = shallowRef<ManagedWindowState[]>([]);

const newMacroName = ref('Мой макрос');
const newMacroType = ref<'chat' | 'script'>('chat');
const newMacroCommand = ref('/r 1d20+5 # Проверка атаки');
const sceneIdToDemoKind = new Map<string, 'tavern' | 'citadel8k'>();
const importedScenesById = new Map<string, SceneDocument>();

// Phase 8 — Modular SDK, Live Plugins, UVTT / Foundry Importers & ZIP World Backup
const LOCAL_WORLD_ID = props.world.id;
const localWorldStorage: StorageAdapter = markRaw(props.storage);
const pluginManager = markRaw(props.packageHub.manager);
const sdkModalOpen = ref(false);
const ruleBuilderOpen = ref(false);
const ruleBuilderConfig = shallowRef<RuleBuilderConfig | null>(null);
const customAutomationRules = shallowRef<Record<string, unknown>[]>([]);
const installedPlugins = shallowRef<InstalledPluginRecord[]>([]);
const pluginErrors = shallowRef<PluginErrorRecord[]>([]);
const pluginToolbarTools = shallowRef<ToolbarToolRegistration[]>([]);
const activeSystemSummary = shallowRef<ActiveSystemSummary>({
  actorTypeCount: 0,
  itemTypeCount: 0,
  gridDistanceRule: null,
  settingsCount: 0,
});
const lastImportReport = shallowRef<ImportSummaryReport | null>(null);
const sdkStatusMsg = ref('');
const sdkErrorMsg = ref('');

function syncPluginState(): void {
  installedPlugins.value = pluginManager.listPlugins();
  pluginErrors.value = [...pluginManager.registry.getErrors()];
  pluginToolbarTools.value = pluginManager.registry
    .getToolbarTools()
    .filter((tool) => isGm.value || !tool.gmOnly);
  activeSystemSummary.value = {
    actorTypeCount: pluginManager.registry.getActorTypes().length,
    itemTypeCount: pluginManager.registry.getItemTypes().length,
    gridDistanceRule: pluginManager.registry.getGridRules()?.gridDistanceRule ?? null,
    settingsCount: pluginManager.registry.listSettings().length,
  };
  ruleBuilderConfig.value = pluginManager.registry.getRuleBuilderConfig();
}

function handleAddAutomationRule(rule: Record<string, unknown>): void {
  customAutomationRules.value = [...customAutomationRules.value, rule];
  showToast(`Правило ${String(rule.key ?? '')} добавлено`);
}

function handleRemoveAutomationRule(index: number): void {
  customAutomationRules.value = customAutomationRules.value.filter((_, idx) => idx !== index);
}

const unsubPluginChange = pluginManager.onChange(syncPluginState);

const delveClient = markRaw(
  new DelveClient(
    {
      storage: localWorldStorage,
      worldId: LOCAL_WORLD_ID,
      flushWorkspace: () => syncCurrentWorkspaceToStorage(),
      onDocumentsChanged: (collections) => {
        void reloadDelveDocuments(collections);
      },
      actorMapper: () => pluginManager.registry.getDelveActorMapper(),
      profile: () => profile.value,
      musicTarget: delveRoomCtrl,
    },
    import.meta.env.VITE_DELVE_FIREBASE_API_KEY,
  ),
);
const delveState = shallowRef(delveClient.snapshot());
watch(delveSyncOpen, (open) => {
  if (open) delveClient.preloadGoogle();
});
delveClient.onChange((s) => {
  delveState.value = s;
});
delveRoomCtrl.onChange((s) => {
  delveRoomState.value = s;
});

const delveButtonLabel = computed(() => {
  const s = delveState.value;
  if (!s.user) return 'Delve';
  if (!s.boundWorldId) return 'Delve · вход';
  if (s.conflicts.length) return `Delve · конфликты: ${s.conflicts.length}`;
  if (s.stats?.status === 'offline') return 'Delve · офлайн';
  if (s.stats?.status === 'syncing' || s.busy) return 'Delve · синхронизация';
  return 'Delve · готово';
});

const delveJournalChoices = computed(() =>
  journalsList.value.map((j) => ({
    id: j.id,
    name: j.name,
    linked: Boolean(j.delveSync && j.delveSync.syncDirection !== 'none'),
  })),
);

/** Re-reads documents the Delve sync wrote into the world storage and shares them with players. */
async function reloadDelveDocuments(collections: string[]): Promise<void> {
  const host = hostSessionRef.value;
  if (collections.includes('JournalEntry')) {
    const journals = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry');
    for (const j of journals) {
      journalCtrl.loadEntry(j);
      host?.state.upsertDocument('JournalEntry', j);
    }
    await delveClient.warmImages(
      journals.flatMap((j) => [j.img, ...j.pages.map((p) => (p.type === 'text' ? p.content : ''))]),
    );
  }
  if (collections.includes('Actor')) {
    const actors = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
    for (const a of actors) if (a.delveSync) host?.state.upsertDocument('Actor', a);
    await delveClient.warmImages(actors.map((a) => a.img));
  }
  if (collections.includes('Scene')) {
    const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
    for (const sc of scenes) {
      if (!sc.delveSync) continue;
      importedScenesById.set(sc.id, sc);
      sceneNavCtrl.registerScene(sc);
      if (currentSceneRef.value?.id === sc.id && currentSceneRef.value.updatedAt < sc.updatedAt) {
        void openDelveScene(sc.id);
      }
    }
  }
  if (collections.includes('User')) {
    for (const u of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User'))
      if (u.delveUid && host) seatDelveUser(host, u);
  }
  if (collections.includes('World')) {
    const world = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'World', LOCAL_WORLD_ID);
    if (world) applyWorldTime(world.worldTime);
  }
  delveImageUrls.value = delveClient.imageUrlMap();
  rebuildSearchIndex();
  refreshWorkspaceState();
}

/** Opens a scene imported from a Delve map: the map image becomes a worker-sliced tile pyramid. */
async function openDelveScene(sceneId: string): Promise<void> {
  const scene = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'Scene', sceneId);
  if (!scene) return;
  const imageId = parseDelveImageRef(scene.background.src);
  const hash = scene.background.assetHash ?? (imageId ? delveClient.imageAssetHash(imageId) : null);
  let manifest = hash ? (delvePyramids.get(hash) ?? null) : null;
  if (hash && !manifest) {
    const asset = await localWorldStorage.getAsset(hash);
    if (asset) {
      showToast('Нарезка карты Delve на тайлы…');
      manifest = await sliceImageAssetToPyramid(
        asset.data,
        asset.meta.mimeType,
        localWorldStorage,
        { baseHash: hash, profile: profile.value },
      );
      delvePyramids.set(hash, manifest);
    }
  }
  loadSceneIntoCanvas(
    scene,
    manifest
      ? { tileManifest: manifest, tileLoader: createStorageTileLoader(localWorldStorage, manifest) }
      : {},
  );
}

function applyWorldTime(seconds: number): void {
  worldTimeSec.value = seconds;
  engineRef.value?.setWorldTime(seconds);
}

/** GM moves game time: the canvas day/night follows and the bound Delve calendar date is pushed. */
async function handleAdvanceWorldTime(deltaSec: number): Promise<void> {
  await syncCurrentWorkspaceToStorage();
  const world = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'World', LOCAL_WORLD_ID);
  if (!world) return;
  const next = {
    ...world,
    worldTime: Math.max(0, world.worldTime + deltaSec),
    updatedAt: Date.now(),
  };
  await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'World', next);
  applyWorldTime(next.worldTime);
  await delveClient.notifyLocalChange('World', LOCAL_WORLD_ID);
}

async function handleDelveImportMap(mapId: string): Promise<void> {
  const sceneId = await delveClient.importMap(mapId);
  if (sceneId) {
    await openDelveScene(sceneId);
    delveSyncOpen.value = false;
  }
}

async function handleDelveExportSession(payload: {
  campaignId: string;
  title: string;
}): Promise<void> {
  const gmViewer = { id: viewerUserId.value, role: USER_ROLES.GM };
  const lines = chatCtrl
    .getMessagesForUser(gmViewer)
    .filter((m) => !m.blind && m.whisper.length === 0)
    .slice(-300)
    .map(
      (m) =>
        `<p><strong>${escapeChatHtml(m.speaker.alias ?? 'Игрок')}:</strong> ${sanitizeDelveHtml(m.content)}</p>`,
    );
  const html = `<h2>${escapeChatHtml(payload.title)}</h2>${lines.join('') || '<p>Сессия без сообщений чата.</p>'}`;
  await delveClient.exportSession(payload.campaignId, payload.title, html);
}

function escapeChatHtml(text: string): string {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );
}

function handleDelveMusicPlayPause(): void {
  const bridge = delveClient.musicBridge;
  if (!bridge) {
    delveRoomCtrl.togglePlayPause();
    refreshWorkspaceState();
    return;
  }
  void (delveRoomCtrl.getState().playing ? bridge.pause() : bridge.play());
}

function handleDelveMusicSkip(): void {
  const bridge = delveClient.musicBridge;
  if (!bridge) {
    delveRoomCtrl.skipNext();
    refreshWorkspaceState();
    return;
  }
  void bridge.next();
}

function handleDelveAmbientToggle(id: string): void {
  const bridge = delveClient.musicBridge;
  const layer = delveRoomCtrl.getState().ambientLayers.find((l) => l.id === id);
  if (bridge && layer) {
    void bridge.setLayerPlaying(id, !layer.enabled);
    return;
  }
  delveRoomCtrl.toggleAmbientLayer(id);
  refreshWorkspaceState();
}

function handleDelveAmbientVolume(p: { layerId: string; volume: number }): void {
  const bridge = delveClient.musicBridge;
  if (bridge && delveRoomCtrl.getState().live) {
    void bridge.setVolume(p.volume, p.layerId);
    return;
  }
  delveRoomCtrl.setAmbientLayerVolume(p.layerId, p.volume);
  refreshWorkspaceState();
}

function handleDelveResolve(p: { key: string; resolution: ConflictResolution }): void {
  void delveClient.resolveConflict(p.key, p.resolution);
}

function loadSceneIntoCanvas(
  scene: SceneDocument,
  options: Parameters<VttCanvasEngine['loadScene']>[1] = {},
): void {
  const engine = engineRef.value;
  if (!engine) return;
  importedScenesById.set(scene.id, scene);
  currentSceneRef.value = scene;
  engine.loadScene(scene, options);
  shareSceneWithPlayers(scene);
  sceneNavCtrl.registerScene(scene);
  sceneNavCtrl.activateScene(scene.id);
  syncSceneControls(scene);
  rebuildSearchIndex();
  refreshWorkspaceState();
}

/** Toolbar state (levels, darkness, fog, grid) of the scene now on the canvas. */
function syncSceneControls(scene: SceneDocument): void {
  const engine = engineRef.value;
  if (!engine) return;
  levels.value = engine.levels.getLevels();
  activeLevelId.value = engine.levels.getActiveLevel()?.id ?? 'all';
  darknessPct.value = Math.round(scene.darkness * 100);
  fogEnabled.value = scene.fogExploration;
  sharedFog.value = scene.sharedFog;
  gridType.value = scene.grid.type;
  diagnostics.value = engine.getDiagnostics();
}

/**
 * The scene on the GM's canvas becomes the one players see: it is marked active in the session (and
 * the previous one inactive), with the canvas's current token positions and door states.
 */
function shareSceneWithPlayers(scene: SceneDocument): void {
  const host = hostSessionRef.value;
  if (!host) return;
  for (const other of host.state.listDocuments('Scene')) {
    if (other.id !== scene.id && other.active) {
      host.state.upsertDocument('Scene', { ...other, active: false });
    }
  }
  host.state.upsertDocument('Scene', { ...sceneAsOnCanvas(scene), active: true });
  canvasBridge?.resync();
}

/** The scene document with what changed on the canvas since it was loaded (moves, doors). */
function sceneAsOnCanvas(scene: SceneDocument): SceneDocument {
  const engine = engineRef.value;
  // Only the scene the canvas has loaded carries canvas state (an empty canvas has no walls).
  if (!engine || currentSceneRef.value?.id !== scene.id) return scene;
  return {
    ...scene,
    tokens: scene.tokens.map((t) => engine.tokens.getToken(t.id) ?? t),
    walls: engine.getWalls(),
  };
}

/** A player's canvas shows the scene the GM shares (already without GM secrets). */
function showSessionScene(scene: SceneDocument): void {
  const engine = engineRef.value;
  if (!engine) return;
  // The session's stored document is shared with its later versions: the UI gets its own copy.
  const copy = structuredClone(scene);
  currentSceneRef.value = copy;
  engine.loadScene(copy);
  syncSceneControls(copy);
}

async function handleInstallSamplePlugin(): Promise<void> {
  sdkErrorMsg.value = '';
  const samplePlugin: DelvePlugin = {
    manifest: {
      id: 'sample-blessing-roller',
      name: 'Благословение и Атмосфера (Тестовый модуль)',
      version: '1.0.0',
      kind: 'module',
      author: 'Delve Community',
      description:
        'Добавляет кнопку быстрого броска Благословения (+1d4) на верхнюю панель без перезапуска.',
      minCoreVersion: '0.9.0',
      entry: 'index.js',
      permissions: ['ui', 'chat'],
      dependencies: {},
      conflicts: [],
      languages: [],
    },
    activate(ctx) {
      ctx.registerI18n('ru', {
        sampleBlessing: { toast: 'Благословение применено!' },
      });
      ctx.registerSetting({
        key: 'bonusDie',
        name: 'Кость благословения',
        scope: 'world',
        type: 'string',
        default: '1d4',
      });
      ctx.registerToolbarTool({
        id: 'sample-blessing-btn',
        label: '+1d4',
        icon: 'sparkles',
        group: 'custom',
        onActivate: () => {
          const die = ctx.getSetting<string>('bonusDie') || '1d4';
          void handleSendChat(`/r ${die} # Благословение (SDK модуль)`);
        },
      });
    },
  };

  pluginManager.installPlugin(samplePlugin, 'catalog');
  await pluginManager.enablePlugin(samplePlugin.manifest.id, LOCAL_WORLD_ID);
  sdkStatusMsg.value = `Модуль «${samplePlugin.manifest.name}» установлен и включён без перезапуска!`;
  showToast('Тестовый модуль SDK активирован');
}

async function handleTogglePlugin(payload: { id: string; enable: boolean }): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  try {
    if (payload.enable) {
      await pluginManager.enablePlugin(payload.id, LOCAL_WORLD_ID);
      sdkStatusMsg.value = `Модуль "${payload.id}" включён без перезапуска.`;
    } else {
      await pluginManager.disablePlugin(payload.id, LOCAL_WORLD_ID);
      sdkStatusMsg.value = `Модуль "${payload.id}" выключен, все ресурсы очищены.`;
    }
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка переключения модуля.';
  }
}

async function handleUninstallPlugin(id: string): Promise<void> {
  sdkErrorMsg.value = '';
  await pluginManager.uninstallPlugin(id);
  sdkStatusMsg.value = `Модуль "${id}" удалён.`;
}

async function handleInstallZipPlugin(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const rec = await pluginManager.installFromZip(bytes);
    await pluginManager.enablePlugin(rec.manifest.id, LOCAL_WORLD_ID);
    sdkStatusMsg.value = `ZIP-модуль «${rec.manifest.name}» (${rec.manifest.version}) установлен и включён.`;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка установки ZIP-модуля.';
  }
}

async function handleImportSampleUvtt(): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  try {
    const result = await importUvttScene(createSampleUvttPayload(), {
      name: 'Крипта Древних (.dd2vtt)',
      storage: localWorldStorage,
      animateLights: true,
    });
    loadSceneIntoCanvas(result.scene);
    lastImportReport.value = {
      title: `UVTT: ${result.scene.name}`,
      kind: 'uvtt',
      details: `Стены: ${result.stats.wallCount}, объекты: ${result.stats.objectWallCount}, двери/порталы: ${result.stats.portalCount}, свет: ${result.stats.lightCount}, сетка: ${result.scene.grid.size}px.`,
      durationMs: result.stats.durationMs,
      warnings: result.warnings,
    };
    sdkStatusMsg.value = `Карта .dd2vtt импортирована за ${result.stats.durationMs} мс и загружена на стол!`;
    showToast(`Импортирована сцена «${result.scene.name}»`);
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка импорта .dd2vtt.';
  }
}

async function handleImportUvttFile(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  try {
    const text = await file.text();
    const baseName = file.name.replace(/\.(dd2vtt|uvtt|json)$/i, '');
    const result = await importUvttScene(text, {
      name: baseName,
      storage: localWorldStorage,
      animateLights: false,
    });
    loadSceneIntoCanvas(result.scene);
    lastImportReport.value = {
      title: `UVTT: ${result.scene.name}`,
      kind: 'uvtt',
      details: `Стены: ${result.stats.wallCount}, объекты: ${result.stats.objectWallCount}, порталы: ${result.stats.portalCount}, свет: ${result.stats.lightCount}.`,
      durationMs: result.stats.durationMs,
      warnings: result.warnings,
    };
    sdkStatusMsg.value = `Файл ${file.name} импортирован за ${result.stats.durationMs} мс.`;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка разбора файла .dd2vtt/.uvtt.';
  }
}

async function handleImportFoundryFile(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  const started = performance.now();
  try {
    const text = await file.text();
    const res = autoImportFoundryJson(text);
    const durationMs = Math.round((performance.now() - started) * 100) / 100;

    if (res.documentType === 'Scene') {
      loadSceneIntoCanvas(res.document);
    } else if (res.documentType === 'JournalEntry') {
      journalCtrl.loadEntry(res.document);
      rebuildSearchIndex();
      refreshWorkspaceState();
    } else if (res.documentType === 'RollTable') {
      tableCtrl.loadTable(res.document);
      rebuildSearchIndex();
      refreshWorkspaceState();
    } else if (res.documentType === 'Playlist') {
      audioCtrl.loadPlaylist(res.document);
      refreshWorkspaceState();
    }

    lastImportReport.value = {
      title: `Foundry ${res.documentType}: ${res.document.name}`,
      kind: 'foundry',
      details: `Документ типа ${res.documentType} успешно сконвертирован в формат Delve.`,
      durationMs,
      warnings: res.warnings,
    };
    sdkStatusMsg.value = `Foundry ${res.documentType} «${res.document.name}» импортирован за ${durationMs} мс.`;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка импорта Foundry JSON.';
  }
}

async function syncCurrentWorkspaceToStorage(): Promise<void> {
  // A player in someone else's game sees the GM's scene: it is not part of their own world.
  if (props.mode === 'player' || (clientSessionRef.value && !hostSessionRef.value)) return;
  if (props.devDemo) return;
  // Keep fields owned by other subsystems (game time bound to the Delve calendar, Delve ids, world config).
  const stored = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'World', LOCAL_WORLD_ID);
  const base = stored ?? props.world;
  const now = Date.now();
  const worldDoc: WorldDocument = {
    ...base,
    id: LOCAL_WORLD_ID,
    coreVersion: SDK_PACKAGE_VERSION,
    activeSceneId: currentSceneRef.value?.id ?? base.activeSceneId,
    activeModules: pluginManager.getWorldEnabledPluginIds(LOCAL_WORLD_ID),
    worldTime: worldTimeSec.value || base.worldTime,
    delveWorldId: delveState.value.boundWorldId ?? base.delveWorldId ?? null,
    delveRoomId: delveState.value.boundRoomId ?? base.delveRoomId ?? null,
    lastPlayedAt: now,
    updatedAt: now,
  };
  await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'World', worldDoc);
  // The Delve sync writes journals and scenes straight into storage: never overwrite a newer stored
  // copy with the UI's older one (the next scan would push the stale text back to the wiki).
  const scenes = new Map(importedScenesById);
  if (currentSceneRef.value) {
    scenes.set(currentSceneRef.value.id, {
      ...sceneAsOnCanvas(currentSceneRef.value),
      updatedAt: now,
    });
  }
  for (const sc of scenes.values()) {
    const prev = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'Scene', sc.id);
    if (prev && prev.updatedAt > sc.updatedAt) continue;
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Scene', sc);
  }
  for (const j of journalCtrl.listEntries()) {
    const prev = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'JournalEntry', j.id);
    if (prev && prev.updatedAt > j.updatedAt) {
      journalCtrl.loadEntry(prev);
      continue;
    }
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'JournalEntry', j);
  }
  for (const t of tableCtrl.listTables()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'RollTable', t);
  }
  for (const pl of audioCtrl.listPlaylists()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Playlist', pl);
  }
}

async function handleExportWorldBackup(): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  const started = performance.now();
  try {
    await syncCurrentWorkspaceToStorage();
    const res = await exportWorldBackupZip(localWorldStorage, LOCAL_WORLD_ID, {
      coreVersion: SDK_PACKAGE_VERSION,
    });
    const blobBytes = new Uint8Array(res.bytes.byteLength);
    blobBytes.set(res.bytes);
    const blob = new Blob([blobBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.filename;
    a.click();
    URL.revokeObjectURL(url);

    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    lastImportReport.value = {
      title: `Экспорт: ${res.filename}`,
      kind: 'backup',
      details: `Документов: ${res.manifest.documentCount}, ассетов: ${res.manifest.assetCount}, размер архива: ${(res.bytes.byteLength / 1024).toFixed(1)} КБ.`,
      durationMs,
      warnings: [],
    };
    sdkStatusMsg.value = `Бэкап ${res.filename} успешно сформирован (${res.manifest.documentCount} док., ${res.manifest.assetCount} ассет.).`;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : 'Ошибка экспорта мира.';
  }
}

async function handleImportWorldBackup(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  sdkStatusMsg.value = '';
  const started = performance.now();
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await importWorldBackupZip(localWorldStorage, bytes, {
      overwrite: true,
      targetWorldId: LOCAL_WORLD_ID,
    });

    const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
    for (const sc of scenes) {
      importedScenesById.set(sc.id, sc);
      sceneNavCtrl.registerScene(sc);
    }
    if (scenes.length > 0) {
      loadSceneIntoCanvas(scenes[0]!);
    }
    const journals = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry');
    for (const j of journals) journalCtrl.loadEntry(j);
    const tables = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'RollTable');
    for (const t of tables) tableCtrl.loadTable(t);
    const playlists = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Playlist');
    for (const pl of playlists) audioCtrl.loadPlaylist(pl);

    rebuildSearchIndex();
    refreshWorkspaceState();
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    sdkStatusMsg.value = `Мир восстановлен из ${file.name}: ${result.documentsImported} док., ${result.assetsImported} ассет. (${durationMs} мс).`;
  } catch (err) {
    sdkErrorMsg.value =
      err instanceof Error ? err.message : 'Ошибка восстановления .delveworld.zip.';
  }
}

function refreshWorkspaceState(): void {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  sceneNavItems.value = sceneNavCtrl.getNavBarItems(isGm.value);
  gamePaused.value = pauseCtrl.isPaused();
  chatMessages.value = chatCtrl.getMessagesForUser(viewer);
  combatsList.value = combatCtrl.listCombats();
  activeCombat.value = combatCtrl.getActiveCombat();
  journalsList.value = journalCtrl.listEntries(viewer);
  tablesList.value = tableCtrl.listTables();
  cardStacksList.value = cardsCtrl.listStacks();
  foldersList.value = folderMgr.listFolders();
  packsList.value = searchIdx.listPacks();
  playlistsList.value = audioCtrl.listPlaylists();
  audioMixer.value = audioCtrl.getMixerState();
  delveRoomState.value = delveRoomCtrl.getState();
  hotbarPage.value = hotbarMgr.getPage();
  hotbarSlots.value = hotbarMgr.getCurrentPageSlots();
  managedWindows.value = windowMgr.listWindows();
  quickInsertTotal.value = searchIdx.size();
}

function rebuildSearchIndex(): void {
  searchIdx.clear();
  for (const s of sceneNavCtrl.getNavBarItems(true)) {
    searchIdx.upsert({
      id: s.id,
      documentType: 'Scene',
      name: s.name,
      subtitle: s.active ? 'Активная сцена' : 'Сцена мира',
      source: 'world',
    });
  }
  for (const j of journalCtrl.listEntries()) {
    searchIdx.upsert({
      id: j.id,
      documentType: 'JournalEntry',
      name: j.name,
      subtitle: `${j.pages.length} стр.`,
      body: j.pages.map((p) => (p.type === 'text' ? p.content : p.name)).join(' '),
      source: 'world',
    });
  }
  for (const t of tableCtrl.listTables()) {
    searchIdx.upsert({
      id: t.id,
      documentType: 'RollTable',
      name: t.name,
      subtitle: t.formula,
      source: 'world',
    });
  }
  for (const c of cardsCtrl.listStacks()) {
    searchIdx.upsert({
      id: c.id,
      documentType: 'Cards',
      name: c.name,
      subtitle: `${c.type} · ${c.cards.length} карт`,
      source: 'world',
    });
  }
  for (const m of macroCtrl.listMacros()) {
    searchIdx.upsert({
      id: m.id,
      documentType: 'Macro',
      name: m.name,
      subtitle: m.type,
      source: 'world',
    });
  }
  // Sample bilingual compendium entries for immediate Ctrl+K verification
  const sampleCompendium = [
    {
      id: 'cmp_fireball',
      documentType: 'Item',
      name: 'Огненный шар',
      altName: 'Fireball',
      subtitle: 'Заклинание 3 ранга',
      tags: ['огонь', 'заклинание'],
    },
    {
      id: 'cmp_heal',
      documentType: 'Item',
      name: 'Исцеление',
      altName: 'Heal',
      subtitle: 'Заклинание 1 ранга',
      tags: ['лечение', 'заклинание'],
    },
    {
      id: 'cmp_goblin',
      documentType: 'Actor',
      name: 'Гоблин-воин',
      altName: 'Goblin Warrior',
      subtitle: 'Существо -1',
      tags: ['гоблин', 'гуманоид'],
    },
    {
      id: 'cmp_dragon',
      documentType: 'Actor',
      name: 'Красный дракон',
      altName: 'Red Dragon',
      subtitle: 'Существо 14',
      tags: ['дракон', 'огонь'],
    },
    {
      id: 'cmp_potion',
      documentType: 'Item',
      name: 'Зелье исцеления (малое)',
      altName: 'Minor Healing Potion',
      subtitle: 'Расходник',
      tags: ['зелье', 'лечение'],
    },
  ];
  for (const item of sampleCompendium) {
    searchIdx.upsert({
      ...item,
      source: 'compendium',
      packId: 'delve-core-pack',
    });
  }
  quickInsertTotal.value = searchIdx.size();
}

function seedPhase6World(): void {
  const tavernDemo = createMultiStoryTavernScene();
  const citadelDemo = createBenchmark8kScene(50);
  sceneNavCtrl.registerScene({ ...tavernDemo.scene, active: true, navigation: true, navOrder: 1 });
  sceneNavCtrl.registerScene({
    ...citadelDemo.scene,
    active: false,
    navigation: true,
    navOrder: 2,
  });
  sceneIdToDemoKind.set(tavernDemo.scene.id, 'tavern');
  sceneIdToDemoKind.set(citadelDemo.scene.id, 'citadel8k');

  // Combat encounter
  const encounter = combatCtrl.createCombat({ sceneId: tavernDemo.scene.id, activate: true });
  combatCtrl.addCombatant(encounter.id, { name: 'Элара (Рейнджер)', initiative: 19, isNpc: false });
  combatCtrl.addCombatant(encounter.id, { name: 'Капитан стражи', initiative: 15, isNpc: true });
  combatCtrl.addCombatant(encounter.id, {
    name: 'Тёмный лазутчик',
    initiative: 12,
    isNpc: true,
    hidden: true,
  });
  combatCtrl.startCombat(encounter.id);

  combatCtrl.on('onTurnStart', (ev) => {
    if (ev.combatant) {
      showToast(`Раунд ${ev.round}: ход ${ev.combatant.name}`);
    }
  });

  // Folders & Compendium Pack
  const loreFolder = folderMgr.createFolder({
    id: 'demo-folder-lore',
    name: 'Сюжет и Локации',
    type: 'JournalEntry',
    color: '#c9b07a',
  });
  folderMgr.createFolder({
    id: 'demo-folder-events',
    name: 'Случайные события',
    type: 'RollTable',
    color: '#5fa8d3',
  });
  searchIdx.registerPack(
    createDocument('CompendiumPack', {
      id: 'delve-core-pack',
      label: 'Базовый компендиум Delve (RU+EN)',
      documentType: 'Item',
      entryCount: 5,
      locked: true,
    }),
  );

  // Multi-page Journal with TipTap HTML, secrets, inline rolls, @Check, @Damage, @mention
  // Fixed ids: the desktop keeps the world in SQLite, so each launch must update — not duplicate — the demo.
  const mainJournal = journalCtrl.createEntry({
    id: 'demo-journal-tavern-chronicle',
    name: 'Хроники таверны «У Трёх Огней»',
    folder: loreFolder.id,
    ownership: { default: OWNERSHIP_LEVELS.OBSERVER, users: {} },
    pages: [
      createDocument('JournalPage', {
        type: 'text',
        name: 'Слухи в зале',
        content:
          '<p>Трактирщик @Борис шепчет о странных звуках в подвале. Проверка @Check[type:perception|dc:18]{Внимание КС 18}. Если ловушка сработает: @Damage[2d6+3]{Колющий урон} или бросок [[/r 1d20+6]].</p><section class="secret"><strong>Секрет ГМ:</strong> За бочками скрыт проход в катакомбы культистов!</section>',
      }),
      createDocument('JournalPage', {
        type: 'text',
        name: 'Подвал и сокровища',
        title: { show: true, level: 2 },
        content:
          '<p>В старом сундуке хранятся серебряные кубки и записка с печатью @UUID[JournalEntry.secret]{Тайного ордена}.</p>',
      }),
    ],
  });
  journalCtrl.onShowToPlayers((ev) => {
    windowMgr.open({
      id: `handout:${ev.entryId}`,
      title: `Материал для игроков: ${ev.entryName}`,
      kind: 'handout',
      payloadId: ev.entryId,
    });
    refreshWorkspaceState();
  });

  // Nested RollTables
  const treasureTable = tableCtrl.createTable({
    id: 'demo-table-treasure',
    name: 'Тайник с сокровищами',
    formula: '1d4',
    results: [
      { text: 'Зелье исцеления (2d8+5 HP)', weight: 2 },
      { text: 'Кошель с 35 золотыми', weight: 1 },
      { text: 'Руна усиления +1', weight: 1 },
    ],
  });
  tableCtrl.createTable({
    id: 'demo-table-tavern-events',
    name: 'События в таверне',
    replacement: false,
    results: [
      { text: 'Завязывается шумная драка у камина!', weight: 1 },
      { text: 'Таинственный курьер передаёт письмо героям', weight: 1 },
      {
        type: 'document',
        text: 'Находка тайника (вложенная таблица)',
        documentCollection: 'RollTable',
        documentId: treasureTable.id,
        weight: 1,
      },
    ],
  });

  // Cards: Hero Points Deck + Player Hand + Discard Pile
  const heroDeck = cardsCtrl.createPresetDeck('hero-points');
  const playerHand = cardsCtrl.createStack({ name: 'Рука игрока', type: 'hand' });
  cardsCtrl.createStack({ name: 'Сброс', type: 'pile' });
  cardsCtrl.shuffle(heroDeck.id);
  cardsCtrl.deal(heroDeck.id, [playerHand.id], 2);

  // Macros & Hotbar slots 1..3
  const mAttack = macroCtrl.createMacro({
    name: 'Удар клинком',
    type: 'chat',
    command: '/r 1d20+9 # Удар клинком\n/r 2d8+4 # Рубящий урон',
  });
  const mPerception = macroCtrl.createVisualMacro({
    name: 'Осмотр',
    steps: [
      { kind: 'roll', formula: '1d20+7', flavor: 'Внимание' },
      { kind: 'notify', message: 'Проверка внимания выполнена' },
    ],
  });
  const mBuff = macroCtrl.createMacro({
    name: 'Боевой клич',
    type: 'script',
    command:
      'await api.chat("/ic Вперёд, к победе! [[/r 1d4]] вдохновения"); api.notify("Клич прозвучал!");',
  });
  hotbarMgr.bindSlot(1, { kind: 'macro', targetId: mAttack.id, label: mAttack.name });
  hotbarMgr.bindSlot(2, { kind: 'macro', targetId: mPerception.id, label: mPerception.name });
  hotbarMgr.bindSlot(3, { kind: 'macro', targetId: mBuff.id, label: mBuff.name });
  hotbarMgr.bindSlot(4, { kind: 'journal', targetId: mainJournal.id, label: 'Слухи' });

  // Audio Playlists + Native Delve Music Room
  audioCtrl.createPlaylist({
    id: 'demo-playlist-battle',
    name: 'Боевая музыка',
    channel: 'music',
    mode: 'sequential',
    sounds: [
      { name: 'Схватка на мосту', path: 'audio/bridge-clash.ogg' },
      { name: 'Тени подземелья', path: 'audio/dungeon-shadows.ogg' },
    ],
  });
  delveRoomCtrl.bindRoom('delve_room_tavern', 'Таверна «У Трёх Огней»', [
    {
      id: 'yt1',
      videoId: 'dQw4w9WgXcQ',
      title: 'Medieval Tavern Ambience & Lute',
      durationSec: 212,
    },
    { id: 'yt2', videoId: 'jfKfPfyJRdk', title: 'Midnight Rain over Stone Keep', durationSec: 264 },
  ]);
  delveRoomCtrl.toggleAmbientLayer('hearth', true);

  // Chat welcome & card action handler
  chatCtrl.onBubble((b) => {
    activeBubbles.value = [...activeBubbles.value, b];
    setTimeout(
      () => {
        activeBubbles.value = activeBubbles.value.filter((item) => item !== b);
      },
      Math.max(2500, b.expiresAt - b.createdAt),
    );
  });
  chatCtrl.registerCardAction('applyDamage', (p) =>
    showToast(`Применён урон: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyHalfDamage', (p) =>
    showToast(`Половина урона: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyDoubleDamage', (p) =>
    showToast(`Двойной урон: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyHealing', (p) => showToast(`Исцеление: +${p.amount ?? 0} HP`));

  chatCtrl.postInput('Добро пожаловать в Delve Tabletop Hub! Попробуйте /r 1d20+5 или Ctrl+K.', {
    author: { id: viewerUserId.value, name: 'Система', role: USER_ROLES.GM },
  });

  rebuildSearchIndex();
  refreshWorkspaceState();
}

function handleSendChat(raw: string): void {
  const author = {
    id: viewerUserId.value,
    name: isGm.value ? 'Мастер' : 'Игрок',
    role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
  };
  const res = chatCtrl.postInput(raw, {
    author,
    defaultRollMode: chatRollMode.value,
    speaker: {
      scene: currentSceneRef.value?.id ?? null,
      token: currentSceneRef.value?.tokens[0]?.id ?? null,
      alias: author.name,
    },
  });
  if (res.command.kind === 'macro' && res.command.macroName) {
    const found = macroCtrl.findByName(res.command.macroName);
    if (found) void executeMacroById(found.id);
    else showToast(`Макрос «${res.command.macroName}» не найден`);
  }
  if (res.message && res.message.rolls.length > 0 && !res.message.blindRedacted) {
    launch3dDiceFromChatRoll(res.message);
  }
  refreshWorkspaceState();
}

function mapFacesToDice3dType(faces: unknown): Dice3dType {
  if (faces === 'F') return 'dF';
  const n = Number(faces);
  if (n === 4) return 'd4';
  if (n === 6) return 'd6';
  if (n === 8) return 'd8';
  if (n === 10) return 'd10';
  if (n === 12) return 'd12';
  if (n === 100) return 'd100';
  return 'd20';
}

function launch3dDiceFromChatRoll(msg: ChatMessageDocument): void {
  const specs: DiceRollSpec[] = [];
  for (const rollObj of msg.rolls) {
    const terms = Array.isArray(rollObj['terms'])
      ? (rollObj['terms'] as Record<string, unknown>[])
      : [];
    for (const term of terms) {
      if (term['kind'] !== 'die') continue;
      const dType = mapFacesToDice3dType(term['faces']);
      const results = Array.isArray(term['results'])
        ? (term['results'] as Record<string, unknown>[])
        : [];
      for (const r of results) {
        const val = Number(r['value']);
        if (Number.isFinite(val)) {
          specs.push({ type: dType, targetValue: val, theme: diceTheme.value });
        }
      }
    }
  }
  if (specs.length > 0) {
    dice3dRef.value?.rollDice(specs.slice(0, 12));
  }
}

function syncSelectedTokenHud(): void {
  selectedTokenDetail.value = engineRef.value?.getSelectedTokenDetail() ?? null;
}

function handleActionHudTrigger(act: HudCombatAction): void {
  const detail = selectedTokenDetail.value;
  if (!detail) return;
  const fromId = detail.document.id;

  // 1. Cryptographic roll + Chat card + 3D Dice Tray
  handleSendChat(`/r ${act.formula} # ${act.label}`);
  let dmgTotal = 0;
  if (act.damageFormula) {
    const dmgRes = chatCtrl.postInput(`/r ${act.damageFormula} # Урон: ${act.label}`, {
      author: {
        id: viewerUserId.value,
        name: detail.document.name,
        role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
      },
      defaultRollMode: chatRollMode.value,
    });
    if (dmgRes.message) {
      dmgTotal = Number(dmgRes.message.rolls[0]?.['total'] ?? 0);
      launch3dDiceFromChatRoll(dmgRes.message);
    }
    refreshWorkspaceState();
  } else if (act.hpSign) {
    const last = chatMessages.value[chatMessages.value.length - 1];
    dmgTotal = Number(last?.rolls[0]?.['total'] ?? 8);
  }

  // 2. Declarative VFX to target + Dynamic Token Ring impact flash + HP update!
  const all = engineRef.value?.tokens.getVisibleTokensSorted() ?? [];
  const targetState =
    act.effect === 'heal' || act.effect === 'shield'
      ? (engineRef.value?.tokens.getVisualState(fromId) ?? null)
      : (all.find((t) => t.targets.length > 0 && t.id !== fromId) ??
        all.find((t) => t.id !== fromId) ??
        null);

  engineRef.value?.playEffectBetweenTokens({
    fromTokenId: fromId,
    toTokenId: targetState?.id ?? fromId,
    effect: act.effect,
    mode: act.mode,
    impactFlash: act.impactFlash,
    onImpact: () => {
      if (targetState && act.hpSign && dmgTotal > 0) {
        engineRef.value?.adjustTokenHp(targetState.id, act.hpSign * dmgTotal);
        syncSelectedTokenHud();
      }
    },
  });
}

function handleToggleHudAura(): void {
  const detail = selectedTokenDetail.value;
  if (!detail) return;
  engineRef.value?.toggleTokenAura(detail.document.id, {
    id: 'aura_courage',
    name: 'Аура храбрости',
    radius: 15,
    color: '#c9b07a',
    opacity: 0.22,
    borderStyle: 'runes',
    visibility: 'all',
    wallsBlock: true,
    systemSlug: 'aura-courage',
  });
  syncSelectedTokenHud();
}

function handleUpdateHudRing(patch: {
  enabled: boolean;
  style: RingStylePreset;
  ringColor: string;
  backgroundColor: string;
  subjectScale: number;
  effects: number;
}): void {
  const detail = selectedTokenDetail.value;
  if (!detail) return;
  engineRef.value?.updateTokenRing(detail.document.id, patch);
  syncSelectedTokenHud();
}

async function executeMacroById(macroId: string): Promise<void> {
  const res = await macroCtrl.execute(macroId, {
    userId: viewerUserId.value,
    sceneId: currentSceneRef.value?.id ?? null,
    chat: (txt) => handleSendChat(txt),
    roll: (formula, flavor) => {
      const posted = chatCtrl.postInput(`/r ${formula}${flavor ? ` # ${flavor}` : ''}`, {
        author: {
          id: viewerUserId.value,
          name: isGm.value ? 'Мастер' : 'Игрок',
          role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
        },
        defaultRollMode: chatRollMode.value,
      });
      refreshWorkspaceState();
      return Number(posted.message?.rolls[0]?.['total'] ?? 0);
    },
    notify: (msg) => showToast(msg),
    drawTable: (tableId) => handleRollTable(tableId),
    togglePause: (p) => {
      if (p !== undefined) pauseCtrl.setPaused(p, viewerUserId.value, isGm.value);
      else pauseCtrl.toggle(viewerUserId.value, isGm.value);
      refreshWorkspaceState();
    },
  });
  if (!res.ok && res.error) {
    showToast(`Ошибка макроса: ${res.error}`);
  }
}

function handleActivateHotbarSlot(slot: number): void {
  const binding = hotbarMgr.getSlot(slot);
  if (!binding) return;
  if (binding.kind === 'macro') {
    void executeMacroById(binding.targetId);
  } else if (binding.kind === 'rollTable') {
    handleRollTable(binding.targetId);
  } else if (binding.kind === 'journal') {
    handlePopoutJournal(binding.targetId);
  }
}

function handleRollTable(tableId: string): void {
  const outcome = tableCtrl.draw(tableId);
  if (outcome.exhausted) {
    showToast(`Таблица «${outcome.tableName}» исчерпана — сбросьте результаты`);
    return;
  }
  const summary = outcome.items.map((i) => i.result.text).join(' → ');
  chatCtrl.postInput(`Таблица «${outcome.tableName}» (${outcome.roll.total}): ${summary}`, {
    author: {
      id: viewerUserId.value,
      name: isGm.value ? 'Мастер' : 'Игрок',
      role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
  });
  refreshWorkspaceState();
}

function handlePopoutJournal(entryId: string): void {
  const entry = journalCtrl.getEntry(entryId, {
    id: viewerUserId.value,
    role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
  });
  if (!entry) return;
  windowMgr.open({
    id: `journal:${entry.id}`,
    title: entry.name,
    kind: 'journal',
    payloadId: entry.id,
  });
  refreshWorkspaceState();
}

function handleQuickInsertQuery(payload: { text: string; documentType: string | null }): void {
  const t0 = performance.now();
  quickInsertResults.value = searchIdx.search(payload.text, {
    documentTypes: payload.documentType ? [payload.documentType] : undefined,
    limit: 40,
  });
  quickInsertMs.value = performance.now() - t0;
}

function handleQuickInsertSelect(hit: SearchHit): void {
  const e = hit.entry;
  if (e.documentType === 'Scene') {
    handleViewScene(e.id);
  } else if (e.documentType === 'JournalEntry') {
    handlePopoutJournal(e.id);
  } else if (e.documentType === 'RollTable') {
    handleRollTable(e.id);
  } else if (e.documentType === 'Macro') {
    void executeMacroById(e.id);
  } else {
    showToast(`Выбрано: ${e.name} (${e.documentType})`);
  }
}

function handleViewScene(sceneId: string): void {
  sceneNavCtrl.viewScene(sceneId);
  const imported = importedScenesById.get(sceneId);
  if (imported) {
    loadSceneIntoCanvas(imported);
    return;
  }
  const demoKind = sceneIdToDemoKind.get(sceneId);
  if (demoKind && demoKind !== activeDemo.value) {
    loadDemoScene(demoKind);
  }
  refreshWorkspaceState();
}

function handleActivateScene(sceneId: string): void {
  sceneNavCtrl.activateScene(sceneId);
  const imported = importedScenesById.get(sceneId);
  if (imported) {
    loadSceneIntoCanvas(imported);
    showToast(`Сцена «${imported.name}» активирована для всех игроков`);
    return;
  }
  const demoKind = sceneIdToDemoKind.get(sceneId);
  if (demoKind && demoKind !== activeDemo.value) {
    loadDemoScene(demoKind);
  }
  showToast('Сцена активирована для всех игроков');
  refreshWorkspaceState();
}

function handleTogglePause(): void {
  pauseCtrl.toggle(viewerUserId.value, isGm.value);
  refreshWorkspaceState();
}

function handleExportChat(): void {
  const md = chatCtrl.exportLog('markdown');
  void navigator.clipboard?.writeText(md).catch(() => {});
  showToast('Лог чата скопирован в формате Markdown');
}

function createAndBindNewMacro(): void {
  const name = newMacroName.value.trim();
  const cmd = newMacroCommand.value.trim();
  if (!name || !cmd) return;
  const created = macroCtrl.createMacro({ name, type: newMacroType.value, command: cmd });
  // Place in first free slot on active hotbar page
  const pageSlots = hotbarMgr.getCurrentPageSlots();
  const free = pageSlots.find((s) => !s.binding);
  if (free) {
    hotbarMgr.bindSlot(free.slot, { kind: 'macro', targetId: created.id, label: created.name });
  }
  windowMgr.close('macro-editor');
  rebuildSearchIndex();
  refreshWorkspaceState();
  showToast(`Макрос «${created.name}» создан`);
}

function getWindowJournalHtml(entryId?: string): string {
  if (!entryId) return '';
  const entry = journalCtrl.getEntry(entryId, {
    id: viewerUserId.value,
    role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
  });
  if (!entry) return '';
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  return entry.pages
    .map((p) => {
      if (p.type !== 'text') return `<h4>${p.name}</h4>`;
      return `<h4>${p.name}</h4>${enrichJournalHtml(p.content, { viewer }).html}`;
    })
    .join('<hr/>');
}

function onGlobalKeyDown(ev: KeyboardEvent): void {
  const target = ev.target as HTMLElement | null;
  const isTyping =
    target !== null &&
    (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

  const action = hotkeyMgr.resolveAction(ev);
  if (action === 'search.quickInsert') {
    ev.preventDefault();
    quickInsertOpen.value = !quickInsertOpen.value;
    return;
  }
  if (isTyping) return;

  if (action === 'game.pause' && isGm.value) {
    ev.preventDefault();
    handleTogglePause();
    return;
  }
  if (action === 'combat.nextTurn' && activeCombat.value) {
    ev.preventDefault();
    combatCtrl.nextTurn(activeCombat.value.id);
    refreshWorkspaceState();
    return;
  }
  if (action?.startsWith('sidebar.')) {
    ev.preventDefault();
    sidebarCollapsed.value = false;
    sidebarTab.value = action.slice('sidebar.'.length) as SidebarTabId;
    return;
  }
  if (!ev.ctrlKey && !ev.altKey && !ev.metaKey && /^[0-9]$/.test(ev.key)) {
    const binding = hotbarMgr.resolveHotkey(ev.key);
    if (binding) {
      ev.preventDefault();
      handleActivateHotbarSlot(binding.slot);
    }
  }
}

async function loadPersistedWorld(): Promise<void> {
  const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
  for (const sc of scenes) {
    importedScenesById.set(sc.id, sc);
    sceneNavCtrl.registerScene(sc);
  }
  const activeScene =
    scenes.find((s) => s.id === props.world.activeSceneId) ??
    scenes.find((s) => s.active) ??
    scenes[0] ??
    createDocument('Scene', {
      name: props.world.title,
      active: true,
      navigation: true,
      width: 1600,
      height: 1000,
    });
  loadSceneIntoCanvas(activeScene);

  for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry')) {
    journalCtrl.loadEntry(j);
  }
  for (const t of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'RollTable')) {
    tableCtrl.loadTable(t);
  }
  for (const pl of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Playlist')) {
    audioCtrl.loadPlaylist(pl);
  }
  for (const c of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Combat')) {
    const created = combatCtrl.createCombat({ sceneId: c.sceneId, activate: c.active });
    for (const cb of c.combatants) {
      combatCtrl.addCombatant(created.id, {
        name: cb.name,
        initiative: cb.initiative ?? undefined,
        isNpc: cb.isNpc,
        hidden: cb.hidden,
      });
    }
  }

  chatCtrl.onBubble((b) => {
    activeBubbles.value = [...activeBubbles.value, b];
    setTimeout(
      () => {
        activeBubbles.value = activeBubbles.value.filter((item) => item !== b);
      },
      Math.max(2500, b.expiresAt - b.createdAt),
    );
  });
  chatCtrl.registerCardAction('applyDamage', (p) =>
    showToast(`Применён урон: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyHalfDamage', (p) =>
    showToast(`Половина урона: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyDoubleDamage', (p) =>
    showToast(`Двойной урон: −${p.amount ?? 0} HP`),
  );
  chatCtrl.registerCardAction('applyHealing', (p) => showToast(`Исцеление: +${p.amount ?? 0} HP`));

  applyWorldTime(props.world.worldTime ?? 0);
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function attachJoinedPlayerSession(joined: ActivePlayerSession): void {
  const client = joined.controller;
  clientSessionRef.value = client;
  const status = client.getStatus();
  clientConnected.value = true;
  clientRoomCode.value = status.roomCode;
  clientTransport.value = status.transportKind;
  clientRttMs.value = status.rttMs;
  lobbyPlayers.value = status.players;
  availableCharacters.value = status.availableCharacters;
  selectedCharacterId.value = joined.selectedCharacterId;
  assetProgress.value = status.assetProgress;
  isGm.value = false;
  engineRef.value?.setViewerIsGm(false);

  client.state.onRosterChange((players) => {
    lobbyPlayers.value = players;
    availableCharacters.value = client.state.getAvailableCharacters();
  });
  client.assets.onProgress((p) => {
    assetProgress.value = p;
  });

  if (engineRef.value) {
    canvasBridge = bindClientToCanvas({
      client: client.state,
      canvas: engineRef.value,
      showScene: showSessionScene,
    });
  }
  refreshWorkspaceState();
}

let disposed = false;

async function saveAndClose(): Promise<void> {
  if (disposed) return;
  disposed = true;
  try {
    await syncCurrentWorkspaceToStorage();
  } catch (err) {
    console.warn('Delve: save on close failed', err);
  }
  if (autosaveTimer !== null) {
    window.clearInterval(autosaveTimer);
    autosaveTimer = null;
  }
  if (onVisibilitySave) {
    document.removeEventListener('visibilitychange', onVisibilitySave);
    onVisibilitySave = null;
  }
  unlistenWindowClose?.();
  unlistenWindowClose = null;
  stopFileWatch?.();
  stopFileWatch = null;
  unsubPluginChange();
  window.removeEventListener('keydown', onGlobalKeyDown);
  closeActiveSessions();
  delveClient.dispose();
  engineRef.value?.destroy();
  engineRef.value = null;
}

function hasOpenLegacyModal(): boolean {
  return (
    quickInsertOpen.value ||
    lobbyOpen.value ||
    delveSyncOpen.value ||
    sdkModalOpen.value ||
    ruleBuilderOpen.value ||
    managedWindows.value.length > 0
  );
}

function closeTopLegacyModal(): boolean {
  if (quickInsertOpen.value) {
    quickInsertOpen.value = false;
    return true;
  }
  if (ruleBuilderOpen.value) {
    ruleBuilderOpen.value = false;
    return true;
  }
  if (sdkModalOpen.value) {
    sdkModalOpen.value = false;
    return true;
  }
  if (delveSyncOpen.value) {
    delveSyncOpen.value = false;
    return true;
  }
  if (lobbyOpen.value) {
    lobbyOpen.value = false;
    return true;
  }
  if (managedWindows.value.length > 0) {
    const top = managedWindows.value[managedWindows.value.length - 1]!;
    windowMgr.close(top.id);
    refreshWorkspaceState();
    return true;
  }
  return false;
}

defineExpose({
  saveAndClose,
  openHostSession,
  closeActiveSessions,
  setPerformanceProfile: onProfileChange,
  hasOpenLegacyModal,
  closeTopLegacyModal,
  hostInfo,
  lanUrls,
  lobbyPlayers,
  lobbyBusy,
  lobbyError,
});

onMounted(async () => {
  if (!canvasHost.value) return;

  const engine = markRaw(
    new VttCanvasEngine({
      container: canvasHost.value,
      initialProfile: profile.value,
      isGm: isGm.value,
      onDiagnostics: (stats) => {
        diagnostics.value = stats;
      },
      onGridCalibrated: (res: CalibrationResult) => {
        toolMode.value = 'select';
        showToast(`Сетка откалибрована: ${res.size}px`);
      },
      onNoteHover: (preview) => {
        hoveredNote.value = preview;
      },
      onRegionNotification: (msg) => {
        showToast(msg);
      },
      onSelectionChange: () => {
        syncSelectedTokenHud();
      },
    }),
  );
  engineRef.value = engine;
  engine.setUsePathfinding(usePathfinding.value);

  await localWorldStorage.open();
  await engine.init();

  if (props.mode === 'player' && props.playerSession) {
    attachJoinedPlayerSession(props.playerSession);
  } else if (props.devDemo) {
    loadDemoScene(props.devDemo);
    seedPhase6World();
  } else {
    await loadPersistedWorld();
  }

  syncPluginState();
  if (props.mode !== 'player') {
    void delveClient.init().then(async () => {
      if (props.world.delveWorldId && delveClient.state.user && !delveClient.state.boundWorldId) {
        await delveClient.bindWorld(props.world.delveWorldId).catch(() => undefined);
      }
      if (props.world.delveRoomId && delveClient.state.user && !delveClient.state.boundRoomId) {
        await delveClient.bindRoom(props.world.delveRoomId).catch(() => undefined);
      }
    });
  }
  window.addEventListener('keydown', onGlobalKeyDown);
  const desktop = desktopRuntime();
  if (desktop) void initDesktopFeatures(desktop);
});

onUnmounted(() => {
  void saveAndClose();
});
</script>

<template>
  <div class="vtt-shell">
    <header class="vtt-toolbar">
      <div class="brand">
        <button
          type="button"
          class="logo-menu-btn"
          title="Игровое меню (Esc)"
          @click="emit('openGameMenu')"
        >
          <DuiLogo :size="24" />
        </button>
        <strong>{{ world.title }}</strong>
        <DuiBadge v-if="mode === 'trial'" tone="warning" size="sm">Пробный режим</DuiBadge>
        <select
          v-if="devDemo"
          :value="activeDemo"
          :disabled="clientConnected"
          title="Технические демо-сцены"
          @change="
            loadDemoScene(($event.target as HTMLSelectElement).value as 'tavern' | 'citadel8k')
          "
        >
          <option value="tavern">Таверна (2 этажа · Levels · Regions)</option>
          <option value="citadel8k">Цитадель 8K (50 токенов · Туман)</option>
        </select>
        <button
          v-if="desktopUpdate"
          class="btn update-btn"
          :disabled="desktopUpdateProgress !== null"
          :title="desktopUpdate.notes"
          @click="installDesktopUpdate"
        >
          {{
            desktopUpdateProgress === null
              ? `Обновить до ${desktopUpdate.version}`
              : `Загрузка обновления… ${desktopUpdateProgress}%`
          }}
        </button>
      </div>

      <div class="controls">
        <div class="tool-group">
          <button
            v-for="tool in TOOL_LABELS"
            :key="tool.id"
            class="btn"
            :class="{ active: toolMode === tool.id }"
            @click="onToolChange(tool.id)"
          >
            {{ tool.label }}
          </button>
        </div>

        <label v-if="levels.length > 0" class="control">
          <span>Этаж:</span>
          <select
            :value="activeLevelId"
            @change="onLevelChange(($event.target as HTMLSelectElement).value)"
          >
            <option value="all">Все этажи</option>
            <option v-for="lvl in levels" :key="lvl.id" :value="lvl.id">
              {{ lvl.name }}
            </option>
          </select>
        </label>

        <label v-if="toolMode === 'walls'" class="control">
          <span>Стена:</span>
          <select
            :value="wallPreset"
            @change="
              onWallPresetChange(($event.target as HTMLSelectElement).value as WallPresetType)
            "
          >
            <option v-for="wp in WALL_PRESETS" :key="wp.id" :value="wp.id">
              {{ wp.label }}
            </option>
          </select>
        </label>

        <template v-if="toolMode === 'template'">
          <select
            :value="templateType"
            @change="
              onTemplateTypeChange(
                ($event.target as HTMLSelectElement).value as MeasuredTemplateDocument['t'],
              )
            "
          >
            <option v-for="tpl in TEMPLATE_LABELS" :key="tpl.id" :value="tpl.id">
              {{ tpl.label }}
            </option>
          </select>
          <button class="btn" @click="autoTargetTemplates">Цели по шаблону</button>
        </template>

        <button class="btn" :class="{ active: usePathfinding }" @click="togglePathfinding">
          A* Путь
        </button>

        <label class="control">
          <span>Профиль:</span>
          <select
            :value="profile"
            @change="
              onProfileChange(($event.target as HTMLSelectElement).value as PerformanceProfile)
            "
          >
            <option v-for="p in PERFORMANCE_PROFILES" :key="p" :value="p">
              {{ defaultI18n.t(`performance.${p}`) }}
            </option>
          </select>
        </label>

        <label class="control">
          <span>Сетка:</span>
          <select
            :value="gridType"
            @change="onGridChange(($event.target as HTMLSelectElement).value as GridType)"
          >
            <option v-for="g in GRID_TYPES" :key="g" :value="g">
              {{ GRID_LABELS[g] }}
            </option>
          </select>
        </label>

        <label class="control">
          <span>Тьма {{ darknessPct }}%:</span>
          <input
            type="range"
            min="0"
            max="100"
            :value="darknessPct"
            class="slider"
            @input="onDarknessChange(Number(($event.target as HTMLInputElement).value))"
          />
        </label>

        <button class="btn" :class="{ active: fogEnabled }" @click="toggleFog">Туман</button>
        <button class="btn" @click="resetFog">Сброс</button>
        <button class="btn" @click="fitScene">Вся карта</button>
        <button class="btn" @click="toggleStatusLayout">
          Статусы: {{ statusLayout === 'grid' ? 'Сетка' : 'Радиус' }}
        </button>
        <button class="btn" @click="toggleRole">Вид: {{ isGm ? 'Мастер' : 'Игрок' }}</button>
        <button class="btn" @click="toggleTheme">
          {{ theme === 'dark' ? 'Светлая' : 'Тёмная' }}
        </button>
        <label class="control">
          <span>Кости:</span>
          <select
            :value="diceTheme"
            @change="diceTheme = ($event.target as HTMLSelectElement).value as Dice3dThemeId"
          >
            <option v-for="dt in DICE_3D_THEMES" :key="dt" :value="dt">
              {{ DICE_THEME_PRESETS[dt].label }}
            </option>
          </select>
        </label>

        <button
          v-for="ptool in pluginToolbarTools"
          :key="ptool.id"
          class="btn active"
          :title="`Инструмент SDK-модуля: ${ptool.label}`"
          @click="ptool.onActivate()"
        >
          {{ ptool.label }}
        </button>

        <button
          class="btn"
          :class="{
            active: Boolean(delveState.boundWorldId),
            alert: delveState.conflicts.length > 0,
          }"
          title="Синхронизация с Delve Platform"
          @click="delveSyncOpen = true"
        >
          {{ delveButtonLabel }}
        </button>

        <button
          class="btn"
          :class="{ active: installedPlugins.some((p) => p.active) }"
          @click="sdkModalOpen = true"
        >
          Модули / Импорт
        </button>

        <button
          class="btn"
          :class="{ active: customAutomationRules.length > 0 }"
          @click="ruleBuilderOpen = true"
        >
          Правила ({{ customAutomationRules.length }})
        </button>

        <button
          class="btn"
          :class="{ active: Boolean(hostInfo) || clientConnected }"
          @click="mode !== 'player' ? emit('openInvite') : (lobbyOpen = true)"
        >
          {{ activeSessionLabel }}
        </button>
        <button
          class="btn"
          :class="{ active: showDiagnostics }"
          @click="showDiagnostics = !showDiagnostics"
        >
          Метрики
        </button>
      </div>
    </header>

    <SceneNavBar
      :scenes="sceneNavItems"
      :is-gm="isGm"
      :paused="gamePaused"
      @view-scene="handleViewScene"
      @activate-scene="handleActivateScene"
      @preload-scene="
        (id) => {
          sceneNavCtrl.markPreloaded(id);
          showToast('Ассеты сцены поставлены в предзагрузку');
          refreshWorkspaceState();
        }
      "
      @toggle-pause="handleTogglePause"
      @open-quick-insert="quickInsertOpen = true"
    />

    <div class="vtt-workspace">
      <div class="canvas-wrapper">
        <div ref="canvasHost" class="canvas-stage" />

        <CombatMiniCarousel
          :combat="activeCombat"
          :is-gm="isGm"
          @next-turn="
            if (activeCombat) {
              combatCtrl.nextTurn(activeCombat.id);
              refreshWorkspaceState();
            }
          "
          @prev-turn="
            if (activeCombat) {
              combatCtrl.previousTurn(activeCombat.id);
              refreshWorkspaceState();
            }
          "
          @delay="
            if (activeCombat) {
              combatCtrl.delayTurn(activeCombat.id);
              refreshWorkspaceState();
            }
          "
          @resume-delayed="
            (id) => {
              if (activeCombat) {
                combatCtrl.resumeDelayedTurn(activeCombat.id, id);
                refreshWorkspaceState();
              }
            }
          "
        />

        <div v-if="gamePaused" class="pause-banner">
          <DuiIcon name="pause" :size="18" /> ИГРА НА ПАУЗЕ
        </div>

        <div v-if="activeBubbles.length > 0" class="bubbles-stack">
          <div
            v-for="b in activeBubbles"
            :key="`${b.tokenId}:${b.createdAt}`"
            class="speech-bubble"
          >
            <strong>{{ b.alias }}:</strong> {{ b.text }}
          </div>
        </div>

        <TokenMiniHud
          :token="selectedTokenDetail?.document ?? null"
          :hp="selectedTokenDetail?.hp ?? null"
          :statuses="selectedTokenDetail?.statuses ?? []"
          :targeted="selectedTokenDetail?.targeted ?? false"
          :is-gm="isGm"
          @adjust-hp="
            (delta) => {
              if (selectedTokenDetail) {
                engineRef?.adjustTokenHp(selectedTokenDetail.document.id, delta);
                syncSelectedTokenHud();
              }
            }
          "
          @adjust-elevation="
            (delta) => {
              if (selectedTokenDetail) {
                engineRef?.adjustTokenElevation(selectedTokenDetail.document.id, delta);
                syncSelectedTokenHud();
              }
            }
          "
          @toggle-status="
            (st) => {
              if (selectedTokenDetail) {
                engineRef?.toggleTokenStatus(selectedTokenDetail.document.id, st);
                syncSelectedTokenHud();
              }
            }
          "
          @set-light="
            (preset) => {
              if (selectedTokenDetail) {
                if (preset === 'none') {
                  const doc = engineRef?.tokens.getToken(selectedTokenDetail.document.id);
                  if (doc) {
                    doc.light = { ...doc.light, dim: 0, bright: 0 };
                    engineRef?.tokens.upsertToken(doc);
                  }
                } else {
                  engineRef?.attachTokenLightPreset(selectedTokenDetail.document.id, preset);
                }
                syncSelectedTokenHud();
              }
            }
          "
          @toggle-aura="handleToggleHudAura"
          @toggle-target="
            () => {
              engineRef?.toggleTargetSelected();
              syncSelectedTokenHud();
            }
          "
          @toggle-hidden="
            () => {
              if (selectedTokenDetail) {
                engineRef?.toggleTokenHidden(selectedTokenDetail.document.id);
                syncSelectedTokenHud();
              }
            }
          "
          @update-ring="handleUpdateHudRing"
        />

        <TokenActionHud
          :token-name="selectedTokenDetail?.document.name ?? null"
          @trigger-action="handleActionHudTrigger"
        />

        <Dice3dOverlay
          ref="dice3dRef"
          :profile="profile"
          :theme="diceTheme"
          @sleep-change="(s) => (diceSleeping = s)"
        />

        <HotbarDock
          :page="hotbarPage"
          :total-pages="HOTBAR_PAGES"
          :slots="hotbarSlots"
          @prev-page="
            hotbarMgr.prevPage();
            refreshWorkspaceState();
          "
          @next-page="
            hotbarMgr.nextPage();
            refreshWorkspaceState();
          "
          @activate-slot="handleActivateHotbarSlot"
          @clear-slot="
            (slot) => {
              hotbarMgr.clearSlot(slot);
              refreshWorkspaceState();
            }
          "
          @open-macro-editor="
            windowMgr.open({ id: 'macro-editor', title: 'Редактор макросов', kind: 'macro' });
            refreshWorkspaceState();
          "
        />

        <div v-if="hoveredNote" class="note-preview">
          <strong>{{ hoveredNote.title }}</strong>
          <p v-if="hoveredNote.excerpt">{{ hoveredNote.excerpt }}</p>
        </div>

        <aside v-if="showDiagnostics && diagnostics" class="diag-panel">
          <div class="diag-header">
            <span>Диагностика Canvas</span>
            <span class="status-pill" :class="{ idle: diagnostics.isIdle }">
              {{ diagnostics.isIdle ? 'ПРОСТОЙ (0% GPU)' : 'АКТИВЕН' }}
            </span>
          </div>
          <div class="diag-grid">
            <span>Рендерер</span>
            <strong>
              {{ diagnostics.rendererType.toUpperCase() }} (DPR
              {{ diagnostics.resolution.toFixed(2) }})
            </strong>
            <span>Кадры / сек</span>
            <strong>{{ diagnostics.fps }} FPS (всего: {{ diagnostics.totalRenders }})</strong>
            <span>Время кадра</span>
            <strong>{{ diagnostics.lastFrameDurationMs.toFixed(2) }} мс</strong>
            <span>BVH Worker</span>
            <strong>{{ diagnostics.visibilityComputeMs.toFixed(2) }} мс</strong>
            <span>VRAM тайлов</span>
            <strong>{{ vramMb }} / {{ vramBudgetMb }} МБ</strong>
            <span>Тайлы (вид / кэш)</span>
            <strong>{{ diagnostics.visibleTiles }} / {{ diagnostics.cachedTiles }}</strong>
            <span>Стены / Свет</span>
            <strong>{{ diagnostics.wallCount }} / {{ diagnostics.lightCount }}</strong>
            <span>Туман открыто</span>
            <strong>{{ diagnostics.fogExploredPct }}%</strong>
            <span>3D-кости</span>
            <strong>{{
              diceSleeping ? 'Сон (0% GPU)' : profile === 'eco' ? '2D Эко' : '3D Активны'
            }}</strong>
            <span>Токены / выбр / цели</span>
            <strong>
              {{ diagnostics.tokenCount }} / {{ diagnostics.selectedTokenCount }} /
              {{ diagnostics.targetedTokenCount }}
            </strong>
          </div>
          <p class="diag-hint">
            Ctrl+K — поиск · Space — пауза · 1–0 — Hotbar · Пинг + Shift (ГМ) — перетянуть камеру
          </p>
        </aside>
      </div>

      <RightSidebar
        :collapsed="sidebarCollapsed"
        :active-tab="sidebarTab"
        :is-gm="isGm"
        :viewer-user-id="viewerUserId"
        :messages="chatMessages"
        :roll-mode="chatRollMode"
        :combats="combatsList"
        :active-combat="activeCombat"
        :journals="journalsList"
        :tables="tablesList"
        :card-stacks="cardStacksList"
        :folders="foldersList"
        :packs="packsList"
        :playlists="playlistsList"
        :mixer="audioMixer"
        :delve-room="delveRoomState"
        :delve-image-urls="delveImageUrls"
        @toggle-collapse="sidebarCollapsed = !sidebarCollapsed"
        @change-tab="(t) => (sidebarTab = t)"
        @change-roll-mode="(m) => (chatRollMode = m)"
        @send-chat="handleSendChat"
        @chat-action="
          (p) => {
            void chatCtrl.triggerCardAction({ ...p, userId: viewerUserId });
          }
        "
        @export-chat="handleExportChat"
        @clear-chat="
          () => {
            chatCtrl.clearLog();
            refreshWorkspaceState();
          }
        "
        @create-combat="
          () => {
            combatCtrl.createCombat({ sceneId: currentSceneRef?.id ?? null, activate: true });
            refreshWorkspaceState();
          }
        "
        @select-combat="
          (id) => {
            combatCtrl.setActiveCombat(id);
            refreshWorkspaceState();
          }
        "
        @roll-init="
          (target) => {
            if (activeCombat) {
              combatCtrl.rollInitiative(activeCombat.id, target);
              refreshWorkspaceState();
            }
          }
        "
        @start-combat="
          () => {
            if (activeCombat) {
              combatCtrl.startCombat(activeCombat.id);
              refreshWorkspaceState();
            }
          }
        "
        @next-turn="
          () => {
            if (activeCombat) {
              combatCtrl.nextTurn(activeCombat.id);
              refreshWorkspaceState();
            }
          }
        "
        @prev-turn="
          () => {
            if (activeCombat) {
              combatCtrl.previousTurn(activeCombat.id);
              refreshWorkspaceState();
            }
          }
        "
        @end-combat="
          () => {
            if (activeCombat) {
              combatCtrl.endCombat(activeCombat.id);
              refreshWorkspaceState();
            }
          }
        "
        @delay-turn="
          (id) => {
            if (activeCombat) {
              combatCtrl.delayTurn(activeCombat.id, id);
              refreshWorkspaceState();
            }
          }
        "
        @resume-turn="
          (id) => {
            if (activeCombat) {
              combatCtrl.resumeDelayedTurn(activeCombat.id, id);
              refreshWorkspaceState();
            }
          }
        "
        @move-combatant="
          (p) => {
            if (activeCombat) {
              combatCtrl.reorderCombatant(activeCombat.id, p.id, p.toIndex);
              refreshWorkspaceState();
            }
          }
        "
        @toggle-combatant-hidden="
          (id) => {
            if (activeCombat) {
              combatCtrl.toggleHidden(activeCombat.id, id);
              refreshWorkspaceState();
            }
          }
        "
        @toggle-combatant-defeated="
          (id) => {
            if (activeCombat) {
              combatCtrl.toggleDefeated(activeCombat.id, id);
              refreshWorkspaceState();
            }
          }
        "
        @create-journal="
          (name) => {
            journalCtrl.createEntry({ name });
            rebuildSearchIndex();
            refreshWorkspaceState();
          }
        "
        @add-journal-page="
          (p) => {
            journalCtrl.addPage(p.entryId, {
              type: 'text',
              name: p.name,
              content: '<p>Текст страницы...</p>',
            });
            refreshWorkspaceState();
          }
        "
        @update-journal-page="
          (p) => {
            journalCtrl.updateTextPage(p.entryId, p.pageId, { content: p.content });
            rebuildSearchIndex();
            refreshWorkspaceState();
            void delveClient.notifyLocalChange('JournalEntry', p.entryId);
          }
        "
        @show-journal-to-players="
          (p) => {
            journalCtrl.showToPlayers(p.entryId, { pageId: p.pageId, shownByUserId: viewerUserId });
          }
        "
        @popout-journal="handlePopoutJournal"
        @inline-roll="(formula) => handleSendChat(`/r ${formula}`)"
        @roll-table="handleRollTable"
        @reset-table="
          (id) => {
            tableCtrl.resetResults(id);
            refreshWorkspaceState();
          }
        "
        @create-preset-deck="
          (preset) => {
            cardsCtrl.createPresetDeck(preset);
            rebuildSearchIndex();
            refreshWorkspaceState();
          }
        "
        @shuffle-deck="
          (id) => {
            cardsCtrl.shuffle(id);
            showToast('Колода перемешана');
            refreshWorkspaceState();
          }
        "
        @deal-card="
          (p) => {
            cardsCtrl.deal(p.fromId, [p.toId], 1);
            refreshWorkspaceState();
          }
        "
        @play-card="
          (p) => {
            cardsCtrl.pass(p.fromId, p.toId, [p.cardId]);
            refreshWorkspaceState();
          }
        "
        @flip-card="
          (p) => {
            cardsCtrl.flip(p.stackId, p.cardId);
            refreshWorkspaceState();
          }
        "
        @recall-deck="
          (id) => {
            cardsCtrl.recall(id);
            refreshWorkspaceState();
          }
        "
        @toggle-pack-lock="
          (id) => {
            const p = packsList.find((x) => x.id === id);
            if (p) searchIdx.setPackLocked(id, !p.locked);
            refreshWorkspaceState();
          }
        "
        @open-quick-insert="quickInsertOpen = true"
        @set-channel-volume="
          (p) => {
            audioCtrl.setChannelVolume(p.channel, p.volume);
            refreshWorkspaceState();
          }
        "
        @toggle-playlist="
          (id) => {
            const pl = audioCtrl.getPlaylist(id);
            if (pl?.playing) audioCtrl.stopPlaylist(id);
            else audioCtrl.playPlaylist(id);
            refreshWorkspaceState();
          }
        "
        @next-playlist-track="
          (id) => {
            audioCtrl.nextTrack(id);
            refreshWorkspaceState();
          }
        "
        @toggle-delve-play="handleDelveMusicPlayPause"
        @skip-delve-track="handleDelveMusicSkip"
        @toggle-delve-ambient="handleDelveAmbientToggle"
        @set-delve-ambient-vol="handleDelveAmbientVolume"
      />
    </div>

    <FloatingWindow
      v-for="win in managedWindows"
      :key="win.id"
      :win="win"
      @focus="
        (id) => {
          windowMgr.focus(id);
          refreshWorkspaceState();
        }
      "
      @move="
        (p) => {
          windowMgr.move(p.id, p.x, p.y);
          refreshWorkspaceState();
        }
      "
      @toggle-minimize="
        (id) => {
          windowMgr.toggleMinimize(id);
          refreshWorkspaceState();
        }
      "
      @close="
        (id) => {
          windowMgr.close(id);
          refreshWorkspaceState();
        }
      "
    >
      <div
        v-if="win.kind === 'journal' || win.kind === 'handout'"
        class="window-journal"
        v-html="getWindowJournalHtml(win.payloadId)"
      />
      <div v-else-if="win.kind === 'macro'" class="macro-editor-form">
        <label>
          Название
          <input v-model="newMacroName" type="text" />
        </label>
        <label>
          Тип
          <select v-model="newMacroType">
            <option value="chat">Чат-макрос</option>
            <option value="script">JS-скрипт (песочница)</option>
          </select>
        </label>
        <label>
          Команда / Скрипт
          <textarea v-model="newMacroCommand" rows="6" />
        </label>
        <button class="btn active" @click="createAndBindNewMacro">
          Сохранить и добавить на Hotbar
        </button>
      </div>
    </FloatingWindow>

    <QuickInsertModal
      :open="quickInsertOpen"
      :results="quickInsertResults"
      :search-duration-ms="quickInsertMs"
      :total-indexed="quickInsertTotal"
      @close="quickInsertOpen = false"
      @query="handleQuickInsertQuery"
      @select="handleQuickInsertSelect"
    />

    <LobbyModal
      :open="lobbyOpen"
      :initial-tab="lobbyInitialTab"
      :initial-join-code="lobbyInitialJoinCode"
      :world-title="world.title"
      :host-info="hostInfo"
      :lan-urls="lanUrls"
      :client-connected="clientConnected"
      :client-room-code="clientRoomCode"
      :client-transport="clientTransport"
      :client-rtt-ms="clientRttMs"
      :players="lobbyPlayers"
      :available-characters="availableCharacters"
      :selected-character-id="selectedCharacterId"
      :asset-progress="assetProgress"
      :error-text="lobbyError"
      :busy="lobbyBusy"
      @close="lobbyOpen = false"
      @open-host="openHostSession"
      @close-host="closeActiveSessions"
      @simulate-peer="addSimulatedPeer"
      @join-session="joinMultiplayerSession"
      @leave-session="closeActiveSessions"
      @select-character="onSelectCharacter"
      @copy-link="copyJoinLink"
    />

    <DelveSyncModal
      :open="delveSyncOpen"
      :state="delveState"
      :journals="delveJournalChoices"
      :campaign-default-title="`Сессия ${new Date().toLocaleDateString('ru-RU')}`"
      :world-time="worldTimeSec"
      @close="delveSyncOpen = false"
      @sign-in-email="(p) => delveClient.signInWithEmail(p.email, p.password)"
      @sign-in-google="delveClient.signInWithGoogle()"
      @sign-in-key="(k) => delveClient.signInWithConnectionKey(k)"
      @reset-password="(e) => delveClient.sendPasswordReset(e)"
      @sign-out="delveClient.signOut()"
      @refresh-lists="delveClient.refreshLists()"
      @bind-world="(id) => delveClient.bindWorld(id)"
      @unbind-world="delveClient.unbindWorld()"
      @sync-now="(full) => delveClient.syncNow(full)"
      @resolve-conflict="handleDelveResolve"
      @import-map="handleDelveImportMap"
      @bind-calendar="(id) => delveClient.bindCalendar(id)"
      @publish-journal="(id) => delveClient.publishJournal(id)"
      @bind-room="(id) => delveClient.bindRoom(id)"
      @unbind-room="delveClient.unbindRoom()"
      @export-session="handleDelveExportSession"
      @advance-time="handleAdvanceWorldTime"
      @set-roster="(src) => delveClient.setRoster(src)"
    />

    <ModulesAndImportModal
      :open="sdkModalOpen"
      :core-version="SDK_PACKAGE_VERSION"
      :plugins="installedPlugins"
      :plugin-errors="pluginErrors"
      :active-tool-count="pluginToolbarTools.length"
      :system-summary="activeSystemSummary"
      :last-import-report="lastImportReport"
      :status-message="sdkStatusMsg"
      :error-message="sdkErrorMsg"
      @close="sdkModalOpen = false"
      @toggle-plugin="handleTogglePlugin"
      @uninstall-plugin="handleUninstallPlugin"
      @install-sample-plugin="handleInstallSamplePlugin"
      @install-zip-plugin="handleInstallZipPlugin"
      @import-uvtt-file="handleImportUvttFile"
      @import-sample-uvtt="handleImportSampleUvtt"
      @import-foundry-file="handleImportFoundryFile"
      @export-world-backup="handleExportWorldBackup"
      @import-world-backup="handleImportWorldBackup"
    />

    <RuleBuilderModal
      :open="ruleBuilderOpen"
      :config="ruleBuilderConfig"
      :target-name="selectedTokenDetail?.document.name ?? 'Активный эффект'"
      :rules="customAutomationRules"
      @close="ruleBuilderOpen = false"
      @add-rule="handleAddAutomationRule"
      @remove-rule="handleRemoveAutomationRule"
    />

    <div v-if="toastText" class="toast-banner">{{ toastText }}</div>
  </div>
</template>

<style scoped>
.vtt-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background: var(--delve-bg);
}

.vtt-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.42rem 0.8rem;
  background: var(--delve-surface);
  border-bottom: 1px solid var(--delve-border);
  z-index: 10;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--delve-text);
  font-size: 0.86rem;
}

.logo-menu-btn {
  display: inline-grid;
  place-items: center;
  padding: 2px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
}

.logo-menu-btn:hover {
  border-color: var(--delve-accent);
  background: var(--dui-accent-soft);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.32rem;
}

.tool-group {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 0.22rem;
  padding-right: 0.25rem;
  border-right: 1px solid var(--delve-border);
}

.control {
  display: flex;
  align-items: center;
  gap: 0.28rem;
  font-size: 0.75rem;
  color: var(--delve-text-muted);
}

.slider {
  width: 64px;
  accent-color: var(--delve-accent);
}

select,
.btn {
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  border: 1px solid var(--delve-border);
  border-radius: 6px;
  padding: 0.24rem 0.46rem;
  font-size: 0.75rem;
  cursor: pointer;
}

.btn:hover,
select:hover {
  border-color: var(--delve-accent);
}

.btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.btn.alert {
  border-color: var(--delve-danger);
  color: var(--delve-danger);
}

.vtt-workspace {
  flex: 1;
  display: flex;
  min-height: 0;
  position: relative;
  overflow: hidden;
}

.canvas-wrapper {
  flex: 1;
  position: relative;
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.canvas-stage {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
}

.pause-banner {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 0.7rem 1.8rem;
  border-radius: 12px;
  background: color-mix(in srgb, var(--delve-surface) 88%, transparent);
  border: 2px solid var(--delve-accent);
  color: var(--delve-accent);
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  pointer-events: none;
  z-index: 22;
}

.bubbles-stack {
  position: absolute;
  left: 16px;
  bottom: 72px;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  z-index: 21;
  pointer-events: none;
}

.speech-bubble {
  max-width: 300px;
  padding: 0.45rem 0.75rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface-elevated) 95%, transparent);
  border: 1px solid var(--delve-accent);
  color: var(--delve-text);
  font-size: 0.78rem;
}

.macro-editor-form {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.macro-editor-form label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.78rem;
  color: var(--delve-text-muted);
}

.macro-editor-form input,
.macro-editor-form select,
.macro-editor-form textarea {
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 6px;
  padding: 0.4rem 0.55rem;
}

.window-journal :deep(section.secret) {
  padding: 0.4rem 0.6rem;
  border-left: 3px solid #d97757;
  background: rgba(217, 119, 87, 0.14);
}

.toast-banner {
  position: absolute;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-accent);
  color: var(--delve-text);
  font-size: 0.82rem;
  z-index: 30;
}

.note-preview {
  position: absolute;
  left: 16px;
  bottom: 16px;
  max-width: 320px;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface) 94%, transparent);
  border: 1px solid var(--delve-accent);
  color: var(--delve-text);
  font-size: 0.78rem;
  z-index: 25;
}

.note-preview p {
  margin: 0.35rem 0 0;
  color: var(--delve-text-muted);
  line-height: 1.4;
}

.diag-panel {
  position: absolute;
  right: 14px;
  bottom: 14px;
  width: 295px;
  padding: 0.7rem 0.85rem;
  background: color-mix(in srgb, var(--delve-surface) 92%, transparent);
  border: 1px solid var(--delve-border);
  border-radius: 10px;
  backdrop-filter: blur(8px);
  font-size: 0.75rem;
  color: var(--delve-text);
  z-index: 20;
}

.diag-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  font-weight: 600;
  color: var(--delve-accent);
}

.status-pill {
  padding: 0.1rem 0.42rem;
  border-radius: 999px;
  font-size: 0.66rem;
  background: rgba(201, 176, 122, 0.2);
  color: var(--delve-accent);
}

.status-pill.idle {
  background: rgba(121, 184, 130, 0.2);
  color: var(--delve-success);
}

.diag-grid {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.22rem 0.5rem;
}

.diag-grid span {
  color: var(--delve-text-muted);
}

.diag-hint {
  margin: 0.5rem 0 0;
  color: var(--delve-text-muted);
  font-size: 0.68rem;
  line-height: 1.35;
}
</style>
