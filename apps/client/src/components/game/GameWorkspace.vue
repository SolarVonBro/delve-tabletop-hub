<script setup lang="ts">
import { computed, defineAsyncComponent, markRaw, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  AudioPlaylistController,
  CardsController,
  ChatController,
  CombatTrackerEngine,
  DelveMusicRoomController,
  FolderTreeManager,
  GamePauseController,
  GlobalSearchIndex,
  HOTBAR_PAGES,
  HotbarManager,
  HotkeyManager,
  JournalController,
  MacroController,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  RollTableController,
  SceneNavController,
  USER_ROLES,
  createDocument,
  resolveOwnership,
  type ActorDocument,
  type CardsDocument,
  type ChatBubbleEvent,
  type ChatCardActionType,
  type ChatCardFlatCheck,
  type ChatCardTemplateMeta,
  type ChatCardUndoEntry,
  type ChatMessageDocument,
  type CombatDocument,
  type CompendiumPackDocument,
  type FolderDocument,
  type ItemDocument,
  type JournalEntryDocument,
  type MacroDocument,
  type OwnershipConfig,
  type ParsedCheckEnricher,
  type ParsedDamageEnricher,
  type ParsedTemplateEnricher,
  type PerformanceProfile,
  type PlaylistDocument,
  type RollMode,
  type RollTableDocument,
  type SceneDocument,
  type SceneLevel,
  type SearchHit,
  type StorageAdapter,
  type TokenDocument,
  type TokenVariant,
  type UserDocument,
  type WorldDocument,
} from '@delve/shared';
import {
  VttCanvasEngine,
  createBenchmark8kScene,
  createMultiStoryTavernScene,
  setEngineAssetResolver,
  type CalibrationResult,
  type CanvasContextMenuEvent,
  type CanvasToolMode,
  type CanvasToolParams,
  type Dice3dThemeId,
  type Dice3dType,
  type DiceRollSpec,
  type NoteHoverPreview,
  type RenderDiagnostics,
  type SceneLayerId,
  type SceneObjectRef,
} from '@delve/engine';
import { parseDelveImageRef, sanitizeDelveHtml, type ConflictResolution } from '@delve/delve-sync';
import {
  SceneAssetCache,
  requestAssetFromHost,
  sceneBackgroundHash,
} from '../../state/sceneAssets';
import { AssetLibrary, type LibraryFile, type MediaKind } from '../../state/assetLibrary';
import {
  DuiIcon,
  openContextMenu,
  provideEnricherHandlers,
  pushToast,
  useI18n,
  useWindows,
} from '@delve/ui';
import {
  ClientSessionController,
  HostSessionController,
  ReconnectingPeerLink,
  connectionQuality,
  connectionRoute,
  createMemoryTransportPair,
  parseJoinCode,
  type AssetTransferProgress,
  type AuthMethod,
  type ClientCommandAction,
  type ConnectionState,
  type HostSessionInfo,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type TransportKind,
} from '@delve/networking';
import { BUILT_IN_SIGNALING_URL } from '../../state/networkConfig';
import ConnectionDialog from './ConnectionDialog.vue';
import {
  SDK_PACKAGE_VERSION,
  autoImportFoundryJson,
  createSampleUvttPayload,
  exportWorldBackupZip,
  importUvttScene,
  importWorldBackupZip,
  type CompendiumBrowserFilter,
  type ConditionVisualSpec,
  type DelvePlugin,
  type InstalledPluginRecord,
  type PluginErrorRecord,
  type RuleBuilderConfig,
  type SheetChatCardRequest,
  type SheetContext,
  type SheetDropPayload,
  type SheetRollRequest,
  type SidebarTabRegistration,
  type SystemToolRegistration,
  type SystemToolSpawnTokenInput,
  type SystemHudAction,
  type TokenHudDrawerItem,
  type TokenHudModel,
  type TokenHudStatPill,
  type ToolbarToolRegistration,
} from '@delve/sdk';
import {
  bindClientToCanvas,
  bindHostToCanvas,
  type SessionCanvasBridge,
} from '../../multiplayer/sessionCanvasBridge';
import {
  actorUpdateCommand,
  bindClientDocuments,
  bindHostDocuments,
  chatInputCommand,
  sheetRollCommand,
  type SessionDocumentBridge,
  type SessionDocumentSink,
} from '../../multiplayer/sessionDocumentBridge';
import { DelveClient } from '../../delve/delveClient';
import { desktopRuntime, PUBLIC_WEB_CLIENT_URL, type DesktopRuntime } from '../../desktop/runtime';
import { watchOpenedFiles } from '../../desktop/openFiles';
import { checkDesktopUpdate, type DesktopUpdate } from '../../desktop/updater';
import type { ActivePlayerSession } from '../../state/appRouter';
import type { PackageHub } from '../../state/packageHub';
import { getVisibleSceneLayers, type LayerToolAction } from '../../state/sceneLayers';
import { SceneHistoryManager } from '../../state/sceneHistory';
import { buildCanvasContextMenu } from '../../state/canvasContextMenus';
import {
  dragPayloadToHotbarBinding,
  readDragPayload,
  type DelveDragPayload,
} from '../../state/dragDrop';
import type { HudShortcutEntry } from '../../state/hudShortcuts';
import {
  buildTokenHpMutation,
  buildTokenResourceBars,
  parseRelativeOrAbsoluteValue,
  resolveTokenHpState,
} from '../../state/tokenResourceSync';
import {
  buildClearConditionsMutation,
  buildConditionSyncMutation,
  buildEmbedItemOnTokenMutation,
  conditionRecordToStatusEffects,
  resolveEffectiveTokenActor,
} from '../../state/tokenActorSync';
import { ASSET_SRC_PREFIX, isAssetSrc } from '@delve/engine';
import { portraitFor } from '../../state/portraits';
import { soundPreview } from '../../state/soundPreview';
import { WorldSettingsService } from '../../state/worldSettings';
import type { GameSettingsHost } from '../settings/settingsHost';
import { loadGameSystemForWorld, type LoadedGameSystemHandle } from '../../state/systemLoader';
import {
  openCharacterBuilderWindow,
  openCompendiumBrowserWindow,
  openFileBrowserWindow,
  openSceneFromImageWindow,
  openDocumentSheetWindow,
  openJournalWindow,
  openMacroEditorWindow,
  openObjectConfigWindow,
  openOwnershipWindow,
  openPrototypeTokenWindow,
  openSceneConfigWindow,
  openSystemCompendiumBrowserWindow,
  openSystemToolWindow,
  type CompendiumBrowserHostApi,
  type FileBrowserHostApi,
  type JournalWindowHostApi,
  type SceneFromImageRequest,
  type SceneEditorContext,
} from '../windows';
import GameTopBar from './GameTopBar.vue';
import SceneLayersPanel from './SceneLayersPanel.vue';
import ToolParamsBar from './ToolParamsBar.vue';
import PlayersDock, { type DockPlayerItem, type PinnedCharacterCard } from './PlayersDock.vue';
import CanvasTokenHud, { type TokenHudSnapshot } from './CanvasTokenHud.vue';
import CanvasActionHud, { type QuickActionPayload } from './CanvasActionHud.vue';
import TokenHoverTooltip, { type HoveredTokenTooltipData } from './TokenHoverTooltip.vue';
import TokenVariantBar from './TokenVariantBar.vue';
import CombatCarousel from './CombatCarousel.vue';
import GameHotbar from './GameHotbar.vue';
import QuickSearchDialog from './QuickSearchDialog.vue';
import RollModifierDialog, { type RollDialogResult } from './RollModifierDialog.vue';
import GameSidebar, {
  type GameSidebarTabId,
  type SidebarAudioAction,
  type SidebarCombatAction,
  type SidebarDocAction,
  type SidebarFolderAction,
  type SidebarModuleAction,
  type SidebarSettingsModal,
} from '../sidebar/GameSidebar.vue';
import SidebarPopoutWindow from '../sidebar/SidebarPopoutWindow.vue';
import Dice3dOverlay from '../Dice3dOverlay.vue';
import LobbyModal from '../LobbyModal.vue';
import DelveSyncModal from '../DelveSyncModal.vue';
import ModulesAndImportModal, {
  type ActiveSystemSummary,
  type ImportSummaryReport,
} from '../ModulesAndImportModal.vue';
import RuleBuilderModal from '../RuleBuilderModal.vue';

const SIDEBAR_WIDTH_KEY = 'delve.ui.sidebarWidth';
const SHOW_MAP_NOTES_KEY = 'delve.ui.showMapNotes';

function loadShowMapNotes(): boolean {
  try {
    return localStorage.getItem(SHOW_MAP_NOTES_KEY) === '1';
  } catch {
    return false;
  }
}

const props = withDefaults(
  defineProps<{
    world: WorldDocument;
    storage: StorageAdapter;
    mode: 'host' | 'trial' | 'player';
    devDemo?: 'tavern' | 'citadel8k';
    initialProfile: PerformanceProfile;
    lanPort: number;
    lanAdapter: string;
    playerSession?: ActivePlayerSession;
    packageHub: PackageHub;
    showActionHud?: boolean;
    skipRollDialog?: boolean;
  }>(),
  { devDemo: undefined, playerSession: undefined, showActionHud: true, skipRollDialog: false },
);

const emit = defineEmits<{
  openGameMenu: [];
  openInvite: [];
  openSettings: [];
}>();

const appI18n = useI18n();
const { t, locale } = appI18n;
/** Content language handed to system sheets, browsers and builders (`ru` | `en`). */
const sheetLocale = computed<'ru' | 'en'>(() => (locale.value === 'en' ? 'en' : 'ru'));
const floatingWindows = useWindows();

const canvasHost = ref<HTMLElement | null>(null);
const engineRef = shallowRef<VttCanvasEngine | null>(null);
const diagnostics = shallowRef<RenderDiagnostics | null>(null);
const hoveredNote = shallowRef<NoteHoverPreview | null>(null);
const levels = shallowRef<SceneLevel[]>([]);
const activeLevelId = ref<string | null>(null);

const profile = ref<PerformanceProfile>(props.initialProfile);
const isGm = ref(props.mode !== 'player');
const activeLayer = ref<SceneLayerId>('tokens');
const activeToolMode = ref<CanvasToolMode>('select');
const toolParams = shallowRef<CanvasToolParams>({
  snapToGrid: true,
  wallPreset: 'normal',
  wallDir: 'both',
  templateType: 'cone',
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
  tileOcclusionMode: 'fade',
  tileSrc: '',
  regionHole: false,
  regionColor: '#c9b07a',
});
const pathfindingEnabled = ref(true);
const showMapNotes = ref(loadShowMapNotes());
const tokenSpeed = ref(25);
const globalDarkness = ref(0.25);
const globalLightEnabled = ref(false);
const fogEnabled = ref(false);
const dayHour = ref(12);
const showDiagnostics = ref(Boolean(props.devDemo));

// Unified Scene Undo/Redo + Live Editor revision counter
const sceneHistory = markRaw(new SceneHistoryManager());
const editorRevision = shallowRef(0);

// Resizable & collapsible right sidebar
function loadSidebarWidth(): number {
  try {
    const raw = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 260 && raw <= 560) return raw;
  } catch {
    // ignore
  }
  return 340;
}
const sidebarWidth = ref(loadSidebarWidth());
const sidebarCollapsed = ref(false);
const sidebarTab = ref<GameSidebarTabId>('chat');
const mobileTab = ref<'map' | 'sidebar' | 'character'>('map');

// 3D Dice, Foundry Token HUD & Hotbar
const dice3dRef = ref<InstanceType<typeof Dice3dOverlay> | null>(null);
const diceTheme = ref<Dice3dThemeId>('delve-brass');
const selectedTokenHud = shallowRef<TokenHudSnapshot | null>(null);
/** Token ID currently showing the Foundry RMB Token HUD around the token (`null` = closed). */
const tokenHudTokenId = ref<string | null>(null);
const tokenHudCameraTick = ref(0);
const hotbarLocked = ref(false);
const conditionVisuals = shallowRef<readonly ConditionVisualSpec[]>([]);

function resolveEntityIcon(img: string | null | undefined, category?: string): string | null {
  return pluginManager.registry.resolveEntityIcon(img, category);
}

// Delve Sync & World Time
const delveSyncOpen = ref(false);
const worldTimeSec = ref(0);
const delveImageUrls = shallowRef<Record<string, string>>({});

// Multiplayer & Lobby
const lobbyOpen = ref(false);
const lobbyInitialTab = ref<'host' | 'join'>('host');
const lobbyInitialJoinCode = ref('');
const lobbyBusy = ref(false);
const lobbyError = ref('');

const currentSceneRef = shallowRef<SceneDocument | null>(null);
const activeSceneId = ref('');
const allScenesList = shallowRef<SceneDocument[]>([]);
const actorsList = shallowRef<ActorDocument[]>([]);
const itemsList = shallowRef<ItemDocument[]>([]);
const macrosList = shallowRef<MacroDocument[]>([]);
const worldUsersList = shallowRef<UserDocument[]>([]);

const hostSessionRef = shallowRef<HostSessionController | null>(null);
const clientSessionRef = shallowRef<ClientSessionController | null>(null);
let canvasBridge: SessionCanvasBridge | null = null;
let documentBridge: SessionDocumentBridge | null = null;
const simulatedPeers: ClientSessionController[] = [];

const hostInfo = shallowRef<HostSessionInfo | null>(null);
const lanUrls = shallowRef<string[]>([]);
const desktopUpdate = shallowRef<DesktopUpdate | null>(null);
const clientConnected = ref(false);
const clientRoomCode = ref('');
const clientTransport = ref<TransportKind>('memory');
const clientRttMs = ref(0);
/** State of the player's link to the host (internet links heal themselves). */
const clientLinkState = ref<ConnectionState>('idle');
const connectionDialogOpen = ref(false);
let clientLinkWatch: { stop(): void } | null = null;
let unsubHostInfo: (() => void) | null = null;
const lobbyPlayers = shallowRef<LobbyPlayerInfo[]>([]);
const availableCharacters = shallowRef<LobbyCharacterChoice[]>([]);
const selectedCharacterId = ref<string | null>(null);
const assetProgress = shallowRef<AssetTransferProgress | null>(null);
const speakingUserIds = shallowRef<Set<string>>(new Set());
let simPeerCounter = 0;

// Core VTT Controllers
const viewerUserId = ref('user_gm_local');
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
const hotkeyMgr = markRaw(new HotkeyManager());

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
const scenesById = new Map<string, SceneDocument>();
const sdkSidebarTabs = shallowRef<SidebarTabRegistration[]>([]);
const enabledWorldModuleIds = shallowRef<string[]>([]);

const LOCAL_WORLD_ID = props.world.id;
const localWorldStorage: StorageAdapter = markRaw(props.storage);
// World assets: `asset:` images for tokens/tiles and tile pyramids of scene backgrounds.
// Players fetch missing files from the host through the session's chunked transfer.
const sceneAssets = markRaw(
  new SceneAssetCache({
    storage: localWorldStorage,
    remote: () => {
      const client = clientSessionRef.value;
      return client ? (hash) => requestAssetFromHost(client.assets, hash) : null;
    },
    profile: () => profile.value,
  }),
);
let backgroundLoadSeq = 0;
const assetLibrary = markRaw(new AssetLibrary(localWorldStorage, LOCAL_WORLD_ID));
const pluginManager = markRaw(props.packageHub.manager);

/** World settings (core, system, modules): stored by the GM, synced to players by the host session. */
const worldSettings = markRaw(
  new WorldSettingsService({
    registry: pluginManager.registry,
    storage: localWorldStorage,
    worldId: LOCAL_WORLD_ID,
    canEditWorld: () => isGm.value && props.mode !== 'player',
    publish: (doc) => hostSessionRef.value?.state.upsertDocument('Setting', doc),
  }),
);
let lastPlayerRollMode: RollMode | null = null;

/** Applies world settings that live outside the registry (combat order, chat mode, sheets). */
function applyWorldSettingEffects(): void {
  combatCtrl.setSkipDefeated(worldSettings.get<boolean>('combatSkipDefeated') !== false);
  const tieBreaker = worldSettings.get<string>('combatTieBreaker');
  combatCtrl.setTieBreaker(
    tieBreaker === 'npc-first' || tieBreaker === 'pc-first'
      ? tieBreaker
      : (pluginManager.registry.getCombatHooks()?.tieBreaker ?? 'npc-first'),
  );
  if (!isGm.value) {
    const mode = worldSettings.playerRollMode();
    if (mode !== lastPlayerRollMode) {
      lastPlayerRollMode = mode;
      chatRollMode.value = mode;
    }
  }
  // Sync world token display policy (ally/enemy names, HP/estimates, conditions) straight to canvas
  engineRef.value?.setTokenDisplayPolicy(worldSettings.tokenDisplayPolicy(sheetLocale.value));
  // System rules (PWL, ABP, ...) change prepared data: sheets re-read it.
  editorRevision.value += 1;
  refreshWorkspaceState();
}
watch(worldSettings.revision, applyWorldSettingEffects);
watch(sheetLocale, () => {
  engineRef.value?.setTokenDisplayPolicy(worldSettings.tokenDisplayPolicy(sheetLocale.value));
});

/** Ownership of documents the GM creates, per the world's "player access" setting. */
function defaultOwnership(): OwnershipConfig {
  return { default: worldSettings.defaultOwnershipLevel(), users: {} };
}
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

function notify(title: string, tone: 'info' | 'success' | 'warning' | 'danger' = 'info'): void {
  pushToast({ title, tone });
}

// ---------------------------------------------------------------------------
// Computed Dock & HUD State
// ---------------------------------------------------------------------------
const vramMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBytes / (1024 * 1024)).toFixed(1) : '0.0',
);
const vramBudgetMb = computed(() =>
  diagnostics.value ? (diagnostics.value.vramBudgetBytes / (1024 * 1024)).toFixed(0) : '64',
);

const networkConnected = computed(() => Boolean(hostInfo.value) || clientConnected.value);
const onlineCount = computed(() => Math.max(1, lobbyPlayers.value.length));
const effectiveRtt = computed(() => (clientConnected.value ? clientRttMs.value : null));

/** The player's own connection, measured on this device. */
const selfConnection = computed(() => {
  if (!clientConnected.value) return null;
  const state = clientLinkState.value;
  return {
    state,
    quality: connectionQuality({
      online: state === 'connected' || state === 'reconnecting',
      rttMs: clientRttMs.value,
      reconnecting: state === 'reconnecting',
    }),
    route: connectionRoute(clientTransport.value),
    rttMs: clientRttMs.value,
  };
});

/**
 * Follows the player's link: state changes at once, round trip and route every 2 s (the
 * client pings the host itself). No timers run when not connected as a player.
 */
function watchClientLink(client: ClientSessionController): void {
  clientLinkWatch?.stop();
  const link = client.getLink();
  clientLinkState.value = link?.getState() ?? 'idle';
  const unsub = link?.onStateChange((next) => {
    clientLinkState.value = next;
    clientTransport.value = link.transportKind;
  });
  const timer = setInterval(() => {
    const status = client.getStatus();
    clientRttMs.value = status.rttMs;
    clientTransport.value = status.transportKind;
    clientLinkState.value = status.connectionState;
  }, 2_000);
  clientLinkWatch = {
    stop() {
      unsub?.();
      clearInterval(timer);
    },
  };
}

function retryClientLink(): void {
  const link = clientSessionRef.value?.getLink();
  if (link instanceof ReconnectingPeerLink) link.retry();
}

const dockPlayers = computed<DockPlayerItem[]>(() => {
  if (lobbyPlayers.value.length > 0) {
    return lobbyPlayers.value.map((p) => {
      const charName = p.characterId
        ? (actorsList.value.find((a) => a.id === p.characterId)?.name ??
          availableCharacters.value.find((c) => c.actorId === p.characterId)?.name ??
          null)
        : null;
      return {
        id: p.userId,
        name: p.name,
        color: p.color || '#c9b07a',
        isGm: p.role >= USER_ROLES.GM,
        characterName: charName,
        status: p.online ? 'connected' : 'reconnecting',
        rttMs: p.rttMs ?? null,
        quality: p.quality ?? connectionQuality({ online: p.online, rttMs: p.rttMs }),
        route: connectionRoute(p.transportKind, p.peerId === 'host'),
        speaking: speakingUserIds.value.has(p.userId),
      };
    });
  }
  return [
    {
      id: viewerUserId.value,
      name: isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer'),
      color: '#c9b07a',
      isGm: isGm.value,
      characterName: null,
      status: 'connected',
      rttMs: null,
      quality: null,
      route: null,
      speaking: speakingUserIds.value.has(viewerUserId.value),
    },
  ];
});

const pinnedCharacter = computed<PinnedCharacterCard | null>(() => {
  void editorRevision.value;
  if (isGm.value) return null;
  const engine = engineRef.value;
  if (!engine) return null;
  const allTokens = engine.tokens.getAllTokens();
  const mine =
    (selectedCharacterId.value
      ? allTokens.find((tok) => tok.actorId === selectedCharacterId.value)
      : null) ??
    allTokens.find((tok) => !tok.hidden && tok.disposition === 'friendly') ??
    allTokens[0];
  if (!mine) return null;
  const vis = engine.tokens.getVisualState(mine.id);
  const hp = vis?.resources[0];
  return {
    tokenId: mine.id,
    actorId: mine.actorId ?? selectedCharacterId.value ?? null,
    name: mine.name,
    portraitSrc: mine.texture.src || null,
    hpCurrent: hp?.value ?? 40,
    hpMax: hp?.max ?? 40,
  };
});

// ---------------------------------------------------------------------------
// Scene Editor Context & Unified Undo/Redo
// ---------------------------------------------------------------------------
function syncSceneMetaFromEngine(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const exported = engine.exportSceneDocument();
  if (!exported) return;
  currentSceneRef.value = exported;
  scenesById.set(exported.id, exported);
  sceneNavCtrl.registerScene(exported);
  allScenesList.value = Array.from(scenesById.values());
  levels.value = engine.levels.getLevels();
  activeLevelId.value = engine.levels.getActiveLevel()?.id ?? null;
  globalDarkness.value = exported.darkness;
  globalLightEnabled.value = exported.globalLight.enabled;
  fogEnabled.value = exported.fogExploration;
  syncSelectedTokenHud();
  editorRevision.value += 1;
}

function commitSceneMutation(label: string, coalesceKey?: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  const exported = engine.exportSceneDocument();
  if (!exported) return;
  sceneHistory.commit(exported, label, { coalesceKey });
  syncSceneMetaFromEngine();
  if (hostSessionRef.value && exported.id === activeSceneId.value) {
    hostSessionRef.value.state.upsertDocument('Scene', { ...exported, active: true });
    canvasBridge?.resync();
  }
}

function handleUndo(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const res = sceneHistory.undo();
  if (!res) return;
  engine.applySceneSnapshot(res.scene);
  syncSceneMetaFromEngine();
  notify(t('game.history.undone', { label: res.label }), 'info');
}

function handleRedo(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const res = sceneHistory.redo();
  if (!res) return;
  engine.applySceneSnapshot(res.scene);
  syncSceneMetaFromEngine();
  notify(t('game.history.redone', { label: res.label }), 'info');
}

function makeEditorContext(): SceneEditorContext | null {
  const engine = engineRef.value;
  if (!engine) return null;
  return {
    engine,
    revision: editorRevision,
    getActors: () => actorsList.value,
    getJournals: () => journalsList.value,
    getPlaylists: () => playlistsList.value,
    commitSceneChange: (label, coalesceKey) => commitSceneMutation(label, coalesceKey),
    startGridCalibration: () => {
      activeLayer.value = 'tokens';
      activeToolMode.value = 'calibrate';
      engine.setActiveLayer('tokens');
      engine.setToolMode('calibrate');
    },
    deleteAndClose: (kind, id, windowId) => {
      engine.selectObject({ kind, id });
      engine.deleteSelectedObject();
      void floatingWindows.close(windowId, { force: true });
    },
    getCurrentScene: () => engine.exportSceneDocument(),
    pickAsset: isGm.value
      ? (accept, onPick) => openFiles({ accept, onPick: (ref) => onPick(ref) })
      : undefined,
    refreshSceneBackground: () => {
      const current = engine.exportSceneDocument();
      if (current) applySceneBackground(current);
    },
  };
}

function openSceneConfig(sceneId?: string): void {
  if (sceneId && sceneId !== currentSceneRef.value?.id) {
    handleViewScene(sceneId);
  }
  const ctx = makeEditorContext();
  if (!ctx) return;
  openSceneConfigWindow(floatingWindows, ctx, { t });
}

function openObjectConfig(ref: SceneObjectRef): void {
  const ctx = makeEditorContext();
  if (!ctx) return;
  openObjectConfigWindow(floatingWindows, ctx, ref, { t });
}

function duplicateObject(ref: SceneObjectRef): void {
  const engine = engineRef.value;
  if (!engine) return;
  const offset = 36;
  switch (ref.kind) {
    case 'token': {
      const src = engine.tokens.getToken(ref.id);
      if (!src) return;
      const copy = engine.addToken({ ...src, id: undefined, x: src.x + offset, y: src.y + offset });
      engine.selectObject({ kind: 'token', id: copy.id });
      break;
    }
    case 'light': {
      const src = engine.getLights().find((l) => l.id === ref.id);
      if (!src) return;
      const copy = engine.addLight({ ...src, id: undefined, x: src.x + offset, y: src.y + offset });
      engine.selectObject({ kind: 'light', id: copy.id });
      break;
    }
    case 'sound': {
      const src = engine.getSounds().find((s) => s.id === ref.id);
      if (!src) return;
      const copy = engine.addSound({ ...src, id: undefined, x: src.x + offset, y: src.y + offset });
      engine.selectObject({ kind: 'sound', id: copy.id });
      break;
    }
    case 'tile': {
      const src = engine.getTiles().find((item) => item.id === ref.id);
      if (!src) return;
      const copy = engine.addTile({ ...src, id: undefined, x: src.x + offset, y: src.y + offset });
      engine.selectObject({ kind: 'tile', id: copy.id });
      break;
    }
    case 'note': {
      const src = engine.getNotes().find((item) => item.id === ref.id);
      if (!src) return;
      const copy = engine.addNote({ ...src, id: undefined, x: src.x + offset, y: src.y + offset });
      engine.selectObject({ kind: 'note', id: copy.id });
      break;
    }
    case 'drawing': {
      const src = engine.getDrawings().find((item) => item.id === ref.id);
      if (!src) return;
      const copy = engine.addDrawing({
        ...src,
        id: undefined,
        x: src.x + offset,
        y: src.y + offset,
      });
      engine.selectObject({ kind: 'drawing', id: copy.id });
      break;
    }
    case 'region': {
      const src = engine.getRegions().find((item) => item.id === ref.id);
      if (!src) return;
      const copy = engine.addRegion({ ...src, id: undefined, name: `${src.name} (2)` });
      engine.selectObject({ kind: 'region', id: copy.id });
      break;
    }
    case 'wall': {
      const src = engine.getWalls().find((item) => item.id === ref.id);
      if (!src) return;
      const dup = createDocument('Wall', {
        ...src,
        id: undefined,
        c: [src.c[0] + offset, src.c[1] + offset, src.c[2] + offset, src.c[3] + offset],
      });
      void engine.addWalls([dup]).then(() => {
        engine.selectObject({ kind: 'wall', id: dup.id });
        commitSceneMutation(t('game.history.objectEdit'));
      });
      return;
    }
  }
  commitSceneMutation(t('game.history.objectEdit'));
}

function handleCanvasContextMenu(ev: CanvasContextMenuEvent): void {
  const engine = engineRef.value;
  if (!engine) return;
  // Foundry VTT parity: short RMB on a token toggles the Token HUD anchored directly around it!
  // Hold Shift+RMB for the classic context menu (or right-click empty canvas / other layers).
  if (ev.ref?.kind === 'token' && activeLayer.value === 'tokens' && !ev.shiftKey) {
    tokenHudTokenId.value = tokenHudTokenId.value === ev.ref.id ? null : ev.ref.id;
    syncSelectedTokenHud();
    return;
  }
  tokenHudTokenId.value = null;
  const entries = buildCanvasContextMenu(ev, {
    engine,
    isGm: isGm.value,
    canUndo: sceneHistory.state.value.canUndo,
    canRedo: sceneHistory.state.value.canRedo,
    i18n: { t },
    onConfigureScene: () => openSceneConfig(),
    onConfigureObject: (ref) => openObjectConfig(ref),
    onOpenActorSheet: (actorId) => openActorSheet(actorId),
    onDuplicateObject: (ref) => duplicateObject(ref),
    onDeleteObject: (ref) => {
      engine.selectObject(ref);
      engine.deleteSelectedObject();
    },
    onPreviewSound: (soundId) => {
      const snd = engine.getSounds().find((s) => s.id === soundId);
      if (snd) soundPreview.play(snd.id, snd.path, snd.volume);
    },
    onUndo: handleUndo,
    onRedo: handleRedo,
    onMutated: (label) => commitSceneMutation(label),
  });
  openContextMenu({ clientX: ev.clientX, clientY: ev.clientY }, entries);
}

// ---------------------------------------------------------------------------
// Layer & Tool Controls
// ---------------------------------------------------------------------------
function handleSelectLayer(layerId: SceneLayerId): void {
  const engine = engineRef.value;
  const visible = getVisibleSceneLayers(isGm.value);
  const spec = visible.find((l) => l.id === layerId);
  if (!spec) return;
  tokenHudTokenId.value = null;
  activeLayer.value = layerId;
  engine?.setActiveLayer(layerId);
  const defaultTool = spec.tools.find((tl) => tl.id === spec.defaultToolId) ?? spec.tools[0];
  if (defaultTool?.mode) {
    activeToolMode.value = defaultTool.mode;
    engine?.setToolMode(defaultTool.mode);
  }
}

function handleSelectTool(mode: CanvasToolMode): void {
  activeToolMode.value = mode;
  engineRef.value?.setToolMode(mode);
}

function handleTriggerLayerAction(action: LayerToolAction): void {
  const engine = engineRef.value;
  if (!engine) return;
  switch (action) {
    case 'togglePathfinding':
      pathfindingEnabled.value = !pathfindingEnabled.value;
      engine.setUsePathfinding(pathfindingEnabled.value);
      break;
    case 'autoTarget': {
      const ids = engine.autoTargetActiveTemplates();
      notify(t('game.topBar.autoTargeted', { count: ids.length }), 'info');
      syncSelectedTokenHud();
      break;
    }
    case 'clearTemplates':
      engine.clearTemplates();
      commitSceneMutation(t('game.tools.clearTemplates'));
      break;
    case 'toggleOverheadTiles':
      handlePatchToolParams({ tileOverhead: !toolParams.value.tileOverhead });
      break;
    case 'browseTileAssets':
      openFiles({
        accept: 'image',
        onPick: (ref) => {
          handlePatchToolParams({ tileSrc: ref });
          handleSelectTool('tilePlace');
        },
      });
      break;
    case 'clearTiles':
      engine.clearTiles();
      commitSceneMutation(t('game.tools.clearTiles'));
      break;
    case 'clearDrawings':
      engine.clearDrawings();
      commitSceneMutation(t('game.tools.clearDrawings'));
      break;
    case 'weldWalls': {
      const count = engine.weldAllWalls(8);
      commitSceneMutation(t('game.tools.wallWeld'));
      notify(t('game.topBar.wallsWelded', { count }), 'success');
      break;
    }
    case 'closeAllDoors': {
      void engine.closeAllDoors().then((count) => {
        if (count > 0) {
          commitSceneMutation(t('game.tools.closeAllDoors'));
          notify(t('game.topBar.doorsClosed', { count }), 'info');
        }
      });
      break;
    }
    case 'clearWalls':
      engine.clearWalls();
      commitSceneMutation(t('game.tools.clearWalls'));
      break;
    case 'transitionDay':
      handleSetDarkness(0);
      break;
    case 'transitionNight':
      handleSetDarkness(0.9);
      break;
    case 'toggleGlobalLight':
      handleSetGlobalLight(!globalLightEnabled.value);
      break;
    case 'resetFog':
      engine.resetFog();
      commitSceneMutation(t('game.tools.fogReset'));
      break;
    case 'clearLights':
      engine.clearLights();
      commitSceneMutation(t('game.tools.clearLights'));
      break;
    case 'clearSounds':
      engine.clearSounds();
      commitSceneMutation(t('game.tools.clearSounds'));
      break;
    case 'clearRegions':
      engine.clearRegions();
      commitSceneMutation(t('game.tools.clearRegions'));
      break;
    case 'toggleMapNotes':
      showMapNotes.value = !showMapNotes.value;
      engine.setShowMapNotes(showMapNotes.value);
      try {
        localStorage.setItem(SHOW_MAP_NOTES_KEY, showMapNotes.value ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      break;
    case 'clearNotes':
      engine.clearNotes();
      commitSceneMutation(t('game.tools.clearNotes'));
      break;
  }
}

function handlePatchToolParams(patch: Partial<CanvasToolParams>): void {
  const next = engineRef.value?.setToolParams(patch) ?? { ...toolParams.value, ...patch };
  toolParams.value = next;
}

function handleSetDarkness(val: number): void {
  globalDarkness.value = val;
  engineRef.value?.setGlobalDarkness(val);
  commitSceneMutation(t('game.params.globalDarkness'), 'bar:darkness');
}

function handleSetGlobalLight(enabled: boolean): void {
  globalLightEnabled.value = enabled;
  engineRef.value?.setGlobalLightEnabled(enabled);
  commitSceneMutation(t('game.params.globalLight'));
}

function handleSetFogEnabled(enabled: boolean): void {
  fogEnabled.value = enabled;
  engineRef.value?.setFogEnabled(enabled);
  commitSceneMutation(t('game.params.fogEnabled'));
}

function handleSetDayHour(hour: number): void {
  dayHour.value = hour;
  const seconds = Math.round(hour * 3600);
  worldTimeSec.value = seconds;
  const st = engineRef.value?.setWorldTime(seconds);
  if (st) globalDarkness.value = st.darknessLevel;
  commitSceneMutation(t('game.windows.scene.dayTime'), 'bar:daytime');
}

function handleSetTokenSpeed(speed: number): void {
  tokenSpeed.value = speed;
  engineRef.value?.setTokenSpeed(speed);
}

function handleSelectLevel(levelId: string | null): void {
  activeLevelId.value = levelId;
  engineRef.value?.setActiveLevel(levelId);
}

// ---------------------------------------------------------------------------
// Scene Management
// ---------------------------------------------------------------------------
function loadSceneIntoCanvas(
  scene: SceneDocument,
  options: Parameters<VttCanvasEngine['loadScene']>[1] = {},
): void {
  const engine = engineRef.value;
  if (!engine) return;
  const copy = structuredClone(scene);
  scenesById.set(copy.id, copy);
  currentSceneRef.value = copy;
  engine.loadScene(copy, {
    ...(options.tileManifest ? {} : sceneBackgroundLoadOptions(copy)),
    ...options,
    journalsById: new Map(journalsList.value.map((j) => [j.id, j])),
  });
  if (!options.tileManifest) attachSceneBackgroundLater(copy);
  sceneNavCtrl.registerScene(copy);
  if (copy.active || !activeSceneId.value) {
    activeSceneId.value = copy.id;
    sceneNavCtrl.activateScene(copy.id);
  }
  const initialExport = engine.exportSceneDocument() ?? copy;
  sceneHistory.reset(initialExport);
  tokenHudTokenId.value = null;
  syncAllTokenResourceBars();
  syncSceneMetaFromEngine();
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function backgroundHashOf(scene: SceneDocument): string | null {
  return sceneBackgroundHash(scene, (src) => {
    const imageId = parseDelveImageRef(src);
    return imageId ? delveClient.imageAssetHash(imageId) : null;
  });
}

/** Cached pyramid right away; otherwise the plain scene colour until slicing finishes. */
function sceneBackgroundLoadOptions(scene: SceneDocument) {
  const hash = backgroundHashOf(scene);
  if (!hash) return {};
  const cached = sceneAssets.cachedPyramid(hash);
  return cached ? sceneAssets.backgroundOptions(cached) : { plainBackground: true };
}

function attachSceneBackgroundLater(scene: SceneDocument): void {
  const hash = backgroundHashOf(scene);
  if (!hash || sceneAssets.cachedPyramid(hash)) return;
  const seq = ++backgroundLoadSeq;
  void sceneAssets.pyramid(hash).then((manifest) => {
    if (seq !== backgroundLoadSeq || currentSceneRef.value?.id !== scene.id) return;
    if (manifest) engineRef.value?.setSceneBackground(sceneAssets.backgroundOptions(manifest));
  });
}

/** Re-reads the background of the scene shown now (its source changed in the scene config). */
function applySceneBackground(scene: SceneDocument): void {
  const engine = engineRef.value;
  if (!engine) return;
  engine.setSceneBackground(sceneBackgroundLoadOptions(scene));
  attachSceneBackgroundLater(scene);
}

function fileBrowserHost(): FileBrowserHostApi {
  return {
    library: assetLibrary,
    objectUrl: (hash) => sceneAssets.objectUrl(hash),
    isGm: isGm.value,
    onCreateScene: (file) => openSceneFromImage(file),
  };
}

function openFiles(
  options: { accept?: MediaKind | 'all'; onPick?: (ref: string, file: LibraryFile) => void } = {},
): void {
  openFileBrowserWindow(floatingWindows, fileBrowserHost(), { t }, options);
}

function openSceneFromImage(file: LibraryFile): void {
  openSceneFromImageWindow(
    floatingWindows,
    {
      objectUrl: (hash) => sceneAssets.objectUrl(hash),
      createScene: (req) => createSceneFromImage(req),
    },
    { t },
    file,
  );
}

function handleCreateSceneFromImage(): void {
  openFiles({ accept: 'image', onPick: (_ref, file) => openSceneFromImage(file) });
}

function createSceneFromImage(req: SceneFromImageRequest): void {
  const hash = req.file.hash;
  const created = createDocument('Scene', {
    name: req.name,
    navigation: true,
    active: false,
    width: req.width,
    height: req.height,
    padding: 0.15,
    background: {
      src: `asset:${hash}`,
      assetHash: hash,
      color: '#1c1c1e',
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
    },
    grid: {
      type: 'square',
      size: req.grid.size,
      offsetX: req.grid.offsetX,
      offsetY: req.grid.offsetY,
      distance: req.distance,
      units: t('files.scene.unitsFeet'),
    },
    tokenVision: worldSettings.get<boolean>('tokenVisionDefault') !== false,
    fogExploration: worldSettings.get<boolean>('fogExplorationDefault') !== false,
  });
  loadSceneIntoCanvas(created);
  notify(t('files.scene.created', { name: created.name }), 'success');
}

function handleCreateScene(): void {
  const count = scenesById.size + 1;
  const created = createDocument('Scene', {
    name: t('game.topBar.newSceneDefaultName', { n: count }),
    navigation: true,
    active: false,
    width: 2400,
    height: 1600,
    background: { src: '', color: '#1c1c1e', offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 },
    tokenVision: worldSettings.get<boolean>('tokenVisionDefault') !== false,
    fogExploration: worldSettings.get<boolean>('fogExplorationDefault') !== false,
  });
  loadSceneIntoCanvas(created);
  notify(t('game.topBar.sceneCreated'), 'success');
  openSceneConfig(created.id);
}

function handleViewScene(sceneId: string): void {
  if (sceneId === currentSceneRef.value?.id) return;
  const target = scenesById.get(sceneId);
  if (!target) return;
  loadSceneIntoCanvas(target);
}

function handleActivateScene(sceneId: string): void {
  const target = scenesById.get(sceneId);
  if (!target) return;
  activeSceneId.value = sceneId;
  for (const [id, sc] of scenesById.entries()) {
    scenesById.set(id, { ...sc, active: id === sceneId });
  }
  sceneNavCtrl.activateScene(sceneId);
  if (currentSceneRef.value?.id !== sceneId) {
    loadSceneIntoCanvas(scenesById.get(sceneId)!);
  } else {
    syncSceneMetaFromEngine();
  }
  shareSceneWithPlayers(scenesById.get(sceneId)!);
  notify(t('game.topBar.sceneActivated'), 'success');
}

function shareSceneWithPlayers(scene: SceneDocument): void {
  const host = hostSessionRef.value;
  if (!host) return;
  for (const other of host.state.listDocuments('Scene')) {
    if (other.id !== scene.id && other.active) {
      host.state.upsertDocument('Scene', { ...other, active: false });
    }
  }
  host.state.upsertDocument('Scene', { ...scene, active: true });
  canvasBridge?.resync();
}

function showSessionScene(scene: SceneDocument): void {
  const engine = engineRef.value;
  if (!engine) return;
  const copy = structuredClone(scene);
  scenesById.set(copy.id, copy);
  currentSceneRef.value = copy;
  activeSceneId.value = copy.id;
  engine.loadScene(copy, sceneBackgroundLoadOptions(copy));
  attachSceneBackgroundLater(copy);
  sceneHistory.reset(copy);
  tokenHudTokenId.value = null;
  syncAllTokenResourceBars();
  syncSceneMetaFromEngine();
}

function handlePreloadScene(sceneId: string): void {
  const sc = scenesById.get(sceneId);
  if (!sc) return;
  const hash = backgroundHashOf(sc);
  if (hash) void sceneAssets.pyramid(hash);
  notify(t('game.topBar.scenePreloaded'), 'info');
}

function handleResetSceneFog(sceneId: string): void {
  if (currentSceneRef.value?.id === sceneId) {
    engineRef.value?.resetFog();
    commitSceneMutation(t('game.tools.fogReset'));
  }
  notify(t('game.topBar.sceneFogReset'), 'info');
}

// ---------------------------------------------------------------------------
// Token HUD (Foundry RMB around token), 2-Way HP Sync & Real Actor Action HUD
// ---------------------------------------------------------------------------
function getPreparedActorById(actorId: string | null | undefined): ActorDocument | null {
  if (!actorId) return null;
  const raw = actorsList.value.find((a) => a.id === actorId);
  if (!raw) return null;
  return pluginManager.registry.runPrepareActorData(raw);
}

/**
 * Resolves the effective Actor for a scene Token (linked world Actor for PCs,
 * or live prepared Synthetic Token Actor merging `token.delta` + `statusEffects` for unlinked NPCs).
 */
function getEffectiveActorForToken(tok: TokenDocument | null | undefined): ActorDocument | null {
  if (!tok?.actorId) return null;
  const raw = actorsList.value.find((a) => a.id === tok.actorId) ?? null;
  return resolveEffectiveTokenActor(tok, raw, (a) => pluginManager.registry.runPrepareActorData(a));
}

const pinnedHudTokenId = ref<string | null>(null);
const lastPersistentTokenId = ref<string | null>(null);
const hudAutoFollow = ref(true);
const hoveredTokenId = ref<string | null>(null);
const hoveringTokenCard = ref(false);
const isCanvasDragActive = ref(false);
let hoverTooltipTimer: ReturnType<typeof setTimeout> | null = null;
let hoverLeaveTimer: ReturnType<typeof setTimeout> | null = null;
const resolvedAssetUrls = ref<Record<string, string>>({});

function resolveMediaUrl(src: string | null | undefined): string {
  if (!src) return '';
  if (!isAssetSrc(src)) return src;
  const hash = src.slice(ASSET_SRC_PREFIX.length);
  if (!hash) return '';
  const cached = resolvedAssetUrls.value[hash];
  if (cached) return cached;
  void sceneAssets.objectUrl(hash).then((url) => {
    if (url && resolvedAssetUrls.value[hash] !== url) {
      resolvedAssetUrls.value = { ...resolvedAssetUrls.value, [hash]: url };
    }
  });
  return '';
}

function getTokenVariants(tok: TokenDocument): readonly TokenVariant[] {
  if (tok.variants && tok.variants.length > 0) return tok.variants;
  const base = tok.actorId ? actorsList.value.find((a) => a.id === tok.actorId) : null;
  return base?.prototypeToken.variants ?? [];
}

function handleSelectTokenVariant(tokenId: string, variant: TokenVariant): void {
  const engine = engineRef.value;
  if (!engine) return;
  const tok = engine.tokens.getToken(tokenId);
  if (!tok || !canEditTokenDocument(tok)) return;
  engine.updateToken(tokenId, {
    activeVariantId: variant.id,
    texture: {
      ...tok.texture,
      src: variant.src,
      scaleX: variant.scaleX,
      scaleY: variant.scaleY,
    },
    ...(variant.ringColor ? { ring: { ...tok.ring, ringColor: variant.ringColor } } : {}),
  });
  commitSceneMutation(t('game.windows.token.variantsHeading'));
  syncSelectedTokenHud();
}

const tokenDisplayPolicy = computed(() => {
  void worldSettings.revision.value;
  return worldSettings.tokenDisplayPolicy(sheetLocale.value);
});

function canEditTokenDocument(tok: TokenDocument): boolean {
  if (isGm.value) return true;
  if (!tok.actorId) return false;
  const actor = actorsList.value.find((a) => a.id === tok.actorId);
  if (!actor) return false;
  const perm = resolveOwnership(actor.ownership, {
    id: viewerUserId.value,
    role: USER_ROLES.PLAYER,
  });
  return perm >= OWNERSHIP_LEVELS.OWNER;
}

function canViewTokenSheet(tok: TokenDocument): boolean {
  if (!tok.actorId) return false;
  if (isGm.value) return true;
  const actor = actorsList.value.find((a) => a.id === tok.actorId);
  if (!actor) return false;
  const perm = resolveOwnership(actor.ownership, {
    id: viewerUserId.value,
    role: USER_ROLES.PLAYER,
  });
  return perm >= OWNERSHIP_LEVELS.LIMITED;
}

function syncTokenResourcesForToken(tokenId: string, flash: 'damage' | 'heal' | null = null): void {
  const engine = engineRef.value;
  if (!engine) return;
  const tok = engine.tokens.getToken(tokenId);
  if (!tok) return;
  const actor = getEffectiveActorForToken(tok);
  const hp = resolveTokenHpState(tok, actor);
  engine.syncTokenResourceBars(tokenId, buildTokenResourceBars(tok, hp), flash);
}

function syncAllTokenResourceBars(): void {
  const engine = engineRef.value;
  if (!engine) return;
  for (const tok of engine.tokens.getAllTokens()) {
    syncTokenResourcesForToken(tok.id);
  }
}

function buildTokenHudSnapshotForId(tokenId: string): TokenHudSnapshot | null {
  const engine = engineRef.value;
  if (!engine) return null;
  const state = engine.tokens.getVisualState(tokenId);
  if (!state) return null;
  const tok = state.document;
  const actor = getEffectiveActorForToken(tok);
  const hp = resolveTokenHpState(tok, actor);
  const inCombat = Boolean(activeCombat.value?.combatants.some((c) => c.tokenId === tok.id));
  return {
    document: tok,
    hpCurrent: hp.current,
    hpMax: hp.max,
    hpTemp: hp.temp,
    shieldCurrent: hp.shieldCurrent,
    shieldMax: hp.shieldMax,
    targeted: state.targets.length > 0,
    inCombat,
    canEdit: canEditTokenDocument(tok),
    canOpenSheet: canViewTokenSheet(tok),
    screenBounds: engine.getTokenScreenBounds(tok.id),
  };
}

function syncSelectedTokenHud(): void {
  const detail = engineRef.value?.getSelectedTokenDetail() ?? null;
  if (!detail) {
    selectedTokenHud.value = null;
    tokenHudTokenId.value = null;
    return;
  }
  selectedTokenHud.value = buildTokenHudSnapshotForId(detail.document.id);
  if (hudAutoFollow.value && !pinnedHudTokenId.value) {
    lastPersistentTokenId.value = detail.document.id;
  }
  if (tokenHudTokenId.value && tokenHudTokenId.value !== detail.document.id) {
    tokenHudTokenId.value = null;
  }
}

const openTokenHudSnapshot = computed<TokenHudSnapshot | null>(() => {
  void tokenHudCameraTick.value;
  void editorRevision.value;
  void actorsList.value;
  void activeCombat.value;
  void selectedTokenHud.value;
  const id = tokenHudTokenId.value;
  if (!id) return null;
  return buildTokenHudSnapshotForId(id);
});

const persistentHudSnapshot = computed<TokenHudSnapshot | null>(() => {
  void tokenHudCameraTick.value;
  void editorRevision.value;
  void actorsList.value;
  void activeCombat.value;
  void selectedTokenHud.value;
  void installedPlugins.value;
  const engine = engineRef.value;
  // 1. Explicitly pinned actor/token always wins
  if (pinnedHudTokenId.value) {
    const pinnedSnap = buildTokenHudSnapshotForId(pinnedHudTokenId.value);
    if (pinnedSnap) return pinnedSnap;
  }
  // 2. Auto-follow currently selected token
  if (hudAutoFollow.value && selectedTokenHud.value) {
    return selectedTokenHud.value;
  }
  // 3. Persist last selected token on canvas (never vanishes when clicking empty map)
  if (lastPersistentTokenId.value) {
    const lastSnap = buildTokenHudSnapshotForId(lastPersistentTokenId.value);
    if (lastSnap) return lastSnap;
  }
  // 4. Player's own assigned character on the active scene (or GM's first friendly/PC token on load)
  if (engine) {
    const allTokens = engine.tokens.getAllTokens();
    const myCharId = pinnedCharacter.value?.actorId ?? null;
    if (myCharId) {
      const ownTok = allTokens.find((tk) => tk.actorId === myCharId);
      if (ownTok) {
        const ownSnap = buildTokenHudSnapshotForId(ownTok.id);
        if (ownSnap) return ownSnap;
      }
    }
    const preferred =
      allTokens.find((tk) => tk.actorLink && tk.disposition === 'friendly' && !tk.hidden) ??
      allTokens.find((tk) => Boolean(tk.actorId) && !tk.hidden) ??
      null;
    if (preferred) {
      return buildTokenHudSnapshotForId(preferred.id);
    }
  }
  return selectedTokenHud.value;
});

const persistentHudModel = computed<TokenHudModel | null>(() => {
  void editorRevision.value;
  void actorsList.value;
  void installedPlugins.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return null;
  const actor = getEffectiveActorForToken(hud.document);
  if (!actor) return null;
  return pluginManager.registry.buildTokenHudModel(hud.document, actor, sheetLocale.value);
});

const persistentHudPortrait = computed<string>(() => {
  void resolvedAssetUrls.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return '';
  const src = hud.document.texture.src;
  if (src) return resolveMediaUrl(src);
  const base = hud.document.actorId
    ? actorsList.value.find((a) => a.id === hud.document.actorId)
    : null;
  return portraitFor(base?.id ?? hud.document.id, hud.document.name, base?.img ?? '');
});

const persistentHudVariants = computed<readonly TokenVariant[]>(() => {
  void editorRevision.value;
  void actorsList.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return [];
  return getTokenVariants(hud.document);
});

const selectedTokenVariants = computed<readonly TokenVariant[]>(() => {
  void editorRevision.value;
  void actorsList.value;
  const hud = selectedTokenHud.value;
  if (!hud || !hud.canEdit) return [];
  return getTokenVariants(hud.document);
});

const selectedTokenScreenBounds = computed(() => {
  void tokenHudCameraTick.value;
  void selectedTokenHud.value;
  const id = selectedTokenHud.value?.document.id;
  if (!id || !engineRef.value) return null;
  return engineRef.value.getTokenScreenBounds(id);
});

const hoveredTokenTooltipData = computed<HoveredTokenTooltipData | null>(() => {
  void tokenHudCameraTick.value;
  void editorRevision.value;
  void actorsList.value;
  void resolvedAssetUrls.value;
  if (openTokenHudSnapshot.value) return null;
  const id = hoveredTokenId.value;
  const engine = engineRef.value;
  if (!id || !engine) return null;
  const tok = engine.tokens.getToken(id);
  if (!tok) return null;
  if (tok.hidden && !isGm.value) return null;
  const actor = getEffectiveActorForToken(tok);
  const hp = resolveTokenHpState(tok, actor);
  const rawImg = tok.texture.src || actor?.img || '';
  const portrait = rawImg ? resolveMediaUrl(rawImg) : portraitFor(actor?.id ?? tok.id, tok.name, '');
  return {
    token: tok,
    portrait,
    hpCurrent: hp.current,
    hpMax: hp.max,
    hpTemp: hp.temp,
    shieldCurrent: hp.shieldCurrent,
    shieldMax: hp.shieldMax,
    isOwner: canEditTokenDocument(tok),
    model: pluginManager.registry.buildTokenHudModel(tok, actor, sheetLocale.value),
    screenBounds: engine.getTokenScreenBounds(tok.id),
  };
});

const selectedTokenActions = computed<readonly SystemHudAction[]>(() => {
  void editorRevision.value;
  void actorsList.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return [];
  const actor = getEffectiveActorForToken(hud.document);
  if (!actor) return [];
  return pluginManager.registry.collectHudActions(hud.document, actor);
});

const canvasViewportSize = computed(() => {
  void tokenHudCameraTick.value;
  const el = canvasHost.value;
  return {
    width: el?.clientWidth || 1280,
    height: el?.clientHeight || 720,
  };
});

function commitHpForToken(tokenId: string, expr: string): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  const engine = engineRef.value;
  if (!hud || !engine || !hud.canEdit) return;
  const nextHp = parseRelativeOrAbsoluteValue(expr, hud.hpCurrent, 0, hud.hpMax);
  if (nextHp === null || nextHp === hud.hpCurrent) return;
  const delta = nextHp - hud.hpCurrent;
  const flash: 'damage' | 'heal' = delta < 0 ? 'damage' : 'heal';
  const rawActor = hud.document.actorId
    ? (actorsList.value.find((a) => a.id === hud.document.actorId) ?? null)
    : null;
  const mut = buildTokenHpMutation(hud.document, rawActor, nextHp, hud.hpMax);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch });
    syncTokenResourcesForToken(hud.document.id, flash);
  } else {
    engine.updateToken(mut.tokenId, { delta: mut.delta });
    syncTokenResourcesForToken(hud.document.id, flash);
    commitSceneMutation(t('game.hud.hp'), `hud:hp:${hud.document.id}`);
  }
  syncSelectedTokenHud();
}

function handleHudCommitHp(expr: string): void {
  const hud = openTokenHudSnapshot.value;
  if (!hud) return;
  commitHpForToken(hud.document.id, expr);
}

function commitShieldForToken(tokenId: string, expr: string): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  const engine = engineRef.value;
  if (!hud || !hud.canEdit || hud.shieldCurrent === null || hud.shieldMax === null) return;
  const nextShield = parseRelativeOrAbsoluteValue(expr, hud.shieldCurrent, 0, hud.shieldMax);
  if (nextShield === null || nextShield === hud.shieldCurrent) return;
  const effectiveActor = getEffectiveActorForToken(hud.document);
  if (!effectiveActor) return;
  const shield = effectiveActor.items.find(
    (it) =>
      it.type === 'shield' &&
      ((it.system as Record<string, unknown>).equipped === true ||
        (it.system as Record<string, unknown>).carryType === 'held'),
  );
  if (!shield) return;
  const sys = shield.system as Record<string, unknown>;
  const prevHp = (sys.hp as Record<string, unknown> | undefined) ?? {};
  const nextItems = effectiveActor.items.map((it) =>
    it.id === shield.id
      ? { ...it, system: { ...sys, hp: { ...prevHp, value: nextShield, max: hud.shieldMax } } }
      : it,
  );
  if (hud.document.actorLink && hud.document.actorId) {
    updateActorDoc(hud.document.actorId, { items: nextItems });
  } else if (engine) {
    const prevDelta = JSON.parse(JSON.stringify(hud.document.delta ?? {})) as Record<string, unknown>;
    prevDelta.items = nextItems;
    engine.updateToken(hud.document.id, { delta: prevDelta });
    commitSceneMutation(t('game.hud.hp'), `hud:shield:${hud.document.id}`);
  }
  syncTokenResourcesForToken(hud.document.id);
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

function handleHudCommitShield(expr: string): void {
  const hud = openTokenHudSnapshot.value;
  if (!hud) return;
  commitShieldForToken(hud.document.id, expr);
}

function handleHudCommitElevation(elevation: number): void {
  const hud = openTokenHudSnapshot.value;
  if (!hud || !engineRef.value || !hud.canEdit) return;
  engineRef.value.setTokenElevation(hud.document.id, elevation);
  commitSceneMutation(t('game.hud.elevation'), `hud:elev:${hud.document.id}`);
}

function applyConditionMutationToToken(
  tokenId: string,
  slug: string,
  nextValue: number | boolean | null,
): void {
  const engine = engineRef.value;
  if (!engine) return;
  const tok = engine.tokens.getToken(tokenId);
  if (!tok || !canEditTokenDocument(tok)) return;
  const rawActor = tok.actorId
    ? (actorsList.value.find((a) => a.id === tok.actorId) ?? null)
    : null;
  const mut = buildConditionSyncMutation(tok, rawActor, slug, nextValue);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
    for (const sceneTok of engine.tokens.getAllTokens()) {
      if (sceneTok.actorId === mut.actorId && sceneTok.actorLink) {
        engine.updateToken(sceneTok.id, { statusEffects: mut.statusEffects });
      }
    }
  } else {
    engine.updateToken(mut.tokenId, {
      delta: mut.delta,
      statusEffects: mut.statusEffects,
    });
  }
  syncTokenResourcesForToken(tokenId);
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

function handleHudIncrementStatus(spec: ConditionVisualSpec, targetTokenId?: string): void {
  const hud = targetTokenId ? buildTokenHudSnapshotForId(targetTokenId) : openTokenHudSnapshot.value;
  if (!hud || !hud.canEdit) return;
  const existing = hud.document.statusEffects.find(
    (s) => s === spec.slug || s.startsWith(`${spec.slug}:`),
  );
  if (spec.valued) {
    const curVal = existing ? Number(existing.split(':')[1] ?? '1') || 1 : 0;
    const nextVal = Math.min(spec.maxValue ?? 10, curVal + 1);
    applyConditionMutationToToken(hud.document.id, spec.slug, nextVal);
  } else if (existing) {
    applyConditionMutationToToken(hud.document.id, spec.slug, null);
  } else {
    applyConditionMutationToToken(hud.document.id, spec.slug, true);
  }
}

function handleHudDecrementStatus(spec: ConditionVisualSpec, targetTokenId?: string): void {
  const hud = targetTokenId ? buildTokenHudSnapshotForId(targetTokenId) : openTokenHudSnapshot.value;
  if (!hud || !hud.canEdit) return;
  const existing = hud.document.statusEffects.find(
    (s) => s === spec.slug || s.startsWith(`${spec.slug}:`),
  );
  if (!existing) return;
  if (spec.valued) {
    const curVal = Number(existing.split(':')[1] ?? '1') || 1;
    applyConditionMutationToToken(hud.document.id, spec.slug, curVal - 1 > 0 ? curVal - 1 : null);
  } else {
    applyConditionMutationToToken(hud.document.id, spec.slug, null);
  }
}

function handleHudClearStatuses(targetTokenId?: string): void {
  const hud = targetTokenId ? buildTokenHudSnapshotForId(targetTokenId) : openTokenHudSnapshot.value;
  const engine = engineRef.value;
  if (!hud || !engine || !hud.canEdit) return;
  const rawActor = hud.document.actorId
    ? (actorsList.value.find((a) => a.id === hud.document.actorId) ?? null)
    : null;
  const mut = buildClearConditionsMutation(hud.document, rawActor);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
    for (const sceneTok of engine.tokens.getAllTokens()) {
      if (sceneTok.actorId === mut.actorId && sceneTok.actorLink) {
        engine.updateToken(sceneTok.id, { statusEffects: [] });
      }
    }
  } else {
    engine.updateToken(mut.tokenId, { delta: mut.delta, statusEffects: [] });
  }
  syncTokenResourcesForToken(hud.document.id);
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

function handleHudToggleCombat(): void {
  const hud = openTokenHudSnapshot.value;
  if (!hud || !isGm.value) return;
  let combat = combatCtrl.getActiveCombat();
  if (!combat) {
    combat = combatCtrl.createCombat({ sceneId: currentSceneRef.value?.id ?? '' });
  }
  const existing = combat.combatants.find((c) => c.tokenId === hud.document.id);
  if (existing) {
    combatCtrl.removeCombatant(combat.id, existing.id);
  } else {
    const actor = getPreparedActorById(hud.document.actorId);
    combatCtrl.addCombatant(combat.id, {
      tokenId: hud.document.id,
      actorId: hud.document.actorId,
      sceneId: currentSceneRef.value?.id ?? '',
      name: hud.document.name,
      img: hud.document.texture.src,
      isNpc: actor ? actor.type !== 'character' : hud.document.disposition === 'hostile',
    });
  }
  refreshWorkspaceState();
  syncSelectedTokenHud();
}

function handleHudStatForToken(tokenId: string, pill: TokenHudStatPill): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  if (!hud || !pill.formula) return;
  handleSheetRoll(
    {
      label: pill.label,
      formula: pill.formula,
      kind: pill.kind === 'save' ? 'save' : pill.kind === 'skill' ? 'skill' : 'check',
      speakerAlias: hud.document.name,
    },
    hud.document.actorId ?? undefined,
  );
}

function handleHudSectionRollForToken(
  tokenId: string,
  payload: { label: string; formula: string },
): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  if (!hud || !payload.formula) return;
  handleSheetRoll(
    {
      label: payload.label,
      formula: payload.formula,
      kind: 'skill',
      speakerAlias: hud.document.name,
    },
    hud.document.actorId ?? undefined,
  );
}

function handleHudDrawerItemForToken(
  tokenId: string,
  ev: {
    item: TokenHudDrawerItem;
    formulaOverride?: string;
    rollDamage?: boolean;
    rollCrit?: boolean;
    variantLabel?: string;
  },
): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  if (!hud) return;
  const { item, formulaOverride, rollDamage, rollCrit, variantLabel } = ev;

  if (item.kind === 'condition' && item.conditionSlug) {
    const [slug, valRaw] = item.conditionSlug.split(':');
    const parsedVal = valRaw ? Number(valRaw) : null;
    applyConditionMutationToToken(
      hud.document.id,
      slug ?? item.conditionSlug,
      parsedVal && Number.isFinite(parsedVal) ? parsedVal : true,
    );
    return;
  }

  if ((rollDamage || rollCrit) && (item.damageFormula || item.critDamageFormula)) {
    const dmgFormula = rollCrit
      ? (item.critDamageFormula ?? item.damageFormula!)
      : item.damageFormula!;
    const rollLabel = rollCrit ? `${item.label} (${t('game.hud.critShort')})` : item.label;
    handleSheetRoll(
      {
        label: rollLabel,
        formula: dmgFormula,
        kind: 'damage',
        damageFormula: dmgFormula,
        damageType: item.damageType,
        traits: item.traits,
        img: item.img ?? null,
        speakerAlias: hud.document.name,
        skipDialog: true,
      },
      item.actorId ?? hud.document.actorId ?? undefined,
    );
    return;
  }

  const formula = formulaOverride ?? item.formula;
  if (formula) {
    const rollLabel = variantLabel ? `${item.label} (${variantLabel})` : item.label;
    handleSheetRoll(
      {
        label: rollLabel,
        formula,
        kind:
          item.kind === 'strike'
            ? 'attack'
            : item.kind === 'spell'
              ? 'spell'
              : item.kind === 'save'
                ? 'save'
                : 'skill',
        img: item.img ?? null,
        actionCost: item.actionCost ?? null,
        damageFormula: item.damageFormula,
        damageType: item.damageType,
        traits: item.traits,
        content: item.description,
        speakerAlias: hud.document.name,
      },
      item.actorId ?? hud.document.actorId ?? undefined,
    );
    return;
  }

  handleSheetChatCard(
    {
      title: item.label,
      subtitle: item.subtitle,
      traits: item.traits,
      img: item.img ?? null,
      actionCost: item.actionCost ?? null,
      content: item.description || item.subtitle || item.label,
      damageFormula: item.damageFormula,
      damageType: item.damageType,
      template: item.template ?? null,
      speakerAlias: hud.document.name,
    },
    item.actorId ?? hud.document.actorId ?? undefined,
  );
}

function handleHudActionForToken(tokenId: string, actionId: string): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  const engine = engineRef.value;
  if (!hud || !engine || !hud.canEdit) return;
  const provider = pluginManager.registry.getTokenHudProvider();
  const effectiveActor = getEffectiveActorForToken(hud.document);
  if (!provider?.onHudAction || !effectiveActor) return;
  const res = provider.onHudAction(effectiveActor, actionId, sheetLocale.value);
  if (!res) return;

  if (res.actorSystemPatch || res.actorItemsPatch) {
    if (hud.document.actorLink && hud.document.actorId) {
      updateActorDoc(hud.document.actorId, {
        ...(res.actorSystemPatch ? { system: res.actorSystemPatch } : {}),
        ...(res.actorItemsPatch ? { items: res.actorItemsPatch } : {}),
      });
    } else {
      const prevDelta = JSON.parse(JSON.stringify(hud.document.delta ?? {})) as Record<string, unknown>;
      if (res.actorSystemPatch) prevDelta.system = res.actorSystemPatch;
      if (res.actorItemsPatch) prevDelta.items = res.actorItemsPatch;
      engine.updateToken(hud.document.id, { delta: prevDelta });
      commitSceneMutation(t('game.hud.actionsTitle'));
    }
    syncTokenResourcesForToken(hud.document.id);
    editorRevision.value += 1;
    syncSelectedTokenHud();
  }
  if (res.tokenDispositionPatch) {
    engine.updateToken(hud.document.id, { disposition: res.tokenDispositionPatch });
    commitSceneMutation(t('game.hud.actionsTitle'));
    editorRevision.value += 1;
    syncSelectedTokenHud();
  }
  if (res.rollRequest) {
    handleSheetRoll(
      { ...res.rollRequest, speakerAlias: hud.document.name },
      hud.document.actorId ?? undefined,
    );
  }
  if (res.chatCard) {
    handleSheetChatCard(
      { ...res.chatCard, speakerAlias: hud.document.name },
      hud.document.actorId ?? undefined,
    );
  }
  if (res.message) {
    notify(res.message, 'info');
  }
}

function handleHudShortcutTrigger(tokenId: string, entry: HudShortcutEntry): void {
  if (entry.kind === 'macro') {
    void executeMacroById(entry.id);
    return;
  }
  if (entry.actionId) {
    handleHudActionForToken(tokenId, entry.actionId);
    return;
  }
  handleHudDrawerItemForToken(tokenId, {
    item: {
      id: entry.id,
      label: entry.label,
      img: entry.img ?? undefined,
      kind: entry.kind,
      formula: entry.formula,
      damageFormula: entry.damageFormula,
      damageType: entry.damageType,
      itemId: entry.itemId,
      actorId: entry.actorId,
      conditionSlug: entry.conditionSlug,
      subtitle: entry.subtitle,
    },
  });
}

function handleTokenHudHoverEnter(): void {
  hoveringTokenCard.value = true;
  if (hoverLeaveTimer) {
    clearTimeout(hoverLeaveTimer);
    hoverLeaveTimer = null;
  }
}

function handleTokenHudHoverLeave(): void {
  hoveringTokenCard.value = false;
  if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
  hoverLeaveTimer = setTimeout(() => {
    if (!hoveringTokenCard.value) {
      hoveredTokenId.value = null;
    }
  }, 220);
}

function handleActionHudTrigger(payload: QuickActionPayload): void {
  const hud = selectedTokenHud.value;
  const speakerAlias = hud?.document.name ?? undefined;
  if (payload.formula) {
    handleSheetRoll(
      {
        label: payload.label,
        formula: payload.formula,
        kind:
          payload.kind === 'strike'
            ? 'attack'
            : payload.kind === 'spell'
              ? 'spell'
              : payload.kind === 'save'
                ? 'save'
                : 'skill',
        img: payload.img ?? null,
        damageFormula: payload.damageFormula,
        damageType: payload.damageType,
        traits: payload.traits,
        content: payload.description,
        speakerAlias,
      },
      payload.actorId ?? hud?.document.actorId ?? undefined,
    );
  } else {
    handleSheetChatCard(
      {
        title: payload.label,
        subtitle: payload.subtitle,
        traits: payload.traits,
        img: payload.img ?? null,
        content: payload.description || payload.subtitle || payload.label,
        damageFormula: payload.damageFormula,
        damageType: payload.damageType,
        speakerAlias,
      },
      payload.actorId ?? hud?.document.actorId ?? undefined,
    );
  }
}

// ---------------------------------------------------------------------------
// Sidebar Resize Handle
// ---------------------------------------------------------------------------
function startSidebarResize(ev: PointerEvent): void {
  if (ev.button !== 0) return;
  ev.preventDefault();
  const startX = ev.clientX;
  const startWidth = sidebarWidth.value;

  const onMove = (e: PointerEvent) => {
    const next = Math.max(260, Math.min(560, Math.round(startWidth + (startX - e.clientX))));
    sidebarWidth.value = next;
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth.value));
    } catch {
      // ignore
    }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

// ---------------------------------------------------------------------------
// Chat, Rolls, Dice 3D, Macros, Search, Audio, Combat, Journals
// ---------------------------------------------------------------------------
function extractDiceSpecs(formula: string): DiceRollSpec[] {
  const specs: DiceRollSpec[] = [];
  const regex = /(\d*)d(4|6|8|10|12|20|100)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(formula)) !== null) {
    const count = Math.min(12, Math.max(1, Number(m[1] || '1')));
    const die = `d${m[2]}` as Dice3dType;
    const sides = Number(m[2]);
    for (let i = 0; i < count && specs.length < 12; i++) {
      specs.push({
        type: die,
        targetValue: Math.max(1, Math.min(sides, Math.ceil(Math.random() * sides))),
        theme: diceTheme.value,
      });
    }
  }
  return specs;
}

function markUserSpeaking(userId: string): void {
  const next = new Set(speakingUserIds.value);
  next.add(userId);
  speakingUserIds.value = next;
  window.setTimeout(() => {
    const after = new Set(speakingUserIds.value);
    after.delete(userId);
    speakingUserIds.value = after;
  }, 3000);
}

async function executeMacroById(macroId: string): Promise<void> {
  await macroCtrl.execute(macroId, {
    userId: viewerUserId.value,
    sceneId: currentSceneRef.value?.id ?? null,
    chat: (txt) => handleSendChat(txt),
    roll: (formula, flavor) => {
      const posted = chatCtrl.postInput(`/r ${formula}${flavor ? ` # ${flavor}` : ''}`, {
        author: {
          id: viewerUserId.value,
          name: isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer'),
          role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
        },
        defaultRollMode: chatRollMode.value,
      });
      refreshWorkspaceState();
      return Number(posted.message?.rolls[0]?.['total'] ?? 0);
    },
    notify: (msg) => notify(msg, 'info'),
    drawTable: (tableId) => handleRollTable(tableId),
  });
  refreshWorkspaceState();
}

/** Whisper names (`/w Ann Bob`, `/w gm`) to user ids of the session's players and GM. */
function resolveWhisperTargets(names: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const raw of names) {
    const name = raw.toLowerCase();
    for (const p of lobbyPlayers.value) {
      const isGmName = name === 'gm' || name === t('game.topBar.roleGm').toLowerCase();
      if ((isGmName && p.role >= USER_ROLES.ASSISTANT) || p.name.toLowerCase() === name) {
        ids.add(p.userId);
      }
    }
  }
  return [...ids];
}

function handleSendChat(rawInput: string): void {
  const trimmed = rawInput.trim();
  if (!trimmed) return;
  const senderName = isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer');
  markUserSpeaking(viewerUserId.value);
  const session = remotePlayerClient();
  if (session) {
    const action = chatInputCommand(
      trimmed,
      chatRollMode.value,
      {
        sceneId: currentSceneRef.value?.id ?? null,
        actorId: selectedCharacterId.value,
        tokenId: selectedTokenHud.value?.document.id ?? null,
        alias: selectedTokenHud.value?.document.name ?? null,
      },
      (names) => resolveWhisperTargets(names),
    );
    if (action) {
      sendPlayerCommand(session, action);
      return;
    }
  }
  const res = chatCtrl.postInput(trimmed, {
    author: {
      id: viewerUserId.value,
      name: senderName,
      role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
    defaultRollMode: chatRollMode.value,
    speaker: {
      scene: currentSceneRef.value?.id ?? null,
      token: selectedTokenHud.value?.document.id ?? null,
      alias: selectedTokenHud.value?.document.name ?? senderName,
    },
  });

  if (res.command.kind === 'macro' && res.command.macroName) {
    const found = macroCtrl.findByName(res.command.macroName);
    if (found) void executeMacroById(found.id);
  }

  if (/^\/(?:r|roll|gmroll|blindroll|selfroll)\s+/i.test(trimmed)) {
    const specs = extractDiceSpecs(trimmed);
    if (specs.length > 0) {
      dice3dRef.value?.rollDice(specs);
    }
  }
  refreshWorkspaceState();
}

function handleExportChat(): void {
  const text = chatCtrl.exportLog('markdown');
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `delve-chat-${Date.now()}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function handleRollTable(tableId: string): void {
  const outcome = tableCtrl.draw(tableId);
  if (outcome.exhausted) return;
  const summary = outcome.items.map((item) => item.result.text).join('; ');
  handleSendChat(`${outcome.tableName} (${outcome.roll.total}): ${summary}`);
  refreshWorkspaceState();
}

function makeJournalHostApi(): JournalWindowHostApi {
  return {
    journalCtrl,
    revision: editorRevision,
    isGm: isGm.value,
    viewerUserId: viewerUserId.value,
    delveImageUrls,
    delveBound: delveConnected,
    onMutated: (entryId) => {
      rebuildSearchIndex();
      refreshWorkspaceState();
      editorRevision.value += 1;
      void delveClient.notifyLocalChange('JournalEntry', entryId);
    },
    onInlineRoll: (formula) => handleSendChat(`/r ${formula}`),
    onUuidClick: (uuid) => {
      const id = uuid.split('.').pop();
      if (id && journalCtrl.getEntry(id)) handlePopoutJournal(id);
    },
    onOpenOwnership: (entryId) => openDocumentOwnership('JournalEntry', entryId),
    onPublishToDelve: (entryId) => {
      void delveClient.publishJournal(entryId);
    },
  };
}

function makeCompendiumHostApi(): CompendiumBrowserHostApi {
  return {
    searchIdx,
    revision: editorRevision,
    isGm: isGm.value,
    onImportEntry: (entry) => importCompendiumEntryToWorld(entry),
    onOpenWorldEntry: (entry) => openWorldSearchEntry(entry),
  };
}

function handlePopoutJournal(
  entryId: string,
  options: { initialPageId?: string | null; readOnly?: boolean; handout?: boolean } = {},
): void {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  const entry = journalCtrl.getEntry(entryId, viewer);
  if (!entry) return;
  openJournalWindow(floatingWindows, makeJournalHostApi(), entry.id, entry.name, { t }, options);
}

const LazySheetRichTextEditor = markRaw(
  defineAsyncComponent(() => import('../windows/TipTapJournalEditor.vue')),
);

const compendiumFilterRequest = shallowRef<CompendiumBrowserFilter | null>(null);

function openCompendiumBrowser(
  packId?: string | null,
  packLabel?: string,
  filter?: CompendiumBrowserFilter,
): void {
  const sysBrowser = pluginManager.registry.getCompendiumBrowser();
  if (sysBrowser && !packId) {
    compendiumFilterRequest.value = filter ? { ...filter } : null;
    openSystemCompendiumBrowserWindow(
      floatingWindows,
      sysBrowser,
      {
        locale: sheetLocale,
        isGm: isGm.value,
        initialTab: filter?.tab,
        initialCategory: filter?.category,
        initialQuery: filter?.text,
        initialFilters: filter?.filters,
        filterRequest: compendiumFilterRequest,
        importActor: (actor) => {
          actorsList.value = [...actorsList.value, actor];
          hostSessionRef.value?.state.upsertDocument('Actor', actor);
          rebuildSearchIndex();
          refreshWorkspaceState();
          editorRevision.value += 1;
        },
        importItem: (item) => {
          itemsList.value = [...itemsList.value, item];
          rebuildSearchIndex();
          refreshWorkspaceState();
          editorRevision.value += 1;
        },
        spawnActorOnScene: (actor) => {
          if (!actorsList.value.some((a) => a.id === actor.id)) {
            actorsList.value = [...actorsList.value, actor];
          }
          spawnActorTokenAt(actor.id);
        },
        postChatCard: (req) => handleSheetChatCard(req),
        openActorSheet: (actorId) => openActorSheet(actorId),
        openItemSheet: (itemId) => openItemSheet(itemId),
        close: () => {
          void floatingWindows.close(`sys-compendium:${sysBrowser.id}`);
        },
      },
      { t },
    );
    return;
  }
  openCompendiumBrowserWindow(
    floatingWindows,
    makeCompendiumHostApi(),
    { t },
    {
      packId: packId ?? null,
      packLabel,
    },
  );
}

function openCharacterBuilder(existingActorId?: string): void {
  const builder = pluginManager.registry.getCharacterBuilder();
  if (!builder) return;
  const existing = existingActorId
    ? (actorsList.value.find((a) => a.id === existingActorId) ?? null)
    : null;
  openCharacterBuilderWindow(
    floatingWindows,
    builder,
    {
      locale: sheetLocale,
      existingActor: existing,
      onComplete: (built, isUpdate) => {
        if (isUpdate) {
          actorsList.value = actorsList.value.map((a) =>
            a.id === built.id ? { ...built, updatedAt: Date.now() } : a,
          );
        } else {
          actorsList.value = [...actorsList.value, built];
        }
        hostSessionRef.value?.state.upsertDocument('Actor', built);
        rebuildSearchIndex();
        refreshWorkspaceState();
        editorRevision.value += 1;
        openActorSheet(built.id);
      },
      close: () => {
        const winId = existing ? `builder:${existing.id}` : `builder:${builder.id}`;
        void floatingWindows.close(winId);
      },
    },
    { t },
  );
}

function openSystemTool(toolId: string): void {
  const reg = pluginManager.registry.getSystemTool(toolId);
  if (!reg) return;
  if (reg.gmOnly && !isGm.value) return;

  const upsertWorldActor = (
    raw: ActorDocument,
    options?: { openSheet?: boolean; spawnOnScene?: boolean },
  ): ActorDocument => {
    const owned: ActorDocument =
      !isGm.value && viewerUserId.value
        ? {
            ...raw,
            ownership: {
              ...raw.ownership,
              users: {
                ...raw.ownership.users,
                [viewerUserId.value]: OWNERSHIP_LEVELS.OWNER,
              },
            },
          }
        : raw;
    const prepared = pluginManager.registry.runPrepareActorData(owned);
    const exists = actorsList.value.some((a) => a.id === prepared.id);
    actorsList.value = exists
      ? actorsList.value.map((a) =>
          a.id === prepared.id ? { ...prepared, updatedAt: Date.now() } : a,
        )
      : [...actorsList.value, prepared];
    hostSessionRef.value?.state.upsertDocument('Actor', prepared);
    void localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Actor', prepared);
    rebuildSearchIndex();
    refreshWorkspaceState();
    editorRevision.value += 1;
    if (options?.spawnOnScene) {
      spawnActorTokenAt(prepared.id);
    }
    if (options?.openSheet) {
      openActorSheet(prepared.id);
    }
    return prepared;
  };

  openSystemToolWindow(floatingWindows, reg, {
    locale: sheetLocale,
    isGm: isGm.value,
    revision: editorRevision,
    getWorldActors: () => actorsList.value,
    getSceneGrid: () => {
      const sc = currentSceneRef.value;
      if (!sc) return null;
      return {
        size: sc.grid.size,
        distance: sc.grid.distance,
        width: sc.width,
        height: sc.height,
      };
    },
    createActor: upsertWorldActor,
    spawnTokensOnScene: (
      entries: readonly SystemToolSpawnTokenInput[],
      options?: { addToCombat?: boolean; startCombat?: boolean },
    ) => {
      const engine = engineRef.value;
      if (!engine || entries.length === 0) return [];
      const sc = currentSceneRef.value;
      const gridSize = sc?.grid.size ?? 100;
      const cam = engine.camera.getState();
      const cols = Math.max(1, Math.ceil(Math.sqrt(entries.length)));
      const originX = Math.max(
        gridSize,
        Math.round((cam.x - (cols * gridSize) / 2) / gridSize) * gridSize,
      );
      const originY = Math.max(
        gridSize,
        Math.round((cam.y - (Math.ceil(entries.length / cols) * gridSize) / 2) / gridSize) *
          gridSize,
      );

      const ensuredActors = new Map<string, ActorDocument>();
      const spawned: TokenDocument[] = [];
      let combat = options?.addToCombat ? combatCtrl.getActiveCombat() : null;
      if (options?.addToCombat && !combat) {
        combat = combatCtrl.createCombat({ sceneId: sc?.id ?? '' });
      }

      entries.forEach((entry, idx) => {
        let actor = ensuredActors.get(entry.actor.id);
        if (!actor) {
          const already = actorsList.value.find((a) => a.id === entry.actor.id);
          actor = already ?? upsertWorldActor(entry.actor);
          ensuredActors.set(actor.id, actor);
        }
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = entry.x ?? originX + col * gridSize;
        const y = entry.y ?? originY + row * gridSize;
        const proto = actor.prototypeToken;
        const token = engine.addToken({
          name: entry.name ?? (proto.name || actor.name),
          displayName: proto.displayName,
          actorId: actor.id,
          actorLink: proto.actorLink ?? actor.type === 'character',
          x,
          y,
          width: entry.scale ? Math.max(0.5, proto.width * entry.scale) : proto.width,
          height: entry.scale ? Math.max(0.5, proto.height * entry.scale) : proto.height,
          hidden: entry.hidden ?? false,
          disposition:
            entry.disposition ??
            proto.disposition ??
            (actor.type === 'character' ? 'friendly' : 'hostile'),
          texture: {
            ...proto.texture,
            src: proto.texture.src || actor.img || '',
          },
          ring: structuredClone(proto.ring),
          bars: structuredClone(proto.bars),
          sight: structuredClone(proto.sight),
          detectionModes: structuredClone(proto.detectionModes),
          light: structuredClone(proto.light),
          auras: structuredClone(proto.auras),
        });
        spawned.push(token);

        if (combat && options?.addToCombat) {
          combatCtrl.addCombatant(combat.id, {
            actorId: actor.id,
            tokenId: token.id,
            sceneId: sc?.id ?? null,
            name: token.name,
            img: token.texture.src || actor.img || '',
            hidden: token.hidden,
            isNpc: actor.type !== 'character',
          });
        }
      });

      if (spawned.length > 0) {
        commitSceneMutation('spawn:encounter');
      }
      if (combat && options?.addToCombat) {
        if (options.startCombat && !combat.started) {
          combatCtrl.startCombat(combat.id);
        }
        combatsList.value = combatCtrl.listCombats();
        activeCombat.value = combatCtrl.getActiveCombat();
        sidebarTab.value = 'combat';
      }
      refreshWorkspaceState();
      return spawned;
    },
    openActorSheet: (actorId) => openActorSheet(actorId),
    notify: (message, tone) => notify(message, tone ?? 'info'),
    close: () => {
      void floatingWindows.close(`sys-tool:${reg.id}`);
    },
  });
}

function assignCharacterToPlayer(actorId: string, userId: string | null): void {
  if (!isGm.value) return;
  worldUsersList.value = worldUsersList.value.map((u) => {
    if (userId && u.id === userId) {
      return { ...u, characterId: actorId, updatedAt: Date.now() };
    }
    if (u.characterId === actorId && u.id !== userId) {
      return { ...u, characterId: null, updatedAt: Date.now() };
    }
    return u;
  });

  if (userId) {
    actorsList.value = actorsList.value.map((a) =>
      a.id === actorId
        ? {
            ...a,
            ownership: {
              ...a.ownership,
              users: { ...a.ownership.users, [userId]: OWNERSHIP_LEVELS.OWNER },
            },
            updatedAt: Date.now(),
          }
        : a,
    );
    const assignedUser = worldUsersList.value.find((u) => u.id === userId);
    if (assignedUser) {
      void localWorldStorage.putDocument(LOCAL_WORLD_ID, 'User', assignedUser);
      notify(t('sheets.assignedToast', { name: assignedUser.name }), 'success');
    }
  } else {
    notify(t('sheets.unassignedToast'), 'info');
  }
  const updatedActor = actorsList.value.find((a) => a.id === actorId);
  if (updatedActor) {
    hostSessionRef.value?.state.upsertDocument('Actor', updatedActor);
    void localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Actor', updatedActor);
  }
  // Seated players learn about their character from their User document in the session.
  const host = hostSessionRef.value?.state;
  if (host) {
    for (const u of worldUsersList.value) {
      const live = host.getDocument('User', u.id);
      if (live && live.characterId !== u.characterId) {
        host.upsertDocument('User', { ...live, characterId: u.characterId ?? null });
      }
    }
  }
  editorRevision.value += 1;
}

function openPrototypeTokenForActor(actorId: string): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  const ctx = makeEditorContext();
  if (!actor || !ctx) return;
  openPrototypeTokenWindow(
    floatingWindows,
    ctx,
    {
      actorId: actor.id,
      actorName: actor.name,
      getPrototypeActor: () => actorsList.value.find((a) => a.id === actorId) ?? null,
      onUpdatePrototype: (protoPatch) => {
        actorsList.value = actorsList.value.map((a) =>
          a.id === actorId
            ? {
                ...a,
                prototypeToken: { ...a.prototypeToken, ...protoPatch },
                updatedAt: Date.now(),
              }
            : a,
        );
        const updated = actorsList.value.find((a) => a.id === actorId);
        if (updated) hostSessionRef.value?.state.upsertDocument('Actor', updated);
        editorRevision.value += 1;
      },
    },
    { t },
  );
}

// ---------------------------------------------------------------------------
// Phase 26: Enrichers, Interactive Template Preview, Roll Modifier Dialog,
// Chat Card Combat Actions (IWR / Shield Block / Undo / Hero Point Reroll) &
// Live Combat Turn-Start / Turn-End Automation
// ---------------------------------------------------------------------------
const pendingRollDialog = shallowRef<{
  request: SheetRollRequest;
  actorId?: string;
  targetName: string | null;
  targetFlanking: boolean;
  flatChecks: ChatCardFlatCheck[];
} | null>(null);

function startInteractiveTemplatePreview(spec: ChatCardTemplateMeta): void {
  const engine = engineRef.value;
  if (!engine) return;
  engine.beginTemplatePreview(spec);
  notify(t('game.templatePreview.hint'), 'info');
}

function getPrimaryTargetToken(excludeTokenId?: string | null): TokenDocument | null {
  const engine = engineRef.value;
  if (!engine) return null;
  for (const tok of engine.tokens.getAllTokens()) {
    if (excludeTokenId && tok.id === excludeTokenId) continue;
    const vis = engine.tokens.getVisualState(tok.id);
    if (vis && vis.targets.length > 0) return tok;
  }
  return null;
}

function getTargetedOrSelectedTokens(): TokenDocument[] {
  const engine = engineRef.value;
  if (!engine) return [];
  const all = engine.tokens.getAllTokens();
  const targeted = all.filter(
    (tok) => (engine.tokens.getVisualState(tok.id)?.targets.length ?? 0) > 0,
  );
  if (targeted.length > 0) return targeted;
  const selectedIds = engine.tokens.getSelectedIds();
  const selected = all.filter((tok) => selectedIds.includes(tok.id));
  if (selected.length > 0) return selected;
  return selectedTokenHud.value ? [selectedTokenHud.value.document] : [];
}

function resolveActiveActorForEnricher(): ActorDocument | null {
  if (selectedTokenHud.value?.document.actorId) {
    return getPreparedActorById(selectedTokenHud.value.document.actorId);
  }
  if (selectedCharacterId.value) {
    return getPreparedActorById(selectedCharacterId.value);
  }
  const firstChar = actorsList.value.find((a) => a.type === 'character');
  return firstChar ? getPreparedActorById(firstChar.id) : null;
}

function handleEnricherCheck(check: ParsedCheckEnricher, ev: MouseEvent): void {
  const actor = resolveActiveActorForEnricher();
  const derived = (actor?.system?.['derived'] as Record<string, unknown> | undefined) ?? {};
  const slug = check.type.toLowerCase();
  let formula = '1d20';
  let kind: SheetRollRequest['kind'] = 'check';
  let modifiers: SheetRollRequest['modifiers'];

  const saves = derived['saves'] as
    Record<string, { formula?: string; modifiers?: SheetRollRequest['modifiers'] }> | undefined;
  const skills = derived['skills'] as
    | Record<
        string,
        { inspector?: { formula?: string; modifiers?: SheetRollRequest['modifiers'] } }
      >
    | undefined;
  const perception = derived['perception'] as
    { formula?: string; modifiers?: SheetRollRequest['modifiers'] } | undefined;

  if (saves && saves[slug]?.formula) {
    formula = saves[slug]!.formula!;
    modifiers = saves[slug]!.modifiers;
    kind = 'save';
  } else if (slug === 'perception' && perception?.formula) {
    formula = perception.formula;
    modifiers = perception.modifiers;
    kind = 'check';
  } else if (skills && skills[slug]?.inspector?.formula) {
    formula = skills[slug]!.inspector!.formula!;
    modifiers = skills[slug]!.inspector!.modifiers;
    kind = 'skill';
  }

  handleSheetRoll(
    {
      label: check.label,
      formula,
      kind,
      modifiers,
      traits: check.traits,
      dc: check.dc ?? undefined,
      skipDialog: ev.shiftKey,
      speakerAlias: actor?.name,
    },
    actor?.id,
  );
}

function handleEnricherDamage(damage: ParsedDamageEnricher, ev: MouseEvent): void {
  const actor = resolveActiveActorForEnricher();
  handleSheetRoll(
    {
      kind: 'damage',
      label: damage.label,
      formula: damage.formula,
      damageType: damage.damageType ?? undefined,
      traits: damage.damageType ? [damage.damageType] : undefined,
      skipDialog: !ev.shiftKey,
      speakerAlias: actor?.name,
    },
    actor?.id,
  );
}

function handleEnricherTemplate(tmpl: ParsedTemplateEnricher): void {
  startInteractiveTemplatePreview({
    t: tmpl.templateType,
    distance: tmpl.distance,
    width: tmpl.width,
    angle: tmpl.angle,
  });
}

function handleEnricherUuid(uuid: string, label: string): void {
  const parts = uuid.split('.');
  const lastId = parts[parts.length - 1] ?? uuid;
  const head = parts[0] ?? '';

  if (head === 'Actor' || actorsList.value.some((a) => a.id === lastId)) {
    if (actorsList.value.some((a) => a.id === lastId)) {
      openActorSheet(lastId);
      return;
    }
  }
  if (head === 'Item' || itemsList.value.some((it) => it.id === lastId)) {
    if (itemsList.value.some((it) => it.id === lastId)) {
      openItemSheet(lastId);
      return;
    }
  }
  if (head === 'JournalEntry' || journalCtrl.getEntry(lastId)) {
    if (journalCtrl.getEntry(lastId)) {
      handlePopoutJournal(lastId);
      return;
    }
  }
  if (head === 'Scene' && scenesById.has(lastId)) {
    handleViewScene(lastId);
    return;
  }
  if (head === 'Macro' && macroCtrl.getMacro(lastId)) {
    openMacroEditor(lastId);
    return;
  }

  // Compendium or named PF2e UUID -> open system compendium browser filtered to this entry
  const query = label && label !== uuid ? label : lastId.replace(/[-_]+/g, ' ');
  openCompendiumBrowser(null, undefined, { text: query });
}

provideEnricherHandlers({
  onCheck: (check, ev) => handleEnricherCheck(check, ev),
  onDamage: (damage, ev) => handleEnricherDamage(damage, ev),
  onTemplate: (tmpl) => handleEnricherTemplate(tmpl),
  onUuid: (uuid, label) => handleEnricherUuid(uuid, label),
  onInlineRoll: (formula, mode) => {
    const cmd = mode && mode.startsWith('/') ? mode : '/r';
    handleSendChat(`${cmd} ${formula}`);
  },
  localize: (key) => {
    const translated = t(key);
    return translated === key ? key.split('.').pop() || key : translated;
  },
});

function executeResolvedRoll(
  req: SheetRollRequest,
  actorId?: string,
  meta?: {
    targetName?: string | null;
    flanking?: boolean;
    flatChecks?: readonly ChatCardFlatCheck[];
    rollTwice?: 'normal' | 'fortune' | 'misfortune';
    heroPointReroll?: boolean;
  },
): void {
  const senderName = isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer');
  markUserSpeaking(viewerUserId.value);
  const flatChecks = meta?.flatChecks ?? req.flatChecks;
  const targetName = meta?.targetName ?? req.targetName ?? undefined;
  const flanking = meta?.flanking ?? false;
  const rollTwice = meta?.rollTwice ?? req.rollTwice;
  const heroPointReroll = meta?.heroPointReroll ?? req.heroPointReroll;

  const session = remotePlayerClient();
  if (session) {
    sendPlayerCommand(
      session,
      sheetRollCommand({
        formula: req.formula,
        flavor: req.flavor ?? req.label,
        content: req.content,
        rollMode: req.rollMode ?? chatRollMode.value,
        card: {
          kind: req.kind,
          modifiers: req.modifiers?.map((m) => ({
            label: m.label,
            value: m.modifier,
            type: m.type,
            enabled: m.enabled,
            suppressed: m.suppressed,
          })),
          traits: req.traits,
          dc: req.dc,
          damageFormula: req.damageFormula,
          damageType: req.damageType,
          img: req.img,
          actionCost: req.actionCost,
          rollTwice,
          heroPointReroll,
          flatChecks,
          targetName,
          flanking,
        },
        speaker: {
          sceneId: currentSceneRef.value?.id ?? null,
          actorId: actorId ?? null,
          tokenId: selectedTokenHud.value?.document.id ?? null,
          alias: req.speakerAlias ?? null,
        },
      }),
    );
    return;
  }
  chatCtrl.postStructuredRoll(
    {
      label: req.label,
      formula: req.formula,
      kind: req.kind,
      modifiers: req.modifiers?.map((m) => ({
        label: m.label,
        value: m.modifier,
        type: m.type,
        enabled: m.enabled,
        suppressed: m.suppressed,
      })),
      traits: req.traits,
      dc: req.dc,
      damageFormula: req.damageFormula,
      damageType: req.damageType,
      img: req.img,
      actionCost: req.actionCost,
      rollTwice,
      heroPointReroll,
      flatChecks,
      targetName,
      flanking,
      flavor: req.flavor ?? req.label,
      content: req.content,
      rollMode: req.rollMode ?? chatRollMode.value,
    },
    {
      author: {
        id: viewerUserId.value,
        name: senderName,
        role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
      },
      defaultRollMode: chatRollMode.value,
      speaker: {
        scene: currentSceneRef.value?.id ?? null,
        actor: actorId ?? null,
        token: selectedTokenHud.value?.document.id ?? null,
        alias: req.speakerAlias ?? senderName,
      },
    },
  );
  const specs = extractDiceSpecs(`/r ${req.formula}`);
  if (specs.length > 0) dice3dRef.value?.rollDice(specs);
  refreshWorkspaceState();
}

function handleSheetRoll(req: SheetRollRequest, actorId?: string): void {
  const engine = engineRef.value;
  const attackerToken =
    selectedTokenHud.value?.document ??
    (actorId
      ? (engine?.tokens.getAllTokens().find((tok) => tok.actorId === actorId) ?? null)
      : null);
  const attackerActor = getPreparedActorById(actorId ?? attackerToken?.actorId ?? null);

  let targetName: string | null = req.targetName ?? null;
  let targetFlanking = false;
  let flatChecks: ChatCardFlatCheck[] = req.flatChecks ? [...req.flatChecks] : [];
  let dc = req.dc;
  const modifiers = req.modifiers ? [...req.modifiers] : [];

  // Automatic PF2e attack context (Target AC, Flanking -2 AC, Cover, Stealth/Concealed/Hidden/Dazzled/Stupefied Flat Checks)
  if ((req.kind === 'attack' || req.kind === 'spell') && engine) {
    const targetToken = getPrimaryTargetToken(attackerToken?.id);
    if (targetToken) {
      targetName = targetToken.name;
      const targetActor = getEffectiveActorForToken(targetToken);
      const effectiveAttackerActor = attackerToken
        ? getEffectiveActorForToken(attackerToken)
        : attackerActor;
      const combatAuto = pluginManager.registry.getCombatAutomation();
      const sceneDoc = currentSceneRef.value;
      if (combatAuto) {
        const ctx = combatAuto.evaluateAttackContext({
          attackerToken,
          attackerActor: effectiveAttackerActor,
          targetToken,
          targetActor,
          allTokens: engine.tokens.getAllTokens(),
          gridSize: sceneDoc?.grid.size ?? 100,
          gridDistance: sceneDoc?.grid.distance ?? 5,
          attackTraits: req.traits,
          isSpell: req.kind === 'spell',
        });
        if (dc === undefined && ctx.targetAc !== null) dc = ctx.targetAc;
        targetFlanking = ctx.flanking;
        if (ctx.flatChecks.length > 0) flatChecks = ctx.flatChecks;
        if (ctx.extraModifiers.length > 0) modifiers.push(...ctx.extraModifiers);
      }
    }
  }

  const enrichedReq: SheetRollRequest = {
    ...req,
    dc,
    modifiers: modifiers.length > 0 ? modifiers : req.modifiers,
    targetName,
    flatChecks: flatChecks.length > 0 ? flatChecks : undefined,
  };

  // Damage rolls execute immediately unless user explicitly requested the dialog (`skipDialog === false`).
  // Check/Attack/Save/Skill/Spell rolls open RollModifierDialog by default; Shift+click inverts `skipRollDialog`.
  const isDamage = req.kind === 'damage';
  const shouldSkip = isDamage
    ? req.skipDialog !== false
    : Boolean(req.skipDialog) !== Boolean(props.skipRollDialog);

  if (shouldSkip) {
    executeResolvedRoll(enrichedReq, actorId, {
      targetName,
      flanking: targetFlanking,
      flatChecks,
    });
    return;
  }

  pendingRollDialog.value = {
    request: enrichedReq,
    actorId,
    targetName,
    targetFlanking,
    flatChecks,
  };
}

function handleRollDialogConfirm(result: RollDialogResult): void {
  const pending = pendingRollDialog.value;
  pendingRollDialog.value = null;
  if (!pending) return;
  executeResolvedRoll(
    {
      ...pending.request,
      formula: result.formula,
      modifiers: result.modifiers,
      rollMode: result.rollMode,
      dc: result.dc,
    },
    pending.actorId,
    {
      targetName: pending.targetName,
      flanking: pending.targetFlanking,
      flatChecks: pending.flatChecks,
      rollTwice: result.rollTwice,
    },
  );
}

// Register live chat card action handlers (IWR damage, Shield Block, Heal, Undo Damage, Hero Point Reroll, Place Template)
function registerChatCardActionHandlers(): () => void {
  const senderCtx = () => ({
    author: {
      id: viewerUserId.value,
      name: isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer'),
      role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
    defaultRollMode: chatRollMode.value,
  });

  const handleDamageOrHeal = (
    payload: {
      messageId: string;
      action: ChatCardActionType;
      amount?: number;
      damageType?: string;
    },
    msg: ChatMessageDocument,
  ): void => {
    const engine = engineRef.value;
    if (!engine) return;
    const targets = getTargetedOrSelectedTokens();
    if (targets.length === 0) {
      notify(t('game.combatAuto.noTargetToast'), 'warning');
      return;
    }
    const first = msg.rolls[0] as Record<string, unknown> | undefined;
    const rawAmount =
      typeof payload.amount === 'number'
        ? payload.amount
        : typeof first?.['total'] === 'number'
          ? first['total']
          : 0;
    const damageType =
      payload.damageType ??
      (typeof first?.['damageType'] === 'string' ? first['damageType'] : undefined);
    const isHealing = payload.action === 'applyHealing';
    const useShieldBlock = payload.action === 'applyShieldBlock';
    const multiplier =
      payload.action === 'applyHalfDamage' ? 0.5 : payload.action === 'applyDoubleDamage' ? 2 : 1;

    const combatAuto = pluginManager.registry.getCombatAutomation();
    const summaryLines: string[] = [];
    const undoEntries: ChatCardUndoEntry[] = [];
    let mutatedUnlinkedToken = false;

    for (const tok of targets) {
      const rawActor = tok.actorId
        ? (actorsList.value.find((a) => a.id === tok.actorId) ?? null)
        : null;
      if (combatAuto) {
        const res = combatAuto.applyDamage({
          token: tok,
          actor: rawActor,
          rawAmount,
          multiplier,
          damageType,
          isHealing,
          useShieldBlock,
          locale: sheetLocale.value,
        });
        if (res.actorSystemPatch && rawActor) {
          updateActorDoc(rawActor.id, {
            system: res.actorSystemPatch,
            ...(res.actorItemsPatch ? { items: res.actorItemsPatch } : {}),
          });
        } else if (res.actorItemsPatch && rawActor) {
          updateActorDoc(rawActor.id, { items: res.actorItemsPatch });
        }
        if (res.tokenDeltaPatch) {
          engine.updateToken(tok.id, { delta: res.tokenDeltaPatch });
          mutatedUnlinkedToken = true;
        }
        syncTokenResourcesForToken(tok.id, isHealing ? 'heal' : 'damage');
        summaryLines.push(res.summaryLine);
        undoEntries.push({
          tokenId: tok.id,
          actorId: rawActor?.id ?? null,
          hpBefore: res.hpBefore,
          hpAfter: res.hpAfter,
          hpMax: res.hpMax,
          tempBefore: res.tempBefore,
          tempAfter: res.tempAfter,
          shieldBefore: res.shieldBefore,
          shieldAfter: res.shieldAfter,
        });
      } else {
        const prepared = getPreparedActorById(tok.actorId);
        const cur = resolveTokenHpState(tok, prepared);
        const scaled = Math.max(0, Math.floor(rawAmount * multiplier));
        const nextHp = isHealing
          ? Math.min(cur.max, cur.current + scaled)
          : Math.max(0, cur.current - scaled);
        const mut = buildTokenHpMutation(tok, rawActor, nextHp, cur.max);
        if (mut.target === 'actor') {
          updateActorDoc(mut.actorId, { system: mut.systemPatch });
        } else {
          engine.updateToken(mut.tokenId, { delta: mut.delta });
          mutatedUnlinkedToken = true;
        }
        syncTokenResourcesForToken(tok.id, isHealing ? 'heal' : 'damage');
        summaryLines.push(`${tok.name}: ${cur.current} → ${nextHp}`);
        undoEntries.push({
          tokenId: tok.id,
          actorId: rawActor?.id ?? null,
          hpBefore: cur.current,
          hpAfter: nextHp,
          hpMax: cur.max,
          tempBefore: cur.temp,
          tempAfter: cur.temp,
          shieldBefore: null,
          shieldAfter: null,
        });
      }
    }

    if (mutatedUnlinkedToken) {
      commitSceneMutation(t('game.combatAuto.damageReportTitle'));
    }

    chatCtrl.postCard(
      {
        title: isHealing
          ? t('game.combatAuto.healReportTitle')
          : t('game.combatAuto.damageReportTitle'),
        content: summaryLines.join('\n'),
        isDamageReport: !isHealing,
        undoEntries,
      },
      senderCtx(),
    );
    syncSelectedTokenHud();
    refreshWorkspaceState();
  };

  const unsubs = [
    chatCtrl.registerCardAction('applyDamage', handleDamageOrHeal),
    chatCtrl.registerCardAction('applyHalfDamage', handleDamageOrHeal),
    chatCtrl.registerCardAction('applyDoubleDamage', handleDamageOrHeal),
    chatCtrl.registerCardAction('applyHealing', handleDamageOrHeal),
    chatCtrl.registerCardAction('applyShieldBlock', handleDamageOrHeal),
    chatCtrl.registerCardAction('undoDamage', (payload, msg) => {
      const engine = engineRef.value;
      const first = msg.rolls[0] as Record<string, unknown> | undefined;
      if (!engine || !first || first['undone'] === true) return;
      const entries = first['undoEntries'] as ChatCardUndoEntry[] | undefined;
      if (!Array.isArray(entries) || entries.length === 0) return;

      let mutatedToken = false;
      for (const entry of entries) {
        const tok = engine.tokens.getToken(entry.tokenId);
        const rawActor = entry.actorId
          ? (actorsList.value.find((a) => a.id === entry.actorId) ?? null)
          : null;
        if (tok && tok.actorLink && rawActor) {
          const mut = buildTokenHpMutation(tok, rawActor, entry.hpBefore, entry.hpMax);
          if (mut.target === 'actor') {
            const attrs =
              (mut.systemPatch['attributes'] as Record<string, unknown> | undefined) ?? {};
            const attrHp = (attrs['hp'] as Record<string, unknown> | undefined) ?? {};
            mut.systemPatch['attributes'] = {
              ...attrs,
              hp: { ...attrHp, value: entry.hpBefore, max: entry.hpMax, temp: entry.tempBefore },
            };
            let nextItems: ItemDocument[] | undefined;
            if (entry.shieldBefore !== null) {
              const shield = rawActor.items.find((it) => it.type === 'shield');
              if (shield) {
                const s = shield.system as Record<string, unknown>;
                const shHp = (s['hp'] as Record<string, unknown> | undefined) ?? {};
                nextItems = rawActor.items.map((it) =>
                  it.id === shield.id
                    ? {
                        ...it,
                        system: { ...s, hp: { ...shHp, value: entry.shieldBefore }, broken: false },
                      }
                    : it,
                );
              }
            }
            updateActorDoc(rawActor.id, {
              system: mut.systemPatch,
              ...(nextItems ? { items: nextItems } : {}),
            });
          }
        } else if (tok) {
          const mut = buildTokenHpMutation(tok, rawActor, entry.hpBefore, entry.hpMax);
          if (mut.target === 'tokenDelta') {
            engine.updateToken(tok.id, { delta: mut.delta });
            mutatedToken = true;
          }
        }
        if (tok) syncTokenResourcesForToken(tok.id, 'heal');
      }

      chatCtrl.markMessageUndone(payload.messageId);
      if (mutatedToken) commitSceneMutation(t('docs.chat.undoDamage'));
      notify(t('game.combatAuto.undoneToast'), 'info');
      syncSelectedTokenHud();
      refreshWorkspaceState();
    }),
    chatCtrl.registerCardAction('heroPointReroll', (_payload, msg) => {
      const first = msg.rolls[0] as Record<string, unknown> | undefined;
      if (!first) return;
      const actorId = msg.speaker.actor ?? selectedTokenHud.value?.document.actorId ?? null;
      const actor = actorId ? (actorsList.value.find((a) => a.id === actorId) ?? null) : null;
      const combatAuto = pluginManager.registry.getCombatAutomation();
      if (actor && combatAuto?.spendHeroPoint) {
        const spent = combatAuto.spendHeroPoint(actor);
        if (!spent.ok) {
          notify(t('game.combatAuto.noHeroPointsToast'), 'warning');
          return;
        }
        if (spent.actorSystemPatch) {
          updateActorDoc(actor.id, { system: spent.actorSystemPatch });
        }
        notify(t('game.combatAuto.heroPointSpentToast', { left: spent.remaining }), 'success');
      }
      const rawFormula = typeof first['formula'] === 'string' ? first['formula'] : '1d20';
      const cleanFormula = rawFormula.replace(/\b2d20k[hl]1\b/i, '1d20');
      const kind = (first['kind'] as SheetRollRequest['kind']) ?? 'check';
      const modsRaw = Array.isArray(first['modifiers']) ? first['modifiers'] : [];
      const modifiers = modsRaw
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m, idx) => ({
          slug: String(m['slug'] ?? `mod-${idx}`),
          label: String(m['label'] ?? ''),
          modifier: Number(m['modifier'] ?? m['value'] ?? 0),
          type: typeof m['type'] === 'string' ? m['type'] : undefined,
          enabled: m['enabled'] !== false,
          suppressed: Boolean(m['suppressed']),
        }));
      executeResolvedRoll(
        {
          label: msg.flavor || t('docs.chat.heroPointTag'),
          formula: cleanFormula,
          kind,
          modifiers,
          traits: Array.isArray(first['traits']) ? first['traits'].map(String) : undefined,
          dc: typeof first['dc'] === 'number' ? first['dc'] : undefined,
          damageFormula:
            typeof first['damageFormula'] === 'string' ? first['damageFormula'] : undefined,
          damageType: typeof first['damageType'] === 'string' ? first['damageType'] : undefined,
          img: typeof first['img'] === 'string' ? first['img'] : undefined,
          speakerAlias: msg.speaker.alias ?? undefined,
          rollMode: msg.rollMode,
        },
        actorId ?? undefined,
        {
          targetName: typeof first['targetName'] === 'string' ? first['targetName'] : null,
          flanking: first['flanking'] === true,
          rollTwice: 'fortune',
          heroPointReroll: true,
        },
      );
    }),
    chatCtrl.registerCardAction('placeTemplate', (_payload, msg) => {
      const first = msg.rolls[0] as Record<string, unknown> | undefined;
      const tmpl = first?.['template'] as ChatCardTemplateMeta | undefined;
      if (tmpl && typeof tmpl.distance === 'number') {
        startInteractiveTemplatePreview(tmpl);
      }
    }),
  ];

  return () => {
    for (const off of unsubs) off();
  };
}
const disposeChatCardActions = registerChatCardActionHandlers();

/**
 * The active system's initiative formula for each combatant's actor (PF2e: Perception or the
 * initiative statistic); the tracker's default `1d20` when the system has none.
 */
function systemInitiativeResolver():
  ((combatant: { actorId: string | null }) => string) | undefined {
  const hook = pluginManager.registry.getCombatHooks()?.initiativeFormula;
  if (!hook) return undefined;
  return (combatant) => {
    const actor = combatant.actorId
      ? (actorsList.value.find((a) => a.id === combatant.actorId) ?? null)
      : null;
    try {
      return hook(actor) || '1d20';
    } catch {
      return '1d20';
    }
  };
}

/** "Roll damage" on an attack or spell card: a damage roll by the same speaker, with the damage type as a trait. */
function handleFollowupDamage(messageId: string): void {
  const msg = chatCtrl.getAllMessages().find((m) => m.id === messageId);
  const first = msg?.rolls[0] as Record<string, unknown> | undefined;
  const formula = typeof first?.['damageFormula'] === 'string' ? first['damageFormula'] : '';
  if (!msg || !formula) return;
  const damageType = typeof first?.['damageType'] === 'string' ? first['damageType'] : undefined;
  handleSheetRoll(
    {
      kind: 'damage',
      label: msg.flavor
        ? t('sheets.chat.damageOf', { name: msg.flavor })
        : t('sheets.chat.rollDamage'),
      formula,
      damageType,
      traits: damageType ? [damageType] : undefined,
      speakerAlias: msg.speaker.alias ?? undefined,
    },
    msg.speaker.actor ?? undefined,
  );
}

function handleSheetChatCard(req: SheetChatCardRequest, actorId?: string): void {
  const senderName = isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer');
  const session = remotePlayerClient();
  if (session) {
    sendPlayerCommand(session, {
      type: 'chat.send',
      content: req.content,
      flavor: req.subtitle ? `${req.title} — ${req.subtitle}` : req.title,
      rollMode: req.rollMode ?? chatRollMode.value,
      speaker: {
        sceneId: currentSceneRef.value?.id ?? null,
        actorId: actorId ?? null,
        alias: req.speakerAlias ?? null,
      },
    });
    return;
  }
  chatCtrl.postCard(
    {
      title: req.title,
      subtitle: req.subtitle,
      traits: req.traits,
      content: req.content,
      formula: req.formula,
      damageFormula: req.damageFormula,
      damageType: req.damageType,
      img: req.img,
      actionCost: req.actionCost,
      template: req.template,
      rollMode: req.rollMode ?? chatRollMode.value,
    },
    {
      author: {
        id: viewerUserId.value,
        name: senderName,
        role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
      },
      defaultRollMode: chatRollMode.value,
      speaker: {
        scene: currentSceneRef.value?.id ?? null,
        actor: actorId ?? null,
        alias: req.speakerAlias ?? senderName,
      },
    },
  );
  refreshWorkspaceState();
}

function updateActorDoc(
  actorId: string,
  patch: Partial<ActorDocument> & { system?: Record<string, unknown> },
): void {
  actorsList.value = actorsList.value.map((a) =>
    a.id === actorId
      ? {
          ...a,
          ...patch,
          system: patch.system ? { ...patch.system } : a.system,
          updatedAt: Date.now(),
        }
      : a,
  );
  const updated = actorsList.value.find((a) => a.id === actorId);
  if (updated) hostSessionRef.value?.state.upsertDocument('Actor', updated);
  // A player's edit is applied optimistically and validated by the host (ACL), which echoes it back.
  const session = remotePlayerClient();
  if (session) sendPlayerCommand(session, actorUpdateCommand(actorId, patch));
  // Keep ALL scene tokens of this actor synchronized in real time (name, portrait, HP, conditions, variants)
  if (engineRef.value && updated) {
    const syncedStatuses = conditionRecordToStatusEffects(
      updated.system.conditions as Record<string, unknown> | undefined,
      updated.items,
    );
    for (const tok of engineRef.value.tokens.getAllTokens()) {
      if (tok.actorId !== actorId) continue;
      const tokPatch: Partial<TokenDocument> = {};
      if (patch.name !== undefined && (tok.actorLink || !tok.delta?.name)) {
        tokPatch.name = updated.name;
      }
      if (patch.img !== undefined && !tok.activeVariantId && updated.img) {
        tokPatch.texture = { ...tok.texture, src: updated.img };
      }
      if (patch.prototypeToken?.variants !== undefined) {
        tokPatch.variants = JSON.parse(JSON.stringify(patch.prototypeToken.variants)) as TokenVariant[];
      }
      if (tok.actorLink && (patch.system !== undefined || patch.items !== undefined)) {
        tokPatch.statusEffects = syncedStatuses;
      }
      if (Object.keys(tokPatch).length > 0) {
        engineRef.value.updateToken(tok.id, tokPatch);
      }
      syncTokenResourcesForToken(tok.id);
    }
  }
  rebuildSearchIndex();
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

/**
 * Opens the appropriate sheet for a scene token:
 * - Linked token (`actorLink: true`): opens the world Actor sheet directly.
 * - Unlinked NPC token (`actorLink: false`): opens a Foundry-style Synthetic Token Actor Sheet
 *   reading/writing that specific token's `delta` (HP, conditions, effects, name) cleanly!
 */
function openTokenActorSheet(tokenId: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  const tok = engine.tokens.getToken(tokenId);
  if (!tok?.actorId) return;
  if (tok.actorLink) {
    openActorSheet(tok.actorId);
    return;
  }
  const baseActor = actorsList.value.find((a) => a.id === tok.actorId);
  if (!baseActor) return;
  const baseCtx = buildActorSheetContext(baseActor.id);
  if (!isGm.value && baseCtx.permission <= OWNERSHIP_LEVELS.NONE) return;

  const readToken = (): TokenDocument | null => engineRef.value?.tokens.getToken(tokenId) ?? null;

  const syntheticCtx: SheetContext<ActorDocument> = {
    ...baseCtx,
    getDocument: () => {
      const curTok = readToken();
      const curBase = actorsList.value.find((a) => a.id === baseActor.id) ?? null;
      return curTok ? resolveEffectiveTokenActor(curTok, curBase, (a) => pluginManager.registry.runPrepareActorData(a)) : null;
    },
    getRawDocument: () => {
      const curTok = readToken();
      const curBase = actorsList.value.find((a) => a.id === baseActor.id) ?? null;
      return curTok ? resolveEffectiveTokenActor(curTok, curBase, (a) => a) : null;
    },
    updateDocument: (patch) => {
      const curTok = readToken();
      if (!curTok || !engineRef.value || !canEditTokenDocument(curTok)) return;
      const prevDelta = JSON.parse(JSON.stringify(curTok.delta ?? {})) as Record<string, unknown>;
      const tokPatch: Partial<TokenDocument> = {};
      if (patch.name !== undefined) {
        prevDelta.name = patch.name;
        tokPatch.name = patch.name;
      }
      if (patch.img !== undefined) {
        prevDelta.img = patch.img;
        if (!curTok.activeVariantId) {
          tokPatch.texture = { ...curTok.texture, src: patch.img };
        }
      }
      if (patch.system !== undefined) {
        const nextSys = JSON.parse(JSON.stringify(patch.system)) as Record<string, unknown>;
        delete nextSys.derived;
        prevDelta.system = nextSys;
        if (nextSys.conditions !== undefined) {
          const deltaItems = Array.isArray(prevDelta.items) ? (prevDelta.items as ItemDocument[]) : [];
          tokPatch.statusEffects = conditionRecordToStatusEffects(
            nextSys.conditions as Record<string, unknown>,
            deltaItems,
          );
        }
      }
      if (patch.items !== undefined) {
        prevDelta.items = JSON.parse(JSON.stringify(patch.items)) as ItemDocument[];
      }
      tokPatch.delta = prevDelta;
      engineRef.value.updateToken(tokenId, tokPatch);
      syncTokenResourcesForToken(tokenId);
      commitSceneMutation(t('game.history.objectEdit'));
      editorRevision.value += 1;
      syncSelectedTokenHud();
    },
    addEmbeddedItem: (item) => {
      const curTok = readToken();
      if (!curTok || !engineRef.value || !canEditTokenDocument(curTok)) return;
      const curBase = actorsList.value.find((a) => a.id === baseActor.id) ?? null;
      const mut = buildEmbedItemOnTokenMutation(curTok, curBase, item);
      if (mut.target === 'tokenDelta') {
        engineRef.value.updateToken(tokenId, { delta: mut.delta, statusEffects: mut.statusEffects });
        syncTokenResourcesForToken(tokenId);
        commitSceneMutation(t('game.history.objectEdit'));
        editorRevision.value += 1;
        syncSelectedTokenHud();
      }
    },
    deleteEmbeddedItem: (itemId) => {
      const curTok = readToken();
      if (!curTok || !engineRef.value || !canEditTokenDocument(curTok)) return;
      const prevDelta = JSON.parse(JSON.stringify(curTok.delta ?? {})) as Record<string, unknown>;
      const deltaItems = Array.isArray(prevDelta.items) ? (prevDelta.items as ItemDocument[]) : [];
      prevDelta.items = deltaItems.filter((it) => it.id !== itemId);
      const deleted = Array.isArray(prevDelta.deletedItemIds)
        ? ([...(prevDelta.deletedItemIds as string[])])
        : [];
      if (!deleted.includes(itemId)) deleted.push(itemId);
      prevDelta.deletedItemIds = deleted;
      engineRef.value.updateToken(tokenId, { delta: prevDelta });
      syncTokenResourcesForToken(tokenId);
      commitSceneMutation(t('game.history.objectEdit'));
      editorRevision.value += 1;
      syncSelectedTokenHud();
    },
  };

  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: syntheticCtx as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: `token:${tokenId}`,
      documentName: tok.name || baseActor.name,
      documentType: 'Actor',
      subtype: baseActor.type,
    },
    { t },
  );
}

function buildActorSheetContext(actorId: string): SheetContext<ActorDocument> {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  const initialActor = actorsList.value.find((a) => a.id === actorId);
  const perm = initialActor
    ? resolveOwnership(initialActor.ownership, viewer)
    : OWNERSHIP_LEVELS.NONE;
  const editable = isGm.value || perm >= OWNERSHIP_LEVELS.OWNER;
  const isLimited = !isGm.value && perm === OWNERSHIP_LEVELS.LIMITED;

  return {
    documentType: 'Actor',
    getDocument: () => {
      const raw = actorsList.value.find((a) => a.id === actorId) ?? null;
      if (!raw) return null;
      return pluginManager.registry.runPrepareActorData(raw);
    },
    getRawDocument: () => actorsList.value.find((a) => a.id === actorId) ?? null,
    revision: editorRevision,
    isGm: isGm.value,
    permission: perm,
    editable,
    isLimited,
    locale: sheetLocale,
    updateDocument: (patch) => {
      if (!editable) return;
      updateActorDoc(actorId, patch);
    },
    addEmbeddedItem: (item) => {
      if (!editable) return;
      const actor = actorsList.value.find((a) => a.id === actorId);
      if (!actor) return;
      const copy = createDocument('Item', { ...structuredClone(item), id: undefined });
      updateActorDoc(actorId, { items: [...actor.items, copy] });
    },
    updateEmbeddedItem: (itemId, patch) => {
      if (!editable) return;
      const actor = actorsList.value.find((a) => a.id === actorId);
      if (!actor) return;
      const nextItems = actor.items.map((it) =>
        it.id === itemId
          ? { ...it, ...patch, system: patch.system ? { ...patch.system } : it.system }
          : it,
      );
      updateActorDoc(actorId, { items: nextItems });
    },
    deleteEmbeddedItem: (itemId) => {
      if (!editable) return;
      const actor = actorsList.value.find((a) => a.id === actorId);
      if (!actor) return;
      updateActorDoc(actorId, { items: actor.items.filter((it) => it.id !== itemId) });
    },
    roll: (req) => handleSheetRoll(req, actorId),
    postChatCard: (req) => handleSheetChatCard(req, actorId),
    openItemSheet: (item) => openItemSheet(item.id, actorId),
    openPrototypeTokenConfig: () => openPrototypeTokenForActor(actorId),
    openOwnership: () => openDocumentOwnership('Actor', actorId),
    openCompendium: (filter) => openCompendiumBrowser(null, undefined, filter),
    openCharacterBuilder: pluginManager.registry.getCharacterBuilder()
      ? (id) => openCharacterBuilder(id ?? actorId)
      : undefined,
    openFilePicker: (opts) =>
      openFiles({
        accept: opts.accept ?? 'image',
        onPick: (ref) => opts.onPick(ref),
      }),
    richTextEditor: LazySheetRichTextEditor,
    getSystemSetting: <T = unknown>(key: string): T | undefined => {
      const sysId = props.world.system;
      if (!sysId) return undefined;
      const val = pluginManager.registry.getSetting(sysId, key);
      if (val !== undefined) return val as T;
      return pluginManager.registry.getSetting(`delve.system.${sysId}`, key) as T | undefined;
    },
    placeTemplate: (tpl) => {
      engineRef.value?.beginTemplatePreview({
        t: tpl.t,
        distance: tpl.distance,
        width: tpl.width ?? 5,
        angle: tpl.angle ?? (tpl.t === 'cone' ? 90 : 53),
      });
    },
    spawnTokenOnScene: () => spawnActorTokenAt(actorId),
    spawnActorToken: (otherId) => spawnActorTokenAt(otherId),
    openActorSheet: (otherId) => openActorSheet(otherId),
    getWorldActors: () => actorsList.value,
    updateWorldActor: (otherId, patch) => {
      if (!editable) return;
      updateActorDoc(otherId, patch);
    },
    getWorldUsers: () => worldUsersList.value,
    assignCharacterToUser: (uid) => assignCharacterToPlayer(actorId, uid),
    handleDrop: (payload: SheetDropPayload) => {
      if (!editable) return;
      const attachDroppedItem = (rawItem: ItemDocument) => {
        const actor = actorsList.value.find((a) => a.id === actorId);
        if (!actor) return;
        const nextSys = { ...(rawItem.system ?? {}) };
        if (payload.targetContainerId !== undefined) {
          nextSys['containerId'] = payload.targetContainerId;
          if (payload.targetContainerId) nextSys['carryType'] = 'stowed';
        }
        const nextFlags = { ...(rawItem.flags ?? {}) };
        if (payload.targetSlot) {
          nextFlags['pf2e'] = {
            ...((nextFlags['pf2e'] as Record<string, unknown> | undefined) ?? {}),
            slotKey: payload.targetSlot,
          };
        }
        const copy = createDocument('Item', {
          ...structuredClone(rawItem),
          id: undefined,
          system: nextSys,
          flags: nextFlags,
        });
        const baseItems = payload.replaceSingleton
          ? actor.items.filter((it) => it.type !== copy.type)
          : actor.items;
        updateActorDoc(actorId, { items: [...baseItems, copy] });
        notify(t('sheets.itemDroppedToast', { name: copy.name }), 'success');
      };
      if (payload.kind === 'Item') {
        const src = itemsList.value.find((i) => i.id === payload.id);
        if (!src) return;
        attachDroppedItem(src);
      } else if (payload.kind === 'CompendiumEntry' && payload.documentType === 'Item') {
        const browser = pluginManager.registry.getCompendiumBrowser();
        if (browser?.instantiateEntry) {
          void browser.instantiateEntry(payload.id, sheetLocale.value).then((res) => {
            if (res?.kind === 'Item') attachDroppedItem(res.doc);
          });
        }
      }
    },
    getExtraTabs: () => pluginManager.registry.getSheetTabs('Actor'),
  };
}

function buildItemSheetContext(
  itemId: string,
  parentActorId?: string | null,
): SheetContext<ItemDocument> {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  const parentActor = parentActorId
    ? (actorsList.value.find((a) => a.id === parentActorId) ?? null)
    : null;
  const worldItem = parentActorId ? null : (itemsList.value.find((i) => i.id === itemId) ?? null);
  const perm = parentActor
    ? resolveOwnership(parentActor.ownership, viewer)
    : worldItem
      ? resolveOwnership(worldItem.ownership, viewer)
      : OWNERSHIP_LEVELS.NONE;
  const editable = isGm.value || perm >= OWNERSHIP_LEVELS.OWNER;

  const getRawItem = (): ItemDocument | null => {
    if (parentActorId) {
      const a = actorsList.value.find((x) => x.id === parentActorId);
      return a?.items.find((it) => it.id === itemId) ?? null;
    }
    return itemsList.value.find((i) => i.id === itemId) ?? null;
  };

  return {
    documentType: 'Item',
    parentActorId: parentActorId ?? null,
    getDocument: () => {
      const raw = getRawItem();
      if (!raw) return null;
      const parent = parentActorId
        ? (actorsList.value.find((x) => x.id === parentActorId) ?? null)
        : null;
      return pluginManager.registry.runPrepareItemData(raw, parent);
    },
    getRawDocument: getRawItem,
    revision: editorRevision,
    isGm: isGm.value,
    permission: perm,
    editable,
    isLimited: !isGm.value && perm === OWNERSHIP_LEVELS.LIMITED,
    locale: sheetLocale,
    updateDocument: (patch) => {
      if (!editable) return;
      if (parentActorId) {
        const actor = actorsList.value.find((x) => x.id === parentActorId);
        if (!actor) return;
        const nextItems = actor.items.map((it) =>
          it.id === itemId
            ? { ...it, ...patch, system: patch.system ? { ...patch.system } : it.system }
            : it,
        );
        updateActorDoc(parentActorId, { items: nextItems });
      } else {
        itemsList.value = itemsList.value.map((i) =>
          i.id === itemId
            ? {
                ...i,
                ...patch,
                system: patch.system ? { ...patch.system } : i.system,
                updatedAt: Date.now(),
              }
            : i,
        );
        rebuildSearchIndex();
        editorRevision.value += 1;
      }
    },
    addEmbeddedItem: () => undefined,
    updateEmbeddedItem: () => undefined,
    deleteEmbeddedItem: () => undefined,
    roll: (req) => handleSheetRoll(req, parentActorId ?? undefined),
    postChatCard: (req) => handleSheetChatCard(req, parentActorId ?? undefined),
    openItemSheet: (it) => openItemSheet(it.id, parentActorId),
    openPrototypeTokenConfig: () => undefined,
    openOwnership: () => {
      if (!parentActorId) openDocumentOwnership('Item', itemId);
    },
    openCompendium: (filter) => openCompendiumBrowser(null, undefined, filter),
    openFilePicker: (opts) =>
      openFiles({
        accept: opts.accept ?? 'image',
        onPick: (ref) => opts.onPick(ref),
      }),
    richTextEditor: LazySheetRichTextEditor,
    getSystemSetting: <T = unknown>(key: string): T | undefined => {
      const sysId = props.world.system;
      if (!sysId) return undefined;
      const val = pluginManager.registry.getSetting(sysId, key);
      if (val !== undefined) return val as T;
      return pluginManager.registry.getSetting(`delve.system.${sysId}`, key) as T | undefined;
    },
    placeTemplate: (tpl) => {
      engineRef.value?.beginTemplatePreview({
        t: tpl.t,
        distance: tpl.distance,
        width: tpl.width ?? 5,
        angle: tpl.angle ?? (tpl.t === 'cone' ? 90 : 53),
      });
    },
    openActorSheet: (otherId) => openActorSheet(otherId),
    getWorldActors: () => actorsList.value,
    getWorldUsers: () => worldUsersList.value,
    assignCharacterToUser: () => undefined,
    handleDrop: () => undefined,
    getExtraTabs: () => pluginManager.registry.getSheetTabs('Item'),
  };
}

function openActorSheet(actorId: string): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  if (!actor) return;
  const ctx = buildActorSheetContext(actorId);
  if (!isGm.value && ctx.permission <= OWNERSHIP_LEVELS.NONE) return;
  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: ctx as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: actor.id,
      documentName: actor.name,
      documentType: 'Actor',
      subtype: actor.type,
    },
    { t },
  );
}

function openItemSheet(itemId: string, parentActorId?: string | null): void {
  const item = parentActorId
    ? actorsList.value.find((a) => a.id === parentActorId)?.items.find((i) => i.id === itemId)
    : itemsList.value.find((i) => i.id === itemId);
  if (!item) return;
  const ctx = buildItemSheetContext(itemId, parentActorId);
  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: ctx as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: parentActorId ? `${parentActorId}:${item.id}` : item.id,
      documentName: item.name,
      documentType: 'Item',
      subtype: item.type,
    },
    { t },
  );
}

function openMacroEditor(macroId: string | null): void {
  const existing = macroId ? macroCtrl.getMacro(macroId) : null;
  openMacroEditorWindow(
    floatingWindows,
    {
      macroCtrl,
      macroId,
      macroName: existing?.name,
      onSaved: () => {
        rebuildSearchIndex();
        refreshWorkspaceState();
      },
      onExecute: (id) => {
        void executeMacroById(id);
      },
      onBindHotbar: (doc) => {
        const empty = hotbarMgr.getCurrentPageSlots().find((s) => !s.binding);
        if (empty) {
          hotbarMgr.bindSlot(empty.slot, { kind: 'macro', targetId: doc.id, label: doc.name });
          refreshWorkspaceState();
          notify(t('docs.directory.droppedHotbarToast', { slot: empty.slot }), 'success');
        }
      },
    },
    { t },
  );
}

function openDocumentOwnership(
  docType: 'Scene' | 'Actor' | 'Item' | 'JournalEntry' | 'Playlist' | 'Macro',
  docId: string,
): void {
  if (!isGm.value) return;
  let docName = docId;
  let ownership: OwnershipConfig = { default: 0, users: {} };
  let onSave: (next: OwnershipConfig) => void = () => undefined;

  if (docType === 'Scene') {
    const sc = scenesById.get(docId);
    if (!sc) return;
    docName = sc.name;
    ownership = sc.ownership;
    onSave = (next) => {
      const updated = { ...sc, ownership: next, updatedAt: Date.now() };
      scenesById.set(docId, updated);
      allScenesList.value = Array.from(scenesById.values());
      if (currentSceneRef.value?.id === docId) currentSceneRef.value = updated;
    };
  } else if (docType === 'Actor') {
    const actor = actorsList.value.find((a) => a.id === docId);
    if (!actor) return;
    docName = actor.name;
    ownership = actor.ownership;
    onSave = (next) => {
      actorsList.value = actorsList.value.map((a) =>
        a.id === docId ? { ...a, ownership: next, updatedAt: Date.now() } : a,
      );
      const updated = actorsList.value.find((a) => a.id === docId);
      if (updated) hostSessionRef.value?.state.upsertDocument('Actor', updated);
    };
  } else if (docType === 'Item') {
    const item = itemsList.value.find((i) => i.id === docId);
    if (!item) return;
    docName = item.name;
    ownership = item.ownership;
    onSave = (next) => {
      itemsList.value = itemsList.value.map((i) =>
        i.id === docId ? { ...i, ownership: next, updatedAt: Date.now() } : i,
      );
    };
  } else if (docType === 'JournalEntry') {
    const entry = journalCtrl.getEntry(docId);
    if (!entry) return;
    docName = entry.name;
    ownership = entry.ownership;
    onSave = (next) => {
      const updated = journalCtrl.updateEntry(docId, { ownership: next });
      if (updated) hostSessionRef.value?.state.upsertDocument('JournalEntry', updated);
      refreshWorkspaceState();
      editorRevision.value += 1;
    };
  } else if (docType === 'Playlist') {
    const pl = audioCtrl.getPlaylist(docId);
    if (!pl) return;
    docName = pl.name;
    ownership = pl.ownership;
    onSave = (next) => {
      audioCtrl.updatePlaylist(docId, { ownership: next });
      refreshWorkspaceState();
    };
  } else if (docType === 'Macro') {
    const m = macroCtrl.getMacro(docId);
    if (!m) return;
    docName = m.name;
    ownership = m.ownership;
    onSave = (next) => {
      macroCtrl.updateMacro(docId, { ownership: next });
      refreshWorkspaceState();
    };
  }

  openOwnershipWindow(
    floatingWindows,
    {
      documentKey: `${docType}:${docId}`,
      documentName: docName,
      ownership,
      users: worldUsersList.value,
      onSave,
    },
    { t },
  );
}

// ---------------------------------------------------------------------------
// World Document Directories CRUD (Scenes, Actors, Items, Journals, Playlists, Macros, Folders)
// ---------------------------------------------------------------------------
function handleCreateSceneInFolder(folderId: string | null): void {
  const count = scenesById.size + 1;
  const created = createDocument('Scene', {
    name: t('game.topBar.newSceneDefaultName', { n: count }),
    navigation: true,
    active: false,
    folder: folderId,
    width: 2400,
    height: 1600,
    background: { src: '', color: '#1c1c1e', offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1 },
    tokenVision: worldSettings.get<boolean>('tokenVisionDefault') !== false,
    fogExploration: worldSettings.get<boolean>('fogExplorationDefault') !== false,
  });
  loadSceneIntoCanvas(created);
  notify(t('game.topBar.sceneCreated'), 'success');
  openSceneConfig(created.id);
}

function handleDuplicateScene(id: string): void {
  const src = scenesById.get(id);
  if (!src) return;
  const copy = createDocument('Scene', {
    ...structuredClone(src),
    id: undefined,
    name: `${src.name} (2)`,
    active: false,
  });
  scenesById.set(copy.id, copy);
  sceneNavCtrl.registerScene(copy);
  allScenesList.value = Array.from(scenesById.values());
  rebuildSearchIndex();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteScene(id: string): void {
  if (scenesById.size <= 1) return;
  scenesById.delete(id);
  allScenesList.value = Array.from(scenesById.values());
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Scene', id);
  if (currentSceneRef.value?.id === id) {
    const fallback = allScenesList.value[0];
    if (fallback) loadSceneIntoCanvas(fallback);
  }
  rebuildSearchIndex();
}

function handleMoveScene(payload: { id: string; folderId: string | null }): void {
  const sc = scenesById.get(payload.id);
  if (!sc) return;
  scenesById.set(payload.id, { ...sc, folder: payload.folderId, updatedAt: Date.now() });
  allScenesList.value = Array.from(scenesById.values());
}

function handleCreateActor(folderId: string | null): void {
  const doc = createDocument('Actor', {
    name: t('docs.directory.docDefaultName', { n: actorsList.value.length + 1 }),
    type: 'character',
    folder: folderId,
    ownership: defaultOwnership(),
  });
  actorsList.value = [...actorsList.value, doc];
  hostSessionRef.value?.state.upsertDocument('Actor', doc);
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function handleDuplicateActor(id: string): void {
  const src = actorsList.value.find((a) => a.id === id);
  if (!src) return;
  const copy = createDocument('Actor', {
    ...structuredClone(src),
    id: undefined,
    name: `${src.name} (2)`,
  });
  actorsList.value = [...actorsList.value, copy];
  rebuildSearchIndex();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteActor(id: string): void {
  actorsList.value = actorsList.value.filter((a) => a.id !== id);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Actor', id);
  rebuildSearchIndex();
}

function handleMoveActor(payload: { id: string; folderId: string | null }): void {
  actorsList.value = actorsList.value.map((a) =>
    a.id === payload.id ? { ...a, folder: payload.folderId, updatedAt: Date.now() } : a,
  );
}

function spawnActorTokenAt(actorId: string, worldX?: number, worldY?: number): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  const engine = engineRef.value;
  if (!actor || !engine) return;
  const cam = engine.camera.getState();
  const x = Math.round(worldX ?? cam.x);
  const y = Math.round(worldY ?? cam.y);
  const proto = actor.prototypeToken;
  const created = engine.addToken({
    name: proto.name || actor.name,
    displayName: proto.displayName,
    actorId: actor.id,
    actorLink: proto.actorLink ?? actor.type === 'character',
    x,
    y,
    width: proto.width,
    height: proto.height,
    disposition: proto.disposition ?? (actor.type === 'character' ? 'friendly' : 'hostile'),
    texture: {
      ...proto.texture,
      src: proto.texture.src || actor.img || '',
    },
    variants: JSON.parse(JSON.stringify(proto.variants ?? [])) as TokenVariant[],
    activeVariantId: proto.activeVariantId ?? null,
    circularMask: proto.circularMask ?? true,
    selectionShape: proto.selectionShape ?? 'circle',
    statusEffects: conditionRecordToStatusEffects(
      actor.system.conditions as Record<string, unknown> | undefined,
      actor.items,
    ),
    ring: structuredClone(proto.ring),
    bars: structuredClone(proto.bars),
    sight: structuredClone(proto.sight),
    detectionModes: structuredClone(proto.detectionModes),
    light: structuredClone(proto.light),
    auras: structuredClone(proto.auras),
  });
  engine.selectObject({ kind: 'token', id: created.id });
  commitSceneMutation('add:token');
  notify(t('docs.directory.droppedTokenToast', { name: actor.name }), 'success');
}

function handleDropItemOnActor(payload: { targetId: string; drag: DelveDragPayload }): void {
  const actor = actorsList.value.find((a) => a.id === payload.targetId);
  const item = itemsList.value.find((i) => i.id === payload.drag.id);
  if (!actor || !item) return;
  const embedded = createDocument('Item', { ...structuredClone(item), id: undefined });
  actorsList.value = actorsList.value.map((a) =>
    a.id === actor.id ? { ...a, items: [...a.items, embedded], updatedAt: Date.now() } : a,
  );
  notify(t('docs.directory.droppedItemToast', { item: item.name, actor: actor.name }), 'success');
}

function handleCreateItem(folderId: string | null): void {
  const doc = createDocument('Item', {
    name: t('docs.directory.docDefaultName', { n: itemsList.value.length + 1 }),
    type: 'equipment',
    folder: folderId,
    ownership: defaultOwnership(),
  });
  itemsList.value = [...itemsList.value, doc];
  rebuildSearchIndex();
}

function handleDuplicateItem(id: string): void {
  const src = itemsList.value.find((i) => i.id === id);
  if (!src) return;
  const copy = createDocument('Item', {
    ...structuredClone(src),
    id: undefined,
    name: `${src.name} (2)`,
  });
  itemsList.value = [...itemsList.value, copy];
  rebuildSearchIndex();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteItem(id: string): void {
  itemsList.value = itemsList.value.filter((i) => i.id !== id);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Item', id);
  rebuildSearchIndex();
}

function handleMoveItem(payload: { id: string; folderId: string | null }): void {
  itemsList.value = itemsList.value.map((i) =>
    i.id === payload.id ? { ...i, folder: payload.folderId, updatedAt: Date.now() } : i,
  );
}

function handleCreateJournal(folderId: string | null): void {
  const created = journalCtrl.createEntry({
    name: t('docs.directory.docDefaultName', { n: journalsList.value.length + 1 }),
    folder: folderId,
    ownership: defaultOwnership(),
  });
  rebuildSearchIndex();
  refreshWorkspaceState();
  handlePopoutJournal(created.id);
}

function handleDuplicateJournal(id: string): void {
  const src = journalCtrl.getEntry(id);
  if (!src) return;
  journalCtrl.createEntry({
    name: `${src.name} (2)`,
    folder: src.folder,
    img: src.img,
    pages: src.pages.map((p) => structuredClone(p)),
    ownership: structuredClone(src.ownership),
  });
  rebuildSearchIndex();
  refreshWorkspaceState();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteJournal(id: string): void {
  journalCtrl.deleteEntry(id);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'JournalEntry', id);
  void floatingWindows.close(`journal:${id}`, { force: true });
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function handleMoveJournal(payload: { id: string; folderId: string | null }): void {
  journalCtrl.updateEntry(payload.id, { folder: payload.folderId });
  refreshWorkspaceState();
}

function handleCreatePlaylist(folderId: string | null): void {
  const created = audioCtrl.createPlaylist({
    name: t('docs.directory.docDefaultName', { n: playlistsList.value.length + 1 }),
  });
  if (folderId) audioCtrl.updatePlaylist(created.id, { folder: folderId });
  refreshWorkspaceState();
}

function handleDuplicatePlaylist(id: string): void {
  const src = audioCtrl.getPlaylist(id);
  if (!src) return;
  const copy = audioCtrl.createPlaylist({
    name: `${src.name} (2)`,
    channel: src.channel,
    mode: src.mode,
    sounds: src.sounds.map((s) => ({ ...s })),
  });
  if (src.folder) audioCtrl.updatePlaylist(copy.id, { folder: src.folder });
  refreshWorkspaceState();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeletePlaylist(id: string): void {
  audioCtrl.deletePlaylist(id);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Playlist', id);
  refreshWorkspaceState();
}

function handleMovePlaylist(payload: { id: string; folderId: string | null }): void {
  audioCtrl.updatePlaylist(payload.id, { folder: payload.folderId });
  refreshWorkspaceState();
}

function handleCreateMacro(folderId: string | null): void {
  const created = macroCtrl.createMacro({
    name: t('docs.macros.newTitle'),
    type: 'chat',
    command: '/r 1d20+5',
    folder: folderId,
  });
  rebuildSearchIndex();
  refreshWorkspaceState();
  openMacroEditor(created.id);
}

function handleDuplicateMacro(id: string): void {
  const src = macroCtrl.getMacro(id);
  if (!src) return;
  macroCtrl.createMacro({
    name: `${src.name} (2)`,
    type: src.type,
    command: src.command,
    folder: src.folder,
    img: src.img,
  });
  rebuildSearchIndex();
  refreshWorkspaceState();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteMacro(id: string): void {
  macroCtrl.deleteMacro(id);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Macro', id);
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function handleMoveMacro(payload: { id: string; folderId: string | null }): void {
  macroCtrl.updateMacro(payload.id, { folder: payload.folderId });
  refreshWorkspaceState();
}

function handleCreateFolder(payload: {
  type: FolderDocument['type'];
  name: string;
  parentId: string | null;
  color: string;
}): void {
  folderMgr.createFolder(payload);
  refreshWorkspaceState();
}

function handleUpdateFolder(payload: { id: string; name?: string; color?: string }): void {
  folderMgr.updateFolder(payload.id, { name: payload.name, color: payload.color });
  refreshWorkspaceState();
}

function handleDeleteFolder(id: string): void {
  folderMgr.deleteFolder(id, false);
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Folder', id);
  refreshWorkspaceState();
}

function applyCombatTurnAutomation(
  combatant: { tokenId: string | null; actorId: string | null; name: string } | undefined,
  phase: 'start' | 'end',
): void {
  if (!combatant) return;
  const combatAuto = pluginManager.registry.getCombatAutomation();
  if (!combatAuto) return;
  const engine = engineRef.value;
  const token =
    combatant.tokenId && engine ? (engine.tokens.getToken(combatant.tokenId) ?? null) : null;
  const actor = combatant.actorId
    ? (actorsList.value.find((a) => a.id === combatant.actorId) ?? null)
    : null;
  if (!token && !actor) return;

  const res =
    phase === 'start'
      ? combatAuto.runTurnStart({ token, actor, locale: sheetLocale.value })
      : combatAuto.runTurnEnd({ token, actor, locale: sheetLocale.value });

  if (res.actorSystemPatch && actor) {
    updateActorDoc(actor.id, { system: res.actorSystemPatch });
  }
  let tokenMutated = false;
  if (token && engine) {
    const patch: Partial<TokenDocument> = {};
    if (res.tokenDeltaPatch) patch.delta = res.tokenDeltaPatch;
    if (res.tokenStatusEffects) patch.statusEffects = res.tokenStatusEffects;
    if (Object.keys(patch).length > 0) {
      engine.updateToken(token.id, patch);
      tokenMutated = true;
    }
    syncTokenResourcesForToken(token.id);
  }
  if (tokenMutated) {
    commitSceneMutation(combatant.name);
  }

  for (const m of res.messages) {
    chatCtrl.postCard(
      {
        title: m.title,
        content: m.detail,
        isDamageReport: m.tone === 'danger',
      },
      {
        author: {
          id: viewerUserId.value,
          name: isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer'),
          role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
        },
        defaultRollMode: chatRollMode.value,
        speaker: {
          scene: currentSceneRef.value?.id ?? null,
          actor: combatant.actorId,
          token: combatant.tokenId,
          alias: combatant.name,
        },
      },
    );
  }
}

function handleSidebarCombatAction(action: SidebarCombatAction): void {
  if (action.type === 'create') {
    combatCtrl.createCombat({ sceneId: currentSceneRef.value?.id ?? null, activate: true });
    refreshWorkspaceState();
    return;
  }
  if (action.type === 'select') {
    combatCtrl.setActiveCombat(action.id);
    refreshWorkspaceState();
    return;
  }
  const active = activeCombat.value;
  if (!active) return;
  switch (action.type) {
    case 'roll-init':
      combatCtrl.rollInitiative(active.id, action.target, systemInitiativeResolver());
      break;
    case 'start': {
      const started = combatCtrl.startCombat(active.id);
      if (started && typeof started.turn === 'number') {
        applyCombatTurnAutomation(started.combatants[started.turn], 'start');
      }
      break;
    }
    case 'next-turn': {
      const outgoing = typeof active.turn === 'number' ? active.combatants[active.turn] : undefined;
      applyCombatTurnAutomation(outgoing, 'end');
      const next = combatCtrl.nextTurn(active.id);
      if (next && typeof next.turn === 'number') {
        applyCombatTurnAutomation(next.combatants[next.turn], 'start');
      }
      break;
    }
    case 'prev-turn':
      combatCtrl.previousTurn(active.id);
      break;
    case 'end':
      combatCtrl.endCombat(active.id);
      break;
    case 'delay':
      combatCtrl.delayTurn(active.id, action.combatantId);
      break;
    case 'resume':
      combatCtrl.resumeDelayedTurn(active.id, action.combatantId);
      break;
    case 'move':
      combatCtrl.reorderCombatant(active.id, action.id, action.toIndex);
      break;
    case 'toggle-hidden':
      combatCtrl.toggleHidden(active.id, action.id);
      break;
    case 'toggle-defeated':
      combatCtrl.toggleDefeated(active.id, action.id);
      break;
  }
  syncSelectedTokenHud();
  refreshWorkspaceState();
}

function handleSidebarDocAction(action: SidebarDocAction): void {
  if (action.type === 'ownership') {
    openDocumentOwnership(action.kind, action.id);
    return;
  }
  switch (action.kind) {
    case 'Scene':
      if (action.type === 'open') {
        handleViewScene(action.id);
        if (isGm.value) openSceneConfig(action.id);
      } else if (action.type === 'primary') handleActivateScene(action.id);
      else if (action.type === 'create') handleCreateSceneInFolder(action.folderId);
      else if (action.type === 'duplicate') handleDuplicateScene(action.id);
      else if (action.type === 'delete') handleDeleteScene(action.id);
      else if (action.type === 'move') handleMoveScene(action);
      break;
    case 'Actor':
      if (action.type === 'open') openActorSheet(action.id);
      else if (action.type === 'primary') spawnActorTokenAt(action.id);
      else if (action.type === 'create') handleCreateActor(action.folderId);
      else if (action.type === 'duplicate') handleDuplicateActor(action.id);
      else if (action.type === 'delete') handleDeleteActor(action.id);
      else if (action.type === 'move') handleMoveActor(action);
      break;
    case 'Item':
      if (action.type === 'open') openItemSheet(action.id);
      else if (action.type === 'create') handleCreateItem(action.folderId);
      else if (action.type === 'duplicate') handleDuplicateItem(action.id);
      else if (action.type === 'delete') handleDeleteItem(action.id);
      else if (action.type === 'move') handleMoveItem(action);
      break;
    case 'JournalEntry':
      if (action.type === 'open') handlePopoutJournal(action.id);
      else if (action.type === 'create') handleCreateJournal(action.folderId);
      else if (action.type === 'duplicate') handleDuplicateJournal(action.id);
      else if (action.type === 'delete') handleDeleteJournal(action.id);
      else if (action.type === 'move') handleMoveJournal(action);
      break;
    case 'Playlist':
      if (action.type === 'create') handleCreatePlaylist(action.folderId);
      else if (action.type === 'duplicate') handleDuplicatePlaylist(action.id);
      else if (action.type === 'delete') handleDeletePlaylist(action.id);
      else if (action.type === 'move') handleMovePlaylist(action);
      break;
    case 'Macro':
      if (action.type === 'open') openMacroEditor(action.id);
      else if (action.type === 'primary') void executeMacroById(action.id);
      else if (action.type === 'create') handleCreateMacro(action.folderId);
      else if (action.type === 'duplicate') handleDuplicateMacro(action.id);
      else if (action.type === 'delete') handleDeleteMacro(action.id);
      else if (action.type === 'move') handleMoveMacro(action);
      break;
  }
}

function handleSidebarAudioAction(action: SidebarAudioAction): void {
  switch (action.type) {
    case 'set-channel-volume':
      audioCtrl.setChannelVolume(action.channel, action.volume);
      refreshWorkspaceState();
      break;
    case 'toggle-playlist': {
      const pl = audioCtrl.getPlaylist(action.id);
      if (pl?.playing) audioCtrl.stopPlaylist(action.id);
      else audioCtrl.playPlaylist(action.id);
      refreshWorkspaceState();
      break;
    }
    case 'next-track':
      audioCtrl.nextTrack(action.id);
      refreshWorkspaceState();
      break;
    case 'toggle-delve-play':
      handleDelveMusicPlayPause();
      break;
    case 'skip-delve-track':
      handleDelveMusicSkip();
      break;
    case 'toggle-delve-ambient':
      handleDelveAmbientToggle(action.layerId);
      break;
    case 'set-delve-ambient-vol':
      handleDelveAmbientVolume({ layerId: action.layerId, volume: action.volume });
      break;
  }
}

function handleSidebarFolderAction(action: SidebarFolderAction): void {
  if (action.type === 'create') {
    handleCreateFolder({
      type: action.folderType,
      name: action.name,
      parentId: action.parentId,
      color: action.color,
    });
  } else if (action.type === 'update') {
    handleUpdateFolder(action);
  } else {
    handleDeleteFolder(action.id);
  }
}

function handleSidebarSettingsModal(modal: SidebarSettingsModal): void {
  if (modal === 'settings') emit('openSettings');
  else if (modal === 'game-menu') emit('openGameMenu');
  else if (modal === 'invite') emit('openInvite');
  else if (modal === 'delve') delveSyncOpen.value = true;
  else if (modal === 'modules') sdkModalOpen.value = true;
  else if (modal === 'rule-builder') ruleBuilderOpen.value = true;
}

function handleSidebarModuleAction(action: SidebarModuleAction): void {
  switch (action.type) {
    case 'create-table':
      tableCtrl.createTable({
        name: t('docs.tables.create'),
        formula: '1d6',
        results: [
          { text: '1–3', weight: 1 },
          { text: '4–6', weight: 1 },
        ],
      });
      rebuildSearchIndex();
      refreshWorkspaceState();
      break;
    case 'roll-table':
      handleRollTable(action.id);
      break;
    case 'reset-table':
      tableCtrl.resetResults(action.id);
      refreshWorkspaceState();
      break;
    case 'create-preset-deck':
      cardsCtrl.createPresetDeck(action.preset);
      rebuildSearchIndex();
      refreshWorkspaceState();
      break;
    case 'shuffle-deck':
      cardsCtrl.shuffle(action.id);
      notify(t('game.topBar.deckShuffled'), 'info');
      refreshWorkspaceState();
      break;
    case 'deal-card':
      cardsCtrl.deal(action.fromId, [action.toId], 1);
      refreshWorkspaceState();
      break;
    case 'play-card':
      cardsCtrl.pass(action.fromId, action.toId, [action.cardId]);
      refreshWorkspaceState();
      break;
    case 'flip-card':
      cardsCtrl.flip(action.stackId, action.cardId);
      refreshWorkspaceState();
      break;
    case 'recall-deck':
      cardsCtrl.recall(action.id);
      refreshWorkspaceState();
      break;
  }
}

function importCompendiumEntryToWorld(entry: SearchHit['entry']): void {
  if (entry.documentType === 'Actor') {
    const doc = createDocument('Actor', { name: entry.name, type: 'npc', img: entry.img ?? '' });
    actorsList.value = [...actorsList.value, doc];
  } else if (entry.documentType === 'Item') {
    const doc = createDocument('Item', {
      name: entry.name,
      type: 'equipment',
      img: entry.img ?? '',
    });
    itemsList.value = [...itemsList.value, doc];
  } else if (entry.documentType === 'JournalEntry') {
    journalCtrl.createEntry({ name: entry.name });
  } else if (entry.documentType === 'Scene') {
    handleCreateSceneInFolder(null);
  }
  rebuildSearchIndex();
  refreshWorkspaceState();
  editorRevision.value += 1;
}

function openWorldSearchEntry(entry: SearchHit['entry']): void {
  if (entry.documentType === 'Scene') {
    handleViewScene(entry.id);
  } else if (entry.documentType === 'JournalEntry') {
    handlePopoutJournal(entry.id);
  } else if (entry.documentType === 'RollTable') {
    handleRollTable(entry.id);
  } else if (entry.documentType === 'Macro') {
    void executeMacroById(entry.id);
  } else if (entry.documentType === 'Actor') {
    sidebarCollapsed.value = false;
    sidebarTab.value = 'actors';
  } else if (entry.documentType === 'Item') {
    sidebarCollapsed.value = false;
    sidebarTab.value = 'items';
  } else {
    handleSendChat(entry.name);
  }
}

// ---------------------------------------------------------------------------
// Canvas & Hotbar Drag-and-Drop Handlers (including Effects/Conditions onto Tokens!)
// ---------------------------------------------------------------------------
function handleCanvasDragOver(ev: DragEvent): void {
  isCanvasDragActive.value = true;
  const engine = engineRef.value;
  const hostEl = canvasHost.value;
  if (!engine || !hostEl) return;
  const rect = hostEl.getBoundingClientRect();
  const hitTok = engine.hitTestTokenAtScreen(ev.clientX - rect.left, ev.clientY - rect.top);
  engine.setDropTargetToken(hitTok?.id ?? null);
}

function handleCanvasDragLeave(): void {
  engineRef.value?.setDropTargetToken(null);
}

function applyDroppedItemDocToToken(targetToken: TokenDocument, itemDoc: ItemDocument): void {
  const engine = engineRef.value;
  if (!engine) return;
  const baseActor = targetToken.actorId
    ? (actorsList.value.find((a) => a.id === targetToken.actorId) ?? null)
    : null;
  const mut = buildEmbedItemOnTokenMutation(targetToken, baseActor, itemDoc);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
    for (const sceneTok of engine.tokens.getAllTokens()) {
      if (sceneTok.actorId === mut.actorId && sceneTok.actorLink) {
        engine.updateToken(sceneTok.id, { statusEffects: mut.statusEffects });
      }
    }
  } else {
    engine.updateToken(mut.tokenId, {
      delta: mut.delta,
      statusEffects: mut.statusEffects,
    });
  }
  syncTokenResourcesForToken(targetToken.id);
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
  notify(
    t('game.hud.droppedEffectToast', { effect: itemDoc.name, target: targetToken.name }),
    'success',
  );
}

function handleCanvasDrop(ev: DragEvent): void {
  isCanvasDragActive.value = false;
  const engine = engineRef.value;
  const hostEl = canvasHost.value;
  if (!engine || !hostEl) return;
  engine.setDropTargetToken(null);

  const payload = readDragPayload(ev);
  if (!payload) return;

  const rect = hostEl.getBoundingClientRect();
  const localX = ev.clientX - rect.left;
  const localY = ev.clientY - rect.top;
  const targetToken = engine.hitTestTokenAtScreen(localX, localY);

  // 1. Drop Condition / Effect / Item directly onto a Token (from chat, compendium, directory, or HUD!)
  if (targetToken && canEditTokenDocument(targetToken)) {
    if (payload.kind === 'Condition') {
      const slug = (payload.slug || payload.id).trim().toLowerCase().replace(/\s+/g, '-');
      const val =
        typeof payload.conditionValue === 'number' && payload.conditionValue > 0
          ? payload.conditionValue
          : true;
      applyConditionMutationToToken(targetToken.id, slug, val);
      notify(
        t('game.hud.droppedConditionToast', { condition: payload.name, target: targetToken.name }),
        'success',
      );
      return;
    }

    if (
      payload.kind === 'Item' ||
      payload.kind === 'Effect' ||
      (payload.kind === 'CompendiumEntry' && payload.documentType !== 'Actor')
    ) {
      const worldItem = itemsList.value.find((i) => i.id === payload.id);
      if (worldItem) {
        applyDroppedItemDocToToken(targetToken, worldItem);
        return;
      }
      if (payload.rawDocument && typeof payload.rawDocument === 'object') {
        const doc = createDocument('Item', payload.rawDocument as Partial<ItemDocument>);
        applyDroppedItemDocToToken(targetToken, doc);
        return;
      }
      const sysBrowser = pluginManager.registry.getCompendiumBrowser();
      if (sysBrowser?.instantiateEntry) {
        void sysBrowser.instantiateEntry(payload.id, sheetLocale.value).then((res) => {
          if (res?.kind === 'Item') {
            applyDroppedItemDocToToken(targetToken, res.doc);
            return;
          }
          // Fallback if UUID matched a known condition slug by name/id
          const slug = (payload.slug || payload.id).trim().toLowerCase().replace(/\s+/g, '-');
          if (pluginManager.registry.getConditionVisual(slug)) {
            applyConditionMutationToToken(targetToken.id, slug, payload.conditionValue ?? true);
            notify(
              t('game.hud.droppedConditionToast', {
                condition: payload.name,
                target: targetToken.name,
              }),
              'success',
            );
          }
        });
        return;
      }
      const fallbackItem = createDocument('Item', {
        name: payload.name,
        type: 'effect',
        img: payload.img ?? '',
      });
      applyDroppedItemDocToToken(targetToken, fallbackItem);
      return;
    }
  }

  // 2. Canvas empty-space drops (GM only): spawn Actor token or Journal map pin
  if (!isGm.value) return;
  const worldPt = engine.camera.screenToWorld(localX, localY);

  if (payload.kind === 'Actor') {
    spawnActorTokenAt(payload.id, worldPt.x, worldPt.y);
  } else if (payload.kind === 'JournalEntry') {
    const note = engine.addNote({
      x: Math.round(worldPt.x),
      y: Math.round(worldPt.y),
      entryId: payload.id,
      text: payload.name,
    });
    engine.selectObject({ kind: 'note', id: note.id });
    commitSceneMutation('add:note');
    notify(t('docs.directory.droppedNoteToast', { name: payload.name }), 'success');
  } else if (payload.kind === 'CompendiumEntry' && payload.documentType === 'Actor') {
    const sysBrowser = pluginManager.registry.getCompendiumBrowser();
    if (sysBrowser?.instantiateEntry) {
      void sysBrowser.instantiateEntry(payload.id, sheetLocale.value).then((res) => {
        if (res?.kind === 'Actor') {
          actorsList.value = [...actorsList.value, res.doc];
          spawnActorTokenAt(res.doc.id, worldPt.x, worldPt.y);
          rebuildSearchIndex();
        }
      });
    } else {
      const doc = createDocument('Actor', {
        name: payload.name,
        type: 'npc',
        img: payload.img ?? '',
      });
      actorsList.value = [...actorsList.value, doc];
      spawnActorTokenAt(doc.id, worldPt.x, worldPt.y);
      rebuildSearchIndex();
    }
  }
}

function handleDropOnHotbarSlot(payload: { slot: number; drag: DelveDragPayload }): void {
  if (hotbarLocked.value) return;
  if (payload.drag.fromSlot !== undefined) {
    hotbarMgr.moveSlot(payload.drag.fromSlot, payload.slot);
    refreshWorkspaceState();
    return;
  }
  const binding = dragPayloadToHotbarBinding(payload.drag);
  if (!binding) return;
  // Auto-resolve color icon if a document/item was dragged without an explicit resolved img
  if (!binding.img && (binding.kind === 'item' || binding.kind === 'action')) {
    binding.img = resolveEntityIcon(null, binding.actionKind ?? 'equipment') ?? undefined;
  }
  hotbarMgr.bindSlot(payload.slot, binding);
  refreshWorkspaceState();
  notify(t('docs.directory.droppedHotbarToast', { slot: payload.slot }), 'success');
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
  } else if (binding.kind === 'scene') {
    handleViewScene(binding.targetId);
  } else if (binding.kind === 'playlist') {
    const pl = audioCtrl.getPlaylist(binding.targetId);
    if (pl?.playing) audioCtrl.stopPlaylist(binding.targetId);
    else audioCtrl.playPlaylist(binding.targetId);
    refreshWorkspaceState();
  } else if (binding.kind === 'actor') {
    const tok = engineRef.value?.tokens
      .getAllTokens()
      .find((tk) => tk.actorId === binding.targetId);
    if (tok) {
      engineRef.value?.flyToToken(tok.id);
    } else if (actorsList.value.some((a) => a.id === binding.targetId)) {
      openActorSheet(binding.targetId);
    } else {
      const sysBrowser = pluginManager.registry.getCompendiumBrowser();
      if (sysBrowser?.instantiateEntry) {
        void sysBrowser.instantiateEntry(binding.targetId, sheetLocale.value).then((res) => {
          if (res?.kind === 'Actor') {
            actorsList.value = [...actorsList.value, res.doc];
            hostSessionRef.value?.state.upsertDocument('Actor', res.doc);
            rebuildSearchIndex();
            openActorSheet(res.doc.id);
          }
        });
      }
    }
  } else if (binding.kind === 'action') {
    const actor = binding.actorId ? getPreparedActorById(binding.actorId) : null;
    const item = binding.itemId && actor ? actor.items.find((i) => i.id === binding.itemId) : null;
    const desc =
      item && typeof (item.system as Record<string, unknown>).description === 'string'
        ? ((item.system as Record<string, unknown>).description as string)
        : undefined;
    if (binding.formula) {
      handleSheetRoll(
        {
          label: binding.label,
          formula: binding.formula,
          kind:
            binding.actionKind === 'strike'
              ? 'attack'
              : binding.actionKind === 'spell'
                ? 'spell'
                : binding.actionKind === 'save'
                  ? 'save'
                  : 'skill',
          damageFormula: binding.damageFormula,
          content: desc,
          speakerAlias: actor?.name,
        },
        binding.actorId,
      );
    } else {
      handleSheetChatCard(
        {
          title: binding.label,
          subtitle: binding.subtitle,
          content: desc || binding.subtitle || binding.label,
          damageFormula: binding.damageFormula,
          speakerAlias: actor?.name,
        },
        binding.actorId,
      );
    }
  } else if (binding.kind === 'item') {
    const item = itemsList.value.find((it) => it.id === binding.targetId);
    if (!item) {
      const sysBrowser = pluginManager.registry.getCompendiumBrowser();
      if (sysBrowser?.instantiateEntry) {
        void sysBrowser.instantiateEntry(binding.targetId, sheetLocale.value).then((res) => {
          if (res?.kind === 'Item') {
            const sys = res.doc.system as Record<string, unknown>;
            const desc =
              typeof sys.description === 'string' && sys.description
                ? sys.description
                : binding.subtitle || res.doc.name;
            handleSheetChatCard({
              title: res.doc.name,
              subtitle: binding.subtitle ?? documentTypeLabel('Item', res.doc.type),
              content: desc,
              img: binding.img,
              damageFormula:
                typeof sys.damageFormula === 'string' ? sys.damageFormula : binding.damageFormula,
            });
            return;
          }
          handleSheetChatCard({
            title: binding.label,
            subtitle: binding.subtitle,
            content: binding.subtitle || binding.label,
            img: binding.img,
            damageFormula: binding.damageFormula,
          });
        });
        return;
      }
    }
    const desc =
      item && typeof (item.system as Record<string, unknown>).description === 'string'
        ? ((item.system as Record<string, unknown>).description as string)
        : binding.subtitle || binding.label;
    handleSheetChatCard({
      title: binding.label,
      subtitle: item ? documentTypeLabel('Item', item.type) : binding.subtitle,
      content: desc,
      img: binding.img,
      damageFormula: binding.damageFormula,
    });
  } else {
    handleSendChat(binding.label);
  }
}

function handleLinkHotbarSlotToChat(slot: number): void {
  const binding = hotbarMgr.getSlot(slot);
  if (!binding) return;
  const actor = binding.actorId ? getPreparedActorById(binding.actorId) : null;
  const item =
    (binding.itemId && actor ? actor.items.find((i) => i.id === binding.itemId) : null) ??
    itemsList.value.find((it) => it.id === binding.targetId) ??
    null;
  const desc =
    item && typeof (item.system as Record<string, unknown>).description === 'string'
      ? ((item.system as Record<string, unknown>).description as string)
      : binding.subtitle || binding.label;
  handleSheetChatCard(
    {
      title: binding.label,
      subtitle: binding.subtitle ?? (item ? documentTypeLabel('Item', item.type) : undefined),
      content: desc,
      formula: binding.formula,
      damageFormula: binding.damageFormula,
      speakerAlias: actor?.name,
    },
    binding.actorId,
  );
}

function getSidebarBindingProps(): Record<string, unknown> {
  return {
    isGm: isGm.value,
    coreVersion: SDK_PACKAGE_VERSION,
    messages: chatMessages.value,
    rollMode: chatRollMode.value,
    combats: combatsList.value,
    activeCombat: activeCombat.value,
    scenes: allScenesList.value,
    activeSceneId: activeSceneId.value,
    actors: actorsList.value,
    items: itemsList.value,
    journals: journalsList.value,
    playlists: playlistsList.value,
    macros: macrosList.value,
    folders: foldersList.value,
    packs: packsList.value,
    tables: tablesList.value,
    cardStacks: cardStacksList.value,
    mixer: audioMixer.value,
    delveRoom: delveRoomState.value,
    sdkTabs: sdkSidebarTabs.value,
    installedModules: installedModulesOnly.value,
    enabledModuleIds: enabledWorldModuleIds.value,
    hasRuleBuilder: Boolean(ruleBuilderConfig.value),
    hasCharacterBuilder: hasCharacterBuilder.value,
    systemTools: systemToolsList.value,
    documentTypeLabel,
    resolveEntityIcon,
    getModuleDisplayName,
    getModuleDescription,
  };
}

function handlePopoutSidebarTab(payload: {
  id: GameSidebarTabId;
  label: string;
  icon: string;
}): void {
  floatingWindows.open({
    id: `popout-sidebar:${payload.id}`,
    memoryKey: `popout-sidebar:${payload.id}`,
    title: payload.label,
    icon: payload.icon,
    width: 340,
    height: 540,
    minWidth: 280,
    minHeight: 360,
    component: SidebarPopoutWindow,
    props: {
      tabId: payload.id,
      getSidebarProps: getSidebarBindingProps,
      handlers: {
        'change-roll-mode': (mode: RollMode) => {
          chatRollMode.value = mode;
        },
        'send-chat': (text: string) => handleSendChat(text),
        'roll-damage': (messageId: string) => handleFollowupDamage(messageId),
        'chat-action': (ev: { messageId: string; action: ChatCardActionType; amount?: number }) => {
          void chatCtrl.triggerCardAction({ ...ev, userId: viewerUserId.value });
        },
        'export-chat': () => handleExportChat(),
        'clear-chat': () => {
          chatCtrl.clearLog();
          refreshWorkspaceState();
        },
        'combat-action': (action: SidebarCombatAction) => handleSidebarCombatAction(action),
        'doc-action': (action: SidebarDocAction) => handleSidebarDocAction(action),
        'drop-item-on-actor': (ev: { targetId: string; drag: DelveDragPayload }) =>
          handleDropItemOnActor(ev),
        'folder-action': (action: SidebarFolderAction) => handleSidebarFolderAction(action),
        'open-compendium-pack': (pack: CompendiumPackDocument) =>
          openCompendiumBrowser(pack.id, pack.label),
        'open-compendium-browser': () => openCompendiumBrowser(null),
        'open-character-builder': () => openCharacterBuilder(),
        'open-system-tool': (toolId: string) => openSystemTool(toolId),
        'open-quick-search': () => {
          quickInsertOpen.value = true;
        },
        'toggle-pack-lock': (id: string) => {
          const p = packsList.value.find((x) => x.id === id);
          if (p) searchIdx.setPackLocked(id, !p.locked);
          refreshWorkspaceState();
        },
        'audio-action': (action: SidebarAudioAction) => handleSidebarAudioAction(action),
        'open-settings-modal': (modal: SidebarSettingsModal) => handleSidebarSettingsModal(modal),
        'toggle-module': (ev: { id: string; enable: boolean }) => handleTogglePlugin(ev),
        'module-action': (action: SidebarModuleAction) => handleSidebarModuleAction(action),
      },
    },
  });
}

function handleQuickInsertQuery(payload: { text: string; documentType: string | null }): void {
  const t0 = performance.now();
  quickInsertResults.value = searchIdx.search(payload.text, {
    documentTypes: payload.documentType ? [payload.documentType] : undefined,
    limit: 24,
  });
  quickInsertMs.value = Math.round((performance.now() - t0) * 100) / 100;
}

function handleQuickInsertSelect(hit: SearchHit): void {
  quickInsertOpen.value = false;
  if (hit.entry.source === 'compendium') {
    openCompendiumBrowser(hit.entry.packId ?? null);
  } else {
    openWorldSearchEntry(hit.entry);
  }
}

function handleTogglePause(): void {
  if (!isGm.value) return;
  pauseCtrl.toggle(viewerUserId.value, isGm.value);
  gamePaused.value = pauseCtrl.isPaused();
}

// ---------------------------------------------------------------------------
// Networking: Host & Client Session Controllers
// ---------------------------------------------------------------------------
function onProfileChange(next: PerformanceProfile): void {
  profile.value = next;
  engineRef.value?.setProfile(next);
}

async function openHostSession(payload: {
  worldTitle?: string;
  roomCode?: string;
  password?: string;
  signalingUrl?: string;
  lanUrl?: string;
}): Promise<void> {
  lobbyError.value = '';
  lobbyBusy.value = true;
  try {
    closeActiveSessions();
    const desktop = desktopRuntime();
    const lan = desktop
      ? await desktop.lan
          .start({
            port: props.lanPort,
            bindIp: props.lanAdapter || null,
            onPeer: (link) => hostSessionRef.value?.attachDirectPeer(link),
          })
          .catch(() => null)
      : null;

    const scene =
      engineRef.value?.exportSceneDocument() ??
      currentSceneRef.value ??
      createMultiStoryTavernScene().scene;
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
        name: t('game.topBar.roleGm'),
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
        defaultSignalingUrl: BUILT_IN_SIGNALING_URL || null,
        lanUrl:
          payload.lanUrl || (lan?.addresses[0] ? `ws://${lan.addresses[0]}:${lan.port}/ws` : null),
        publicBaseUrl: desktop
          ? PUBLIC_WEB_CLIENT_URL
          : window.location.origin + window.location.pathname,
        delveIdentity: delveClient.identityVerifier() ?? undefined,
      }),
    );

    for (const u of storedUsers) {
      if (u.id === gmUser.id) continue;
      controller.state.upsertDocument('User', u, { broadcast: false });
    }
    controller.state.upsertDocument('Scene', { ...scene, active: true }, { broadcast: false });

    const storedActors = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
    for (const actor of storedActors) {
      controller.state.upsertDocument('Actor', actor, { broadcast: false });
    }
    for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry')) {
      controller.state.upsertDocument('JournalEntry', j, { broadcast: false });
    }
    await seedDelveIntoHost(controller);

    controller.state.onRosterChange((list) => {
      lobbyPlayers.value = list;
    });

    hostSessionRef.value = controller;
    documentBridge?.dispose();
    documentBridge = bindHostDocuments(controller.state, makeDocumentSink());
    if (engineRef.value) {
      canvasBridge = bindHostToCanvas({
        host: controller.state,
        canvas: engineRef.value,
        getSceneId: () => currentSceneRef.value?.id ?? null,
      });
    }
    const info = await controller.open();
    hostInfo.value = info;
    unsubHostInfo?.();
    unsubHostInfo = controller.onInfoChange((next) => {
      hostInfo.value = next;
    });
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
    notify(t('game.topBar.sessionOpened', { code: info.roomCode }), 'success');
  } catch (err) {
    if (hostSessionRef.value && !hostInfo.value) {
      hostSessionRef.value.close();
      hostSessionRef.value = null;
    }
    if (!hostSessionRef.value && desktopRuntime()?.lan.running) void desktopRuntime()?.lan.stop();
    lobbyError.value = err instanceof Error ? err.message : String(err);
  } finally {
    lobbyBusy.value = false;
  }
}

async function seedDelveIntoHost(controller: HostSessionController): Promise<void> {
  for (const u of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User')) {
    if (u.delveUid) seatDelveUser(controller, u, false);
  }
  for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry')) {
    if (j.delveSync) controller.state.upsertDocument('JournalEntry', j, { broadcast: false });
  }
  for (const a of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor')) {
    if (a.delveSync) controller.state.upsertDocument('Actor', a, { broadcast: false });
  }
}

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
        displayName: `Player ${simPeerCounter}`,
        authMethod: 'guest',
      },
    }),
  );
  await guest.connect();
  simulatedPeers.push(guest);
  lobbyPlayers.value = host.getPlayers();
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
    if (!parsedCode) throw new Error('Invalid room code');
    const storage = new MemoryStorageAdapter();
    await storage.open();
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
    watchClientLink(client);
    clientRoomCode.value = status.roomCode;
    clientTransport.value = status.transportKind;
    clientRttMs.value = status.rttMs;
    lobbyPlayers.value = status.players;
    availableCharacters.value = status.availableCharacters;
    assetProgress.value = status.assetProgress;
    isGm.value = false;
    engineRef.value?.setViewerIsGm(false);
    attachClientDocuments(client.state);
    if (engineRef.value && !hostSessionRef.value) {
      canvasBridge = bindClientToCanvas({
        client: client.state,
        canvas: engineRef.value,
        showScene: showSessionScene,
      });
    }
    notify(t('game.topBar.sessionConnected', { code: status.roomCode }), 'success');
  } catch (err) {
    lobbyError.value = err instanceof Error ? err.message : String(err);
  } finally {
    lobbyBusy.value = false;
  }
}

async function onSelectCharacter(actorId: string | null): Promise<void> {
  if (!clientSessionRef.value) return;
  try {
    await clientSessionRef.value.state.selectCharacter(actorId);
    selectedCharacterId.value = actorId;
    notify(t('game.topBar.characterSelected'), 'success');
  } catch (err) {
    lobbyError.value = err instanceof Error ? err.message : String(err);
  }
}

function copyJoinLink(url: string): void {
  void navigator.clipboard?.writeText(url).catch(() => {});
  notify(t('game.topBar.linkCopied'), 'info');
}

/** Workspace state the session document bridge keeps in step with the host. */
function makeDocumentSink(): SessionDocumentSink {
  return {
    getActors: () => actorsList.value,
    setActors: (next) => {
      actorsList.value = next;
    },
    chat: chatCtrl,
    settings: {
      worldDocuments: () => worldSettings.worldDocuments(),
      applyRemote: (docs) => worldSettings.applyRemote(docs),
    },
    onChanged: ({ actors }) => {
      if (actors) {
        rebuildSearchIndex();
        editorRevision.value += 1;
      }
      refreshWorkspaceState();
    },
  };
}

/** A player sees the session's actors and chat and acts as the user the host seated. */
function attachClientDocuments(client: ClientSessionController['state']): void {
  const userId = client.getUserId();
  if (userId) viewerUserId.value = userId;
  documentBridge?.dispose();
  documentBridge = bindClientDocuments(client, makeDocumentSink());
}

/** The session a player is connected to (not the GM's own hosted one). */
function remotePlayerClient(): ClientSessionController | null {
  return !isGm.value && !hostSessionRef.value ? clientSessionRef.value : null;
}

function sendPlayerCommand(client: ClientSessionController, action: ClientCommandAction): void {
  void client.state.sendCommand(action).catch((err: unknown) => {
    notify(
      t('sheets.commandRejected', { reason: err instanceof Error ? err.message : String(err) }),
      'danger',
    );
  });
}

function closeActiveSessions(): void {
  for (const sim of simulatedPeers) sim.disconnect();
  simulatedPeers.length = 0;

  canvasBridge?.dispose();
  canvasBridge = null;
  documentBridge?.dispose();
  documentBridge = null;

  clientLinkWatch?.stop();
  clientLinkWatch = null;
  clientLinkState.value = 'idle';
  connectionDialogOpen.value = false;
  unsubHostInfo?.();
  unsubHostInfo = null;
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
}

function attachJoinedPlayerSession(joined: ActivePlayerSession): void {
  const client = joined.controller;
  clientSessionRef.value = client;
  const status = client.getStatus();
  clientConnected.value = true;
  watchClientLink(client);
  clientRoomCode.value = status.roomCode;
  clientTransport.value = status.transportKind;
  clientRttMs.value = status.rttMs;
  lobbyPlayers.value = status.players;
  availableCharacters.value = status.availableCharacters;
  selectedCharacterId.value = joined.selectedCharacterId;
  assetProgress.value = status.assetProgress;
  isGm.value = false;
  engineRef.value?.setViewerIsGm(false);
  attachClientDocuments(client.state);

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

// ---------------------------------------------------------------------------
// Plugins, Delve Sync, Importers & Persistence
// ---------------------------------------------------------------------------
function syncPluginState(): void {
  installedPlugins.value = pluginManager.listPlugins();
  editorRevision.value += 1;
  pluginErrors.value = [...pluginManager.registry.getErrors()];
  pluginToolbarTools.value = pluginManager.registry
    .getToolbarTools()
    .filter((tool) => isGm.value || !tool.gmOnly);
  sdkSidebarTabs.value = [...pluginManager.registry.getSidebarTabs()];
  enabledWorldModuleIds.value = pluginManager.getWorldEnabledPluginIds(LOCAL_WORLD_ID);
  if (
    sidebarTab.value !== 'chat' &&
    ![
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
    ].includes(sidebarTab.value) &&
    !sdkSidebarTabs.value.some((tab) => tab.id === sidebarTab.value)
  ) {
    sidebarTab.value = 'chat';
  }
  activeSystemSummary.value = {
    actorTypeCount: pluginManager.registry.getActorTypes().length,
    itemTypeCount: pluginManager.registry.getItemTypes().length,
    gridDistanceRule: pluginManager.registry.getGridRules()?.gridDistanceRule ?? null,
    settingsCount: pluginManager.registry.listSettings().length,
  };
  ruleBuilderConfig.value = pluginManager.registry.getRuleBuilderConfig();
  hasCharacterBuilder.value = Boolean(pluginManager.registry.getCharacterBuilder());
  systemToolsList.value = pluginManager.registry.getSystemTools();
  conditionVisuals.value = pluginManager.registry.getConditionVisuals();
  engineRef.value?.setStatusIconResolver(
    (slug) => pluginManager.registry.getConditionVisual(slug)?.img ?? null,
  );
  const labels = new Map<string, { ru: string; en: string }>();
  for (const def of pluginManager.registry.getActorTypes()) {
    labels.set(`Actor:${def.type}`, { ru: def.label, en: def.labelEn ?? def.label });
  }
  for (const def of pluginManager.registry.getItemTypes()) {
    labels.set(`Item:${def.type}`, { ru: def.label, en: def.labelEn ?? def.label });
  }
  systemTypeLabels.value = labels;
}

const hasCharacterBuilder = ref(false);
const systemToolsList = shallowRef<SystemToolRegistration[]>([]);
/** Labels of the active system's actor and item types, for directory subtitles. */
const systemTypeLabels = shallowRef(new Map<string, { ru: string; en: string }>());

function documentTypeLabel(kind: 'Actor' | 'Item', type: string): string {
  const entry = systemTypeLabels.value.get(`${kind}:${type}`);
  if (!entry) return type;
  return sheetLocale.value === 'en' ? entry.en : entry.ru;
}
let activeSystemHandle: LoadedGameSystemHandle | null = null;

async function activateWorldGameSystem(): Promise<void> {
  if (!props.world.system) return;
  try {
    activeSystemHandle = await loadGameSystemForWorld({
      packageHub: props.packageHub,
      worldId: LOCAL_WORLD_ID,
      systemId: props.world.system,
      storage: localWorldStorage,
      getWorldActors: () => actorsList.value,
    });
    // The system registers its dictionaries straight into the shared i18n manager:
    // re-render text that was already on screen with the new keys.
    appI18n.registerMessages(locale.value, {});
    syncPluginState();
    syncAllTokenResourceBars();
    rebuildSearchIndex();
    refreshWorkspaceState();
  } catch (err) {
    console.warn('Game system bundle load warning:', err);
  }
}

const installedModulesOnly = computed(() =>
  installedPlugins.value.filter((p) => p.manifest.kind === 'module'),
);

function getModuleDisplayName(id: string, fallback: string): string {
  return props.packageHub.getDisplayInfo(id, locale.value, { name: fallback, description: '' })
    .name;
}

function getModuleDescription(id: string, fallback: string): string {
  return props.packageHub.getDisplayInfo(id, locale.value, { name: '', description: fallback })
    .description;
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

const delveConnected = computed(() =>
  Boolean(delveState.value.user && delveState.value.boundWorldId),
);

const delveJournalChoices = computed(() =>
  journalsList.value.map((j) => ({
    id: j.id,
    name: j.name,
    linked: Boolean(j.delveSync && j.delveSync.syncDirection !== 'none'),
  })),
);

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
    actorsList.value = actors;
    for (const a of actors) if (a.delveSync) host?.state.upsertDocument('Actor', a);
    await delveClient.warmImages(actors.map((a) => a.img));
  }
  if (collections.includes('Scene')) {
    const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
    for (const sc of scenes) {
      if (!sc.delveSync) continue;
      scenesById.set(sc.id, sc);
      sceneNavCtrl.registerScene(sc);
      if (currentSceneRef.value?.id === sc.id && currentSceneRef.value.updatedAt < sc.updatedAt) {
        void openDelveScene(sc.id);
      }
    }
    allScenesList.value = Array.from(scenesById.values());
  }
  if (collections.includes('User')) {
    for (const u of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User')) {
      if (u.delveUid && host) seatDelveUser(host, u);
    }
  }
  if (collections.includes('World')) {
    const world = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'World', LOCAL_WORLD_ID);
    if (world) applyWorldTime(world.worldTime);
  }
  delveImageUrls.value = delveClient.imageUrlMap();
  rebuildSearchIndex();
  refreshWorkspaceState();
}

async function openDelveScene(sceneId: string): Promise<void> {
  const scene = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'Scene', sceneId);
  if (!scene) return;
  const hash = backgroundHashOf(scene);
  const manifest = hash ? await sceneAssets.pyramid(hash) : null;
  loadSceneIntoCanvas(scene, manifest ? sceneAssets.backgroundOptions(manifest) : {});
}

function applyWorldTime(seconds: number): void {
  worldTimeSec.value = seconds;
  engineRef.value?.setWorldTime(seconds);
}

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
  const escapeHtml = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const lines = chatCtrl
    .getMessagesForUser(gmViewer)
    .filter((m) => !m.blind && m.whisper.length === 0)
    .slice(-300)
    .map(
      (m) =>
        `<p><strong>${escapeHtml(m.speaker.alias ?? 'Player')}:</strong> ${sanitizeDelveHtml(m.content)}</p>`,
    );
  const html = `<h2>${escapeHtml(payload.title)}</h2>${lines.join('')}`;
  await delveClient.exportSession(payload.campaignId, payload.title, html);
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

async function handleInstallSamplePlugin(): Promise<void> {
  sdkErrorMsg.value = '';
  const samplePlugin: DelvePlugin = {
    manifest: {
      id: 'sample-blessing-roller',
      name: 'Blessing Roller (Sample)',
      version: '1.0.0',
      kind: 'module',
      author: 'Delve Community',
      description: 'Adds a quick +1d4 blessing roll.',
      minCoreVersion: '0.9.0',
      entry: 'index.js',
      permissions: ['ui', 'chat'],
      dependencies: {},
      conflicts: [],
      languages: [],
    },
    activate(ctx) {
      ctx.registerToolbarTool({
        id: 'sample-blessing-btn',
        label: '+1d4',
        icon: 'sparkles',
        group: 'custom',
        onActivate: () => handleSendChat('/r 1d4'),
      });
    },
  };
  try {
    pluginManager.installPlugin(samplePlugin, 'catalog');
    await pluginManager.enablePlugin(samplePlugin.manifest.id, LOCAL_WORLD_ID);
    sdkStatusMsg.value = samplePlugin.manifest.name;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleTogglePlugin(payload: { id: string; enable: boolean }): Promise<void> {
  sdkErrorMsg.value = '';
  try {
    const label = getModuleDisplayName(payload.id, payload.id);
    if (payload.enable) {
      await pluginManager.enablePlugin(payload.id, LOCAL_WORLD_ID);
      notify(t('docs.settingsTab.moduleEnabledToast', { name: label }), 'success');
    } else {
      await pluginManager.disablePlugin(payload.id, LOCAL_WORLD_ID);
      notify(t('docs.settingsTab.moduleDisabledToast', { name: label }), 'info');
    }
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleUninstallPlugin(id: string): Promise<void> {
  sdkErrorMsg.value = '';
  await pluginManager.uninstallPlugin(id);
}

async function handleInstallZipPlugin(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const rec = await pluginManager.installFromZip(bytes);
    await pluginManager.enablePlugin(rec.manifest.id, LOCAL_WORLD_ID);
    sdkStatusMsg.value = rec.manifest.name;
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleImportSampleUvtt(): Promise<void> {
  sdkErrorMsg.value = '';
  try {
    const result = await importUvttScene(createSampleUvttPayload(), {
      name: 'Ancient Crypt (.dd2vtt)',
      storage: localWorldStorage,
      animateLights: true,
    });
    loadSceneIntoCanvas(result.scene);
    lastImportReport.value = {
      title: `UVTT: ${result.scene.name}`,
      kind: 'uvtt',
      details: `${result.stats.wallCount} walls / ${result.stats.lightCount} lights`,
      durationMs: result.stats.durationMs,
      warnings: result.warnings,
    };
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleImportUvttFile(file: File): Promise<void> {
  sdkErrorMsg.value = '';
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
      details: `${result.stats.wallCount} walls / ${result.stats.lightCount} lights`,
      durationMs: result.stats.durationMs,
      warnings: result.warnings,
    };
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleImportFoundryFile(file: File): Promise<void> {
  sdkErrorMsg.value = '';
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
      details: res.documentType,
      durationMs,
      warnings: res.warnings,
    };
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function syncCurrentWorkspaceToStorage(): Promise<void> {
  if (props.mode === 'player' || (clientSessionRef.value && !hostSessionRef.value)) return;
  if (props.devDemo) return;
  const stored = await localWorldStorage.getDocument(LOCAL_WORLD_ID, 'World', LOCAL_WORLD_ID);
  const base = stored ?? props.world;
  const now = Date.now();
  const worldDoc: WorldDocument = {
    ...base,
    id: LOCAL_WORLD_ID,
    coreVersion: SDK_PACKAGE_VERSION,
    activeSceneId: activeSceneId.value || currentSceneRef.value?.id || base.activeSceneId,
    activeModules: pluginManager.getWorldEnabledPluginIds(LOCAL_WORLD_ID),
    worldTime: worldTimeSec.value || base.worldTime,
    delveWorldId: delveState.value.boundWorldId ?? base.delveWorldId ?? null,
    delveRoomId: delveState.value.boundRoomId ?? base.delveRoomId ?? null,
    lastPlayedAt: now,
    updatedAt: now,
  };
  await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'World', worldDoc);

  const liveScene = engineRef.value?.exportSceneDocument();
  if (liveScene) {
    scenesById.set(liveScene.id, { ...liveScene, updatedAt: now });
  }
  for (const sc of scenesById.values()) {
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
  for (const a of actorsList.value) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Actor', a);
  }
  for (const u of worldUsersList.value) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'User', u);
  }
  for (const item of itemsList.value) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Item', item);
  }
  for (const m of macroCtrl.listMacros()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Macro', m);
  }
  for (const f of folderMgr.listFolders()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Folder', f);
  }
  for (const tDoc of tableCtrl.listTables()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'RollTable', tDoc);
  }
  for (const pl of audioCtrl.listPlaylists()) {
    await localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Playlist', pl);
  }
}

async function handleExportWorldBackup(): Promise<void> {
  sdkErrorMsg.value = '';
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
    lastImportReport.value = {
      title: res.filename,
      kind: 'backup',
      details: `${res.manifest.documentCount} docs / ${res.manifest.assetCount} assets`,
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      warnings: [],
    };
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleImportWorldBackup(file: File): Promise<void> {
  sdkErrorMsg.value = '';
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await importWorldBackupZip(localWorldStorage, bytes, {
      overwrite: true,
      targetWorldId: LOCAL_WORLD_ID,
    });
    await loadPersistedWorld();
  } catch (err) {
    sdkErrorMsg.value = err instanceof Error ? err.message : String(err);
  }
}

function refreshWorkspaceState(): void {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  gamePaused.value = pauseCtrl.isPaused();
  chatMessages.value = chatCtrl.getMessagesForUser(viewer);
  combatsList.value = combatCtrl.listCombats();
  activeCombat.value = combatCtrl.getActiveCombat();
  journalsList.value = journalCtrl.listEntries(viewer);
  macrosList.value = macroCtrl.listMacros();
  tablesList.value = tableCtrl.listTables();
  cardStacksList.value = cardsCtrl.listStacks();
  foldersList.value = folderMgr.listFolders();
  packsList.value = searchIdx.listPacks();
  playlistsList.value = audioCtrl.listPlaylists();
  audioMixer.value = audioCtrl.getMixerState();
  delveRoomState.value = delveRoomCtrl.getState();
  hotbarPage.value = hotbarMgr.getPage();
  hotbarSlots.value = hotbarMgr.getCurrentPageSlots();
  quickInsertTotal.value = searchIdx.size();
  engineRef.value?.setJournals(new Map(journalsList.value.map((j) => [j.id, j])));
}

function rebuildSearchIndex(): void {
  searchIdx.clear();
  for (const s of scenesById.values()) {
    searchIdx.upsert({
      id: s.id,
      documentType: 'Scene',
      name: s.name,
      subtitle: s.active ? t('game.topBar.activeBadge') : '',
      source: 'world',
    });
  }
  for (const a of actorsList.value) {
    searchIdx.upsert({
      id: a.id,
      documentType: 'Actor',
      name: a.name,
      subtitle: a.type,
      img: a.img || null,
      source: 'world',
    });
  }
  for (const it of itemsList.value) {
    searchIdx.upsert({
      id: it.id,
      documentType: 'Item',
      name: it.name,
      subtitle: it.type,
      img: it.img || null,
      source: 'world',
    });
  }
  for (const j of journalCtrl.listEntries()) {
    searchIdx.upsert({
      id: j.id,
      documentType: 'JournalEntry',
      name: j.name,
      subtitle: `${j.pages.length}`,
      body: j.pages.map((p) => (p.type === 'text' ? p.content : p.name)).join(' '),
      source: 'world',
    });
  }
  for (const tDoc of tableCtrl.listTables()) {
    searchIdx.upsert({
      id: tDoc.id,
      documentType: 'RollTable',
      name: tDoc.name,
      subtitle: tDoc.formula,
      source: 'world',
    });
  }
  for (const c of cardsCtrl.listStacks()) {
    searchIdx.upsert({
      id: c.id,
      documentType: 'Cards',
      name: c.name,
      subtitle: `${c.cards.length}`,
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
  for (const reg of pluginManager.registry.getCompendiumPacks()) {
    searchIdx.registerPack(reg.pack);
    for (const entry of reg.entries) {
      searchIdx.upsert(entry);
    }
  }
  quickInsertTotal.value = searchIdx.size();
}

async function loadPersistedWorld(): Promise<void> {
  const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
  scenesById.clear();
  for (const sc of scenes) {
    scenesById.set(sc.id, sc);
    sceneNavCtrl.registerScene(sc);
  }
  actorsList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
  itemsList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Item');
  worldUsersList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User');
  for (const f of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Folder')) {
    folderMgr.loadFolder(f);
  }
  for (const m of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Macro')) {
    macroCtrl.loadMacro(m);
  }
  for (const j of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'JournalEntry')) {
    journalCtrl.loadEntry(j);
  }
  for (const tDoc of await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'RollTable')) {
    tableCtrl.loadTable(tDoc);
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

  journalCtrl.onShowToPlayers((ev) => {
    handlePopoutJournal(ev.entryId, {
      initialPageId: ev.pageId,
      readOnly: !isGm.value,
      handout: true,
    });
  });

  // Restore enabled world modules (Roll Tables & Card Decks stay disabled unless enabled in activeModules)
  for (const modId of props.world.activeModules ?? []) {
    if (pluginManager.getPlugin(modId)) {
      await pluginManager.enablePlugin(modId, LOCAL_WORLD_ID).catch(() => undefined);
    }
  }

  const activeScene =
    scenes.find((s) => s.id === props.world.activeSceneId) ??
    scenes.find((s) => s.active) ??
    scenes[0] ??
    createDocument('Scene', {
      name: props.world.title,
      active: true,
      navigation: true,
      width: 2400,
      height: 1600,
    });
  loadSceneIntoCanvas(activeScene);

  chatCtrl.onBubble((b) => {
    if (worldSettings.get<boolean>('chatBubbles') === false) return;
    activeBubbles.value = [...activeBubbles.value, b];
    window.setTimeout(
      () => {
        activeBubbles.value = activeBubbles.value.filter((item) => item !== b);
      },
      Math.max(2500, b.expiresAt - b.createdAt),
    );
  });
  applyWorldTime(props.world.worldTime ?? 0);
  rebuildSearchIndex();
  refreshWorkspaceState();
}

function loadDevDemo(kind: 'tavern' | 'citadel8k'): void {
  const tavern = createMultiStoryTavernScene();
  const citadel = createBenchmark8kScene(50);
  scenesById.set(tavern.scene.id, { ...tavern.scene, active: kind === 'tavern', navigation: true });
  scenesById.set(citadel.scene.id, {
    ...citadel.scene,
    active: kind === 'citadel8k',
    navigation: true,
  });
  const chosen = kind === 'tavern' ? tavern : citadel;
  loadSceneIntoCanvas(chosen.scene, {
    resourcesByTokenId: chosen.resourcesByTokenId,
    journalsById: chosen.journalsById,
  });
}

// ---------------------------------------------------------------------------
// Global Keyboard Shortcuts (Ctrl+Z/Y, Alt+1..9, F, Space, Ctrl+K, 1..0)
// ---------------------------------------------------------------------------
function onGlobalKeyDown(ev: KeyboardEvent): void {
  if (ev.defaultPrevented) return;
  const target = ev.target as HTMLElement | null;
  const isTyping =
    target !== null &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable);

  if (ev.key === 'Escape' && engineRef.value?.isTemplatePreviewActive) {
    engineRef.value.cancelTemplatePreview();
    ev.preventDefault();
    return;
  }

  if (ev.key === 'Escape' && tokenHudTokenId.value) {
    tokenHudTokenId.value = null;
    ev.preventDefault();
    return;
  }

  // Every key goes through the rebindable map (Settings -> Controls); the first action that applies wins.
  for (const action of hotkeyMgr.resolveActions(ev)) {
    if (runHotkeyAction(action, isTyping)) {
      ev.preventDefault();
      return;
    }
  }
}

/** Runs a hotkey action; `false` when it does not apply right now (the next match gets a chance). */
function runHotkeyAction(action: string, isTyping: boolean): boolean {
  if (action === 'search.quickInsert') {
    quickInsertOpen.value = !quickInsertOpen.value;
    return true;
  }
  if (isTyping) return false;

  const numbered = /^(layer|hotbar)\.(\d+)$/.exec(action);
  if (numbered) {
    const index = Number(numbered[2]);
    if (numbered[1] === 'layer') {
      const chosen = getVisibleSceneLayers(isGm.value)[index - 1];
      if (!chosen) return false;
      handleSelectLayer(chosen.id);
      return true;
    }
    const binding = hotbarMgr.resolveHotkey(String(index % 10));
    if (!binding) return false;
    handleActivateHotbarSlot(binding.slot);
    return true;
  }

  if (action.startsWith('sidebar.')) {
    sidebarCollapsed.value = false;
    sidebarTab.value = action.slice('sidebar.'.length) as GameSidebarTabId;
    return true;
  }

  switch (action) {
    case 'edit.undo':
      if (!isGm.value) return false;
      handleUndo();
      return true;
    case 'edit.redo':
      if (!isGm.value) return false;
      handleRedo();
      return true;
    case 'canvas.fit':
      engineRef.value?.fitToScene();
      return true;
    case 'token.target':
      engineRef.value?.toggleTargetSelected();
      return true;
    case 'object.delete':
      return engineRef.value?.deleteSelectedObject() ?? false;
    case 'game.pause':
      if (!isGm.value) return false;
      handleTogglePause();
      return true;
    case 'combat.nextTurn':
    case 'combat.prevTurn':
      if (!activeCombat.value || !isGm.value) return false;
      if (action === 'combat.nextTurn') combatCtrl.nextTurn(activeCombat.value.id);
      else combatCtrl.previousTurn(activeCombat.value.id);
      refreshWorkspaceState();
      return true;
    default:
      return false;
  }
}

/** The Settings window reads and changes the running game through this (GameScreen hosts the window). */
const settingsHost: GameSettingsHost = markRaw({
  registry: pluginManager.registry,
  worldSettings,
  hotkeys: hotkeyMgr,
  worldId: LOCAL_WORLD_ID,
  systemId: props.world.system,
  get isGm() {
    return isGm.value && props.mode !== 'player';
  },
  get paused() {
    return gamePaused.value;
  },
  setPaused(paused: boolean) {
    if (gamePaused.value !== paused) handleTogglePause();
  },
  get modules() {
    const enabled = new Set(enabledWorldModuleIds.value);
    return installedModulesOnly.value.map((rec) => ({
      id: rec.manifest.id,
      name: getModuleDisplayName(rec.manifest.id, rec.manifest.name),
      description: getModuleDescription(rec.manifest.id, rec.manifest.description),
      enabled: enabled.has(rec.manifest.id),
    }));
  },
  setModuleEnabled: (id: string, enable: boolean) => handleTogglePlugin({ id, enable }),
  openModuleManager() {
    sdkModalOpen.value = true;
  },
  get diagnostics() {
    return diagnostics.value;
  },
  get pluginErrors() {
    return pluginErrors.value;
  },
  get actors() {
    return actorsList.value.map((a) => ({ id: a.id, name: a.name }));
  },
  get layerLabelKeys() {
    return getVisibleSceneLayers(isGm.value).map((layer) => layer.labelKey);
  },
  get onlineUserIds() {
    return new Set(lobbyPlayers.value.filter((p) => p.online).map((p) => p.userId));
  },
  setMasterVolume(volume: number) {
    audioCtrl.setMasterVolume(volume);
  },
  publishUsers(users, removedIds) {
    const host = hostSessionRef.value?.state;
    if (!host) return;
    for (const u of users) {
      if (u.role === USER_ROLES.GM) continue;
      host.upsertDocument('User', u);
    }
    for (const id of removedIds) host.deleteDocument('User', id);
  },
  publishWorld(patch) {
    const host = hostSessionRef.value?.state;
    if (!host) return;
    host.upsertDocument('World', { ...host.getWorld(), ...patch, updatedAt: Date.now() });
  },
});

// ---------------------------------------------------------------------------
// Desktop Autosave & Cleanup
// ---------------------------------------------------------------------------
let autosaveTimer: number | null = null;
let onVisibilitySave: (() => void) | null = null;
let unlistenWindowClose: (() => void) | null = null;
let stopFileWatch: (() => void) | null = null;

async function initDesktopFeatures(desktop: DesktopRuntime): Promise<void> {
  if (props.mode === 'player') return;
  let saving: Promise<void> | null = null;
  const persist = (): Promise<void> => {
    saving ??= syncCurrentWorkspaceToStorage()
      .catch((err: unknown) => console.warn('Delve desktop autosave failed', err))
      .finally(() => {
        saving = null;
      });
    return saving;
  };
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
  } catch {
    // ignore outside Tauri
  }
  stopFileWatch = await watchOpenedFiles(
    desktop.ipc,
    (opened) => {
      const file = new File([opened.bytes.slice().buffer], opened.name);
      sdkModalOpen.value = true;
      if (opened.kind === 'delveworld') void handleImportWorldBackup(file);
      else void handleImportUvttFile(file);
    },
    (message) => notify(message, 'info'),
  ).catch(() => null);

  window.setTimeout(() => {
    void checkDesktopUpdate()
      .then((u) => {
        desktopUpdate.value = u;
      })
      .catch(() => undefined);
  }, 8_000);
}

let disposed = false;

async function saveAndClose(): Promise<void> {
  if (disposed) return;
  disposed = true;
  soundPreview.stop();
  for (const win of floatingWindows.stack.list()) {
    await floatingWindows.close(win.id, { force: true });
  }
  try {
    await syncCurrentWorkspaceToStorage();
    await worldSettings.flush();
  } catch (err) {
    console.warn('Delve save on close failed', err);
  }
  worldSettings.dispose();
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
  for (const modId of pluginManager.getWorldEnabledPluginIds(LOCAL_WORLD_ID)) {
    await pluginManager.disablePlugin(modId, LOCAL_WORLD_ID).catch(() => undefined);
  }
  if (activeSystemHandle) {
    await activeSystemHandle.dispose().catch(() => undefined);
    activeSystemHandle = null;
  }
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
    ruleBuilderOpen.value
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
  settingsHost,
});

onMounted(async () => {
  setEngineAssetResolver((src) => sceneAssets.objectUrl(src.slice('asset:'.length)));
  if (!canvasHost.value) return;

  const engine = markRaw(
    new VttCanvasEngine({
      container: canvasHost.value,
      initialProfile: profile.value,
      isGm: isGm.value,
      appHotkeys: true,
      onDiagnostics: (stats) => {
        diagnostics.value = stats;
      },
      onGridCalibrated: (res: CalibrationResult) => {
        activeToolMode.value = 'select';
        notify(t('game.topBar.gridCalibrated', { size: res.size }), 'success');
      },
      onNoteHover: (preview) => {
        hoveredNote.value = preview;
      },
      onTokenHover: (tokId) => {
        if (hoverTooltipTimer) {
          clearTimeout(hoverTooltipTimer);
          hoverTooltipTimer = null;
        }
        if (hoverLeaveTimer) {
          clearTimeout(hoverLeaveTimer);
          hoverLeaveTimer = null;
        }
        if (!tokId) {
          // Sticky hover bridge: keep interactive Token HUD open for 220ms so cursor can enter it!
          hoverLeaveTimer = setTimeout(() => {
            if (!hoveringTokenCard.value) {
              hoveredTokenId.value = null;
            }
          }, 220);
          return;
        }
        if (hoveredTokenId.value) {
          hoveredTokenId.value = tokId;
          return;
        }
        hoverTooltipTimer = setTimeout(() => {
          hoveredTokenId.value = tokId;
        }, 120);
      },
      onRegionNotification: (msg) => {
        notify(msg, 'info');
      },
      onSelectionChange: () => {
        syncSelectedTokenHud();
      },
      onObjectDoubleClick: (ref) => {
        if (ref.kind === 'token') {
          const tok = engine.tokens.getToken(ref.id);
          if (tok?.actorId) {
            openTokenActorSheet(tok.id);
            return;
          }
        }
        if (isGm.value || ref.kind === 'drawing') {
          openObjectConfig(ref);
        }
      },
      onObjectContextMenu: (ev) => {
        handleCanvasContextMenu(ev);
      },
      onSceneMutated: (reason) => {
        commitSceneMutation(reason);
      },
      onCameraChange: () => {
        if (tokenHudTokenId.value || selectedTokenHud.value || hoveredTokenId.value) {
          tokenHudCameraTick.value += 1;
        }
      },
    }),
  );
  engine.setTokenDisplayPolicy(worldSettings.tokenDisplayPolicy(sheetLocale.value));
  engineRef.value = engine;
  engine.setUsePathfinding(pathfindingEnabled.value);
  engine.setShowMapNotes(showMapNotes.value);

  await localWorldStorage.open();
  await engine.init();
  await activateWorldGameSystem();
  // Players get world settings from the host; everyone restores their own client settings.
  await worldSettings.load({ world: props.mode !== 'player' }).catch((err: unknown) => {
    console.warn('Delve: loading world settings failed', err);
  });
  applyWorldSettingEffects();

  if (props.mode === 'player' && props.playerSession) {
    attachJoinedPlayerSession(props.playerSession);
  } else if (props.devDemo) {
    loadDevDemo(props.devDemo);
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
  window.addEventListener('dragend', onGlobalDragEnd);
  const desktop = desktopRuntime();
  if (desktop) void initDesktopFeatures(desktop);
});

function onGlobalDragEnd(): void {
  isCanvasDragActive.value = false;
  engineRef.value?.setDropTargetToken(null);
}

onUnmounted(() => {
  window.removeEventListener('dragend', onGlobalDragEnd);
  disposeChatCardActions();
  setEngineAssetResolver(null);
  sceneAssets.dispose();
  void saveAndClose();
});
</script>

<template>
  <div class="game-workspace" :class="{ 'mobile-sidebar-open': mobileTab === 'sidebar' }">
    <div
      class="canvas-pane"
      @dragover.prevent="handleCanvasDragOver"
      @dragleave="handleCanvasDragLeave"
      @drop.prevent="handleCanvasDrop"
    >
      <div ref="canvasHost" class="canvas-stage" data-tour="game-canvas" />

      <GameTopBar
        :scenes="allScenesList"
        :viewed-scene-id="currentSceneRef?.id ?? ''"
        :active-scene-id="activeSceneId"
        :is-gm="isGm"
        :paused="gamePaused"
        :can-undo="sceneHistory.state.value.canUndo"
        :can-redo="sceneHistory.state.value.canRedo"
        :undo-count="sceneHistory.state.value.undoCount"
        :redo-count="sceneHistory.state.value.redoCount"
        :connected-players-count="onlineCount"
        :network-connected="networkConnected"
        :rtt-ms="effectiveRtt"
        :self-connection="selfConnection"
        :delve-connected="delveConnected"
        :sidebar-open="!sidebarCollapsed"
        :show-diagnostics-toggle="Boolean(devDemo)"
        :diagnostics-visible="showDiagnostics"
        @open-menu="emit('openGameMenu')"
        @view-scene="handleViewScene"
        @activate-scene="handleActivateScene"
        @preload-scene="handlePreloadScene"
        @duplicate-scene="handleDuplicateScene"
        @reset-scene-fog="handleResetSceneFog"
        @delete-scene="handleDeleteScene"
        @create-scene="handleCreateScene"
        @create-scene-from-image="handleCreateSceneFromImage"
        @open-files="openFiles()"
        @configure-scene="openSceneConfig"
        @toggle-pause="handleTogglePause"
        @undo="handleUndo"
        @redo="handleRedo"
        @open-network="
          isGm
            ? emit('openInvite')
            : clientConnected
              ? (connectionDialogOpen = true)
              : (lobbyOpen = true)
        "
        @open-delve="delveSyncOpen = true"
        @open-quick-insert="quickInsertOpen = true"
        @open-modules="sdkModalOpen = true"
        @fit-scene="engineRef?.fitToScene()"
        @toggle-diagnostics="showDiagnostics = !showDiagnostics"
        @toggle-sidebar="sidebarCollapsed = !sidebarCollapsed"
      />

      <ToolParamsBar
        :is-gm="isGm"
        :active-layer="activeLayer"
        :active-tool-mode="activeToolMode"
        :params="toolParams"
        :global-darkness="globalDarkness"
        :global-light-enabled="globalLightEnabled"
        :fog-enabled="fogEnabled"
        :day-hour="dayHour"
        :token-speed="tokenSpeed"
        :levels="levels"
        :active-level-id="activeLevelId"
        @patch-params="handlePatchToolParams"
        @set-darkness="handleSetDarkness"
        @set-global-light="handleSetGlobalLight"
        @set-fog-enabled="handleSetFogEnabled"
        @set-day-hour="handleSetDayHour"
        @set-token-speed="handleSetTokenSpeed"
        @select-level="handleSelectLevel"
      />

      <SceneLayersPanel
        :is-gm="isGm"
        :active-layer="activeLayer"
        :active-tool-mode="activeToolMode"
        :pathfinding-enabled="pathfindingEnabled"
        :show-map-notes="showMapNotes"
        :overhead-tiles-mode="toolParams.tileOverhead"
        :global-light-enabled="globalLightEnabled"
        @select-layer="handleSelectLayer"
        @select-tool="handleSelectTool"
        @trigger-action="handleTriggerLayerAction"
      />

      <PlayersDock
        :players="dockPlayers"
        :pinned-character="pinnedCharacter"
        :has-persistent-hud="Boolean(persistentHudSnapshot && showActionHud)"
        :class="{ 'mobile-character-visible': mobileTab === 'character' }"
        @focus-character="(id) => engineRef?.flyToToken(id)"
        @open-sheet="(actorId) => openActorSheet(actorId)"
        @quick-roll="handleSendChat('/r 1d20')"
      />

      <CombatCarousel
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

      <div v-if="gamePaused" class="pause-banner" role="status">
        <DuiIcon name="pause" :size="16" />
        <span>{{ t('game.topBar.pausedBanner') }}</span>
      </div>

      <div
        v-if="
          selfConnection &&
          (selfConnection.state === 'reconnecting' || selfConnection.state === 'failed')
        "
        class="link-banner"
        :class="selfConnection.state"
        role="status"
        data-testid="link-banner"
      >
        <DuiIcon :name="selfConnection.state === 'failed' ? 'wifi-off' : 'refresh-cw'" :size="16" />
        <span>{{ t(`net.banner.${selfConnection.state}`) }}</span>
        <button
          v-if="selfConnection.state === 'failed'"
          type="button"
          class="link-retry"
          @click="retryClientLink"
        >
          {{ t('net.banner.retry') }}
        </button>
      </div>

      <div v-if="activeBubbles.length > 0" class="bubbles-stack">
        <div v-for="b in activeBubbles" :key="`${b.tokenId}:${b.createdAt}`" class="speech-bubble">
          <strong>{{ b.alias }}</strong>
          <span>{{ b.text }}</span>
        </div>
      </div>

      <CanvasTokenHud
        v-if="openTokenHudSnapshot"
        :token="openTokenHudSnapshot"
        :is-gm="isGm"
        :conditions="conditionVisuals"
        :locale="locale === 'en' ? 'en' : 'ru'"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        @commit-hp="handleHudCommitHp"
        @commit-shield="handleHudCommitShield"
        @commit-elevation="handleHudCommitElevation"
        @increment-status="handleHudIncrementStatus"
        @decrement-status="handleHudDecrementStatus"
        @clear-statuses="handleHudClearStatuses"
        @toggle-combat="handleHudToggleCombat"
        @toggle-target="
          () => {
            engineRef?.toggleTargetSelected();
            syncSelectedTokenHud();
          }
        "
        @toggle-hidden="
          () => {
            if (openTokenHudSnapshot) {
              engineRef?.toggleTokenHidden(openTokenHudSnapshot.document.id);
              commitSceneMutation(t('game.hud.hidden'));
            }
          }
        "
        @configure="
          openTokenHudSnapshot &&
          openObjectConfig({ kind: 'token', id: openTokenHudSnapshot.document.id })
        "
        @close="tokenHudTokenId = null"
      />

      <!-- Quick Multi-Token Appearance Switcher (shown ONLY when selected token has > 1 variant) -->
      <TokenVariantBar
        v-if="selectedTokenHud && selectedTokenVariants.length > 1 && !openTokenHudSnapshot"
        :variants="selectedTokenVariants"
        :active-variant-id="selectedTokenHud.document.activeVariantId"
        :resolve-src="resolveMediaUrl"
        :screen-bounds="selectedTokenScreenBounds"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        @select="(v) => selectedTokenHud && handleSelectTokenVariant(selectedTokenHud.document.id, v)"
      />

      <!-- PF2e HUD Interactive Token HUD (4-side exploded panels around hovered token + multi-column sidebars) -->
      <TokenHoverTooltip
        v-if="hoveredTokenTooltipData"
        :data="hoveredTokenTooltipData"
        :is-gm="isGm"
        :policy="tokenDisplayPolicy"
        :conditions="conditionVisuals"
        :locale="locale === 'en' ? 'en' : 'ru'"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        :pinned-to-persistent="pinnedHudTokenId === hoveredTokenTooltipData.token.id"
        :fade-on-drag="isCanvasDragActive"
        @hover-enter="handleTokenHudHoverEnter"
        @hover-leave="handleTokenHudHoverLeave"
        @commit-hp="(expr) => hoveredTokenTooltipData && commitHpForToken(hoveredTokenTooltipData.token.id, expr)"
        @commit-shield="(expr) => hoveredTokenTooltipData && commitShieldForToken(hoveredTokenTooltipData.token.id, expr)"
        @trigger-stat="(pill) => hoveredTokenTooltipData && handleHudStatForToken(hoveredTokenTooltipData.token.id, pill)"
        @trigger-drawer-item="(ev) => hoveredTokenTooltipData && handleHudDrawerItemForToken(hoveredTokenTooltipData.token.id, ev)"
        @trigger-section-roll="(p) => hoveredTokenTooltipData && handleHudSectionRollForToken(hoveredTokenTooltipData.token.id, p)"
        @hud-action="(id) => hoveredTokenTooltipData && handleHudActionForToken(hoveredTokenTooltipData.token.id, id)"
        @open-sheet="hoveredTokenTooltipData && openTokenActorSheet(hoveredTokenTooltipData.token.id)"
        @pin-to-persistent="
          () => {
            if (!hoveredTokenTooltipData) return;
            const tid = hoveredTokenTooltipData.token.id;
            pinnedHudTokenId = pinnedHudTokenId === tid ? null : tid;
          }
        "
        @increment-status="
          (spec) => hoveredTokenTooltipData && handleHudIncrementStatus(spec, hoveredTokenTooltipData.token.id)
        "
        @decrement-status="
          (spec) => hoveredTokenTooltipData && handleHudDecrementStatus(spec, hoveredTokenTooltipData.token.id)
        "
      />

      <!-- PF2e HUD Persistent Bottom-Left HUD (Large Portrait + Colored Stats + 6 Multi-Column Sidebars + 2×5 Shortcuts + Docked Hotbar) -->
      <CanvasActionHud
        v-if="persistentHudSnapshot && showActionHud"
        :token-id="persistentHudSnapshot.document.id"
        :actor-key="persistentHudSnapshot.document.actorId || persistentHudSnapshot.document.id"
        :token-name="persistentHudSnapshot.document.name"
        :portrait="persistentHudPortrait"
        :hp-current="persistentHudSnapshot.hpCurrent"
        :hp-max="persistentHudSnapshot.hpMax"
        :hp-temp="persistentHudSnapshot.hpTemp"
        :shield-current="persistentHudSnapshot.shieldCurrent"
        :shield-max="persistentHudSnapshot.shieldMax"
        :can-edit="persistentHudSnapshot.canEdit"
        :pinned="pinnedHudTokenId === persistentHudSnapshot.document.id"
        :auto-follow="hudAutoFollow"
        :fade-on-drag="isCanvasDragActive"
        :model="persistentHudModel"
        :status-effects="persistentHudSnapshot.document.statusEffects"
        :conditions="conditionVisuals"
        :locale="locale === 'en' ? 'en' : 'ru'"
        :variants="persistentHudVariants"
        :active-variant-id="persistentHudSnapshot.document.activeVariantId"
        :resolve-variant-src="resolveMediaUrl"
        :actions="selectedTokenActions"
        @trigger-action="handleActionHudTrigger"
        @trigger-drawer-item="(ev) => persistentHudSnapshot && handleHudDrawerItemForToken(persistentHudSnapshot.document.id, ev)"
        @trigger-section-roll="(p) => persistentHudSnapshot && handleHudSectionRollForToken(persistentHudSnapshot.document.id, p)"
        @trigger-stat="(pill) => persistentHudSnapshot && handleHudStatForToken(persistentHudSnapshot.document.id, pill)"
        @hud-action="(id) => persistentHudSnapshot && handleHudActionForToken(persistentHudSnapshot.document.id, id)"
        @commit-hp="(expr) => persistentHudSnapshot && commitHpForToken(persistentHudSnapshot.document.id, expr)"
        @commit-shield="(expr) => persistentHudSnapshot && commitShieldForToken(persistentHudSnapshot.document.id, expr)"
        @toggle-pin="
          () => {
            if (!persistentHudSnapshot) return;
            pinnedHudTokenId =
              pinnedHudTokenId === persistentHudSnapshot.document.id
                ? null
                : persistentHudSnapshot.document.id;
          }
        "
        @toggle-follow="hudAutoFollow = !hudAutoFollow"
        @open-sheet="
          persistentHudSnapshot && openTokenActorSheet(persistentHudSnapshot.document.id)
        "
        @select-variant="
          (v) => persistentHudSnapshot && handleSelectTokenVariant(persistentHudSnapshot.document.id, v)
        "
        @increment-status="
          (spec) => persistentHudSnapshot && handleHudIncrementStatus(spec, persistentHudSnapshot.document.id)
        "
        @decrement-status="
          (spec) => persistentHudSnapshot && handleHudDecrementStatus(spec, persistentHudSnapshot.document.id)
        "
        @clear-statuses="
          persistentHudSnapshot && handleHudClearStatuses(persistentHudSnapshot.document.id)
        "
        @trigger-shortcut="
          (entry) => persistentHudSnapshot && handleHudShortcutTrigger(persistentHudSnapshot.document.id, entry)
        "
      >
        <template #hotbar>
          <GameHotbar
            :page="hotbarPage"
            :total-pages="HOTBAR_PAGES"
            :slots="hotbarSlots"
            :locked="hotbarLocked"
            :has-persistent-hud="true"
            :docked="true"
            @prev-page="
              hotbarMgr.prevPage();
              refreshWorkspaceState();
            "
            @next-page="
              hotbarMgr.nextPage();
              refreshWorkspaceState();
            "
            @toggle-lock="hotbarLocked = !hotbarLocked"
            @activate-slot="handleActivateHotbarSlot"
            @link-slot-chat="handleLinkHotbarSlotToChat"
            @edit-macro="(id) => openMacroEditor(id)"
            @clear-slot="
              (slot) => {
                if (hotbarLocked) return;
                hotbarMgr.clearSlot(slot);
                refreshWorkspaceState();
              }
            "
            @drop-on-slot="handleDropOnHotbarSlot"
            @open-macro-editor="openMacroEditor(null)"
          />
        </template>
      </CanvasActionHud>

      <Dice3dOverlay ref="dice3dRef" :profile="profile" :theme="diceTheme" />

      <GameHotbar
        v-if="!(persistentHudSnapshot && showActionHud)"
        :page="hotbarPage"
        :total-pages="HOTBAR_PAGES"
        :slots="hotbarSlots"
        :locked="hotbarLocked"
        :has-persistent-hud="false"
        @prev-page="
          hotbarMgr.prevPage();
          refreshWorkspaceState();
        "
        @next-page="
          hotbarMgr.nextPage();
          refreshWorkspaceState();
        "
        @toggle-lock="hotbarLocked = !hotbarLocked"
        @activate-slot="handleActivateHotbarSlot"
        @link-slot-chat="handleLinkHotbarSlotToChat"
        @edit-macro="(id) => openMacroEditor(id)"
        @clear-slot="
          (slot) => {
            if (hotbarLocked) return;
            hotbarMgr.clearSlot(slot);
            refreshWorkspaceState();
          }
        "
        @drop-on-slot="handleDropOnHotbarSlot"
        @open-macro-editor="openMacroEditor(null)"
      />

      <div v-if="hoveredNote" class="note-preview">
        <strong>{{ hoveredNote.title }}</strong>
        <p v-if="hoveredNote.excerpt">{{ hoveredNote.excerpt }}</p>
      </div>

      <aside v-if="showDiagnostics && diagnostics" class="diag-panel">
        <div class="diag-header">
          <span>{{ t('game.topBar.diagTitle') }}</span>
          <span class="diag-badge" :class="{ idle: diagnostics.isIdle }">
            {{ diagnostics.isIdle ? t('game.topBar.diagIdle') : t('game.topBar.diagActive') }}
          </span>
        </div>
        <div class="diag-grid">
          <span>{{ t('game.topBar.diagRenderer') }}</span>
          <strong>{{
            `${diagnostics.rendererType.toUpperCase()} (${diagnostics.resolution.toFixed(2)})`
          }}</strong>
          <span>{{ t('game.topBar.diagFps') }}</span>
          <strong>{{ `${diagnostics.fps} (${diagnostics.totalRenders})` }}</strong>
          <span>{{ t('game.topBar.diagFrame') }}</span>
          <strong>{{ `${diagnostics.lastFrameDurationMs.toFixed(2)} ms` }}</strong>
          <span>{{ t('game.topBar.diagWorker') }}</span>
          <strong>{{ `${diagnostics.visibilityComputeMs.toFixed(2)} ms` }}</strong>
          <span>{{ t('game.topBar.diagVram') }}</span>
          <strong>{{ `${vramMb} / ${vramBudgetMb} MB` }}</strong>
          <span>{{ t('game.topBar.diagTiles') }}</span>
          <strong>{{ `${diagnostics.visibleTiles} / ${diagnostics.cachedTiles}` }}</strong>
          <span>{{ t('game.topBar.diagWallsLights') }}</span>
          <strong>{{ `${diagnostics.wallCount} / ${diagnostics.lightCount}` }}</strong>
          <span>{{ t('game.topBar.diagFog') }}</span>
          <strong>{{ `${diagnostics.fogExploredPct}%` }}</strong>
          <span>{{ t('game.topBar.diagTokens') }}</span>
          <strong>{{ `${diagnostics.tokenCount} / ${diagnostics.selectedTokenCount}` }}</strong>
        </div>
      </aside>
    </div>

    <!-- Resizable & Collapsible Right Sidebar -->
    <div
      v-if="!sidebarCollapsed"
      class="sidebar-splitter"
      role="separator"
      aria-orientation="vertical"
      :aria-label="t('game.topBar.sidebarResizeHandle')"
      @pointerdown="startSidebarResize"
    />

    <div
      class="sidebar-shell"
      :class="{ collapsed: sidebarCollapsed }"
      :style="!sidebarCollapsed ? { width: `${sidebarWidth}px` } : undefined"
    >
      <GameSidebar
        :collapsed="sidebarCollapsed"
        :active-tab="sidebarTab"
        :is-gm="isGm"
        :core-version="SDK_PACKAGE_VERSION"
        :messages="chatMessages"
        :roll-mode="chatRollMode"
        :combats="combatsList"
        :active-combat="activeCombat"
        :scenes="allScenesList"
        :active-scene-id="activeSceneId"
        :actors="actorsList"
        :items="itemsList"
        :journals="journalsList"
        :playlists="playlistsList"
        :macros="macrosList"
        :folders="foldersList"
        :packs="packsList"
        :tables="tablesList"
        :card-stacks="cardStacksList"
        :mixer="audioMixer"
        :delve-room="delveRoomState"
        :sdk-tabs="sdkSidebarTabs"
        :installed-modules="installedModulesOnly"
        :enabled-module-ids="enabledWorldModuleIds"
        :has-rule-builder="Boolean(ruleBuilderConfig)"
        :has-character-builder="hasCharacterBuilder"
        :system-tools="systemToolsList"
        :document-type-label="documentTypeLabel"
        :resolve-entity-icon="resolveEntityIcon"
        :get-module-display-name="getModuleDisplayName"
        :get-module-description="getModuleDescription"
        @toggle-collapse="sidebarCollapsed = !sidebarCollapsed"
        @change-tab="sidebarTab = $event"
        @popout-tab="handlePopoutSidebarTab"
        @change-roll-mode="chatRollMode = $event"
        @send-chat="handleSendChat"
        @roll-damage="handleFollowupDamage"
        @chat-action="void chatCtrl.triggerCardAction({ ...$event, userId: viewerUserId })"
        @export-chat="handleExportChat"
        @clear-chat="
          chatCtrl.clearLog();
          refreshWorkspaceState();
        "
        @combat-action="handleSidebarCombatAction"
        @doc-action="handleSidebarDocAction"
        @drop-item-on-actor="handleDropItemOnActor"
        @folder-action="handleSidebarFolderAction"
        @open-compendium-pack="openCompendiumBrowser($event.id, $event.label)"
        @open-compendium-browser="openCompendiumBrowser(null)"
        @open-character-builder="openCharacterBuilder()"
        @open-system-tool="openSystemTool($event)"
        @open-quick-search="quickInsertOpen = true"
        @toggle-pack-lock="
          (id) => {
            const p = packsList.find((x) => x.id === id);
            if (p) searchIdx.setPackLocked(id, !p.locked);
            refreshWorkspaceState();
          }
        "
        @audio-action="handleSidebarAudioAction"
        @open-settings-modal="handleSidebarSettingsModal"
        @toggle-module="handleTogglePlugin"
        @module-action="handleSidebarModuleAction"
      />
    </div>

    <!-- Compact Tablet/Phone Bottom Navigation Bar (< 900px) -->
    <nav class="mobile-nav" :aria-label="t('game.topBar.menu')">
      <button
        type="button"
        class="mobile-tab"
        :class="{ active: mobileTab === 'map' }"
        @click="mobileTab = 'map'"
      >
        <DuiIcon name="map" :size="16" />
        <span>{{ t('game.mobile.map') }}</span>
      </button>
      <button
        type="button"
        class="mobile-tab"
        :class="{ active: mobileTab === 'sidebar' }"
        @click="
          mobileTab = 'sidebar';
          sidebarCollapsed = false;
        "
      >
        <DuiIcon name="message-square" :size="16" />
        <span>{{ t('game.mobile.sidebar') }}</span>
      </button>
      <button
        v-if="!isGm"
        type="button"
        class="mobile-tab"
        :class="{ active: mobileTab === 'character' }"
        @click="mobileTab = 'character'"
      >
        <DuiIcon name="user" :size="16" />
        <span>{{ t('game.mobile.character') }}</span>
      </button>
      <button type="button" class="mobile-tab" @click="emit('openGameMenu')">
        <DuiIcon name="menu" :size="16" />
        <span>{{ t('game.mobile.menu') }}</span>
      </button>
    </nav>

    <QuickSearchDialog
      :open="quickInsertOpen"
      :results="quickInsertResults"
      :search-duration-ms="quickInsertMs"
      :total-indexed="quickInsertTotal"
      @close="quickInsertOpen = false"
      @query="handleQuickInsertQuery"
      @select="handleQuickInsertSelect"
    />

    <ConnectionDialog
      v-model:open="connectionDialogOpen"
      :room-code="clientRoomCode"
      :self-connection="selfConnection"
      :players="lobbyPlayers"
      @retry="retryClientLink"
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
      :campaign-default-title="new Date().toLocaleDateString(locale)"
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
      :target-name="selectedTokenHud?.document.name ?? world.title"
      :rules="customAutomationRules"
      @close="ruleBuilderOpen = false"
      @add-rule="(r) => (customAutomationRules = [...customAutomationRules, r])"
      @remove-rule="
        (idx) => (customAutomationRules = customAutomationRules.filter((_, i) => i !== idx))
      "
    />

    <RollModifierDialog
      :open="Boolean(pendingRollDialog)"
      :request="pendingRollDialog?.request ?? null"
      :default-roll-mode="chatRollMode"
      :target-name="pendingRollDialog?.targetName ?? null"
      :target-flanking="pendingRollDialog?.targetFlanking ?? false"
      @cancel="pendingRollDialog = null"
      @confirm="handleRollDialogConfirm"
    />
  </div>
</template>

<style scoped>
.game-workspace {
  --game-topbar-h: 44px;
  --game-params-h: 38px;
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--dui-bg);
}

.canvas-pane {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.canvas-stage {
  position: absolute;
  inset: 0;
}

.sidebar-splitter {
  width: 5px;
  flex: none;
  cursor: col-resize;
  background: transparent;
  border-left: 1px solid var(--dui-border);
  z-index: 26;
}

.sidebar-splitter:hover {
  background: var(--dui-accent-soft);
  border-left-color: var(--dui-accent);
}

.sidebar-shell {
  flex: none;
  display: flex;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  background: var(--dui-panel);
  z-index: 24;
}

.sidebar-shell.collapsed {
  width: auto;
}

.sidebar-shell :deep(.right-sidebar) {
  width: 100%;
}

.link-banner {
  position: absolute;
  top: calc(var(--game-topbar-h) + var(--game-params-h) + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 24;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px 6px 16px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-warning-soft);
  border: 1px solid var(--dui-warning);
  color: var(--dui-text);
  font-weight: 600;
}

.link-banner :deep(svg) {
  color: var(--dui-warning);
}

.link-banner.reconnecting :deep(svg) {
  animation: link-spin 1.2s linear infinite;
}

.link-banner.failed {
  background: var(--dui-danger-soft);
  border-color: var(--dui-danger);
}

.link-banner.failed :deep(svg) {
  color: var(--dui-danger);
}

.link-retry {
  border: 1px solid var(--dui-border-strong, var(--dui-border));
  background: var(--dui-panel);
  color: var(--dui-text);
  border-radius: var(--dui-radius-sm);
  padding: 3px 10px;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.link-retry:hover {
  border-color: var(--dui-accent);
}

@keyframes link-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .link-banner.reconnecting :deep(svg) {
    animation: none;
  }
}

.pause-banner {
  position: absolute;
  top: calc(var(--game-topbar-h) + var(--game-params-h) + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 23;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-warning-soft);
  border: 1px solid var(--dui-warning);
  color: var(--dui-warning);
  font-weight: 700;
  letter-spacing: 0.04em;
  pointer-events: none;
}

.bubbles-stack {
  position: absolute;
  top: calc(var(--game-topbar-h) + var(--game-params-h) + 56px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 22;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
}

.speech-bubble {
  display: flex;
  gap: 6px;
  padding: 6px 12px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  font-size: var(--dui-text-xs);
  box-shadow: var(--dui-shadow-2);
}

.note-preview {
  position: absolute;
  left: 50%;
  bottom: 120px;
  transform: translateX(-50%);
  z-index: 22;
  max-width: 340px;
  padding: 8px 12px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-accent);
  box-shadow: var(--dui-shadow-2);
  font-size: var(--dui-text-xs);
  pointer-events: none;
}

.note-preview p {
  margin: 4px 0 0;
  color: var(--dui-text-muted);
}

.diag-panel {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 22;
  width: 248px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  font-size: 11px;
}

.diag-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-weight: 600;
}

.diag-badge {
  padding: 1px 6px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  font-size: 10px;
}

.diag-badge.idle {
  background: var(--dui-success-soft);
  color: var(--dui-success);
}

.diag-grid {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 3px 8px;
  color: var(--dui-text-muted);
}

.diag-grid strong {
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

.macro-editor-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
}

.macro-editor-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--dui-text-xs);
}

.macro-editor-form input,
.macro-editor-form select,
.macro-editor-form textarea {
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text);
}

.mobile-nav {
  display: none;
}

@media (max-width: 900px) {
  .sidebar-splitter {
    display: none;
  }

  .sidebar-shell {
    position: absolute;
    inset: var(--game-topbar-h) 0 48px 0;
    width: 100% !important;
    display: none;
    z-index: 30;
  }

  .game-workspace.mobile-sidebar-open .sidebar-shell {
    display: flex;
  }

  .mobile-nav {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 48px;
    z-index: 35;
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    background: var(--dui-panel);
    border-top: 1px solid var(--dui-border);
  }

  .mobile-tab {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border: 0;
    background: transparent;
    color: var(--dui-text-muted);
    font-size: 11px;
    cursor: pointer;
  }

  .mobile-tab.active {
    color: var(--dui-accent);
  }
}
</style>
