<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  markRaw,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
  watchEffect,
} from 'vue';
import {
  prototypeTokenName,
  stripTokenGroupFlags,
  tokenGroupMembers,
  tokenGroupOf,
  tokenGroupSiblings,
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
  type HotbarSlotBinding,
  HotkeyManager,
  JournalController,
  MacroController,
  copyRegions,
  isGamemaster,
  type MacroExecutionApi,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  type OwnershipLevel,
  RollTableController,
  SceneNavController,
  USER_ROLES,
  applyPrototypeTokenOverrides,
  chatVisibility,
  tracksPlaying,
  type SceneMusic,
  createDocument,
  hasPlayerOwner,
  resolveOwnership,
  remainsOf,
  shownIconsOf,
  type ShownTokenIcon,
  TOKEN_NAMES_SETTING_KEY,
  itemOfMessage,
  originOfMessage,
  filterDocumentForUser,
  hiddenCheckParams,
  checkGroup,
  type LinkParams,
  type TextLinkRef,
  type TextOrigin,
  type UserRole,
  rollDice,
  type ActorDocument,
  type CardsDocument,
  type ChatBubbleEvent,
  areaOrigin,
  isEffectAreaShape,
  type ChatCardAreaMeta,
  type EffectArea,
  type RegionDocument,
  type ChatInputError,
  CARD_ACTION_PREFIX,
  type ChatMessageDocument,
  fightingTokens,
  type CombatDocument,
  type CombatantDocument,
  type TurnChange,
  type TurnMove,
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
  type RollEdits,
  type RollMode,
  type RollInspectionPart,
  type RollOutcomeReport,
  type RollTableDocument,
  type SceneDocument,
  type SceneLevel,
  type SearchHit,
  type StorageAdapter,
  type TokenDocument,
  type TokenVariant,
  type UserDocument,
  type WallDocument,
  type WorldDocument,
  DOOR_SOUND_RADIUS,
  canControlToken,
  cardOfMessage,
  type PostChatContext,
  type RollDamageRef,
  type StructuredRollCard,
  type WorldPermissionKey,
  type AclUser,
  type NoteDocument,
} from '@delve/shared';
import {
  VttCanvasEngine,
  computeTokenDistanceUnits,
  getWallMidpoint,
  measureCuboidDistance,
  mechanicalTokenBounds,
  type CuboidBounds,
  type TokenPath,
  createBenchmark8kScene,
  createMultiStoryTavernScene,
  setEngineAssetResolver,
  snapTokenPosition,
  type CalibrationResult,
  type CanvasContextMenuEvent,
  type CanvasToolMode,
  type CanvasToolParams,
  type DrawingStyle,
  type Dice3dThemeId,
  type Dice3dType,
  type DiceRollSpec,
  type DoorSound,
  type NoteHoverPreview,
  type RenderDiagnostics,
  type SceneLayerId,
  type SceneObjectRef,
  type TilePyramidManifest,
  type TokenExtraEffectIcon,
  resolveEngineAssetUrl,
  type Point,
} from '@delve/engine';
import { parseDelveImageRef, sanitizeDelveHtml, type ConflictResolution } from '@delve/delve-sync';
import {
  SceneAssetCache,
  requestAssetFromHost,
  pictureHash,
  sceneBackgroundHash,
} from '../../state/sceneAssets';
import { InitiativeWatch, turnSteps, turnTakers } from '../../state/turnEvents';
import { assetRef, AssetLibrary, mediaKindOf, type LibraryFile } from '../../state/assetLibrary';
import { measurePicture, readUpload } from '../../state/mediaFiles';
import { OwnHistory, type PlacedLists } from '../../state/ownHistory';
import {
  DuiIcon,
  confirmDialog,
  openContextMenu,
  provideEnricherHandlers,
  type EnricherOrigin,
  type EnricherPost,
  type EnricherReader,
  type MenuEntry,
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
  type CombatantAct,
  type ConnectionState,
  type HostSessionInfo,
  type LobbyCharacterChoice,
  type LobbyPlayerInfo,
  type PlayerRoll,
  type PlayerRollResolver,
  type ItemTransfer,
  type TradeAct,
  type TradeNote,
  type TradeParty,
  type TransportKind,
  type TokenTextEntry,
  type RegionQuestion,
  type RegionNotice,
  type ScenePictures,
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
  type AuraAutomationInput,
  type CombatTurnTickInput,
  type CombatTurnTickMessage,
  type EffectRoll,
  type EncounterEventKind,
  type EncounterView,
  type PlaceView,
  type GameClock,
  type CompendiumBrowserFilter,
  type ConditionVisualSpec,
  type DelvePlugin,
  type EncounterFighter,
  type EncounterMetrics,
  type InstalledPluginRecord,
  type PluginErrorRecord,
  type ReceivedItem,
  type SheetChatCardRequest,
  type SheetContext,
  type SheetDropPayload,
  type CheckPreview,
  type DamagePreview,
  type SheetRollRequest,
  type SidebarTabRegistration,
  type CalendarRegistration,
  type SystemToolRegistration,
  type SystemToolSpawnTokenInput,
  type SystemHudAction,
  type TextLinkViewer,
  type TokenHudDrawerItem,
  type TokenHudModel,
  type TokenHudStatPill,
  type TokenHudDialog,
  type TokenHudViewerContext,
  type ToolbarToolRegistration,
  type ShieldOption,
  type RerollResource,
  type SceneRulesView,
  type TokenSyncContext,
} from '@delve/sdk';
import {
  bindClientToCanvas,
  bindHostToCanvas,
  type SessionCanvasBridge,
} from '../../multiplayer/sessionCanvasBridge';
import { Presence, type PresenceOptions, type RemoteCursor } from '../../multiplayer/presence';
import { createWallMoveValidator } from '../../multiplayer/wallMoveValidator';
import { reachesDoor } from '../../multiplayer/doorReach';
import {
  darknessAt,
  darknessSteps,
  isDarknessSynced,
  type DarknessStep,
} from '../../state/darknessSync';
import { playDoorSound } from '../../state/doorSounds';
import {
  bindClientDocuments,
  bindHostDocuments,
  chatInputCommand,
  sheetRollCommand,
  sheetUpdateCommand,
  type SessionDocumentBridge,
  type SessionDocumentSink,
} from '../../multiplayer/sessionDocumentBridge';
import { DelveClient } from '../../delve/delveClient';
import { desktopRuntime, PUBLIC_WEB_CLIENT_URL, type DesktopRuntime } from '../../desktop/runtime';
import { watchOpenedFiles } from '../../desktop/openFiles';
import { checkDesktopUpdate, type DesktopUpdate } from '../../desktop/updater';
import type { ActivePlayerSession } from '../../state/appRouter';
import type { PackageHub } from '../../state/packageHub';
import {
  getVisibleSceneLayers,
  type LayerToolAction,
  type SceneLayerToolSpec,
} from '../../state/sceneLayers';
import { FogArchive, SceneFog } from '../../state/sceneFog';
import { SceneHistoryManager, sceneStepLabel } from '../../state/sceneHistory';
import {
  RegionRuntime,
  hasJumped,
  publicPlaces,
  type RegionScriptEvent,
} from '../../state/regionRuntime';
import { AmbientPlayer, gameAudio } from '../../state/gameAudio';
import { NOW_PLAYING, PlaylistPlayer, parseNowPlaying } from '../../state/playlistPlayer';
import { SceneViews } from '../../state/sceneViews';
import { findPin, ownsEntry, pinTarget } from '../../state/mapPins';
import { buildCanvasContextMenu } from '../../state/canvasContextMenus';
import {
  defaultDrawingStyle,
  loadDrawingStyle,
  saveDrawingStyle,
} from '../../state/drawingDefaults';
import {
  calendarOf,
  clockDate,
  describeDate,
  describeTime,
  EARTH_CALENDAR,
  parseWorldClock,
  secondsTo,
  WORLD_CLOCK,
  type WorldClockSettings,
} from '../../state/worldClock';
import {
  dragPayloadToHotbarBinding,
  readDragPayload,
  type DelveDragPayload,
} from '../../state/dragDrop';
import {
  createActorItems,
  withItemsChange,
  type AddOptions,
  type MoveOptions,
  type ItemHolder,
  type OpenItemQuestion,
} from '../../state/actorItems';
import { LootDesk, type LootAnswer, type LootUser } from '../../state/lootDesk';
import { partyOf, TradeDesk, type TradeResult, type TradeUser } from '../../state/tradeDesk';
import { createTrading, TRADE_NOTE_TONES } from '../../state/trading';
import {
  drawerItemSource,
  hudShortcutFlags,
  putShortcut,
  readHudShortcuts,
  resolveShortcut,
  withHudCard,
  type HudShortcutRun,
  type HudShortcutSets,
  type HudShortcutSlots,
  type HudShortcutView,
} from '../../state/hudShortcuts';
import { loadHotbar, saveHotbar } from '../../state/hotbarStorage';
import {
  applyOutcome,
  cardActions,
  cardButton,
  endSpentEffects,
  undoOutcome,
  type CheckSubject,
  type CheckWorld,
} from '../../state/checkOutcomes';
import {
  cardOfRequest,
  isCheckFormula,
  plainPlan,
  planRoll,
  previewForPlayer,
  requestOfCard,
  when,
  type Eventually,
  type RollPlan,
} from '../../state/checkRolls';
import {
  fillFormula,
  settleLinks,
  settleTyped,
  sourceOfText,
  subjectOfLink,
  type LinkRules,
} from '../../state/textLinks';
import {
  isRerollable,
  rerollMessage,
  rerollResources,
  type RerollChoice,
  type RerollWorld,
} from '../../state/rerolls';
import { damageKindsOf } from '../../state/damageKinds';
import {
  applyCardDamage,
  applyTypedDamage,
  undoCardDamage,
  type DamageRequest,
  type DamageWorld,
} from '../../state/damageCards';
import DamageAdjustDialog from './DamageAdjustDialog.vue';
import { computePartyDepositPositions, findPartyMemberTokens } from '../../state/partyClownCar';
import { closeHudSidebar, isHudWheelFree, useHudDragFade } from '../../state/hudSidebar';
import { readPoolInput } from '../../state/poolInput';
import {
  buildTokenHpMutation,
  buildTokenResourceBars,
  parseRelativeOrAbsoluteValue,
  resolveTokenHpState,
  resolveTokenHudBars,
  type TokenHpSnapshot,
} from '../../state/tokenResourceSync';
import {
  describeTokenText,
  readTokenTextState,
  tokenTextChanges,
  type TokenTextState,
} from '../../state/tokenTexts';
import {
  deepMergePlain,
  buildClearConditionsMutation,
  buildConditionSyncMutation,
  actorWithAdditions,
  additionsOf,
  buildEmbedItemOnTokenMutation,
  conditionRecordToStatusEffects,
  deltaOfItems,
  resolveEffectiveTokenActor,
  tokenWithAdditions,
  type ActorAdditions,
} from '../../state/tokenActorSync';
import { ASSET_SRC_PREFIX, computeHealthEstimate, isAssetSrc } from '@delve/engine';
import { displaySrc, portraitFor } from '../../state/portraits';
import { soundPreview } from '../../state/soundPreview';
import { tokenFieldsFromPrototype, withSystemPrototype } from '../../state/prototypeTokens';
import { migrateStoredWorld } from '../../state/worldMigration';
import { CORE_NAMESPACE, WorldSettingsService } from '../../state/worldSettings';
import { avatarFlags, readAvatar } from '../../state/avatar';
import {
  OWNED_ACTORS_LIMIT,
  addFavorite,
  formatHudDistance,
  loadHudWorldData,
  readHudSettings,
  saveHudWorldData,
  tokenHudEnabled,
  type HudSettings,
  type HudWorldData,
} from '../../state/hudSettings';
import type { GameSettingsHost } from '../settings/settingsHost';
import { loadGameSystemForWorld, type LoadedGameSystemHandle } from '../../state/systemLoader';
import {
  openAvatarEditorWindow,
  openCharacterBuilderWindow,
  openCombatTrackerConfigWindow,
  openDrawingDefaultsWindow,
  openRegionListWindow,
  openRegionPaletteWindow,
  openWorldClockSettingsWindow,
  openWorldClockWindow,
  WORLD_CLOCK_WINDOW,
  openCombatantConfigWindow,
  openCompendiumBrowserWindow,
  openFileBrowserWindow,
  openHealthStatusWindow,
  openPrototypeOverridesWindow,
  openHudShortcutWindow,
  openImageWindow,
  openNpcNotesWindow,
  openSceneFromImageWindow,
  openDocumentSheetWindow,
  toggleActorPanelWindow,
  openJournalWindow,
  openMacroEditorWindow,
  openObjectConfigWindow,
  openOwnershipWindow,
  openPrototypeTokenWindow,
  openTradeRequestWindow,
  openTradeWindow,
  tradeRequestWindowId,
  tradeWindowId,
  openSceneConfigWindow,
  openSystemCompendiumBrowserWindow,
  openSystemToolWindow,
  type CompendiumBrowserHostApi,
  type FileBrowserHostApi,
  type JournalWindowHostApi,
  type SceneFromImageRequest,
  type SceneEditorContext,
} from '../windows';
import type { SettingsTabId } from '../settings/SettingsDialog.vue';
import GameTopBar from './GameTopBar.vue';
import CanvasObjectHud from './CanvasObjectHud.vue';
import DrawingTextEditor from './DrawingTextEditor.vue';
import NewNoteDialog, { type NewNote } from './NewNoteDialog.vue';
import SceneLayersPanel from './SceneLayersPanel.vue';
import ToolParamsBar from './ToolParamsBar.vue';
import PlayersDock, { type DockPlayerItem } from './PlayersDock.vue';
import CanvasTokenHud, { type TokenHudSnapshot } from './CanvasTokenHud.vue';
import CanvasActionHud, { type QuickActionPayload } from './CanvasActionHud.vue';
import TokenHoverTooltip, {
  type HoveredTokenTooltipData,
  type TooltipTarget,
} from './TokenHoverTooltip.vue';
import HudActionDialog from './HudActionDialog.vue';
import ItemChoiceDialog from './ItemChoiceDialog.vue';
import RegionQuestionDialog from './RegionQuestionDialog.vue';
import type { RegionTools } from '../../state/regionBehaviors';
import HudRadialMenu from './HudRadialMenu.vue';
import TokenActionHud, { type TokenActionHudData } from './TokenActionHud.vue';
import EffectsPanel, { type EffectsPanelCondition } from './EffectsPanel.vue';
import PersistentHudEmpty, {
  type OwnedActorCard,
  type PatchAction,
} from './PersistentHudEmpty.vue';
import TokenVariantBar from './TokenVariantBar.vue';
import CombatPanel from './CombatPanel.vue';
import GameHotbar from './GameHotbar.vue';
import QuickSearchDialog from './QuickSearchDialog.vue';
import CheckDialog from './CheckDialog.vue';
import DamageDialog from './DamageDialog.vue';
import GameSidebar, {
  type GameSidebarTabId,
  type SidebarAudioAction,
  type SidebarDocAction,
  type SidebarFolderAction,
  type SidebarModuleAction,
  type SidebarSettingsModal,
} from '../sidebar/GameSidebar.vue';
import type { SidebarCombatAction } from '../sidebar/combatActions';
import SidebarPopoutWindow from '../sidebar/SidebarPopoutWindow.vue';
import ChatMessageWindow from '../sidebar/chat/ChatMessageWindow.vue';
import RollInspector from '../sidebar/chat/RollInspector.vue';
import type {
  ChatCardAction,
  ChatCardContext,
  ChatMessageCommand,
  DamageOutcome,
} from '../sidebar/chat/chatContext';
import ChatBubbles, { type PlacedBubble } from './ChatBubbles.vue';
import RemoteCursors, { type NamedCursor } from './RemoteCursors.vue';
import { diceOfMessage, resolveWhisperNames } from '../../state/worldChat';
import { LiveDocumentStore } from '../../state/liveDocumentStore';
import {
  COMBAT_RESOURCE,
  COMBAT_SOUNDS,
  COMBAT_TURN_MARKER,
  combatSoundEvent,
  parseCombatSounds,
  parseTurnMarker,
  playSoundFile,
} from '../../state/combatSettings';
import {
  buildCombatRows,
  healthHue,
  panelShown,
  typedInitiative,
  type CombatRow,
  type CombatRowHealth,
} from '../../state/combatRows';
import {
  addTokensToCombat,
  combatantOfToken,
  followWorld,
  removeTokensFromCombat,
  type EncounterExclusion,
  type EncounterWorld,
} from '../../state/encounters';
import {
  buildMultiTokenSpawnPlan,
  combatantMatchesToken,
  extractSharedGroupSystemPatch,
  mergeSharedGroupSystemIntoDelta,
  shouldConfirmCombatantDelete,
  tokensOfCombatant,
} from '../../state/tokenGroups';
import Dice3dOverlay from '../Dice3dOverlay.vue';
import LobbyModal from '../LobbyModal.vue';
import DelveSyncModal from '../DelveSyncModal.vue';
import ModulesAndImportModal, {
  type ActiveSystemSummary,
  type ImportSummaryReport,
} from '../ModulesAndImportModal.vue';

const SIDEBAR_WIDTH_KEY = 'delve.ui.sidebarWidth';
const SHOW_MAP_NOTES_KEY = 'delve.ui.showMapNotes';

const GM_VISION_KEY = 'delve.ui.gmVision';

function loadGmVision(): boolean {
  try {
    return localStorage.getItem(GM_VISION_KEY) === '1';
  } catch {
    return false;
  }
}

function loadShowMapNotes(): boolean {
  try {
    return localStorage.getItem(SHOW_MAP_NOTES_KEY) !== '0';
  } catch {
    return true;
  }
}

/** Speed of a token without an actor, in units of the scene. */
const DEFAULT_TOKEN_SPEED = 25;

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
    showCheckDialogs?: boolean;
    showDamageDialogs?: boolean;
    showDicePanel?: boolean;
    showToolClips?: boolean;
  }>(),
  {
    devDemo: undefined,
    playerSession: undefined,
    showActionHud: true,
    showCheckDialogs: true,
    showDamageDialogs: true,
    showDicePanel: true,
    showToolClips: true,
  },
);

const emit = defineEmits<{
  openGameMenu: [];
  openInvite: [];
  openSettings: [tab?: SettingsTabId];
  'update:showCheckDialogs': [show: boolean];
  'update:showDamageDialogs': [show: boolean];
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
  snapToVertices: false,
  wallPreset: 'normal',
  fogBrushRadiusPx: 180,
  drawingStyle: defaultDrawingStyle('#c9b07a'),
  drawInterface: false,
  tileForeground: false,
  regionHole: false,
  // Players draw areas of effects, the GM regions, until they switch
  templateMode: props.mode === 'player',
  regionStyle: {},
});
/** Switches of the tool panel that belong to this screen alone. */
const darknessAdjusterOpen = ref(false);
const soundsPreviewed = ref(false);
const gmVision = ref(loadGmVision());
const pathfindingEnabled = ref(true);
const unconstrainedMovement = ref(false);
const showMapNotes = ref(loadShowMapNotes());
const globalDarkness = ref(0.25);
const globalLightEnabled = ref(false);
const showDiagnostics = ref(Boolean(props.devDemo));

// Unified Scene Undo/Redo + Live Editor revision counter
const sceneHistory = markRaw(new SceneHistoryManager());
/** The same for a player at the table of somebody else, where the scene belongs to the host. */
const ownHistory = markRaw(new OwnHistory());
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
const sidebarRef = ref<{ focusChat(): void } | null>(null);
// Notices appear next to the sidebar: at the edge they would cover the chat box
watchEffect(() =>
  document.documentElement.style.setProperty(
    '--dui-toast-offset',
    sidebarCollapsed.value ? '0px' : `${sidebarWidth.value}px`,
  ),
);
const mobileTab = ref<'map' | 'sidebar' | 'character'>('map');

// 3D Dice, Foundry Token HUD & Hotbar
const dice3dRef = ref<InstanceType<typeof Dice3dOverlay> | null>(null);
const diceTheme = ref<Dice3dThemeId>('delve-brass');
const selectedTokenHud = shallowRef<TokenHudSnapshot | null>(null);
/** Token ID currently showing the Foundry RMB Token HUD around the token (`null` = closed). */
const tokenHudTokenId = ref<string | null>(null);
const tokenHudCameraTick = ref(0);
const conditionVisuals = shallowRef<readonly ConditionVisualSpec[]>([]);
const deadOverlayIcon = ref('');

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
/** Of an item with limited access a player gets only the name and the picture. */
const readableItems = computed(() =>
  isGm.value ? itemsList.value : itemsList.value.filter((it) => Object.keys(it.system).length > 0),
);
const macrosList = shallowRef<MacroDocument[]>([]);
const worldUsersList = shallowRef<UserDocument[]>([]);

const hostSessionRef = shallowRef<HostSessionController | null>(null);
const clientSessionRef = shallowRef<ClientSessionController | null>(null);
let canvasBridge: SessionCanvasBridge | null = null;
/** Cursors and rulers of the table, both ways; only while a session is open. */
let presence: Presence | null = null;
const remoteCursors = shallowRef<readonly RemoteCursor[]>([]);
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
/** Color of the person at this screen: pings, rulers and what others see of their targets. */
const viewerColor = computed(
  () =>
    lobbyPlayers.value.find((p) => p.userId === viewerUserId.value)?.color ??
    (isGm.value ? worldUsersList.value.find((u) => u.role === USER_ROLES.GM)?.color : undefined) ??
    '#c9b07a',
);
// The canvas has to know the same user as the rolls do, or their targets are not found
/** Name of the viewer as the others see it. */
const viewerName = computed(
  () =>
    worldUsersList.value.find((u) => u.id === viewerUserId.value)?.name ??
    lobbyPlayers.value.find((p) => p.userId === viewerUserId.value)?.name ??
    (isGm.value ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer')),
);
watch([viewerUserId, viewerColor], ([id, color]) => engineRef.value?.setViewer({ id, color }), {
  flush: 'sync',
});
const viewerRole = computed<UserRole>(() =>
  isGm.value
    ? USER_ROLES.GM
    : (worldUsersList.value.find((u) => u.id === viewerUserId.value)?.role ?? USER_ROLES.PLAYER),
);
const chatRollMode = ref<RollMode>('public');
const quickInsertOpen = ref(false);
const quickInsertResults = shallowRef<SearchHit[]>([]);
const quickInsertMs = ref(0);
const quickInsertTotal = ref(0);

const combatCtrl = markRaw(
  new CombatTrackerEngine({
    // The skull on the token counts too
    isDefeated: ({ tokenId }) =>
      tokenId !== null && tokenOnAnyScene(tokenId)?.overlayEffect === 'dead',
  }),
);
const chatCtrl = markRaw(new ChatController());
const journalCtrl = markRaw(new JournalController());
const tableCtrl = markRaw(new RollTableController());
const cardsCtrl = markRaw(new CardsController());
const macroCtrl = markRaw(new MacroController());
/** Key of what this device keeps for this world: hotbar, persistent actor, favourites. */
const HUD_WORLD_KEY = `${props.mode === 'player' ? 'player' : 'gm'}:${props.world.id}`;
const hotbarMgr = markRaw(new HotbarManager());
const storedHotbar = loadHotbar(HUD_WORLD_KEY);
hotbarMgr.load(storedHotbar.slots, storedHotbar.page);
const hotbarLocked = ref(storedHotbar.locked);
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
const hotbarPage = ref(hotbarMgr.getPage());
const hotbarSlots = shallowRef(hotbarMgr.getCurrentPageSlots());
const scenesById = new Map<string, SceneDocument>();
const sdkSidebarTabs = shallowRef<SidebarTabRegistration[]>([]);
const enabledWorldModuleIds = shallowRef<string[]>([]);

const LOCAL_WORLD_ID = props.world.id;
const localWorldStorage: StorageAdapter = markRaw(props.storage);
/** Chat and encounters of somebody else's game replaced those of this world. */
let gameIsForeign = false;
const isOwnGame = (): boolean => !gameIsForeign && props.mode !== 'player' && !props.devDemo;
const chatLog = new LiveDocumentStore(
  localWorldStorage,
  LOCAL_WORLD_ID,
  'ChatMessage',
  { all: () => chatCtrl.getAllMessages(), load: (docs) => chatCtrl.loadMessages(docs) },
  isOwnGame,
);
const initiatives = new InitiativeWatch();

/** Tokens whose movement is written down, as the encounters were when they were last asked for. */
let fighting: { readonly version: number; readonly ids: ReadonlySet<string> } = {
  version: -1,
  ids: new Set(),
};
function tokensInFight(): ReadonlySet<string> {
  const { version } = combatCtrl;
  if (fighting.version !== version) {
    fighting = { version, ids: fightingTokens(combatCtrl.listAllCombats()) };
  }
  return fighting.ids;
}

/** `TokenDocument#clearMovementHistory`: from here on they move anew. */
function clearMovement(tokenIds: Iterable<string>): void {
  let shown = false;
  for (const id of tokenIds) {
    if (!tokenOnAnyScene(id)?.movementHistory.length) continue;
    const patch: Partial<TokenDocument> = { movementHistory: [] };
    if (onCanvas(id)) shown = Boolean(engineRef.value?.updateToken(id, patch)) || shown;
    else updateStoredToken(id, patch);
  }
  if (!shown) return;
  syncSceneMetaFromEngine();
  if (currentSceneRef.value) sceneHistory.absorb(currentSceneRef.value);
}
const encounterStore = new LiveDocumentStore(
  localWorldStorage,
  LOCAL_WORLD_ID,
  'Combat',
  {
    all: () => combatCtrl.listAllCombats(),
    load: (docs) =>
      docs.forEach((doc) => {
        combatCtrl.loadCombat(doc);
        initiatives.update(doc.id, doc);
        tokensInFight();
      }),
  },
  isOwnGame,
);
combatCtrl.onChange((id, combat) => {
  encounterStore.queue();
  const fought = fighting.ids;
  const left = [...fought].filter((tokenId) => !tokensInFight().has(tokenId));
  if (left.length > 0 && keepsTime()) queueMicrotask(() => clearMovement(left));
  const rolled = initiatives.update(id, combat);
  if (rolled.length === 0 || !keepsTime()) return;
  // The change is still being made: its consequences come after it
  queueMicrotask(() => {
    for (const combatant of rolled) {
      const { token, actor } = fighterOf(combatant);
      tellItems(token, actor, 'initiative-roll');
    }
  });
});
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
let foregroundLoadSeq = 0;
const assetLibrary = markRaw(new AssetLibrary(localWorldStorage, LOCAL_WORLD_ID));
const pluginManager = markRaw(props.packageHub.manager);

/** Setting of the world's game system. A system is registered under its package id or `delve.system.<id>`. */
function getSystemSetting<T = unknown>(key: string): T | undefined {
  // Open sheets and the HUD follow a setting as it changes
  void worldSettings.revision.value;
  const systemId = props.world.system;
  if (!systemId) return undefined;
  return (
    pluginManager.registry.getSetting<T | undefined>(systemId, key) ??
    pluginManager.registry.getSetting<T | undefined>(`delve.system.${systemId}`, key)
  );
}

function setSystemSetting(key: string, value: unknown): void {
  if (!isGm.value || props.mode === 'player') return;
  const systemId = props.world.system;
  if (!systemId) return;
  const candidates = [systemId, `delve.system.${systemId}`];
  for (const pluginId of candidates) {
    if (pluginManager.registry.listSettings(pluginId).some((s) => s.key === key)) {
      pluginManager.registry.setSetting(pluginId, key, value);
      editorRevision.value += 1;
      return;
    }
  }
}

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
/** Token rules (rules-based vision, autoscale) the scene tokens were last derived with. */
let lastTokenSyncKey: string | null = null;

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
  engineRef.value?.setTurnMarker(parseTurnMarker(worldSettings.get(COMBAT_TURN_MARKER)));
  applyDeadIcon();
  // Variant rules (Stamina, ABP, ...) change maximum HP, so the bars are read again
  syncAllTokenResourceBars();
  resyncChangedTokens();
  // System rules (PWL, ABP, ...) change prepared data: sheets re-read it.
  editorRevision.value += 1;
  refreshWorkspaceState();
}
/** What the tokens take from outside their actors has changed: settings, the colours of the players. */
function resyncChangedTokens(): void {
  const syncKey = JSON.stringify([
    tokenSyncOptions(),
    getSystemSetting('encumbrance'),
    worldUsersList.value.map((u) => [u.id, u.role, u.color, u.characterId]),
  ]);
  if (isGm.value && engineRef.value && lastTokenSyncKey !== null && lastTokenSyncKey !== syncKey) {
    const ids = new Set(engineRef.value.tokens.getAllTokens().map((tok) => tok.actorId));
    for (const id of ids) if (id) syncTokensOfActor(id);
    publishActiveScene();
  }
  lastTokenSyncKey = syncKey;
}
watch(worldUsersList, resyncChangedTokens);
watch(() => JSON.stringify(sceneRules(currentSceneRef.value)), resyncChangedTokens);
/** The mark of the dead: the picture chosen for the world, or the one of the system. */
function applyDeadIcon(): void {
  const visual = (slug: string): string =>
    pluginManager.registry.getConditionVisual(slug)?.img ?? '';
  deadOverlayIcon.value = getSystemSetting<string>('deathIcon') || visual('dead');
  engineRef.value?.setStatusIconResolver(
    (slug) => (slug === 'dead' ? deadOverlayIcon.value : visual(slug)) || null,
  );
}
watch(worldSettings.revision, applyWorldSettingEffects);
watch(sheetLocale, () => {
  engineRef.value?.setTokenDisplayPolicy(worldSettings.tokenDisplayPolicy(sheetLocale.value));
});
watch(gamePaused, (paused) => {
  engineRef.value?.setGamePaused(paused);
});
watch(
  () => currentSceneRef.value?.id ?? null,
  (sceneId) => {
    combatCtrl.setViewedScene(sceneId);
    showEncounters();
    presence?.sceneChanged();
  },
);
let lastCombatantTokens = '';
/** Tokens in the encounter and their companions: the canvas shows the auras of their rules. */
function syncCombatantTokens(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const ids = (activeCombat.value?.combatants ?? []).flatMap((combatant) => [
    ...liveTokensOfCombatant(combatant).map((tok) => tok.id),
    ...companionsOf(combatant).flatMap(({ token }) => token?.id ?? []),
  ]);
  const key = [...ids].sort().join(',');
  if (key === lastCombatantTokens) return;
  lastCombatantTokens = key;
  engine.setCombatantTokens(ids);
}
let lastActiveTurnMarkerKey = '';
function syncActiveTurnMarkers(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const combat = activeCombat.value;
  const activeTurn =
    combat && combat.started && combat.turn !== null ? combat.combatants[combat.turn] : null;
  const tokenIds = activeTurn ? liveTokensOfCombatant(activeTurn).map((tok) => tok.id) : [];
  const key = [...tokenIds].sort().join(',');
  if (key === lastActiveTurnMarkerKey) return;
  lastActiveTurnMarkerKey = key;
  engine.setActiveTurnTokens(tokenIds);
}

watch(
  activeCombat,
  (combat, before) => {
    announceTurn(before, combat);
    syncActiveTurnMarkers();
    syncCombatantTokens();
    engineRef.value?.setDistanceDisplayOptions({ inCombat: Boolean(combat?.started) });
  },
  { deep: true },
);
watch([currentSceneRef, editorRevision], () => {
  syncCombatantTokens();
  if (activeCombat.value?.started) syncActiveTurnMarkers();
  else if (lastActiveTurnMarkerKey !== '') {
    lastActiveTurnMarkerKey = '';
    engineRef.value?.setActiveTurnTokens([]);
  }
});

/** Ownership of documents the GM creates, per the world's "player access" setting. */
function defaultOwnership(): OwnershipConfig {
  return { default: worldSettings.defaultOwnershipLevel(), users: {} };
}
const sdkModalOpen = ref(false);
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
      name: viewerName.value,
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

// ---------------------------------------------------------------------------
// Scene Editor Context & Unified Undo/Redo
// ---------------------------------------------------------------------------
/** Explored fog of the world, kept by the GM's machine for everybody. */
const fogArchive = new FogArchive({
  storage: localWorldStorage,
  worldId: LOCAL_WORLD_ID,
  onChanged: (sceneId) => {
    if (sceneId === currentSceneRef.value?.id) sceneFog.show();
  },
});
const sceneFog = new SceneFog({
  archive: fogArchive,
  getCanvas: () => engineRef.value,
  getScene: () => currentSceneRef.value,
  getGmId: () =>
    worldUsersList.value.find((user) => user.role === USER_ROLES.GM)?.id ?? `gm_${LOCAL_WORLD_ID}`,
});
/** What the fog on the canvas was laid out for. */
let shownFogLayout = '';

function followFogLayout({ id, sharedFog, width, height, padding }: SceneDocument): void {
  const layout = [id, sharedFog, width, height, padding].join(':');
  if (!isGm.value || layout === shownFogLayout) return;
  shownFogLayout = layout;
  sceneFog.show();
}

/** Resets the explored fog of a scene for everybody, whether or not they are at the table. */
async function resetSceneFog(sceneId: string | undefined): Promise<void> {
  const scene = sceneId ? scenesById.get(sceneId) : undefined;
  if (!scene) return;
  const confirmed = await confirmDialog({
    title: t('game.tools.fogReset'),
    message: t('game.clear.fog', { name: scene.name }),
    confirmLabel: t('game.clear.fogConfirm'),
    danger: true,
  });
  if (!confirmed) return;
  sceneFog.reset(scene.id);
  notify(t('game.topBar.sceneFogReset'), 'info');
}

function syncSceneMetaFromEngine(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const exported = engine.exportSceneDocument();
  if (!exported) return;
  followPictures(currentSceneRef.value, exported);
  currentSceneRef.value = exported;
  scenesById.set(exported.id, exported);
  sceneNavCtrl.registerScene(exported);
  allScenesList.value = Array.from(scenesById.values());
  levels.value = engine.levels.getLevels();
  activeLevelId.value = engine.levels.getActiveLevel()?.id ?? null;
  globalLightEnabled.value = exported.globalLight.enabled;
  followFogLayout(exported);
  syncSelectedTokenHud();
  editorRevision.value += 1;
  // The host tells about the scenes of a session itself
  if (keepsTime() && !sharedScene(exported.id)) regionRuntime.changed(exported, { paths: walks });
  walks.clear();
}

/** Changes settings of a scene, whether it is on the canvas or not. */
function updateSceneDoc(
  id: string,
  patch: Parameters<VttCanvasEngine['updateSceneConfig']>[0],
): void {
  if (id === currentSceneRef.value?.id && engineRef.value) {
    engineRef.value.updateSceneConfig(patch);
    commitSceneMutation(t('game.history.sceneEdit'));
    return;
  }
  const stored = sharedScene(id) ?? scenesById.get(id);
  if (!stored) return;
  const next: SceneDocument = { ...stored, ...patch, updatedAt: Date.now() };
  scenesById.set(id, next);
  allScenesList.value = Array.from(scenesById.values());
  hostSessionRef.value?.state.upsertDocument('Scene', next);
}

/** The host has every scene: it alone decides who may look at which. */
function shareScenes(): void {
  const host = hostSessionRef.value?.state;
  if (!host) return;
  for (const scene of scenesById.values()) {
    if (sharedScene(scene.id)) continue;
    host.upsertDocument('Scene', { ...scene, active: scene.id === activeSceneId.value });
    canvasBridge?.resync();
  }
}
watch(allScenesList, shareScenes);

/** A scene as the session has it; `null` while nobody else knows it. */
function sharedScene(sceneId: string): Readonly<SceneDocument> | null {
  return hostSessionRef.value?.state.peekDocument('Scene', sceneId) ?? null;
}

/** Steps the buttons «Undo» and «Redo» can take. */
const historySteps = computed(() =>
  remotePlayerClient() ? ownHistory.state.value : sceneHistory.state.value,
);

function commitSceneMutation(label: string, coalesceKey?: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  const exported = engine.exportSceneDocument();
  if (!exported) return;
  const step = sceneStepLabel(label, t);
  if (remotePlayerClient()) {
    if (label === 'move:token') ownHistory.moved();
    ownHistory.commit(ownPlaced(exported), step, { coalesceKey });
  } else {
    sceneHistory.commit(exported, step, { coalesceKey });
  }
  syncSceneMetaFromEngine();
  if (remotePlayerClient()) canvasBridge?.sendPlaced();
  else publishActiveScene();
  if (followCombatants()) showEncounters();
}

/** Sends the scene on the canvas to the players, when the session has it. */
function publishActiveScene(): void {
  const exported = engineRef.value?.exportSceneDocument();
  const shared = exported && sharedScene(exported.id);
  if (shared) canvasBridge?.publishScene({ ...exported, active: shared.active });
}

/** What this player may change among the areas, drawings and pins of a scene. */
function ownPlaced({ regions, drawings, notes }: PlacedLists): PlacedLists {
  const mine = (kind: 'region' | 'drawing' | 'note') => (doc: { id: string }) =>
    engineRef.value?.canEditObject({ kind, id: doc.id }) ?? false;
  return {
    regions: regions.filter(mine('region')),
    drawings: drawings.filter(mine('drawing')),
    notes: notes.filter(mine('note')),
  };
}

/** Others have changed the map, or the host did not take what this player has done. */
function followPlaced(): void {
  syncSceneMetaFromEngine();
  const shown = currentSceneRef.value;
  if (shown && !engineRef.value?.isDrafting()) ownHistory.absorb(ownPlaced(shown));
}

/** Puts the lists of a step on the canvas and sends the host what is different. */
function showPlacedStep(step: { lists: PlacedLists; label: string }, key: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  engine.setRegions(step.lists.regions);
  engine.setDrawings(step.lists.drawings);
  engine.setNotes(step.lists.notes);
  followPlaced();
  canvasBridge?.sendPlaced();
  notify(t(key, { label: step.label }), 'info');
}

async function undoOwnMove(): Promise<void> {
  const undone = await canvasBridge?.undoMove();
  if (undone) notify(t('game.history.undone', { label: t('game.history.move') }), 'info');
  else if (undone === false) notify(t('game.history.tooLate'), 'warning');
}

function handleUndo(): void {
  const engine = engineRef.value;
  if (!engine) return;
  if (remotePlayerClient()) {
    // The scene of a joined table belongs to its host: a player takes back only what is their own
    if (gamePaused.value && ownHistory.isMoveNext) return;
    const scene = engine.exportSceneDocument();
    const step = scene && ownHistory.undo(scene);
    if (step === 'move') void undoOwnMove();
    else if (step) showPlacedStep(step, 'game.history.undone');
    return;
  }
  const res = sceneHistory.undo(engine.exportSceneDocument());
  if (!res) return;
  engine.applySceneSnapshot(res.scene);
  syncSceneMetaFromEngine();
  publishActiveScene();
  notify(t('game.history.undone', { label: res.label }), 'info');
}

function handleRedo(): void {
  const engine = engineRef.value;
  if (!engine) return;
  if (remotePlayerClient()) {
    const scene = engine.exportSceneDocument();
    const step = scene && ownHistory.redo(scene);
    if (step) showPlacedStep(step, 'game.history.redone');
    return;
  }
  const res = sceneHistory.redo(engine.exportSceneDocument());
  if (!res) return;
  engine.applySceneSnapshot(res.scene);
  syncSceneMetaFromEngine();
  publishActiveScene();
  notify(t('game.history.redone', { label: res.label }), 'info');
}

function makeEditorContext(): SceneEditorContext | null {
  const engine = engineRef.value;
  if (!engine) return null;
  return {
    engine,
    isGm: () => isGm.value,
    revision: editorRevision,
    getActors: () => actorsList.value,
    getOwnJournals: () => journalsList.value.filter((entry) => ownsEntry(entry, currentViewer())),
    getPlaylists: () => playlistsList.value,
    commitSceneChange: (label, coalesceKey) => commitSceneMutation(label, coalesceKey),
    touch: () => (editorRevision.value += 1),
    regions: isGm.value ? regionTools : undefined,
    discardNew(kind, id) {
      if (kind === 'sound') engine.deleteSound(id);
      else engine.deleteTile(id);
      commitSceneMutation(`delete:${kind}`);
      sceneHistory.forgetObject(kind === 'sound' ? 'sounds' : 'tiles', id);
    },
    resetFog: () => resetSceneFog(currentSceneRef.value?.id),
    startGridCalibration: () => {
      activeLayer.value = 'tokens';
      activeToolMode.value = 'calibrate';
      engine.setActiveLayer('tokens');
      engine.setToolMode('calibrate');
    },
    deleteAndClose: (kind, id, windowId) => {
      engine.selectObject({ kind, id });
      engine.deleteSelectedObject({ includeLocked: true });
      void floatingWindows.close(windowId, { force: true });
    },
    getCurrentScene: () => engine.exportSceneDocument(),
    playDoorSound: (sound, kind) =>
      void playDoorSound(sound, kind, audioCtrl.getEffectiveVolume('environment', 1)),
    pickAsset: isGm.value
      ? (accept, onPick) => openFiles({ accept, onPick: (ref) => onPick(ref) })
      : undefined,
    measurePicture: async (ref) => {
      const hash = pictureHash(ref, delveImageHash);
      const url = hash && (await sceneAssets.objectUrl(hash));
      return url ? measurePicture(url, 'image') : null;
    },
    getSceneFields: () => pluginManager.registry.getSceneFields(),
    configureSceneOwnership: isGm.value
      ? () => {
          const id = currentSceneRef.value?.id;
          if (id) openDocumentOwnership('Scene', id);
        }
      : undefined,
    openWorldClockSettings: isGm.value ? configureWorldClock : undefined,
    getTokenSyncProvider: () => pluginManager.registry.getTokenSyncProvider(),
    isRulesBasedVisionEnabled: () => managedLightMax.value !== null,
    getWorldClock: () => worldClock.value,
    openSystemSettings: () => emit('openSettings', 'system'),
    getLocale: () => sheetLocale.value,
    configureOwnership: (regionId) => openDocumentOwnership('Region', regionId),
    setTokenHp: (tokenId, value) => commitHpForToken(tokenId, `=${value}`),
    getTokenHp: (tokenId) => {
      const hud = buildTokenHudSnapshotForId(tokenId);
      return hud ? { value: hud.hpCurrent, max: hud.hpMax } : null;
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

function openObjectConfig(ref: SceneObjectRef, isNew = false): void {
  const ctx = makeEditorContext();
  if (!ctx) return;
  openObjectConfigWindow(floatingWindows, ctx, ref, { t }, isNew);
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
      const [copy] = copyRegions([src]);
      if (!copy) return;
      engine.addRegion({ ...copy, name: `${src.name} (2)` });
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
    clickedHudTokenId.value = null;
    hideTooltip();
    tokenHudTokenId.value = tokenHudTokenId.value === ev.ref.id ? null : ev.ref.id;
    syncSelectedTokenHud();
    return;
  }
  tokenHudTokenId.value = null;
  const { ref: target } = ev;
  if (target && !ev.shiftKey && target.kind !== 'token') {
    // As in Foundry: a HUD around tiles and drawings, a switch for lights and sounds, nothing for the rest
    const mayEdit = engine.canEditObject(target);
    if (target.kind === 'light' || target.kind === 'sound') engine.toggleObjects(target, 'hidden');
    const same = objectHudRef.value?.kind === target.kind && objectHudRef.value.id === target.id;
    objectHudRef.value =
      mayEdit && !same && (target.kind === 'tile' || target.kind === 'drawing') ? target : null;
    return;
  }
  objectHudRef.value = null;
  const entries = buildCanvasContextMenu(ev, {
    engine,
    isGm: isGm.value,
    canUndo: historySteps.value.undoCount > 0,
    canRedo: historySteps.value.redoCount > 0,
    i18n: { t },
    onConfigureScene: () => openSceneConfig(),
    onConfigureObject: (ref) => openObjectConfig(ref),
    onOpenActorSheet: (actorId) => openActorSheet(actorId),
    onOpenTokenSheet: (tokenId) => openTokenActorSheet(tokenId),
    onDuplicateObject: (ref) => duplicateObject(ref),
    onDeleteObject: (ref) => {
      engine.selectObject(ref);
      engine.deleteSelectedObject({ includeLocked: true });
    },
    onPreviewSound: (soundId) => {
      const snd = engine.getSounds().find((s) => s.id === soundId);
      if (snd) {
        soundPreview.play(snd, () => notify(t('game.windows.sound.cannotPlay'), 'danger'));
      }
    },
    onAddNote: askForNote,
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
  const spec = sceneLayers.value.find((l) => l.id === layerId);
  if (!spec) return;
  tokenHudTokenId.value = null;
  objectHudRef.value = null;
  darknessAdjusterOpen.value = false;
  activeLayer.value = layerId;
  engine?.setActiveLayer(layerId);
  const defaultTool = spec.tools.find((tl) => tl.id === spec.defaultToolId) ?? spec.tools[0];
  if (defaultTool) handleSelectTool(defaultTool);
}

function handleSelectTool({ mode, params }: Pick<SceneLayerToolSpec, 'mode' | 'params'>): void {
  if (!mode) return;
  objectHudRef.value = null;
  if (params) handlePatchToolParams(params);
  activeToolMode.value = mode;
  engineRef.value?.setToolMode(mode);
  // With one drawing selected the text tool is for its text
  const [chosen, ...others] = engineRef.value?.getSelectedObjects() ?? [];
  if (mode === 'drawText' && chosen?.kind === 'drawing' && others.length === 0) {
    writeDrawing(chosen.id, false);
  }
}

/** The engine has switched a tool or a toggle by itself: a key, or the end of the work with a tool. */
function followToolState(): void {
  const engine = engineRef.value;
  if (!engine) return;
  activeToolMode.value = engine.getToolMode();
  unconstrainedMovement.value = engine.getUnconstrainedMovement();
}

/** Switches of the tool panel that are on. */
const activeToggles = computed(() => {
  const { snapToVertices, tileForeground, drawInterface, regionHole, templateMode } =
    toolParams.value;
  const states: Partial<Record<LayerToolAction, boolean>> = {
    toggleUnconstrainedMovement: unconstrainedMovement.value,
    togglePathfinding: pathfindingEnabled.value,
    worldClock: floatingWindows.stack.list().some(({ id }) => id === WORLD_CLOCK_WINDOW),
    toggleOverheadTiles: tileForeground,
    toggleInterfaceDrawings: drawInterface,
    toggleSnap: snapToVertices,
    darknessAdjuster: darknessAdjusterOpen.value,
    gmVision: gmVision.value,
    toggleGlobalLight: globalLightEnabled.value,
    previewSounds: soundsPreviewed.value,
    toggleHoles: regionHole,
    toggleTemplateMode: templateMode,
    toggleMapNotes: showMapNotes.value,
  };
  return new Set(
    (Object.keys(states) as LayerToolAction[]).filter((action) => states[action] === true),
  );
});

// The HUD of a tile or a drawing
const objectHudRef = shallowRef<SceneObjectRef | null>(null);
const objectHud = computed(() => {
  void editorRevision.value;
  void tokenHudCameraTick.value;
  return objectHudRef.value ? (engineRef.value?.getObjectHud(objectHudRef.value) ?? null) : null;
});

function setObjectElevation(elevation: number): void {
  const target = objectHudRef.value;
  if (!target || !engineRef.value) return;
  if (target.kind === 'tile') engineRef.value.updateTile(target.id, { elevation });
  else engineRef.value.updateDrawing(target.id, { elevation });
  commitSceneMutation(t('game.hud.elevation'));
}

/** Starts or stops the video of a tile for everybody; no step to take back. */
function playTile(playing: boolean): void {
  const engine = engineRef.value;
  const before = engine?.exportSceneDocument();
  const tile = before?.tiles.find(({ id }) => id === objectHudRef.value?.id);
  if (!engine || !before || !tile) return;
  const playback = { playing, changedAt: Date.now() };
  engine.updateTile(tile.id, { video: { ...tile.video, playback } });
  syncSceneMetaFromEngine();
  if (currentSceneRef.value) sceneHistory.absorb(currentSceneRef.value, before);
  publishActiveScene();
}

// The text of a drawing is written right on the map
const writtenDrawing = shallowRef<{ id: string; isNew: boolean } | null>(null);
const writtenPlace = computed(() => {
  void editorRevision.value;
  void tokenHudCameraTick.value;
  return writtenDrawing.value
    ? (engineRef.value?.getDrawingText(writtenDrawing.value.id) ?? null)
    : null;
});

function writeDrawing(id: string, isNew: boolean): void {
  objectHudRef.value = null;
  writtenDrawing.value = { id, isNew };
  engineRef.value?.setWrittenDrawing(id);
}

/** `null`: the person has thought better of it. A new frame without a text goes away again. */
function finishWriting(text: string | null): void {
  const engine = engineRef.value;
  const written = writtenDrawing.value;
  writtenDrawing.value = null;
  engine?.setWrittenDrawing(null);
  if (!engine || !written) return;
  if (written.isNew && !text?.trim()) {
    engine.deleteDrawing(written.id);
    commitSceneMutation('delete:drawing');
    sceneHistory.forgetObject('drawings', written.id);
    ownHistory.forgetDrawing(written.id);
  } else if (text !== null) {
    engine.updateDrawing(written.id, { text });
    commitSceneMutation('update:drawing');
  }
}

function toggleGmVision(): void {
  gmVision.value = !gmVision.value;
  engineRef.value?.setGmVision(gmVision.value);
  try {
    localStorage.setItem(GM_VISION_KEY, gmVision.value ? '1' : '0');
  } catch {
    // Without storage the choice lasts until the page is closed
  }
}

// What the viewer hears of the scene; lights that beat with the sound listen to it, too
const ambientPlayer = markRaw(
  new AmbientPlayer(gameAudio, (active) =>
    engineRef.value?.setSoundLevels(active ? gameAudio.levels : null),
  ),
);
onUnmounted(() => ambientPlayer.stop());

// The tracks of the playlists: the GM's side leads, everybody hears them
const playlistPlayer = markRaw(
  new PlaylistPlayer(gameAudio, {
    volumeOf: ({ channel, volume }) => audioCtrl.getEffectiveVolume(channel, volume),
    now: () => remotePlayerClient()?.state.hostNow() ?? Date.now(),
    onEnd({ playlistId, id }) {
      if (!keepsTime()) return;
      audioCtrl.trackEnded(playlistId, id);
      refreshWorkspaceState();
    },
    onFail({ playlistId, id }) {
      if (!keepsTime()) return;
      const track = audioCtrl.getPlaylist(playlistId)?.sounds.find((sound) => sound.id === id);
      notify(t('docs.playlists.cannotPlay', { name: track?.name ?? '' }), 'warning');
    },
  }),
);
onUnmounted(() => playlistPlayer.stop());
const nowPlaying = computed(() => {
  void worldSettings.revision.value;
  return parseNowPlaying(worldSettings.get(NOW_PLAYING));
});
watch(
  () => JSON.stringify(nowPlaying.value),
  () => playlistPlayer.play(nowPlaying.value),
  { immediate: true },
);
watch(audioMixer, () => playlistPlayer.mix());
watch(playlistsList, (playlists) => {
  if (!keepsTime()) return;
  const tracks = tracksPlaying(playlists);
  if (JSON.stringify(tracks) !== JSON.stringify(nowPlaying.value)) {
    worldSettings.set(NOW_PLAYING, tracks);
  }
});

/** What the active scene sounds like; `null` until the world is loaded. */
let sceneMusic: (SceneMusic & { id: string }) | null = null;
watch([allScenesList, activeSceneId], ([scenes, id]) => {
  const active = scenes.find((scene) => scene.id === id);
  if (!active || !keepsTime()) return;
  const { playlistId, playlistSoundId } = active;
  const before = sceneMusic;
  sceneMusic = { id, playlistId, playlistSoundId };
  if (before && audioCtrl.changeSceneMusic(before, sceneMusic)) refreshWorkspaceState();
});

watch(
  [audioMixer, engineRef],
  () => {
    const volume = audioCtrl.getEffectiveVolume('environment', 1);
    gameAudio.setSceneVolume(volume);
    engineRef.value?.setTileVolume(volume);
  },
  { immediate: true },
);

function toggleSoundPreview(): void {
  soundsPreviewed.value = !soundsPreviewed.value;
  engineRef.value?.setSoundPreview(soundsPreviewed.value);
}

/** The scene has map pins for the viewer. */
const pinsInView = ref(false);
/** Where a new map note is going to stand, while its name is asked for. */
const newNoteAt = shallowRef<{ x: number; y: number } | null>(null);

const currentViewer = (): AclUser => ({
  id: viewerUserId.value,
  role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
});

function askForNote(at: { x: number; y: number }): void {
  newNoteAt.value = { x: Math.round(at.x), y: Math.round(at.y) };
}

function placeNote(
  at: { x: number; y: number },
  note: { entryId?: string; pageId?: string | null; text?: string },
): string | null {
  const engine = engineRef.value;
  if (!engine) return null;
  const created = engine.addNote({
    ...at,
    ...note,
    elevation: engine.levels.getActiveLevel()?.bottom ?? 0,
    // Without token vision everybody sees the whole scene, and its pins
    global: currentSceneRef.value?.tokenVision === false,
  });
  engine.selectObject({ kind: 'note', id: created.id });
  commitSceneMutation('add:note');
  return created.id;
}

function createNote({ name, entry }: NewNote): void {
  const at = newNoteAt.value;
  newNoteAt.value = null;
  if (!at) return;
  if (entry) {
    const created = createJournal(name, entry.folder);
    placeNote(at, { entryId: created.id });
    handlePopoutJournal(created.id);
    return;
  }
  const id = placeNote(at, { text: name });
  if (id) openObjectConfig({ kind: 'note', id });
}

/** Opens what a pin leads to, for the GM and for players who may read it. */
async function openPin(noteId: string): Promise<void> {
  const engine = engineRef.value;
  const note = engine?.getNotes().find(({ id }) => id === noteId);
  if (!engine || !note) return;
  if (!note.entryId) {
    const ref = { kind: 'note', id: noteId } as const;
    if (activeLayer.value === 'notes' && engine.canEditObject(ref)) openObjectConfig(ref);
    return;
  }
  const target = pinTarget(note, currentViewer(), journalCtrl.getEntry(note.entryId));
  if (target?.kind === 'entry') {
    handlePopoutJournal(target.entryId, { initialPageId: target.pageId });
  } else if (target) {
    const src = await resolveEngineAssetUrl(target.picture.src);
    if (src) openImageWindow(floatingWindows, { src, title: target.picture.title });
  }
}

const pinOf = (entryId: string, pageId?: string): NoteDocument | undefined =>
  findPin(engineRef.value?.getNotes() ?? [], entryId, pageId);

function jumpToPin(entryId: string, pageId?: string): void {
  const pin = pinOf(entryId, pageId);
  const inSight = pin && engineRef.value?.panToNote(pin.id);
  if (inSight && activeLayer.value !== 'notes') handleSelectLayer('notes');
}

const journalMenu = (entryId: string): MenuEntry[] =>
  pinOf(entryId)
    ? [
        { separator: true },
        {
          id: 'jump-to-pin',
          label: t('docs.journal.jumpToPin'),
          icon: 'map-pin',
          onSelect: () => jumpToPin(entryId),
        },
      ]
    : [];

/** A journal entry, or one of its pages, dropped on the map becomes a pin. */
function dropJournalOnMap(payload: DelveDragPayload, world: Point, free: boolean): void {
  const engine = engineRef.value;
  const scene = currentSceneRef.value;
  const entry = journalCtrl.getEntry(payload.id);
  if (!engine || !scene || !entry || !viewerMay('noteCreate')) return;
  if (!ownsEntry(entry, currentViewer())) {
    notify(t('game.newNote.notYours'), 'warning');
    return;
  }
  const at = engine.snapToLayer(world, free, 'notes');
  const inside = at.x >= 0 && at.y >= 0 && at.x <= scene.width && at.y <= scene.height;
  if (!inside) return;
  handleSelectLayer('notes');
  const id = placeNote(at, { entryId: entry.id, pageId: payload.pageId ?? null });
  if (id) openObjectConfig({ kind: 'note', id });
}

function configureDrawing(): void {
  const keep = (style: DrawingStyle): void => handlePatchToolParams({ drawingStyle: style });
  openDrawingDefaultsWindow(
    floatingWindows,
    {
      get look() {
        return toolParams.value.drawingStyle;
      },
      change(patch) {
        const style = { ...toolParams.value.drawingStyle, ...patch };
        saveDrawingStyle(viewerUserId.value, style);
        keep(style);
      },
      reset() {
        saveDrawingStyle(viewerUserId.value, null);
        keep(defaultDrawingStyle(viewerColor.value));
      },
      pickAsset: makeEditorContext()?.pickAsset,
    },
    { t },
  );
}

function openRegionPalette(): void {
  const editor = makeEditorContext();
  if (!editor) return;
  openRegionPaletteWindow(
    floatingWindows,
    editor,
    {
      get isDrawing() {
        return activeToolMode.value !== 'regionSelect';
      },
      get style() {
        return toolParams.value.regionStyle;
      },
      change: (regionStyle) => handlePatchToolParams({ regionStyle }),
    },
    { t },
  );
}

const CLEAR_ACTIONS = {
  clearTiles: { field: 'tiles', clear: (engine) => engine.clearTiles() },
  clearDrawings: { field: 'drawings', clear: (engine) => engine.clearDrawings() },
  clearWalls: { field: 'walls', clear: (engine) => engine.clearWalls() },
  clearLights: { field: 'lights', clear: (engine) => engine.clearLights() },
  clearSounds: { field: 'sounds', clear: (engine) => engine.clearSounds() },
  clearRegions: {
    field: 'regions',
    clear: (engine) => {
      const ids = new Set(engine.clearableRegions().map(({ id }) => id));
      engine.removeRegions(({ id }) => ids.has(id));
    },
  },
  clearNotes: { field: 'notes', clear: (engine) => engine.clearNotes() },
} as const satisfies Partial<
  Record<LayerToolAction, { field: keyof SceneDocument; clear: (engine: VttCanvasEngine) => void }>
>;

/** Removes all objects of a layer (a player: their own ones) once the person has confirmed it. */
async function clearLayer(action: keyof typeof CLEAR_ACTIONS): Promise<void> {
  const scene = engineRef.value?.exportSceneDocument();
  if (!scene) return;
  const { field, clear } = CLEAR_ACTIONS[action];
  const label = t(`game.tools.${action}`);
  const count =
    field === 'regions' ? (engineRef.value?.clearableRegions().length ?? 0) : scene[field].length;
  if (count === 0) {
    notify(t('game.clear.nothing'), 'info');
    return;
  }
  const confirmed = await confirmDialog({
    title: label,
    message: t(isGm.value ? 'game.clear.count' : 'game.clear.own', { count }),
    confirmLabel: t('game.clear.confirm'),
    danger: true,
  });
  if (!confirmed || !engineRef.value || currentSceneRef.value?.id !== scene.id) return;
  clear(engineRef.value);
  // Regions report their removal themselves
  if (field !== 'regions') commitSceneMutation(label);
}

function handleTriggerLayerAction(action: LayerToolAction): void {
  const engine = engineRef.value;
  if (!engine) return;
  switch (action) {
    case 'toggleUnconstrainedMovement':
      if (!isGm.value) break;
      unconstrainedMovement.value = !unconstrainedMovement.value;
      engine.setUnconstrainedMovement(unconstrainedMovement.value);
      notify(
        t(unconstrainedMovement.value ? 'game.hud.unconstrainedOn' : 'game.hud.unconstrainedOff'),
        'info',
      );
      break;
    case 'togglePathfinding':
      pathfindingEnabled.value = !pathfindingEnabled.value;
      engine.setUsePathfinding(pathfindingEnabled.value);
      break;
    case 'autoTarget': {
      const ids = engine.targetTokensInAreas();
      notify(t('game.topBar.autoTargeted', { count: ids.length }), 'info');
      syncSelectedTokenHud();
      break;
    }
    case 'clearTiles':
    case 'clearDrawings':
    case 'clearWalls':
    case 'clearLights':
    case 'clearSounds':
    case 'clearRegions':
    case 'clearNotes':
      void clearLayer(action);
      break;
    case 'toggleOverheadTiles':
      handlePatchToolParams({ tileForeground: !toolParams.value.tileForeground });
      engine.selectObject(null);
      objectHudRef.value = null;
      break;
    case 'browseTileAssets':
      openTileBrowser();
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
    case 'transitionDay':
      handleSetDarkness(0, DAY_NIGHT_FADE_MS);
      break;
    case 'transitionNight':
      handleSetDarkness(1, DAY_NIGHT_FADE_MS);
      break;
    case 'worldClock':
      toggleWorldClock();
      break;
    case 'toggleInterfaceDrawings':
      handlePatchToolParams({ drawInterface: !toolParams.value.drawInterface });
      break;
    case 'configureDrawing':
      configureDrawing();
      break;
    case 'toggleSnap':
      handlePatchToolParams({ snapToVertices: !toolParams.value.snapToVertices });
      break;
    case 'toggleHoles':
      handlePatchToolParams({ regionHole: !toolParams.value.regionHole });
      break;
    case 'regionPalette':
      openRegionPalette();
      break;
    case 'regionList': {
      const editor = makeEditorContext();
      if (editor) openRegionListWindow(floatingWindows, editor, { t });
      break;
    }
    case 'toggleTemplateMode': {
      handlePatchToolParams({ templateMode: !toolParams.value.templateMode });
      const tools = sceneLayers.value.find(({ id }) => id === 'regions')?.tools ?? [];
      // Areas of effects have fewer shapes
      if (!tools.some(({ mode }) => mode === activeToolMode.value)) {
        handleSelectTool({ mode: 'regionSelect' });
      }
      break;
    }
    case 'darknessAdjuster':
      darknessAdjusterOpen.value = !darknessAdjusterOpen.value;
      break;
    case 'gmVision':
      toggleGmVision();
      break;
    case 'previewSounds':
      toggleSoundPreview();
      break;
    case 'toggleGlobalLight':
      handleSetGlobalLight(!globalLightEnabled.value);
      break;
    case 'resetFog':
      void resetSceneFog(currentSceneRef.value?.id);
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
  }
}

function handlePatchToolParams(patch: Partial<CanvasToolParams>): void {
  const next = engineRef.value?.setToolParams(patch) ?? { ...toolParams.value, ...patch };
  toolParams.value = next;
}

const DAY_NIGHT_FADE_MS = 10_000;

/** Without `fadeMs` the light takes the longer the more it changes. */
function handleSetDarkness(level: number, fadeMs?: number): void {
  const before = currentSceneRef.value?.darkness ?? level;
  const changed = engineRef.value?.setGlobalDarkness(
    level,
    fadeMs ?? Math.round(5_000 * Math.abs(level - before)),
  );
  if (changed) commitSceneMutation(t('game.params.globalDarkness'), 'bar:darkness');
}

function previewDarkness(level: number): void {
  engineRef.value?.previewDarkness(level);
}

function handleSetGlobalLight(enabled: boolean): void {
  globalLightEnabled.value = enabled;
  engineRef.value?.setGlobalLightEnabled(enabled);
  commitSceneMutation(t('game.params.globalLight'));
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
  sceneFog.flush();
  shownFogLayout = '';
  const left = currentSceneRef.value?.id ?? null;
  keepSceneView();
  const copy = structuredClone(scene);
  if (!scenesById.has(copy.id) && scenesById.size > 0) {
    // A new scene is the last one in the bar
    copy.navOrder = Math.max(...[...scenesById.values()].map(({ navOrder }) => navOrder)) + 10;
  }
  scenesById.set(copy.id, copy);
  currentSceneRef.value = copy;
  engine.loadScene(copy, {
    ...(options.tileManifest ? {} : sceneBackgroundLoadOptions(copy)),
    view: sceneViews.of(copy),
    ...options,
    journalsById: new Map(journalsList.value.map((j) => [j.id, j])),
  });
  if (!options.tileManifest) attachSceneBackgroundLater(copy);
  applySceneForeground(copy);
  sceneNavCtrl.registerScene(copy);
  if (copy.active || !activeSceneId.value) {
    activeSceneId.value = copy.id;
    sceneNavCtrl.activateScene(copy.id);
  }
  const initialExport = engine.exportSceneDocument() ?? copy;
  sceneHistory.reset(initialExport);
  if (keepsTime()) {
    walks.clear();
    if (!sharedScene(copy.id)) regionRuntime.remember(initialExport);
    regionRuntime.viewed(left, copy.id);
  }
  tokenHudTokenId.value = null;
  syncAllTokenResourceBars();
  syncSceneMetaFromEngine();
  rebuildSearchIndex();
  refreshWorkspaceState();
}

const sceneViews = new SceneViews();

/** The scene on the canvas is about to be left: coming back, one looks at the same place. */
function keepSceneView(): void {
  const id = currentSceneRef.value?.id;
  if (id && engineRef.value) sceneViews.leave(id, engineRef.value.camera.getState());
}

function delveImageHash(src: string): string | null {
  const imageId = parseDelveImageRef(src);
  return imageId ? delveClient.imageAssetHash(imageId) : null;
}

const backgroundHashOf = (scene: SceneDocument): string | null =>
  sceneBackgroundHash(scene, delveImageHash);
const foregroundHashOf = (scene: SceneDocument): string | null =>
  pictureHash(scene.foreground, delveImageHash);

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

/** Hangs the foreground picture over the scene, as soon as it is cut into tiles. */
function applySceneForeground(scene: SceneDocument): void {
  const hash = foregroundHashOf(scene);
  const seq = ++foregroundLoadSeq;
  const show = (manifest: TilePyramidManifest | null): void =>
    engineRef.value?.setSceneForeground(manifest && sceneAssets.backgroundOptions(manifest));
  const cached = hash ? sceneAssets.cachedPyramid(hash) : null;
  show(cached);
  if (!hash || cached) return;
  void sceneAssets.pyramid(hash).then((manifest) => {
    if (seq === foregroundLoadSeq && currentSceneRef.value?.id === scene.id) show(manifest);
  });
}

/** The scene on the canvas has got other pictures: by its window, a step back, or from the host. */
function followPictures(before: SceneDocument | null, after: SceneDocument): void {
  if (!before || before.id !== after.id) return;
  const plain = ({ width, height, background }: SceneDocument): string =>
    [width, height, background.color].join();
  const map = (scene: SceneDocument): string => backgroundHashOf(scene) ?? plain(scene);
  if (map(before) !== map(after)) applySceneBackground(after);
  if (foregroundHashOf(before) !== foregroundHashOf(after)) applySceneForeground(after);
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

function openFiles(options: Parameters<typeof openFileBrowserWindow>[3] = {}): void {
  openFileBrowserWindow(floatingWindows, fileBrowserHost(), { t }, options);
}

/** How many pixels of the pictures go for a square; the browser remembers it until the page is closed. */
const tileBrowserSize = ref<number | null>(null);

function openTileBrowser(): void {
  const gridSize = (): number => currentSceneRef.value?.grid.size ?? 100;
  openFiles({
    accept: 'picture',
    tiles: {
      get tileSize() {
        return tileBrowserSize.value ?? gridSize();
      },
      setTileSize: (size) => {
        tileBrowserSize.value = size;
      },
      place: (file) => {
        const { width, height } = canvasViewportSize.value;
        const at = engineRef.value?.camera.screenToWorld(width / 2, height / 2);
        if (at) void dropTile(file, at, { tileSize: tileBrowserSize.value ?? gridSize() });
      },
    },
  });
}

/** Foundry `TilesLayer#_onDropData`: the picture lies with its middle under the pointer, as large as it is. */
async function dropTile(
  file: LibraryFile,
  at: Point,
  { tileSize = 0, free = false, hidden = false } = {},
): Promise<void> {
  const kind = mediaKindOf(file.mimeType);
  if (!isGm.value || (kind !== 'image' && kind !== 'video')) return;
  const url = await sceneAssets.objectUrl(file.hash);
  const picture = url && (await measurePicture(url, kind));
  const engine = engineRef.value;
  const scene = currentSceneRef.value;
  if (!engine || !scene) return;
  if (!picture) {
    notify(t('files.cannotShow', { name: file.name }), 'danger');
    return;
  }
  const scale = tileSize > 0 ? scene.grid.size / tileSize : 1;
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  if (at.x < 0 || at.y < 0 || at.x > scene.width || at.y > scene.height) return;
  if (activeLayer.value !== 'tiles') handleSelectLayer('tiles');
  const corner = engine.snapToLayer({ x: at.x - width / 2, y: at.y - height / 2 }, free, 'tiles');
  const { id } = engine.addTile({
    ...corner,
    width,
    height,
    hidden,
    texture: createDocument('Tile', { texture: { src: assetRef(file.hash) } }).texture,
  });
  engine.selectObject({ kind: 'tile', id });
  commitSceneMutation('add:tile');
}

/** Pictures and videos from the device go into the library and onto the map. */
async function dropDeviceFiles(files: readonly File[], at: Point, ev: DragEvent): Promise<void> {
  const { shiftKey: free, altKey: hidden } = ev;
  const pictures = files.filter(({ type }) => /^(image|video)\//.test(type));
  if (pictures.length === 0) return;
  const uploads = await Promise.all(pictures.map(readUpload));
  const { files: taken, rejected } = await assetLibrary.addFiles(uploads, null);
  if (rejected.length > 0) notify(t('files.rejected', { list: rejected.join(', ') }), 'warning');
  const step = currentSceneRef.value?.grid.size ?? 100;
  for (const [n, file] of taken.entries()) {
    await dropTile(file, { x: at.x + n * step, y: at.y + n * step }, { free, hidden });
  }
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
  const client = remotePlayerClient();
  if (client) {
    sendPlayerCommand(client, { type: 'scene.view', sceneId });
    return;
  }
  // What players have moved or drawn since the last edit of the GM leaves with the scene
  syncSceneMetaFromEngine();
  const target = scenesById.get(sceneId);
  if (!target) return;
  loadSceneIntoCanvas(target);
}

function handleActivateScene(sceneId: string): void {
  syncSceneMetaFromEngine();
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
  keepSceneView();
  const copy = structuredClone(scene);
  const own = ownTokenIn(copy);
  const view = sceneViews.of(copy, own);
  scenesById.set(copy.id, copy);
  currentSceneRef.value = copy;
  activeSceneId.value = copy.id;
  engine.loadScene(copy, { ...sceneBackgroundLoadOptions(copy), view });
  if (own) engine.showFloorAt(own.elevation);
  attachSceneBackgroundLater(copy);
  applySceneForeground(copy);
  sceneHistory.reset(copy);
  ownHistory.reset(ownPlaced(copy));
  tokenHudTokenId.value = null;
  syncAllTokenResourceBars();
  syncSceneMetaFromEngine();
  followOwnJumps();
}

/** A token of this player in the scene, first of all that of their character. */
function ownTokenIn(scene: SceneDocument): TokenDocument | undefined {
  const own = scene.tokens.filter(canEditTokenDocument);
  return own.find(({ actorId }) => actorId === selectedCharacterId.value) ?? own[0];
}

/** The pictures of a scene that players see, for those who load them ahead. */
function picturesOf(scene: SceneDocument): ScenePictures {
  const known = (hashes: readonly (string | null)[]): string[] => [
    ...new Set(hashes.filter((hash) => hash !== null)),
  ];
  const placed = [...scene.tiles, ...scene.tokens].filter(({ hidden }) => !hidden);
  return {
    maps: known([backgroundHashOf(scene), foregroundHashOf(scene)]),
    files: known(placed.map(({ texture }) => pictureHash(texture.src, delveImageHash))),
  };
}

function loadPictures({ maps, files }: ScenePictures): void {
  for (const hash of maps) void sceneAssets.pyramid(hash);
  for (const hash of files) void sceneAssets.objectUrl(hash);
}

function handlePreloadScene(sceneId: string): void {
  const scene = sharedScene(sceneId) ?? scenesById.get(sceneId);
  if (!scene) return;
  const pictures = picturesOf(scene);
  loadPictures(pictures);
  hostSessionRef.value?.state.preloadScene(pictures);
  notify(t('game.topBar.scenePreloaded'), 'info');
}

/** The journal that belongs to the scene, if the viewer may read it. */
const sceneNotesOf = (scene: SceneDocument): JournalEntryDocument | undefined =>
  scene.journalId ? journalsList.value.find(({ id }) => id === scene.journalId) : undefined;

function openSceneNotes(sceneId: string): void {
  const scene = navScenes.value.find(({ id }) => id === sceneId);
  const entry = scene && sceneNotesOf(scene);
  if (entry) handlePopoutJournal(entry.id, { initialPageId: scene.journalPageId });
}

function toggleSceneNavigation(sceneId: string): void {
  const scene = scenesById.get(sceneId);
  if (scene) updateSceneDoc(sceneId, { navigation: !scene.navigation });
}

/** The bar of scenes has been put in another order. */
function sortScenes(ids: readonly string[]): void {
  ids.forEach((id, place) => {
    const navOrder = (place + 1) * 10;
    if (scenesById.get(id)?.navOrder !== navOrder) updateSceneDoc(id, { navOrder });
  });
}

/** What a player may look at, as the host tells; `null`: this is no player of a session. */
const sessionScenes = shallowRef<readonly SceneDocument[] | null>(null);
const navScenes = computed(() => sessionScenes.value ?? allScenesList.value);
const navActiveId = computed(() =>
  sessionScenes.value
    ? (sessionScenes.value.find(({ active }) => active)?.id ?? '')
    : activeSceneId.value,
);

/** The bar of scenes is drawn anew only when something on it is different. */
function followSessionScenes(client: ClientSessionController['state']): void {
  let shown = '';
  const follow = (): void => {
    const scenes = client.peekScenes() as SceneDocument[];
    const key = JSON.stringify(
      scenes.map((it) => [
        it.id,
        it.name,
        it.navName,
        it.navigation,
        it.navOrder,
        it.active,
        it.journalId,
        it.journalPageId,
      ]),
    );
    if (key === shown && sessionScenes.value) return;
    shown = key;
    sessionScenes.value = scenes;
  };
  follow();
  client.onSnapshot(follow);
  client.onDelta((ops) => {
    if (ops.length === 0 || ops.some((op) => op.collection === 'Scene')) follow();
  });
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
/** What the system's HUD model may show and allow for the person looking at it. */
function hudViewer(
  actor: ActorDocument | null,
  card?: TokenHudViewerContext['card'],
): TokenHudViewerContext {
  const macros = hudMacroIds(actor).flatMap((id) => {
    const macro = macroCtrl.getMacro(id);
    return macro ? [{ id, name: macro.name, img: macro.img }] : [];
  });
  return {
    isGm: isGm.value,
    inCombat: Boolean(activeCombat.value?.started),
    worldTime: worldTimeSec.value,
    macros,
    card,
    getSetting: (key) => getSystemSetting(key),
    getWorldItems: () => readableItems.value,
  };
}

/** Macros this user pinned to an actor (`pf2e-hud` keeps them per user on the actor). */
function hudMacroIds(actor: ActorDocument | null): string[] {
  const pinned = actor?.flags.delve?.hudMacros as Record<string, unknown> | undefined;
  const ids = pinned?.[viewerUserId.value];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

function setHudMacroIds(actorId: string, ids: string[]): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  if (!actor) return;
  const delve = (actor.flags.delve ?? {}) as Record<string, unknown>;
  const pinned = (delve.hudMacros ?? {}) as Record<string, unknown>;
  updateActorDoc(actorId, {
    flags: {
      ...actor.flags,
      delve: { ...delve, hudMacros: { ...pinned, [viewerUserId.value]: ids } },
    },
  });
}

const traitLabel = (slug: string): string =>
  pluginManager.registry.getTokenHudProvider()?.traitLabel?.(slug, sheetLocale.value) ?? slug;

function buildHudModel(tok: TokenDocument, actor: ActorDocument | null): TokenHudModel | null {
  const model = pluginManager.registry.buildTokenHudModel(
    tok,
    actor,
    sheetLocale.value,
    hudViewer(actor),
  );
  return model
    ? { ...model, speeds: mainSpeedFirst(actor, model.speeds), ...statDisplay(model) }
    : null;
}

/** Statistics as DCs instead of modifiers when the setting asks for it; rolls stay the same. */
function statDisplay(model: TokenHudModel): Partial<TokenHudModel> {
  if (hudSettings.value.useModifiers) return {};
  const asDc = (pill: TokenHudStatPill): TokenHudStatPill => {
    const mod = Number(pill.value);
    return Number.isFinite(mod) ? { ...pill, value: String(10 + mod) } : pill;
  };
  return {
    saves: model.saves?.map(asDc),
    perception: model.perception ? asDc(model.perception) : model.perception,
    quickSkills: model.quickSkills?.map(asDc),
  };
}

/** The speed the HUD shows: the one picked for this actor, else land, else (or by setting) the highest. */
function mainSpeedFirst(
  actor: ActorDocument | null,
  speeds: TokenHudModel['speeds'],
): TokenHudModel['speeds'] {
  if (!speeds || speeds.length < 2) return speeds;
  const picked = speeds.find((s) => s.type === actor?.flags.delve?.hudSpeed);
  const land = hudSettings.value.highestSpeed ? undefined : speeds.find((s) => s.type === 'land');
  const main = picked ?? land ?? speeds.reduce((a, b) => (b.value > a.value ? b : a));
  return [main, ...speeds.filter((s) => s !== main)];
}

const SPEED_ORDER = ['land', 'fly', 'swim', 'climb', 'burrow'];
function handleHudNextSpeed(doc: TokenDocument, model: TokenHudModel | null): void {
  const actor = actorsList.value.find((a) => a.id === doc.actorId);
  const speeds = model?.speeds ?? [];
  if (!actor || speeds.length < 2) return;
  const types = speeds
    .map((s) => s.type ?? '')
    .sort((a, b) => SPEED_ORDER.indexOf(a) - SPEED_ORDER.indexOf(b));
  const next = types[(types.indexOf(speeds[0]!.type ?? '') + 1) % types.length];
  updateActorDoc(actor.id, {
    flags: { ...actor.flags, delve: { ...actor.flags.delve, hudSpeed: next } },
  });
}

function handleHudUseResolve(id: string, model: TokenHudModel | null, ev: MouseEvent): void {
  const use = (action: string) => () => handleHudActionForToken(id, action);
  openContextMenu({ clientX: ev.clientX, clientY: ev.clientY }, [
    { id: 'breather', label: t('game.hud.breather'), icon: 'moon', onSelect: use('use-resolve') },
    ...(model?.resolve?.canSteel
      ? [
          {
            id: 'steel',
            label: t('game.hud.steelResolve'),
            icon: 'flame',
            onSelect: use('use-resolve:steel'),
          },
        ]
      : []),
  ]);
}

function handleHudPickAlliance(id: string, ev: MouseEvent): void {
  const pick = (alliance: string) => () => handleHudActionForToken(id, `set-alliance:${alliance}`);
  openContextMenu({ clientX: ev.clientX, clientY: ev.clientY }, [
    { id: 'party', label: t('game.hud.allianceParty'), icon: 'users', onSelect: pick('party') },
    {
      id: 'neutral',
      label: t('game.hud.allianceNeutral'),
      icon: 'minus',
      onSelect: pick('neutral'),
    },
    {
      id: 'opposition',
      label: t('game.hud.allianceOpposition'),
      icon: 'swords',
      onSelect: pick('opposition'),
    },
  ]);
}

function handleHudShowNotes(doc: TokenDocument, model: TokenHudModel | null): void {
  const notes = model?.npcExtras?.notes;
  if (!notes) return;
  openNpcNotesWindow(floatingWindows, { tokenId: doc.id, name: doc.name, notes, isGm: isGm.value });
}

const prepareForToken = (actor: ActorDocument, tokenId?: string): ActorDocument =>
  pluginManager.registry.runPrepareActorData(actor, tokenId);

function getEffectiveActorForToken(tok: TokenDocument | null | undefined): ActorDocument | null {
  if (!tok?.actorId) return null;
  const raw = actorsList.value.find((a) => a.id === tok.actorId) ?? null;
  return resolveEffectiveTokenActor(tok, raw, prepareForToken);
}

const hudSettings = computed<HudSettings>(() => {
  void worldSettings.revision.value;
  return readHudSettings((key) => worldSettings.get(key));
});
function setHudSetting<K extends keyof HudSettings>(key: K, value: HudSettings[K]): void {
  worldSettings.set(`hud.${key}`, value);
}

/** Persistent actor, favourites and journal of this device in this world. */
const hudWorld = shallowRef<HudWorldData>(loadHudWorldData(HUD_WORLD_KEY));
function updateHudWorld(patch: Partial<HudWorldData>): void {
  hudWorld.value = { ...hudWorld.value, ...patch };
  saveHudWorldData(HUD_WORLD_KEY, hudWorld.value);
}
/** `select` mode: actor chosen from the owned actors list until the selection changes. */
const chosenHudTokenId = ref<string | null>(null);
/** Token whose Token HUD (left click) is open. */
const clickedHudTokenId = ref<string | null>(null);
/** `second` activation: the token clicked last. */
let lastClickedTokenId: string | null = null;
/** The press that closed the HUD of this token must not reopen it on release. */
let pressClosedTokenId: string | null = null;
const persistentHudFlash = ref(0);
/** Token of the hover tooltip (`pf2e-hud` Tooltip), separate from the hover-activated Token HUD. */
const tooltipTokenId = ref<string | null>(null);
let tooltipTimer: ReturnType<typeof setTimeout> | null = null;
const hoveredTokenId = ref<string | null>(null);
const hoveringTokenCard = ref(false);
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
  const nextRing =
    variant.ringColor || variant.subjectSrc
      ? {
          ...tok.ring,
          ...(variant.ringColor ? { ringColor: variant.ringColor } : {}),
          ...(variant.subjectSrc ? { subjectSrc: variant.subjectSrc } : {}),
        }
      : undefined;
  engine.updateToken(tokenId, {
    activeVariantId: variant.id,
    ...(variant.width && variant.width > 0 ? { width: variant.width } : {}),
    ...(variant.height && variant.height > 0 ? { height: variant.height } : {}),
    texture: {
      ...tok.texture,
      src: variant.src,
      scaleX: variant.scaleX,
      scaleY: variant.scaleY,
    },
    ...(nextRing ? { ring: nextRing } : {}),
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
  if (isGm.value || bodyOf(tok)) return true;
  const actor = actorsList.value.find((a) => a.id === tok.actorId);
  if (!actor) return false;
  const perm = resolveOwnership(actor.ownership, {
    id: viewerUserId.value,
    role: USER_ROLES.PLAYER,
  });
  return perm >= OWNERSHIP_LEVELS.LIMITED;
}

function gmUserIds(): string[] {
  const ids = worldUsersList.value.filter((u) => u.role >= USER_ROLES.GM).map((u) => u.id);
  return isGm.value ? [...new Set([...ids, viewerUserId.value])] : ids;
}

function syncOwnerTokenIdsToEngine(): void {
  const engine = engineRef.value;
  if (!engine) return;
  const ownedIds: string[] = [];
  const observerTokenIds: string[] = [];
  const playerOwnedTokenIds: string[] = [];
  const viewer = {
    id: viewerUserId.value,
    role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
  };
  const gmIds = new Set(gmUserIds());
  for (const tok of engine.tokens.getAllTokens()) {
    if (canEditTokenDocument(tok)) ownedIds.push(tok.id);
    const actor = actorsList.value.find((a) => a.id === tok.actorId);
    if (!actor) continue;
    if (resolveOwnership(actor.ownership, viewer) >= OWNERSHIP_LEVELS.OBSERVER) {
      observerTokenIds.push(tok.id);
    }
    const playerLevels = Object.entries(actor.ownership.users)
      .filter(([userId]) => !gmIds.has(userId))
      .map(([, level]) => level);
    if ([actor.ownership.default, ...playerLevels].some((l) => l >= OWNERSHIP_LEVELS.OWNER)) {
      playerOwnedTokenIds.push(tok.id);
    }
  }
  engine.setOwnerTokenIds(ownedIds);
  engine.setVisionAccess({ observerTokenIds, playerOwnedTokenIds });
  const partyVision = Boolean(getSystemSetting('partyVision'));
  engine.setPartyVisionEnabled(partyVision);
  const userRole = isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER;
  engine.setCanDeleteTokens(
    isGm.value ||
      worldSettings.hasPermission({ id: viewerUserId.value, role: userRole }, 'tokenDelete'),
  );
  engine.setGamePaused(gamePaused.value);
  const distModeRaw = getSystemSetting('distanceDisplay');
  const distMode = distModeRaw === 'encounters' || distModeRaw === 'never' ? distModeRaw : 'always';
  // The HUD tooltip replaces the system's own distance label (`pf2e-hud` switches it off as well).
  const hudDistance = hudSettings.value.tooltipDistance !== 'never';
  engine.setDistanceDisplayOptions({
    mode: hudDistance ? 'always' : distMode,
    inCombat: Boolean(activeCombat.value?.started),
    showLabel: !hudDistance,
    lineWidth: hudDistance ? hudSettings.value.tooltipDraw : 2,
    origin: hudDistance
      ? (id) => (tooltipTokenId.value === id ? (tooltipDistanceTarget(id)?.tokenId ?? null) : null)
      : null,
  });
}

// ---------------------------------------------------------------------------
// Items of actors and tokens
// ---------------------------------------------------------------------------
const actorItems = createActorItems({
  provider: () => pluginManager.registry.getActorItems(),
  locale: () => sheetLocale.value,
  worldItems: () => readableItems.value,
  notify: (text, level) => notify(text, level),
  onCancelled: (name) => notify(t('game.itemChoice.cancelled', { name }), 'info'),
  onPanel: ({ id }, panel) => {
    if (id.startsWith('token:')) {
      buildTokenSheetContext(id.slice('token:'.length))?.toggleActorPanel?.(panel.id, panel.arg);
    } else toggleActorPanel(id, panel.id, panel.arg);
  },
});
const { questions: itemQuestions } = actorItems;

const actorHolder = (actorId: string): ItemHolder => {
  const read = (): ActorDocument | null => actorsList.value.find((a) => a.id === actorId) ?? null;
  return {
    id: actorId,
    read,
    apply: (change) => {
      const actor = read();
      updateActorDoc(actorId, {
        items: withItemsChange(actor?.items ?? [], change),
        ...(change.system ? { system: { ...actor?.system, ...change.system } } : {}),
      });
    },
  };
};

/** The actor of a linked token, or what an unlinked one has of its own. */
function tokenHolder(tokenId: string): ItemHolder | null {
  const token = tokenOnAnyScene(tokenId);
  if (!token?.actorId) return null;
  const body = (): ActorDocument | null => bodyOf(tokenOnAnyScene(tokenId));
  // Only the host changes somebody else's things
  if (body()) return { id: `token:${tokenId}`, read: body, apply: () => undefined };
  const { actorId } = token;
  if (token.actorLink) return actorHolder(actorId);
  const read = (): ActorDocument | null => {
    const tok = tokenOnAnyScene(tokenId);
    const base = actorsList.value.find((a) => a.id === actorId) ?? null;
    return tok ? resolveEffectiveTokenActor(tok, base, (a) => a) : null;
  };
  return {
    id: `token:${tokenId}`,
    read,
    apply: ({ create, update, remove, system }) => {
      changeTokenItems(tokenId, [...update, ...create], remove);
      const tok = system && tokenOnAnyScene(tokenId);
      if (tok) {
        const own = tok.delta?.system as Record<string, unknown> | undefined;
        const conditions = system.conditions as Record<string, unknown> | undefined;
        updateTokenDelta(tokenId, {
          delta: { ...tok.delta, system: { ...own, ...system } },
          ...(conditions
            ? { statusEffects: conditionRecordToStatusEffects(conditions, read()?.items) }
            : {}),
        });
      }
      const actor = read();
      if (!actor) return;
      updateTokenDelta(tokenId, {
        statusEffects: conditionRecordToStatusEffects(
          actor.system.conditions as Record<string, unknown> | undefined,
          actor.items,
        ),
      });
    },
  };
}

/** What a player finds on a dead creature of somebody else: the host sends it with the token. */
function bodyOf(token: TokenDocument | null | undefined): ActorDocument | null {
  if (!token?.actorId || isGm.value || canEditTokenDocument(token)) return null;
  const remains = remainsOf(token);
  return (
    remains && createDocument('Actor', { ...remains, name: token.name }, { id: token.actorId })
  );
}

/** Actor or unlinked token that a dragged card belongs to. */
function giverOfPayload(payload: SheetDropPayload): ItemHolder | null {
  const token = payload.tokenId ? tokenHolder(payload.tokenId) : null;
  return token ?? (payload.actorId ? actorHolder(payload.actorId) : null);
}

function ownsHolder(holder: ItemHolder): boolean {
  const actor = holder.read();
  return actor !== null && ownsActor(actor);
}

/** Things of a chest, a shop or a dead creature are open to the viewer, who does not own it. */
function isOpenHolder(holder: ItemHolder | null): boolean {
  const actor = holder?.read();
  if (!holder || !actor || ownsActor(actor)) return false;
  const { tokenId } = partyOf(holder);
  const token = tokenId ? tokenOnAnyScene(tokenId) : null;
  return Boolean(
    bodyOf(token) || lootProvider()?.isOpen(actor, accessTo(actor), token ?? undefined),
  );
}

/** The viewer may take things away from the holder. */
const mayTakeFrom = (holder: ItemHolder): boolean => ownsHolder(holder) || isOpenHolder(holder);

/** The thing behind a dragged card. Coins of a purse are not items, so something stands in for them. */
function thingOf(holder: ItemHolder | null, itemId: string): ItemDocument | null {
  const actor = holder?.read();
  if (!actor) return null;
  const item = actor.items.find((it) => it.id === itemId);
  const coins = item ? null : lootProvider()?.good(actor, itemId);
  if (!coins) return item ?? null;
  const { id, img, quantity } = coins;
  const name = coins.name[sheetLocale.value];
  return createDocument('Item', { name, img, type: 'treasure', system: { quantity } }, { id });
}

/** The item is taken away from whoever gives it; feats and spells are only copied. */
const isGear = (item: ItemDocument): boolean =>
  pluginManager.registry.getActorItems()?.isGear?.(item) ?? true;

/** Asks how many pieces of a stack change hands; `null` = the window was closed. */
function askQuantity(
  item: ItemDocument,
  /** Whose stacks the pieces may join; the giver itself when they are a present. */
  holder: ItemHolder,
  receiverName: string,
  { gift = false, containerId }: { gift?: boolean; containerId?: string | null } = {},
): Promise<Pick<MoveOptions, 'quantity' | 'newStack'> | null> {
  const actor = holder.read();
  const system = pluginManager.registry.getActorItems();
  const known =
    actor && system?.askQuantity?.({ actor, item, containerId, locale: sheetLocale.value });
  if (!known) return Promise.resolve({});
  return new Promise((resolve) => {
    const actionPrefix = 'transfer?';
    hudDialog.value = {
      dialog: {
        title: gift
          ? t('game.trade.gift.title', { item: item.name })
          : `${t('game.hud.transferTitle')}: ${item.name}`,
        hint: gift
          ? t('game.trade.gift.prompt', { actor: receiverName })
          : t('game.hud.transferHint', { target: receiverName }),
        ...(item.img ? { img: item.img } : {}),
        form: {
          actionPrefix,
          confirmLabel: t(gift ? 'game.trade.gift.confirm' : 'game.hud.transferConfirm'),
          fields: [
            {
              id: 'quantity',
              type: 'number',
              label: t('game.hud.transferQuantity'),
              value: known.max,
              min: 1,
              max: known.max,
              slider: true,
            },
            ...(known.stackable && !gift
              ? ([
                  {
                    id: 'newStack',
                    type: 'checkbox',
                    label: t('game.hud.transferNewStack'),
                    value: false,
                  },
                ] as const)
              : []),
          ],
        },
      },
      actorId: actor.id,
      tokenId: '',
      run: (actionId) => {
        const answer = new URLSearchParams(actionId.slice(actionPrefix.length));
        const quantity = Math.trunc(Number(answer.get('quantity')));
        resolve(quantity >= 1 ? { quantity, newStack: answer.get('newStack') === 'true' } : null);
      },
      cancel: () => resolve(null),
    };
  });
}

/** Asks how many pieces are bought, sold or taken, with the price; `null` = the window was closed. */
function askDeal(
  from: ActorDocument,
  to: ActorDocument,
  item: ItemDocument,
  options: MoveOptions,
): Promise<Pick<ItemTransfer, 'quantity' | 'newStack' | 'isGift'> | null> {
  const provider = lootProvider();
  const rawDeal = provider?.dealOf(from, to) ?? null;
  const owned = item.system.quantity;
  const known = provider?.ask({
    from,
    to,
    itemId: item.id,
    containerId: options.containerId,
    locale: sheetLocale.value,
    // The goods of somebody else's shop are never for nothing
    mayGive: rawDeal === 'sale' || ownsActor(from),
  });
  if (!known) return Promise.resolve({ quantity: typeof owned === 'number' ? owned : 1 });
  // Coins are handed over directly, never bought or sold for another price
  const deal = known.price ? rawDeal : null;
  const name = provider?.good(from, item.id)?.name[sheetLocale.value] ?? item.name;
  const mayGive = deal !== null && (deal === 'sale' || ownsActor(from));
  const names = { item: name, actor: to.name || t('game.hud.unknownCreature') };
  return new Promise((resolve) => {
    const actionPrefix = 'deal?';
    hudDialog.value = {
      dialog: {
        title: deal
          ? t(`game.loot.${deal}Title`, names)
          : `${t('game.hud.transferTitle')}: ${name}`,
        hint: deal
          ? t(`game.loot.${deal}Prompt`, names)
          : t('game.hud.transferHint', { target: names.actor }),
        ...(item.img ? { img: item.img } : {}),
        form: {
          actionPrefix,
          confirmLabel: t(
            deal
              ? `game.loot.${deal === 'purchase' ? 'purchase' : 'sell'}`
              : 'game.hud.transferConfirm',
          ),
          ...(known.price
            ? {
                confirmNote: ({ quantity }) =>
                  known.price?.(
                    Math.max(1, Math.min(known.max, Math.trunc(Number(quantity)) || 1)),
                  ) ?? '',
              }
            : {}),
          ...(mayGive ? { alternative: { id: 'gift', label: t('game.loot.give') } } : {}),
          fields: [
            ...(known.max > 1
              ? ([
                  {
                    id: 'quantity',
                    type: 'number',
                    label: t('game.hud.transferQuantity'),
                    value: known.quantity,
                    min: 1,
                    max: known.max,
                    slider: true,
                  },
                ] as const)
              : []),
            ...(known.stackable
              ? ([
                  {
                    id: 'newStack',
                    type: 'checkbox',
                    label: t('game.hud.transferNewStack'),
                    value: false,
                  },
                ] as const)
              : []),
          ],
        },
      },
      actorId: to.id,
      tokenId: '',
      run: (actionId) => {
        const answer = new URLSearchParams(actionId.slice(actionPrefix.length));
        const quantity = Math.max(1, Math.trunc(Number(answer.get('quantity') ?? 1)) || 1);
        const isGift = answer.get('gift') === 'true';
        resolve({ quantity, newStack: answer.get('newStack') === 'true', isGift });
      },
      cancel: () => resolve(null),
    };
  });
}

/**
 * Hands an item over; a stack asks how many pieces first (`moveItemBetweenActors`). Deals with a merchant
 * and things that are not the viewer's own go through the host, and the chat tells of them: the answer is
 * `null` then.
 */
async function handOver(
  giver: ItemHolder,
  item: ItemDocument,
  receiver: ItemHolder,
  receiverName: string,
  options: MoveOptions = {},
): Promise<ItemDocument | null> {
  const [from, to] = [giver.read(), receiver.read()];
  if (!from || !to) return null;
  const isOurs = ownsActor(from) && ownsActor(to);
  const isStored = from.items.some((it) => it.id === item.id);
  const isDeal = Boolean(lootProvider()?.dealOf(from, to)) && !options.copy;
  if (!isGear(item) || (isOurs && isStored && !isDeal)) {
    const asks = options.quantity === undefined && isGear(item);
    const answer = asks ? await askQuantity(item, receiver, receiverName, options) : {};
    return answer && actorItems.move(giver, item.id, receiver, { ...options, ...answer });
  }
  const answer = await askDeal(from, to, item, options);
  if (!answer) return null;
  const containerId = options.containerId ?? undefined;
  await transferLoot({
    from: partyOf(giver),
    to: partyOf(receiver),
    itemId: item.id,
    ...answer,
    ...(containerId ? { containerId } : {}),
  });
  return null;
}

/** One after another: equal things have to find the stack that the one before has made. */
async function receiveItems(holder: ItemHolder, items: readonly ReceivedItem[]): Promise<void> {
  for (const { item, companions = [] } of items) {
    if (await actorItems.add(holder, item, { companions })) holderChanged(holder);
  }
}

/** The scene keeps what belongs to a token of its own. */
function holderChanged({ id }: ItemHolder): void {
  if (!id.startsWith('token:')) return;
  commitSceneMutation(t('game.history.objectEdit'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

// ---------------------------------------------------------------------------
// Chests, shops and dead creatures
// ---------------------------------------------------------------------------
const lootProvider = () => pluginManager.registry.getActorItems()?.loot ?? null;

const lootUser = ({ id, name, characterId }: UserDocument): LootUser => {
  const holder = characterId ? actorHolder(characterId) : null;
  return { id, name, character: holder?.read() ? publicNameOf(holder) : null };
};

/** Things that go from or to somebody who is not the player's own are moved here, on the side of the GM. */
const lootDesk = new LootDesk({
  provider: lootProvider,
  locale: () => sheetLocale.value,
  holder: (party) => holderOfParty(party),
  token: tokenOnAnyScene,
  access: ({ id }, actor) =>
    id === viewerUserId.value && isGm.value
      ? OWNERSHIP_LEVELS.OWNER
      : resolveOwnership(actor.ownership, { id, role: USER_ROLES.PLAYER }),
  nameOf: (holder) => {
    const actor = holder.read();
    if (actor?.type === 'party') return t('game.loot.partyStash');
    const { tokenId } = partyOf(holder);
    const token = tokenId ? tokenOnAnyScene(tokenId) : playedTokenOf(holder);
    const isUnknown = token && actor?.type === 'npc' && isTokenNameSecret(token, actor);
    return isUnknown ? t('game.loot.unknownCreature') : publicNameOf(holder);
  },
  changed: holderChanged,
  tell: ({ speaker: alias, ...card }, user, speaker) => {
    const token = speaker && playedTokenOf(speaker);
    const isMaster = user.id === viewerUserId.value && isGm.value;
    chatCtrl.postCard(card, {
      author: { ...user, role: isMaster ? USER_ROLES.GM : USER_ROLES.PLAYER },
      speaker: {
        scene: token ? (sceneWithToken(token.id)?.id ?? null) : null,
        actor: speaker?.read()?.id ?? null,
        token: token?.id ?? null,
        alias,
      },
    });
    refreshWorkspaceState();
  },
});

/** Players do not know what this creature is called (`playersCanSeeName`). */
function isTokenNameSecret(token: TokenDocument, actor: ActorDocument): boolean {
  return (
    getSystemSetting(TOKEN_NAMES_SETTING_KEY) === true &&
    token.displayName !== 'always' &&
    token.displayName !== 'hover' &&
    !checkWorld.hasPlayerOwner(actor)
  );
}

async function transferLoot(transfer: ItemTransfer): Promise<void> {
  const session = remotePlayerClient();
  const viewer = worldUsersList.value.find((u) => u.id === viewerUserId.value);
  const answer = session
    ? await askHost<LootAnswer>(session, { type: 'item.transfer', transfer })
    : await lootDesk.transfer(
        viewer ? lootUser(viewer) : { id: viewerUserId.value, name: '', character: null },
        transfer,
      );
  if (answer) notify(t(`game.loot.refusal.${answer}`), 'warning');
}

/** The creature that takes things for a player: the one they play. */
function takerOfViewer(): ItemHolder | null {
  const known = worldUsersList.value.find((u) => u.id === viewerUserId.value)?.characterId;
  for (const id of [selectedCharacterId.value, known]) {
    const holder = id ? actorHolder(id) : null;
    if (holder && ownsHolder(holder)) return holder;
  }
  return null;
}

function takeForViewer(giver: ItemHolder | null, itemId: string): void {
  const item = thingOf(giver, itemId);
  const taker = takerOfViewer();
  if (!giver || !item) return;
  if (taker) void handOver(giver, item, taker, taker.read()?.name ?? '');
  else notify(t('game.loot.noCharacter'), 'warning');
}

/** What the sheet of a chest does with the tokens on the map and with the stash of the party. */
const lootActions = (party: TradeParty) => ({
  getSelectedTokens: () => {
    const own = holderOfParty(party)?.id;
    return controlledTokenIds().flatMap((id) => {
      const token = tokenOnAnyScene(id);
      const holder = tokenHolder(id);
      const actor = holder?.read();
      if (!token || !actor || holder?.id === own) return [];
      return [
        {
          id,
          name: token.name || actor.name,
          img: displaySrc(token.texture.src || actor.img || ''),
          isPlayerOwned: checkWorld.hasPlayerOwner(actor),
        },
      ];
    });
  },
  lootTokens: async (tokenIds: readonly string[]) => {
    let count = 0;
    for (const tokenId of tokenIds) {
      if (isGm.value && (await lootDesk.transferAll({ tokenId }, party))) count += 1;
    }
    return count;
  },
  sendEverything: (actorId: string) =>
    isGm.value ? lootDesk.transferAll(party, { actorId }) : Promise.resolve(false),
});

// ---------------------------------------------------------------------------
// Trades between users
// ---------------------------------------------------------------------------
const tradeProvider = () => pluginManager.registry.getActorItems()?.trade ?? null;

/** The host keeps the trades of the table; `null` for everybody else. */
let tradeDesk: TradeDesk | null = null;

async function sendTradeAct(act: TradeAct): Promise<TradeNote | null | undefined> {
  const session = remotePlayerClient();
  if (session) return askHost<TradeNote>(session, { type: 'trade.act', act });
  return tradeDesk?.act(viewerUserId.value, act);
}

const trading = createTrading({
  send: sendTradeAct,
  notify: ({ key, params }) => notify(t(`game.trade.note.${key}`, params), TRADE_NOTE_TONES[key]),
  onRequested: (trader) => notify(t('game.trade.requesting', { trader }), 'info'),
});

watch(trading.asked, (request, previous) => {
  if (previous) void floatingWindows.close(tradeRequestWindowId(previous), { force: true });
  if (!request) return;
  openTradeRequestWindow(
    floatingWindows,
    { request, locale: () => sheetLocale.value, onAnswer: trading.answer },
    { t },
  );
});

watch(
  () => trading.trade.value?.id,
  (id, previous) => {
    if (previous) void floatingWindows.close(tradeWindowId(previous), { force: true });
    if (!id) return;
    const own = (): ActorDocument | null => {
      void editorRevision.value;
      const party = trading.trade.value?.self;
      return (party && holderOfParty(party)?.read()) ?? null;
    };
    openTradeWindow(
      floatingWindows,
      {
        trading,
        self: () => own() ?? { id: '', name: '', img: null },
        goods: () => {
          const actor = own();
          return (actor && tradeProvider()?.goods(actor)) ?? [];
        },
        locale: () => sheetLocale.value,
      },
      { t },
    );
  },
);

watch([lobbyPlayers, actorsList, worldUsersList, editorRevision], () => tradeDesk?.refresh());
watch(clientLinkState, (state) => {
  if (state === 'connected') void trading.reconnected();
});

const holderOfParty = ({ actorId, tokenId }: TradeParty): ItemHolder | null =>
  tokenId ? tokenHolder(tokenId) : actorId ? actorHolder(actorId) : null;

const tradeUsers = (): TradeUser[] =>
  lobbyPlayers.value.map(({ userId, name, role, online, characterId }) => ({
    id: userId,
    name,
    isGm: role === USER_ROLES.GM,
    online,
    characterId: characterId ?? null,
  }));

const userOwns = (user: Pick<TradeUser, 'id' | 'isGm'>, actor: ActorDocument): boolean =>
  user.isGm ||
  resolveOwnership(actor.ownership, { id: user.id, role: USER_ROLES.PLAYER }) >=
    OWNERSHIP_LEVELS.OWNER;

function createTradeDesk(host: HostSessionController): TradeDesk {
  const user = (id: string): TradeUser | undefined => tradeUsers().find((u) => u.id === id);
  return new TradeDesk({
    provider: tradeProvider,
    locale: () => sheetLocale.value,
    users: tradeUsers,
    holder: holderOfParty,
    owns: (userId, actor) => userOwns({ id: userId, isGm: user(userId)?.isGm === true }, actor),
    nameFor: (userId, holder) => {
      const actor = holder.read();
      if (!actor) return '';
      const viewer = { id: userId, role: USER_ROLES.PLAYER };
      const knows =
        user(userId)?.isGm || resolveOwnership(actor.ownership, viewer) >= OWNERSHIP_LEVELS.LIMITED;
      if (knows) return actor.name;
      return publicNameOf(holder);
    },
    inReach: tradersInReach,
    send: (userId, event) => {
      if (userId === viewerUserId.value) trading.receive(event);
      else host.state.sendTradeEvent(userId, event);
    },
    changed: holderChanged,
    concluded: tellOfTrade,
  });
}

/** Both reach the token of the other one on the scene that is played, or on the one of the GM. */
function tradersInReach(a: ItemHolder, b: ItemHolder): boolean {
  const provider = tradeProvider();
  const shown = currentSceneRef.value?.id;
  return storedScenes().some((scene) => {
    if (!scene.active && scene.id !== shown) return false;
    const { grid, tokens } = scene;
    if (grid.type !== 'square') return true;
    const spaceOf = (tok: TokenDocument): CuboidBounds => ({
      ...mechanicalTokenBounds(tok.x, tok.y, tok.width, tok.height, grid),
      elevation: tok.elevation,
      depth: tok.depth,
    });
    const tokensOf = ({ id }: ItemHolder): TokenDocument[] =>
      tokens.filter((tok) => (tok.actorLink ? tok.actorId === id : id === `token:${tok.id}`));
    const reachOf = (holder: ItemHolder, tok: TokenDocument): number => {
      const actor = holder.read();
      return (actor && provider?.reach(actor, tok)) ?? 0;
    };
    return tokensOf(a).some((mine) =>
      tokensOf(b).some((theirs) => {
        const distance = measureCuboidDistance(spaceOf(mine), spaceOf(theirs), grid);
        return reachOf(a, mine) >= distance && reachOf(b, theirs) >= distance;
      }),
    );
  });
}

/** Token of a trader on the scene that is played. */
function playedTokenOf({ id }: ItemHolder): TokenDocument | undefined {
  const tokens = storedScenes().find((scene) => scene.active)?.tokens ?? [];
  return tokens.find((tok) => (tok.actorLink ? tok.actorId === id : id === `token:${tok.id}`));
}

/** What everybody at the table may call the creature: the name of its token. */
function publicNameOf(holder: ItemHolder): string {
  const { tokenId } = partyOf(holder);
  const token = tokenId ? tokenOnAnyScene(tokenId) : playedTokenOf(holder);
  const actor = holder.read();
  return token?.name || actor?.prototypeToken.name || actor?.name || '';
}

/** Handing things over takes actions in an encounter: the table reads about it. */
function tellOfTrade({ initiator, giver, receiver, good }: TradeResult): void {
  const { actorId, tokenId } = partyOf(initiator.holder);
  const isFighting = combatCtrl
    .listCombats()
    .some(
      (combat) =>
        combat.started &&
        combat.combatants.some((c) => (tokenId ? c.tokenId === tokenId : c.actorId === actorId)),
    );
  if (!isFighting) return;
  const alias = publicNameOf(giver.holder);
  const card = tradeProvider()?.card(
    { giver: alias, receiver: publicNameOf(receiver.holder), ...(good ? { good } : {}) },
    sheetLocale.value,
  );
  if (!card) return;
  const token = playedTokenOf(giver.holder);
  const user = tradeUsers().find((u) => u.id === giver.userId);
  chatCtrl.postCard(card, {
    author: {
      id: giver.userId,
      name: user?.name ?? '',
      role: user?.isGm ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
    speaker: {
      scene: token ? (sceneWithToken(token.id)?.id ?? null) : null,
      actor: giver.holder.read()?.id ?? null,
      token: token?.id ?? null,
      alias,
    },
  });
  refreshWorkspaceState();
}

/** Offers a thing to somebody else's creature: a trade, or a present with Shift. */
async function offerItem(
  giver: ItemHolder,
  item: ItemDocument,
  trader: { party: TradeParty; actor: ActorDocument | null; name: string },
  gift: boolean,
): Promise<void> {
  const self = giver.read();
  const provider = tradeProvider();
  const isPossible =
    self &&
    provider &&
    networkConnected.value &&
    isGear(item) &&
    ownsHolder(giver) &&
    // Whoever cannot be seen here is known to the host
    (!trader.actor || provider.relation(self, trader.actor));
  if (!isPossible) {
    notify(t('docs.hotbar.noRights'), 'warning');
    return;
  }
  const answer = gift ? await askQuantity(item, giver, trader.name, { gift: true }) : {};
  if (!answer) return;
  await trading.request(
    {
      self: partyOf(giver),
      trader: trader.party,
      itemId: item.id,
      ...(gift ? { gift: answer.quantity ?? 1 } : {}),
    },
    trader.name,
  );
}

/** Offers a thing dropped on somebody else's token to its owner; `false` when the payload is no thing. */
function offerToToken(payload: DelveDragPayload, token: TokenDocument, gift: boolean): boolean {
  const isThing =
    payload.kind === 'Item' || (payload.kind === 'SystemAction' && payload.actionKind === 'item');
  const giver = isThing ? giverOfPayload(payload as SheetDropPayload) : null;
  const item = thingOf(giver, payload.itemId || payload.id);
  if (!giver || !item || !isGear(item)) return false;
  const holder = tokenHolder(token.id);
  if (holder && isOpenHolder(holder) && mayTakeFrom(giver)) {
    if (holder.id !== giver.id) void handOver(giver, item, holder, token.name);
    return true;
  }
  const actor = holder?.read() ?? null;
  void offerItem(giver, item, { party: { tokenId: token.id }, actor, name: token.name }, gift);
  return true;
}

/** Whether the viewer's creature can trade with this one, and somebody is there to answer. */
function canTradeWith(self: ActorDocument, trader: ActorDocument): boolean {
  return (
    self.id !== trader.id &&
    ownsActor(self) &&
    Boolean(tradeProvider()?.relation(self, trader)) &&
    tradeUsers().some((u) => u.online && u.id !== viewerUserId.value && userOwns(u, trader))
  );
}

/** Menu of an actor in the sidebar: Activate Party (GM) and "Request Trade" (`ActorDirectoryPF2e`). */
function actorMenu(actorId: string): readonly MenuEntry[] {
  const entries: MenuEntry[] = [];
  const trader = actorsList.value.find((a) => a.id === actorId);
  if (!trader) return entries;

  if (isGm.value && trader.type === 'party' && trader.id !== partyActor.value?.id) {
    entries.push({
      id: 'activate-party',
      label: t('docs.directory.activateParty'),
      icon: 'star',
      onSelect: () => activateParty(trader.id),
    });
  }

  const engine = engineRef.value;
  if (!networkConnected.value || trading.isBusy.value) return entries;
  const selected = (engine?.tokens.getSelectedIds() ?? []).flatMap(
    (id) => engine?.tokens.getToken(id) ?? [],
  );
  if (selected.some((tok) => tok.actorId === actorId)) return entries;
  const ownId =
    selectedCharacterId.value ??
    worldUsersList.value.find((u) => u.id === viewerUserId.value)?.characterId;
  // One selected token stands for the user, their own character otherwise
  const holder =
    selected.length === 1 ? tokenHolder(selected[0]!.id) : ownId ? actorHolder(ownId) : null;
  const self = holder?.read() ?? null;
  const isPossible = self
    ? canTradeWith(self, trader)
    : actorsList.value.some((actor) => canTradeWith(actor, trader));
  if (!isPossible) return entries;
  entries.push({
    id: 'trade',
    label: t('game.trade.menu'),
    icon: 'arrow-left-right',
    onSelect: () => {
      if (holder && self) {
        void trading.request({ self: partyOf(holder), trader: { actorId } }, trader.name);
      } else {
        notify(t('game.trade.selectToken'), 'warning');
      }
    },
  });
  return entries;
}

/** Item behind a dragged card: from the world, an actor, the card itself or the compendium. */
async function itemOfPayload(payload: DelveDragPayload): Promise<ItemDocument | null> {
  const holder = giverOfPayload(payload as SheetDropPayload);
  const own = thingOf(holder, payload.itemId || payload.id);
  const world = own ?? itemsList.value.find((it) => it.id === payload.id);
  if (world) return world;
  if (payload.rawDocument) {
    return createDocument('Item', payload.rawDocument as Partial<ItemDocument>);
  }
  if (payload.kind === 'Condition') return conditionOfPayload(payload);
  const browser = pluginManager.registry.getCompendiumBrowser();
  const found = await browser?.instantiateEntry?.(payload.id, sheetLocale.value);
  return found?.kind === 'Item' ? found.doc : null;
}

/** A condition from a palette or a text: the system knows it by its slug. */
function conditionOfPayload({ slug, id, name, conditionValue }: DelveDragPayload): ItemDocument {
  const value = typeof conditionValue === 'number' && conditionValue > 0 ? conditionValue : null;
  return createDocument('Item', {
    name,
    type: 'condition',
    system: {
      slug: (slug || id).trim().toLowerCase().replace(/\s+/g, '-'),
      value: { isValued: value !== null, value },
    },
  });
}

/** The item behind an answer on a sheet that cannot be edited. */
async function viewItemOfChoice(ref: string): Promise<void> {
  if (ref.startsWith('Item.')) {
    openItemSheet(ref.slice('Item.'.length));
    return;
  }
  const browser = pluginManager.registry.getCompendiumBrowser();
  const found = await browser?.instantiateEntry?.(ref, sheetLocale.value);
  if (found?.kind !== 'Item') return;
  const { doc } = found;
  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: {
        ...buildItemSheetContext(doc.id),
        getDocument: () => pluginManager.registry.runPrepareItemData(doc, null),
        getRawDocument: () => doc,
        permission: OWNERSHIP_LEVELS.OBSERVER,
        editable: false,
        isLimited: false,
      } as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: `entry:${ref}`,
      documentName: doc.name,
      documentType: 'Item',
      subtype: doc.type,
    },
    { t },
  );
}

async function dropOnItemQuestion(
  open: OpenItemQuestion,
  payload: DelveDragPayload | null,
): Promise<void> {
  const item = payload && (await itemOfPayload(payload));
  if (item) open.answer({ kind: 'drop', item });
  else notify(t('game.itemChoice.onlyItem'), 'warning');
}

/** Conditions put on tokens by auras, so leaving an aura never clears the same condition from another source. */
const auraConditions = new Set<string>();

/** Applies the system's aura rules after tokens moved. Host only; the first call per scene changes nothing. */
/** Gives and takes items: on the actor of a linked token, in the delta of an unlinked one. */
function changeTokenItems(
  tokenId: string,
  add: readonly ItemDocument[],
  removeIds: readonly string[],
): void {
  const tok = tokenOnAnyScene(tokenId);
  if (!tok?.actorId) return;
  const actor = actorsList.value.find((a) => a.id === tok.actorId);
  const added = new Map(add.map((it) => [it.id, it]));
  const gone = new Set(removeIds.filter((id) => !added.has(id)));
  /** New versions stay where the old ones were. */
  const changed = (items: readonly ItemDocument[]): ItemDocument[] => {
    const known = new Set(items.map((it) => it.id));
    return [
      ...items.filter((it) => !gone.has(it.id)).map((it) => added.get(it.id) ?? it),
      ...add.filter((it) => !known.has(it.id)),
    ];
  };
  if (tok.actorLink) {
    if (!actor) return;
    updateActorDoc(actor.id, { items: changed(actor.items) });
  } else {
    const delta: Record<string, unknown> = { ...tok.delta };
    const items = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
    const deleted = Array.isArray(delta.deletedItemIds) ? (delta.deletedItemIds as string[]) : [];
    const inherited = new Set(actor?.items.map((it) => it.id));
    const next = {
      ...delta,
      items: changed(items),
      deletedItemIds: [...new Set([...deleted, ...gone])].filter(
        (id) => inherited.has(id) && !added.has(id),
      ),
    };
    updateTokenDelta(tok.id, { delta: next });
    const holder = tokenHolder(tok.id);
    if (holder) void actorItems.refresh(holder);
  }
  syncTokenResourcesForToken(tok.id);
}

/** Only the GM's machine measures time; the players get the result. */
const keepsTime = (): boolean => isGm.value && props.mode !== 'player' && !remotePlayerClient();

/** The encounter as the rules see it; read by every preparation of an actor, so it is made once a change. */
let encounterView: { readonly key: string; readonly view: EncounterView | null } | null = null;
let encounterThreat: string | null = null;

function viewEncounter(): EncounterView | null {
  const combat = combatCtrl.getActiveCombat();
  if (!combat?.started || combat.turn === null) return null;
  return {
    turn: combat.turn,
    round: combat.round,
    threat: encounterThreat,
    combatants: combat.combatants.map((c) => {
      const groupToks = anySceneTokensOfCombatant(c);
      return {
        tokenId: c.tokenId,
        ...(groupToks.length > 1 ? { tokenIds: groupToks.map((t) => t.id) } : {}),
        actorId: c.actorId,
        linked: (c.tokenId ? tokenOnAnyScene(c.tokenId)?.actorLink : undefined) ?? true,
        initiative: c.initiative,
        statistic: c.initiativeStatistic,
      };
    }),
  };
}

function encounterNow(): EncounterView | null {
  const key = `${combatCtrl.version}:${editorRevision.value}`;
  if (encounterView?.key !== key) encounterView = { key, view: viewEncounter() };
  return encounterView.view;
}

const gameClock = (): GameClock => ({ worldTime: worldTimeSec.value, combat: encounterNow() });

/** Starts, ends and removes effects with a duration on every actor and unlinked token of the world. */
function trackEffects(endedEncounter: CombatDocument | null = null): void {
  const automation = pluginManager.registry.getCombatAutomation();
  if (!automation?.trackEffects || !keepsTime()) return;
  const clock = gameClock();
  const fought = new Set(
    endedEncounter?.combatants.flatMap((c) => [
      ...anySceneTokensOfCombatant(c).map((t) => t.id),
      ...(c.tokenId ? [c.tokenId] : []),
      ...(c.actorId ? [c.actorId] : []),
    ]),
  );
  const hasEffects = (items: readonly ItemDocument[]): boolean =>
    items.some((it) => it.type === 'effect' || it.type === 'affliction');
  let onScene = false;

  const track = (id: string, token: TokenDocument | null, source: ActorDocument | null): void => {
    if (!source) return;
    const result = automation.trackEffects!({
      actor: source,
      token,
      conditions: [
        ...(token?.statusEffects ?? []),
        ...conditionRecordToStatusEffects(
          source.system.conditions as Record<string, unknown> | undefined,
          source.items,
        ),
      ].map((entry) => entry.split(':')[0] ?? entry),
      clock: { ...clock, encounterEnded: fought.has(id) || fought.has(source.id) },
      getSetting: (key) => getSystemSetting(key),
      locale: sheetLocale.value,
    });
    if (!result) return;
    if (result.items.length + result.removeItemIds.length > 0) {
      changeTokenItems(id, result.items, result.removeItemIds);
    }
    postEffectRolls(result.rolls ?? [], source, token);
    for (const card of result.cards ?? []) {
      handleSheetChatCard(
        {
          ...card,
          speakerAlias: token?.name || source.name,
          speakerTokenId: token?.id,
          ...(actsInSecret(token?.id) ? { rollMode: 'gmroll' } : {}),
        },
        source.id,
      );
    }
    const target = tokenOnAnyScene(id);
    if (target && result.endConditions.length > 0) {
      checkWorld.setConditions(
        target,
        Object.fromEntries(result.endConditions.map((slug) => [slug, null])),
      );
    }
    onScene ||= onCanvas(id);
  };

  const tokens = new Map(
    [
      ...storedScenes().flatMap((sc) => sc.tokens),
      ...(engineRef.value?.tokens.getAllTokens() ?? []),
    ].map((tok) => [tok.id, tok]),
  );
  const linked = new Map(
    [...tokens.values()].flatMap((tok) =>
      tok.actorLink && tok.actorId ? [[tok.actorId, tok]] : [],
    ),
  );
  for (const { id, items } of actorsList.value) {
    if (!hasEffects(items)) continue;
    const token = linked.get(id) ?? null;
    const source = actorsList.value.find((a) => a.id === id) ?? null;
    track(token?.id ?? `${ACTOR_HUD_PREFIX}${id}`, token, source);
  }
  for (const tok of tokens.values()) {
    if (tok.actorLink || !tok.actorId) continue;
    const base = actorsList.value.find((a) => a.id === tok.actorId);
    const own = Array.isArray(tok.delta?.items) ? (tok.delta.items as ItemDocument[]) : [];
    if (base && (hasEffects(own) || hasEffects(base.items))) {
      track(tok.id, tok, checkWorld.sourceOfToken(tok));
    }
  }
  if (!onScene) return;
  commitSceneMutation(t('game.history.objectEdit'), 'sync:effects');
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

let trackingQueued = false;
/** After a change of items or conditions: once for everything that changes in one go. */
function queueEffectTracking(): void {
  if (trackingQueued || !keepsTime()) return;
  trackingQueued = true;
  queueMicrotask(() => {
    trackingQueued = false;
    trackEffects();
  });
}

let auraTimer: ReturnType<typeof setTimeout> | undefined;
let isApplyingAuras = false;
/** Rounds of auras that followed from the effects of auras alone. */
let auraRounds = 0;
const MAX_AURA_ROUNDS = 5;
/**
 * After a change of an actor an aura may be new, gone or meant for others (`checkAreaEffects`). What auras
 * give can carry auras too: they settle in a few rounds, and those that switch each other off are stopped.
 */
function queueAuraAutomation(): void {
  if (!isGm.value) return;
  auraRounds = isApplyingAuras ? auraRounds + 1 : 0;
  if (auraRounds >= MAX_AURA_ROUNDS) return;
  clearTimeout(auraTimer);
  auraTimer = setTimeout(() => runAuraAutomation(), 50);
}

function runAuraAutomation(event?: AuraAutomationInput['event']): void {
  const engine = engineRef.value;
  const scene = currentSceneRef.value;
  const provider = pluginManager.registry.getCombatAutomation();
  if (!isGm.value || remotePlayerClient() || !engine || !scene || !provider?.evaluateAuras) return;
  const actions = provider.evaluateAuras({
    sceneId: scene.id,
    tokens: engine.tokens.getAllTokens(),
    getActor: getEffectiveActorForToken,
    isInside: (source, target, aura) => engine.isTokenInAura(source, target, aura),
    gridSize: scene.grid.size,
    gridDistance: scene.grid.distance,
    event,
    locale: sheetLocale.value,
    // The effects of an aura may have to be read from the compendium first
    onReady: () => {
      if (currentSceneRef.value?.id === scene.id) runAuraAutomation(event);
    },
  });
  let itemsChanged = false;
  isApplyingAuras = true;
  try {
    for (const a of actions) {
      if (a.addItems || a.removeItemIds) {
        changeTokenItems(a.targetTokenId, a.addItems ?? [], a.removeItemIds ?? []);
        itemsChanged = true;
        continue;
      }
      const key = `${a.targetTokenId}|${a.effectSlug}`;
      const target = engine.tokens.getToken(a.targetTokenId);
      if (!target || !pluginManager.registry.getConditionVisual(a.effectSlug)) continue;
      if (a.kind === 'apply') {
        const present = target.statusEffects.some((s) => s.split(':')[0] === a.effectSlug);
        if (present && a.value === undefined) continue;
        if (!present) auraConditions.add(key);
        applyConditionMutationToToken(a.targetTokenId, a.effectSlug, a.value ?? true);
      } else if (a.kind === 'remove' && auraConditions.delete(key)) {
        applyConditionMutationToToken(a.targetTokenId, a.effectSlug, null);
      }
    }
    if (itemsChanged) {
      commitSceneMutation(t('game.hud.actionsTitle'));
      editorRevision.value += 1;
      syncSelectedTokenHud();
    }
  } finally {
    isApplyingAuras = false;
  }
}

let tokenTextScene: string | null = null;
const tokenTextStates = new Map<string, TokenTextState>();
let applyingDamage = false;

/** Hit Point changes made inside are damage or healing: everyone sees the number, also over an NPC. */
function asDamage<T>(change: () => T): T {
  const outer = applyingDamage;
  applyingDamage = true;
  try {
    return change();
  } finally {
    applyingDamage = outer;
  }
}

const conditionLabel = (slug: string): string => {
  const visual = pluginManager.registry.getConditionVisual(slug);
  return (sheetLocale.value === 'ru' ? visual?.labelRu : visual?.labelEn) ?? slug;
};

function showTokenTexts(tokenId: string, entries: readonly TokenTextEntry[]): void {
  for (const entry of entries) {
    const { text, style } = describeTokenText(entry, conditionLabel);
    engineRef.value?.showFloatyText(tokenId, text, style);
  }
}

/** Shows what has changed on a token since the last look, here and to the players who see it. */
function announceTokenChanges(
  tok: TokenDocument,
  actor: ActorDocument | null,
  hp: TokenHpSnapshot,
): void {
  const scene = currentSceneRef.value;
  // The players are told by the host
  if (!scene || !isGm.value || remotePlayerClient()) return;
  if (tokenTextScene !== scene.id) tokenTextStates.clear();
  tokenTextScene = scene.id;
  const state = readTokenTextState(tok, actor, hp, {
    isCondition: (slug) => pluginManager.registry.getConditionVisual(slug) !== undefined,
    isAuraCondition: (slug) => auraConditions.has(`${tok.id}|${slug}`),
  });
  const before = tokenTextStates.get(tok.id);
  tokenTextStates.set(tok.id, state);
  if (!before) return;
  const playerOwned = actor !== null && checkWorld.hasPlayerOwner(actor);
  const first = engineRef.value?.tokens
    .getAllTokens()
    .find((other) => other.actorLink && other.actorId === tok.actorId);
  const changes = tokenTextChanges(before, state, {
    damaged: applyingDamage,
    playerOwned,
    inCombat: Boolean(combatCtrl.getActiveCombat()?.started),
    showEffects: !tok.actorLink || !first || first.id === tok.id,
  });
  if (changes.length === 0) return;
  showTokenTexts(
    tok.id,
    changes.map((change) => change.entry),
  );
  const secret = (key: string): boolean => !playerOwned && getSystemSetting(key) === true;
  const forPlayers = changes.filter(
    ({ entry, unidentified }) =>
      !unidentified &&
      !(entry.kind === 'hp' && secret('metagameSecretDamage')) &&
      !(entry.kind === 'effect' && entry.slug && secret('metagameSecretCondition')),
  );
  hostSessionRef.value?.state.announceTokenTexts({
    sceneId: scene.id,
    tokenId: tok.id,
    entries: forPlayers.map((change) => change.entry),
  });
}

function syncTokenResourcesForToken(tokenId: string, flash: 'damage' | 'heal' | null = null): void {
  const engine = engineRef.value;
  if (!engine) return;
  const tok = engine.tokens.getToken(tokenId);
  if (!tok) return;
  const actor = getEffectiveActorForToken(tok);
  const hp = resolveTokenHpState(tok, actor);
  announceTokenChanges(tok, actor, hp);
  const syncProvider = pluginManager.registry.getTokenSyncProvider();
  engine.syncTokenResourceBars(
    tokenId,
    buildTokenResourceBars(tok, hp, actor, syncProvider?.readBarAttribute?.bind(syncProvider)),
    flash,
  );

  // Sync non-condition active Effects, Afflictions, and Rule Element `TokenEffectIcon` badges onto the token!
  const extraIcons: TokenExtraEffectIcon[] = [];
  // A condition is named in the language of the viewer
  const nameOfIcon = (status: string | undefined, label: string | undefined): string | undefined =>
    conditionVisuals.value.some((c) => c.slug === status) ? conditionLabel(status!) : label;
  const seesInside = isGm.value || (actor !== null && accessTo(actor) >= OWNERSHIP_LEVELS.OBSERVER);
  if (actor) {
    const seen = new Set<string>();
    for (const it of actor.items) {
      if (it.type !== 'effect' && it.type !== 'affliction') continue;
      const sys = it.system as Record<string, unknown>;
      if (sys.unidentified === true && !isGm.value) continue;
      const key = `item:${it.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const badgeVal =
        typeof (sys.badge as { value?: unknown } | undefined)?.value === 'number'
          ? String((sys.badge as { value: number }).value)
          : it.type === 'affliction'
            ? String((sys.status as { stage?: number } | undefined)?.stage ?? 1)
            : null;
      extraIcons.push({
        slug: key,
        name: it.name,
        // Without a picture of its own an effect gets that of its kind
        img:
          (isAssetSrc(it.img) ? resolveMediaUrl(it.img) : resolveEntityIcon(it.img, it.type)) ?? '',
        badge: badgeVal,
      });
    }
    const derivedIcons = (
      actor.system.derived as
        | {
            tokenOverrides?: {
              effectIcons?: (Partial<ShownTokenIcon> & Pick<ShownTokenIcon, 'img'>)[];
            };
          }
        | undefined
    )?.tokenOverrides?.effectIcons;
    if (seesInside && Array.isArray(derivedIcons)) {
      for (let idx = 0; idx < derivedIcons.length; idx++) {
        const entry = derivedIcons[idx]!;
        const slug = `re:${entry.slug || idx}`;
        if (seen.has(slug)) continue;
        seen.add(slug);
        const img = isAssetSrc(entry.img)
          ? resolveMediaUrl(entry.img)
          : (resolveEntityIcon(entry.img, 'effect') ?? '');
        const { status = entry.slug, label: name, badge } = entry;
        extraIcons.push({ slug, name: nameOfIcon(status, name), img, badge, status });
      }
    }
  }
  if (!seesInside) {
    // The insides of the actor stay with the host: the token brings the icons that come from them
    for (const { slug, img, label, badge, status = slug } of shownIconsOf(tok)) {
      const icon = { name: nameOfIcon(status, label), img: resolveMediaUrl(img), badge, status };
      extraIcons.push({ slug: `re:${slug}`, ...icon });
    }
  }
  engine.setTokenExtraEffects(tokenId, extraIcons);
}

function syncAllTokenResourceBars(): void {
  const engine = engineRef.value;
  if (!engine) return;
  syncOwnerTokenIdsToEngine();
  for (const tok of engine.tokens.getAllTokens()) {
    syncTokenResourcesForToken(tok.id);
  }
}

const ACTOR_HUD_PREFIX = 'actor:';

/**
 * Token document behind a HUD. `actor:<id>` stands for an actor without a token on this scene: a linked
 * stand-in document, so every HUD control works on the actor itself.
 */
function hudTokenDocument(id: string): TokenDocument | null {
  const tok = engineRef.value?.tokens.getToken(id);
  if (tok) return tok;
  if (!id.startsWith(ACTOR_HUD_PREFIX)) return null;
  const actor = actorsList.value.find((a) => a.id === id.slice(ACTOR_HUD_PREFIX.length));
  if (!actor) return null;
  const proto = effectivePrototype(actor);
  return createDocument('Token', {
    id,
    actorId: actor.id,
    actorLink: true,
    name: actor.name,
    disposition: proto.disposition,
    width: proto.width,
    height: proto.height,
    texture: { ...proto.texture, src: proto.texture.src || actor.img || '' },
    statusEffects: conditionRecordToStatusEffects(
      actor.system.conditions as Record<string, unknown> | undefined,
      actor.items,
    ),
  });
}

function buildTokenHudSnapshotForId(tokenId: string): TokenHudSnapshot | null {
  const engine = engineRef.value;
  if (!engine) return null;
  const state = engine.tokens.getVisualState(tokenId);
  const tok = state?.document ?? hudTokenDocument(tokenId);
  if (!tok) return null;
  const actor = getEffectiveActorForToken(tok);
  const hp = resolveTokenHpState(tok, actor);
  const inCombat = Boolean(
    activeCombat.value?.combatants.some((c) =>
      combatantMatchesToken(c, tok, currentSceneRef.value?.id),
    ),
  );
  const userRole = isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER;
  const canConfigure =
    isGm.value ||
    (canEditTokenDocument(tok) &&
      worldSettings.hasPermission({ id: viewerUserId.value, role: userRole }, 'tokenConfigure'));
  const partyClownCar: 'deposit' | 'retrieve' | null = (() => {
    if (actor?.type !== 'party') return null;
    const details = actor.system.details as { memberIds?: unknown } | undefined;
    const memberIds = Array.isArray(details?.memberIds) ? (details.memberIds as string[]) : [];
    const present = findPartyMemberTokens(engine.tokens.getAllTokens(), memberIds);
    return present.length > 0 ? 'retrieve' : 'deposit';
  })();
  return {
    document: tok,
    actorType: actor?.type,
    bars: resolveTokenHudBars(
      tok,
      hp,
      actor,
      (a, attribute) =>
        pluginManager.registry.getTokenSyncProvider()?.readBarAttribute?.(a, attribute) ?? null,
    ),
    hpCurrent: hp.current,
    hpMax: hp.max,
    hpTemp: hp.temp,
    shieldCurrent: hp.shieldCurrent,
    shieldMax: hp.shieldMax,
    targeted: engine.tokens.getTargetsForUser(viewerUserId.value).includes(tok.id),
    inCombat,
    canEdit: canEditTokenDocument(tok),
    canConfigure,
    canOpenSheet: canViewTokenSheet(tok),
    selectedCount: Math.max(1, engine.tokens.getSelectedIds().length),
    partyClownCar,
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

// ---------------------------------------------------------------------------
// PF2e HUD: Persistent HUD actor, Token HUD (left click), tooltip, effects panel
// ---------------------------------------------------------------------------
/** Actors a HUD can show: owned, and not a loot pile or a party (`isValidActor`). */
function isHudToken(tok: TokenDocument | null): tok is TokenDocument {
  if (!tok || !canEditTokenDocument(tok)) return false;
  const actor = actorsList.value.find((a) => a.id === tok.actorId);
  return Boolean(actor && actor.type !== 'loot' && actor.type !== 'party');
}

function hudTokenIdForActor(actorId: string): string {
  const tok = engineRef.value?.tokens
    .getAllTokens()
    .find((tk) => tk.actorId === actorId && tk.actorLink);
  return tok?.id ?? `${ACTOR_HUD_PREFIX}${actorId}`;
}

const persistentHudTokenId = computed<string | null>(() => {
  void editorRevision.value;
  void actorsList.value;
  void selectedTokenHud.value;
  const engine = engineRef.value;
  const { persistentDisplay, persistentSelection } = hudSettings.value;
  if (!engine || !props.showActionHud || persistentDisplay === 'disabled') return null;
  let id: string | null;
  if (persistentSelection === 'combat') {
    const combat = activeCombat.value;
    id =
      combat?.started && combat.turn !== null
        ? (combat.combatants[combat.turn]?.tokenId ?? null)
        : null;
  } else if (persistentSelection === 'select') {
    const selected = engine.tokens.getSelectedIds();
    id = selected.length === 1 ? selected[0]! : chosenHudTokenId.value;
  } else {
    const { savedActorId, savedTokenId } = hudWorld.value;
    id = savedTokenId ?? (savedActorId ? hudTokenIdForActor(savedActorId) : null);
  }
  return id && isHudToken(hudTokenDocument(id)) ? id : null;
});

const persistentHudSnapshot = computed<TokenHudSnapshot | null>(() => {
  void editorRevision.value;
  void actorsList.value;
  void selectedTokenHud.value;
  void installedPlugins.value;
  const id = persistentHudTokenId.value;
  return id ? buildTokenHudSnapshotForId(id) : null;
});

/** The empty Persistent HUD (owned actors, patch bar); `combat` mode has none, as in the module. */
const showEmptyHud = computed(
  () =>
    props.showActionHud &&
    hudSettings.value.persistentDisplay !== 'disabled' &&
    hudSettings.value.persistentSelection !== 'combat' &&
    !persistentHudSnapshot.value,
);

function setPersistentToken(tokenId: string): void {
  const tok = hudTokenDocument(tokenId);
  if (!isHudToken(tok)) return;
  if (hudSettings.value.persistentSelection === 'select') {
    chosenHudTokenId.value = tokenId;
    return;
  }
  updateHudWorld({
    savedActorId: tok.actorLink ? tok.actorId : null,
    savedTokenId: tok.actorLink ? null : tok.id,
  });
  if (clickedHudTokenId.value === tokenId) clickedHudTokenId.value = null;
}

function singleSelectedHudToken(): string | null {
  const selected = engineRef.value?.tokens.getSelectedIds() ?? [];
  if (selected.length === 1 && isHudToken(hudTokenDocument(selected[0]!))) return selected[0]!;
  notify(t('game.ownedActors.selectOne'), 'warning');
  return null;
}

/** Grows with every press of the "filter" hotkey; the open sidebar answers. */
const hudFilterSignal = ref(0);

function handleSetPersistentActor(): void {
  const id = singleSelectedHudToken();
  if (id) setPersistentToken(id);
}

function handleUnsetPersistentActor(): void {
  updateHudWorld({ savedActorId: null, savedTokenId: null });
}

/** Tokens on this scene that belong to the persistent actor. */
function persistentActiveTokenIds(): string[] {
  const hud = persistentHudSnapshot.value;
  if (!hud) return [];
  if (!hud.document.actorLink) return [hud.document.id];
  return activeTokenIds(hud.document.actorId);
}

function activeTokenIds(actorId: string | null): string[] {
  if (!actorId) return [];
  return (engineRef.value?.tokens.getAllTokens() ?? [])
    .filter((tk) => tk.actorId === actorId)
    .map((tk) => tk.id);
}

function isPersistentToken(tok: TokenDocument): boolean {
  const hud = persistentHudSnapshot.value;
  if (!hud) return false;
  return (
    hud.document.id === tok.id ||
    Boolean(tok.actorLink && hud.document.actorLink && hud.document.actorId === tok.actorId)
  );
}

function isTokenSheetOpen(tok: TokenDocument): boolean {
  return floatingWindows.stack.has(
    tok.actorLink ? `sheet:Actor:${tok.actorId}` : `sheet:Actor:token:${tok.id}`,
  );
}

function canOpenTokenHud(tokenId: string): boolean {
  if (!tokenHudEnabled(hudSettings.value)) return false;
  const tok = hudTokenDocument(tokenId);
  return isHudToken(tok) && !isPersistentToken(tok) && !isTokenSheetOpen(tok);
}

/** Any left press on the canvas closes the tooltip and the Token HUD (so a drag does as well). */
function handleCanvasPress(tokenId: string | null): void {
  hideTooltip();
  pressClosedTokenId = tokenId && clickedHudTokenId.value === tokenId ? tokenId : null;
  clickedHudTokenId.value = null;
  if (!tokenId) lastClickedTokenId = null;
}

/** A press on the canvas ends typing in the HUD; the left button closes its sidebar and goes on working. */
function onCanvasPointerDown(ev: PointerEvent): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (ev.button === 0) closeHudSidebar();
}

/** The wheel over a HUD panel that has nothing to scroll zooms the canvas below it. */
function onStageWheel(ev: WheelEvent): void {
  const canvas = canvasHost.value?.querySelector('canvas');
  if (!canvas || !isHudWheelFree(ev)) return;
  ev.preventDefault();
  canvas.dispatchEvent(new WheelEvent('wheel', ev));
}

function handleTokenClick(tokenId: string): void {
  const previous = lastClickedTokenId;
  lastClickedTokenId = tokenId;
  const tok = hudTokenDocument(tokenId);
  if (tok && isPersistentToken(tok)) {
    persistentHudFlash.value += 1;
    return;
  }
  const activation = hudSettings.value.tokenActivation;
  if (pressClosedTokenId === tokenId || activation === 'hover' || !canOpenTokenHud(tokenId)) return;
  if (activation === 'first' || previous === tokenId) clickedHudTokenId.value = tokenId;
}

function hideTooltip(): void {
  if (tooltipTimer) clearTimeout(tooltipTimer);
  tooltipTimer = null;
  tooltipTokenId.value = null;
}

useHudDragFade();

let hudModifierHeld = false;
function trackHudModifier(ev: PointerEvent): void {
  hudModifierHeld = ev.shiftKey || ev.ctrlKey || ev.metaKey;
}

function scheduleTooltip(tokenId: string | null): void {
  const wasOpen = tooltipTokenId.value !== null;
  hideTooltip();
  if (!tokenId || hudModifierHeld) return;
  const show = (): void => {
    tooltipTokenId.value = tokenId;
    engineRef.value?.setDistanceDisplayOptions({});
  };
  const delay = hudSettings.value.tooltipDelay;
  if (wasOpen || delay <= 0) show();
  else tooltipTimer = setTimeout(show, delay);
}

/** First source with exactly one other token wins (`TARGET_CHECKS`). */
function tooltipDistanceTarget(
  hoveredId: string,
): { target: TooltipTarget; tokenId: string } | null {
  const engine = engineRef.value;
  if (!engine) return null;
  const checks: Array<[TooltipTarget, () => string[]]> = [
    ['selected', () => (clickedHudTokenId.value ? [clickedHudTokenId.value] : [])],
    ['selected', () => engine.tokens.getSelectedIds()],
    ['targeted', () => engine.tokens.getTargetsForUser(viewerUserId.value)],
    ['persistent', persistentActiveTokenIds],
    ['character', () => activeTokenIds(selectedCharacterId.value)],
  ];
  for (const [target, list] of checks) {
    const ids = list();
    if (ids.length === 1 && ids[0] !== hoveredId) return { target, tokenId: ids[0]! };
  }
  return null;
}

const persistentHudAvatar = computed(() => {
  const actorId = persistentHudSnapshot.value?.document.actorId;
  return readAvatar(actorsList.value.find((a) => a.id === actorId));
});

const persistentHudModel = computed<TokenHudModel | null>(() => {
  void editorRevision.value;
  void actorsList.value;
  void installedPlugins.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return null;
  const actor = getEffectiveActorForToken(hud.document);
  if (!actor) return null;
  return buildHudModel(hud.document, actor);
});

const persistentHudPortrait = computed<string>(() => {
  void resolvedAssetUrls.value;
  const hud = persistentHudSnapshot.value;
  if (!hud) return '';
  const base = hud.document.actorId
    ? actorsList.value.find((a) => a.id === hud.document.actorId)
    : null;
  if (persistentHudAvatar.value) return resolveMediaUrl(persistentHudAvatar.value.src);
  const tokenImg = hud.document.texture.src;
  const preferToken = base?.type === 'npc' && hudSettings.value.tokenAvatar;
  const src = (preferToken && tokenImg) || base?.img || tokenImg;
  if (src) return resolveMediaUrl(src);
  return portraitFor(base?.id ?? hud.document.id, hud.document.name, base?.img ?? '');
});

const persistentHudVariants = computed<readonly TokenVariant[]>(() => {
  void editorRevision.value;
  void actorsList.value;
  const hud = persistentHudSnapshot.value;
  if (!hud || hud.document.id.startsWith(ACTOR_HUD_PREFIX)) return [];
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
  void selectedTokenHud.value;
  const id = tooltipTokenId.value;
  const engine = engineRef.value;
  if (!id || !engine || tokenHudTokenId.value === id || tokenActionHudId.value === id) return null;
  const tok = engine.tokens.getToken(id);
  // An unnamed token is one the GM keeps secret: players learn nothing by hovering it.
  if (!tok?.actorId || !tok.name || (tok.hidden && !isGm.value)) return null;
  const isOwner = canEditTokenDocument(tok);
  if (tok.disposition === 'secret' && !isOwner) return null;
  const hp = resolveTokenHpState(tok, getEffectiveActorForToken(tok));
  const target = tooltipDistanceTarget(id);
  const distance = target ? engine.measureTokenDistance(target.tokenId, id) : null;
  const gridUnits = currentSceneRef.value?.grid.units || 'ft';
  const label =
    distance === null
      ? null
      : formatHudDistance(distance, gridUnits, hudSettings.value.tooltipDistance);
  return {
    token: tok,
    hpCurrent: hp.current,
    hpMax: hp.max,
    hpTemp: hp.temp,
    isOwner,
    distance: target && label ? { target: target.target, ...label, gridUnits } : null,
    screenBounds: engine.getTokenScreenBounds(tok.id),
  };
});

/** Cursors of the others with their names, and where the scene lies on the screen. */
const namedCursors = computed<NamedCursor[]>(() =>
  remoteCursors.value.map((cursor) => ({
    ...cursor,
    name: dockPlayers.value.find((player) => player.id === cursor.userId)?.name ?? '',
  })),
);
const sceneOnScreen = computed(() => {
  void tokenHudCameraTick.value;
  void remoteCursors.value;
  const camera = engineRef.value?.camera;
  const { x, y } = camera?.worldToScreen(0, 0) ?? { x: 0, y: 0 };
  return { x, y, scale: camera?.getState().scale ?? 1 };
});

/** The arrow to a ping outside the view points from the part of the map that no panel covers. */
function keepPingsClearOfPanels(): void {
  const stage = canvasHost.value;
  if (!stage) return;
  const pane = stage.getBoundingClientRect();
  const panel = (selector: string) =>
    stage.parentElement?.querySelector(selector)?.getBoundingClientRect();
  engineRef.value?.setViewInsets({
    top: Math.max(
      0,
      ...['.game-topbar', '.params-bar'].map((bar) => (panel(bar)?.bottom ?? 0) - pane.top),
    ),
    left: Math.max(0, (panel('.layers-dock')?.right ?? pane.left) - pane.left),
    right: 0,
    bottom: Math.max(0, pane.bottom - (panel('.game-hotbar')?.top ?? pane.bottom)),
  });
}

const placedBubbles = computed<PlacedBubble[]>(() => {
  void tokenHudCameraTick.value;
  return activeBubbles.value.flatMap((bubble) => {
    const bounds = engineRef.value?.getTokenScreenBounds(bubble.tokenId);
    return bounds ? [{ bubble, x: bounds.x + bounds.width / 2, y: bounds.y }] : [];
  });
});

const showTooltipStatus = computed(() => {
  void worldSettings.revision.value;
  return hudSettings.value.tooltipStatus && worldSettings.healthStatus(sheetLocale.value).enabled;
});

/** Token HUD opened by a click, or by hovering when that activation is chosen. */
const tokenActionHudId = computed<string | null>(() => {
  void editorRevision.value;
  void actorsList.value;
  if (tokenHudTokenId.value) return null;
  const id =
    hudSettings.value.tokenActivation === 'hover' ? hoveredTokenId.value : clickedHudTokenId.value;
  return id && canOpenTokenHud(id) ? id : null;
});

const tokenActionHudData = computed<TokenActionHudData | null>(() => {
  void tokenHudCameraTick.value;
  void editorRevision.value;
  void actorsList.value;
  void installedPlugins.value;
  const id = tokenActionHudId.value;
  const hud = id ? buildTokenHudSnapshotForId(id) : null;
  if (!hud?.screenBounds) return null;
  const actor = getEffectiveActorForToken(hud.document);
  return {
    token: hud.document,
    portrait: '',
    hpCurrent: hud.hpCurrent,
    hpMax: hud.hpMax,
    hpTemp: hud.hpTemp,
    shieldCurrent: hud.shieldCurrent,
    shieldMax: hud.shieldMax,
    isOwner: hud.canEdit,
    model: buildHudModel(hud.document, actor),
    screenBounds: hud.screenBounds,
  };
});

/** Effects panel: the first controlled token, otherwise the user's character. */
const effectsPanelData = computed(() => {
  void editorRevision.value;
  void actorsList.value;
  void installedPlugins.value;
  if (!hudSettings.value.showEffectPanel) return null;
  const id =
    selectedTokenHud.value?.document.id ??
    (selectedCharacterId.value ? hudTokenIdForActor(selectedCharacterId.value) : null);
  const hud = id ? buildTokenHudSnapshotForId(id) : null;
  if (!hud?.canEdit) return null;
  const actor = getEffectiveActorForToken(hud.document);
  const model = buildHudModel(hud.document, actor);
  const ru = sheetLocale.value === 'ru';
  const conditions: EffectsPanelCondition[] = [];
  const effects = model?.activeEffects ?? [];
  // The system tells more about these than the token does
  const told = new Set(effects.flatMap((e) => (e.group === 'condition' ? [e.slug] : [])));
  for (const raw of hud.document.statusEffects) {
    const [slug = '', value] = raw.split(':');
    const spec = conditionVisuals.value.find((c) => c.slug === slug);
    if (!spec || told.has(slug)) continue;
    conditions.push({
      slug,
      label: ru ? spec.labelRu : spec.labelEn,
      img: spec.img,
      value: Number(value) > 0 ? Number(value) : null,
      valued: spec.valued,
      description: (ru ? spec.descriptionRu : spec.descriptionEn) ?? '',
      remaining: model?.conditionDurations?.[slug],
    });
  }
  return {
    tokenId: hud.document.id,
    name: hud.document.name,
    conditions,
    effects,
  };
});

/** Conditions that something keeps on the creature whose HUD is open: nobody can take them off. */
const openHudLockedStatuses = computed(() => {
  const hud = openTokenHudSnapshot.value;
  const model = hud && buildHudModel(hud.document, getEffectiveActorForToken(hud.document));
  return new Map(
    (model?.activeEffects ?? []).flatMap((e): [string, number | null][] =>
      e.group === 'condition' && e.locked && e.slug
        ? [[e.slug, e.badge ? Number(e.badge) : null]]
        : [],
    ),
  );
});

function handleEffectsPanelCondition(slug: string, action: 'increase' | 'decrease' | 'chat'): void {
  const data = effectsPanelData.value;
  const spec = conditionVisuals.value.find((c) => c.slug === slug);
  if (!data || !spec) return;
  if (action === 'increase') handleHudIncrementStatus(spec, data.tokenId);
  else if (action === 'decrease') handleHudDecrementStatus(spec, data.tokenId);
  else {
    const entry = data.conditions.find((c) => c.slug === slug)!;
    handleSheetChatCard({
      title: entry.value === null ? entry.label : `${entry.label} ${entry.value}`,
      img: entry.img,
      content: entry.description || entry.label,
      speakerAlias: data.name,
    });
  }
}

// --- Owned actors and the patch bar -----------------------------------------------------------------
/** The sidebar of a player is without the chests they only know from the map. */
const listedActors = computed(() => {
  const loot = lootProvider();
  const user = { id: viewerUserId.value, role: USER_ROLES.PLAYER };
  return isGm.value || !loot
    ? actorsList.value
    : actorsList.value.filter((a) => loot.isListed(a, resolveOwnership(a.ownership, user)));
});
const partyActor = computed(() => {
  const parties = actorsList.value.filter((a) => a.type === 'party');
  if (parties.length === 0) return null;
  const activeSetting = getSystemSetting<string>('activeParty');
  if (activeSetting) {
    const found = parties.find((a) => a.id === activeSetting);
    if (found) return found;
  }
  return (
    parties.find((a) => (a.system.details as { active?: unknown } | undefined)?.active === true) ??
    parties[0]!
  );
});

function activateParty(partyId: string): void {
  if (!isGm.value) return;
  const target = actorsList.value.find((a) => a.id === partyId && a.type === 'party');
  if (!target) return;
  setSystemSetting('activeParty', partyId);
  const now = Date.now();
  actorsList.value = actorsList.value.map((a) => {
    if (a.type !== 'party') return a;
    const details = (a.system.details ?? {}) as Record<string, unknown>;
    const nextActive = a.id === partyId;
    if (details.active === nextActive) return a;
    const updated: ActorDocument = {
      ...a,
      updatedAt: now,
      system: { ...a.system, details: { ...details, active: nextActive } },
    };
    hostSessionRef.value?.state.upsertDocument('Actor', updated);
    void localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Actor', updated);
    return updated;
  });
  editorRevision.value += 1;
}
const partyMembers = computed<ActorDocument[]>(() => {
  const details = partyActor.value?.system.details as { memberIds?: unknown } | undefined;
  const ids = Array.isArray(details?.memberIds) ? (details.memberIds as string[]) : [];
  const members = actorsList.value.filter((a) => ids.includes(a.id));
  // A world without a party actor: its player characters act as the party.
  return members.length > 0 ? members : actorsList.value.filter((a) => a.type === 'character');
});

const accessTo = (actor: ActorDocument): OwnershipLevel =>
  resolveOwnership(actor.ownership, { id: viewerUserId.value, role: USER_ROLES.PLAYER });

function ownsActor(actor: ActorDocument): boolean {
  return isGm.value || accessTo(actor) >= OWNERSHIP_LEVELS.OWNER;
}

/** Attack, damage and area of a card belong to the owner of its creature. */
function canUseCard(msg: ChatMessageDocument): boolean {
  if (isGm.value || msg.author === viewerUserId.value) return true;
  const actor = actorsList.value.find((a) => a.id === msg.speaker.actor);
  return actor !== undefined && ownsActor(actor);
}

/** How the check may be rolled again: only one's own, and by the owner of the creature. */
function rerollsOf(msg: ChatMessageDocument): readonly RerollResource[] | null {
  const mayTouch = isGm.value || msg.author === viewerUserId.value;
  const actor = actorsList.value.find((a) => a.id === msg.speaker.actor);
  const owns = isGm.value || (actor !== undefined && ownsActor(actor));
  return mayTouch && owns && isRerollable(msg) ? rerollResources(checkWorld, msg) : null;
}

function chatPortrait(msg: ChatMessageDocument): string | null {
  const tok = msg.speaker.token ? tokenOnAnyScene(msg.speaker.token) : null;
  const actor = actorsList.value.find((a) => a.id === (tok?.actorId ?? msg.speaker.actor));
  const src = tok?.texture.src || actor?.prototypeToken.texture.src || actor?.img;
  if (src)
    return (isAssetSrc(src) ? resolveMediaUrl(src) : (resolveEntityIcon(src) ?? src)) || null;
  return actor ? portraitFor(actor.id, actor.name, '') : null;
}

/** Token of the message that the viewer sees on the scene. */
function visibleSpeaker(msg: ChatMessageDocument): TokenDocument | null {
  const { token } = msg.speaker;
  const shown = engineRef.value?.tokens.getVisibleTokensSorted().find(({ id }) => id === token);
  return shown?.document ?? null;
}

function hoverSpeaker(msg: ChatMessageDocument, inside: boolean): void {
  const token = inside ? visibleSpeaker(msg) : null;
  const tokens = engineRef.value?.tokens;
  tokens?.setHoveredToken(token && !tokens.isSelected(token.id) ? token.id : null);
}

function findSpeaker(msg: ChatMessageDocument, keepSelected: boolean): void {
  const engine = engineRef.value;
  const token = visibleSpeaker(msg);
  if (!engine || !token || !canEditTokenDocument(token)) return;
  if (engine.tokens.isSelected(token.id)) engine.tokens.selectToken(token.id, true);
  else engine.tokens.selectToken(token.id, keepSelected);
  engine.flyToToken(token.id, Math.max(1, engine.camera.getState().scale));
}

const damageKinds = computed(() => {
  // The game system is loaded after the workspace
  void editorRevision.value;
  return damageKindsOf(pluginManager.registry.getCombatAutomation(), sheetLocale.value);
});

const chatContext = computed<ChatCardContext>(() => {
  void resolvedAssetUrls.value;
  void editorRevision.value;
  return {
    isGm: isGm.value,
    viewerId: viewerUserId.value,
    resolveEntityIcon,
    traitLabel,
    damageKinds: damageKinds.value,
    canUseCard,
    rerollsOf,
    hasSelection: () => (engineRef.value?.tokens.getSelectedIds().length ?? 0) > 0,
    blockingShields,
    hasTemplate: hasTemplateOf,
    initiativeOf: (msg) => initiativeToken(msg)?.name ?? null,
    onHover: hoverSpeaker,
    findSpeaker,
    portraitOf: chatPortrait,
    userOf: (id) =>
      worldUsersList.value.find((u) => u.id === id) ??
      (id === viewerUserId.value ? { name: viewerName.value, color: viewerColor.value } : null),
  };
});

/** Favourites are stored as HUD token ids: `actor:<id>`, or the id of an unlinked token. */
const ownedActorCards = computed<OwnedActorCard[]>(() => {
  void editorRevision.value;
  void resolvedAssetUrls.value;
  if (!showEmptyHud.value || !engineRef.value) return [];
  const favorites = hudWorld.value.favorites.filter((id) => isHudToken(hudTokenDocument(id)));
  const memberIds = new Set(partyMembers.value.map((a) => a.id));
  const rank = (a: ActorDocument): number =>
    a.id === selectedCharacterId.value
      ? 0
      : (memberIds.has(a.id) ? 0 : 2) + (a.type === 'npc' ? 2 : 1);
  const owned = (isGm.value ? partyMembers.value : actorsList.value.filter(ownsActor))
    .filter((a) => ['character', 'npc', 'familiar'].includes(a.type))
    .filter((a) => !favorites.includes(`${ACTOR_HUD_PREFIX}${a.id}`));
  const others = isGm.value ? owned : [...owned].sort((a, b) => rank(a) - rank(b));
  const ids = [...favorites, ...others.map((a) => `${ACTOR_HUD_PREFIX}${a.id}`)];
  return ids.slice(0, OWNED_ACTORS_LIMIT).flatMap((id): OwnedActorCard[] => {
    const tok = hudTokenDocument(id);
    const actor = getEffectiveActorForToken(tok);
    if (!tok || !actor) return [];
    const model = buildHudModel(tok, actor);
    const hp = resolveTokenHpState(tok, actor);
    const stats = [...(model?.saves ?? []), ...(model?.perception ? [model.perception] : [])];
    return [
      {
        id,
        name: tok.name,
        img: actor.img ? resolveMediaUrl(actor.img) : portraitFor(actor.id, actor.name, ''),
        tokenImg: resolveMediaUrl(tok.texture.src),
        favorite: favorites.includes(id),
        ac: model?.ac?.value ?? null,
        heroPoints: model?.resources?.find((x) => x.id === 'hero-points')?.value ?? null,
        speed: model?.speeds?.[0]?.value ?? null,
        statistics: stats.map((s) => ({
          id: s.id,
          icon: s.icon ?? 'dices',
          label: s.label,
          value: s.value,
        })),
        hp: hp.max > 0 ? { value: hp.current, max: hp.max } : null,
      },
    ];
  });
});

function handleSelectOwnedActor(id: string): void {
  if (hudSettings.value.lockOwned) return;
  setPersistentToken(id);
}

function handlePingActor(id: string): void {
  const engine = engineRef.value;
  const tok = hudTokenDocument(id);
  const tokenId = engine?.tokens.getToken(id) ? id : activeTokenIds(tok?.actorId ?? null)[0];
  const target = tokenId ? engine?.tokens.getToken(tokenId) : null;
  if (!engine || !target) {
    notify(t('game.ownedActors.noToken'), 'warning');
    return;
  }
  engine.flyToToken(target.id);
  pingToken(target);
}

function pingToken({ x, y, width, height }: TokenDocument): void {
  const size = currentSceneRef.value?.grid.size ?? 100;
  engineRef.value?.triggerPing(x + (width * size) / 2, y + (height * size) / 2);
}

function handlePinOwnedActor(): void {
  const id = singleSelectedHudToken();
  const tok = id ? hudTokenDocument(id) : null;
  if (!tok) return;
  const key = tok.actorLink ? `${ACTOR_HUD_PREFIX}${tok.actorId}` : tok.id;
  updateHudWorld({ favorites: addFavorite(hudWorld.value.favorites, key) });
}

const patchTools = computed<ReadonlySet<string>>(() => {
  void installedPlugins.value;
  const ids = ['check-prompt', 'travel-sheet', 'gm-screen'];
  return new Set(ids.filter((id) => pluginManager.registry.getSystemTool(`pf2e-${id}`)));
});
const hudJournalName = computed(
  () => journalsList.value.find((j) => j.id === hudWorld.value.journalId)?.name ?? null,
);

/** Actors a GM patch action works on: selected tokens first, otherwise the party. */
function patchActors(): ActorDocument[] {
  const engine = engineRef.value;
  const creatures = ['character', 'npc', 'familiar'];
  const selected = (engine?.tokens.getSelectedIds() ?? [])
    .map((id) => getEffectiveActorForToken(engine?.tokens.getToken(id)))
    .filter((a): a is ActorDocument => Boolean(a && creatures.includes(a.type)));
  if (selected.length > 0) return selected;
  return partyMembers.value
    .filter((a) => creatures.includes(a.type))
    .map((a) => pluginManager.registry.runPrepareActorData(a));
}

function handleGroupPerception(): void {
  const lines = patchActors().map((actor) => {
    const tok = hudTokenDocument(hudTokenIdForActor(actor.id));
    const model = tok ? buildHudModel(tok, actor) : null;
    const total = rollDice(model?.perception?.formula ?? '1d20').total;
    return `${actor.name}: ${total}`;
  });
  if (lines.length === 0) {
    notify(t('game.ownedActors.noSelection'), 'warning');
    return;
  }
  handleSheetChatCard({
    title: t('game.ownedActors.perceptionTitle'),
    content: lines.join('\n'),
    rollMode: 'gmroll',
  });
}

function handleRandomPick(ev: MouseEvent): void {
  const engine = engineRef.value;
  const members = new Set(partyMembers.value.map((a) => a.id));
  const actors = patchActors().filter((a) => a.type === 'character' || members.has(a.id));
  if (!engine || actors.length === 0) {
    notify(t('game.ownedActors.noSelection'), 'warning');
    return;
  }
  const picked = actors[rollDice(`1d${actors.length}`).total - 1]!;
  const tokenId = activeTokenIds(picked.id)[0];
  if (tokenId) {
    if (!engine.tokens.getTargetsForUser(viewerUserId.value).includes(tokenId)) {
      engine.tokens.toggleTarget(tokenId, viewerUserId.value, viewerColor.value, false);
      engine.rings.triggerFlash(tokenId, 'target');
    }
    engine.flyToToken(tokenId);
  }
  handleSheetChatCard({
    title: t('game.ownedActors.randomTitle'),
    subtitle: picked.name,
    content: actors.map((a) => a.name).join(', '),
    rollMode: ev.ctrlKey ? 'gmroll' : 'public',
  });
}

function handlePatchAction(action: PatchAction, ev: MouseEvent): void {
  switch (action) {
    case 'party-sheet':
      if (partyActor.value) openActorSheet(partyActor.value.id);
      return;
    case 'check-prompt':
    case 'travel-sheet':
    case 'gm-screen':
      openSystemTool(`pf2e-${action}`);
      return;
    case 'browser':
      openCompendiumBrowser();
      return;
    case 'clear-journal':
      updateHudWorld({ journalId: null });
      return;
    case 'journal': {
      if (hudJournalName.value) {
        handlePopoutJournal(hudWorld.value.journalId!);
        return;
      }
      const viewer = {
        id: viewerUserId.value,
        role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
      };
      const entries = journalsList.value
        .filter(
          (j) => isGm.value || resolveOwnership(j.ownership, viewer) >= OWNERSHIP_LEVELS.OBSERVER,
        )
        .map((j) => ({
          id: j.id,
          label: j.name,
          icon: 'book-open',
          onSelect: () => updateHudWorld({ journalId: j.id }),
        }));
      if (entries.length === 0) notify(t('game.ownedActors.noJournals'), 'info');
      openContextMenu({ clientX: ev.clientX, clientY: ev.clientY }, entries);
      return;
    }
    case 'group-perception':
      if (isGm.value) handleGroupPerception();
      return;
    case 'random-pick':
      if (isGm.value) handleRandomPick(ev);
      return;
    case 'select-all': {
      const engine = engineRef.value;
      if (!engine || !isGm.value) return;
      const members = new Set(partyMembers.value.map((a) => a.id));
      const ids = engine.tokens
        .getAllTokens()
        .filter((tk) => tk.actorId && members.has(tk.actorId))
        .map((tk) => tk.id);
      ids.forEach((id, i) => engine.tokens.selectToken(id, i > 0));
      syncSelectedTokenHud();
    }
  }
}

function openAvatarEditor(actorId: string | null | undefined): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  if (!actor || !ownsActor(actor)) return;
  openAvatarEditorWindow(
    floatingWindows,
    {
      actor,
      resolveSrc: resolveMediaUrl,
      pickImage: isGm.value ? (onPick) => openFiles({ accept: 'image', onPick }) : undefined,
      onSave: (avatar) => {
        const current = actorsList.value.find((a) => a.id === actor.id);
        if (current) updateActorDoc(current.id, { flags: avatarFlags(current, avatar) });
      },
    },
    { t },
  );
}

function openHealthStatus(): void {
  if (!isGm.value) return;
  openHealthStatusWindow(
    floatingWindows,
    {
      data: worldSettings.healthStatus(sheetLocale.value),
      onSave: (next) => worldSettings.set('healthStatusData', next),
    },
    { t },
  );
}

function openPrototypeOverrides(): void {
  if (!isGm.value) return;
  const en = sheetLocale.value === 'en';
  openPrototypeOverridesWindow(
    floatingWindows,
    {
      data: worldSettings.prototypeTokenOverrides(),
      actorTypes: pluginManager.registry
        .getActorTypes()
        .map((def) => ({ type: def.type, label: (en && def.labelEn) || def.label })),
      pickAsset: makeEditorContext()?.pickAsset,
      onSave: (next) => worldSettings.set('prototypeTokenOverrides', next),
    },
    { t },
  );
}

function pinHudMacro(actorId: string | null, macroId: string): void {
  const actor = actorsList.value.find((a) => a.id === actorId) ?? null;
  const macro = macrosList.value.find((m) => m.id === macroId);
  if (!actor || !macro) return;
  setHudMacroIds(actor.id, [...new Set([...hudMacroIds(actor), macro.id])]);
  notify(t('game.ownedActors.macroPinned', { name: macro.name }), 'success');
}

/** Items dropped on the HUD portrait are given to its actor, exactly like a drop on its token. */
function handleHudPortraitDrop(ev: DragEvent): void {
  const hud = persistentHudSnapshot.value;
  const payload = readDragPayload(ev);
  if (!hud?.canEdit || !payload) return;
  if (payload.kind === 'Macro' && hud.document.actorId) {
    pinHudMacro(hud.document.actorId, payload.id);
    return;
  }
  dropPayloadOnToken(payload, hud.document, ev);
}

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

/**
 * "Dead at 0 HP": marks the token (and its combatant) defeated, and clears the mark once the creature has
 * hit points again. A character is marked only by damage that kills at once. Returns true when the token
 * changed; the caller commits the scene.
 */
function markDeadAtZero(tokenId: string, hp: number, instantDeath = false): boolean {
  const tok = tokenOnAnyScene(tokenId);
  const actor = actorsList.value.find((a) => a.id === tok?.actorId);
  if (!tok || !actor) return false;
  const mode = getSystemSetting<string>('actorsDeadAtZero') ?? 'both';
  const isNpc = actor.type === 'npc';
  if (isNpc ? mode === 'neither' : actor.type !== 'character' || mode !== 'both') return false;
  const dead = hp <= 0;
  if (dead && !isNpc && !instantDeath) return false;
  const targets = [tok, ...siblingsOfToken(tok)];
  const mark: Partial<TokenDocument> = { overlayEffect: dead ? 'dead' : null };
  let changed = false;
  for (const target of targets) {
    if (dead === (target.overlayEffect === 'dead')) continue;
    if (onCanvas(target.id)) engineRef.value?.updateToken(target.id, mark);
    else updateStoredToken(target.id, mark);
    changed = true;
  }
  if (changed && isGm.value) markCombatantDefeated(tokenId, dead);
  return changed;
}

/** Hit Points typed over a token are damage or healing (Foundry `modifyTokenAttribute`). */
const commitHpForToken = (tokenId: string, expr: string): void =>
  asDamage(() => changeHpOfToken(tokenId, expr));

function dealTypedDamage(tokenId: string, amount: number): void {
  const session = remotePlayerClient();
  if (session && !tokenId.startsWith(ACTOR_HUD_PREFIX)) {
    sendPlayerCommand(session, { type: 'token.damage', tokenId, amount });
    return;
  }
  void when(applyTypedDamage(damageWorld, tokenId, amount, viewerUserId.value), warnAll);
}

const warnAll = (warnings: readonly string[]): void => {
  for (const text of warnings) notify(text, 'warning');
};

function changeHpOfToken(tokenId: string, expr: string): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  const engine = engineRef.value;
  if (!hud || !engine || !hud.canEdit) return;
  const trimmed = expr.trim().replace(',', '.');
  const nextHp = parseRelativeOrAbsoluteValue(trimmed, hud.hpCurrent, 0, hud.hpMax);
  if (nextHp === null) return;
  const isRelative = /^[+-]/.test(trimmed);
  const change = !isRelative
    ? nextHp - hud.hpCurrent
    : trimmed.endsWith('%')
      ? Math.round((Number(trimmed.slice(0, -1)) / 100) * hud.hpMax)
      : Math.trunc(Number(trimmed));
  if (change === 0) return;
  // The rest sets the number as it is: nobody was hurt or healed
  if (isRelative || (nextHp === 0 && hud.inCombat)) {
    dealTypedDamage(tokenId, -change);
    return;
  }
  const flash = change < 0 ? 'damage' : 'heal';

  const rawActor = hud.document.actorId
    ? (actorsList.value.find((a) => a.id === hud.document.actorId) ?? null)
    : null;
  const mut = buildTokenHpMutation(hud.document, rawActor, nextHp, hud.hpMax);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch });
    syncTokenResourcesForToken(hud.document.id, flash);
    if (markDeadAtZero(hud.document.id, nextHp)) {
      commitSceneMutation(t('game.hud.hp'), `hud:hp:${hud.document.id}`);
    }
  } else {
    updateTokenDelta(mut.tokenId, { delta: mut.delta });
    markDeadAtZero(mut.tokenId, nextHp);
    syncTokenAndGroupResources(hud.document.id, flash);
    commitSceneMutation(t('game.hud.hp'), `hud:hp:${hud.document.id}`);
  }
  syncSelectedTokenHud();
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
  // The item as it is stored: the effective actor carries what its rules made of it
  const delta: Record<string, unknown> = { ...hud.document.delta };
  const own = Array.isArray(delta.items) ? (delta.items as ItemDocument[]) : [];
  const actor = actorsList.value.find((a) => a.id === hud.document.actorId);
  const linked = hud.document.actorLink && !!actor;
  const isShield = (it: ItemDocument): boolean => it.id === shield.id;
  const stored = (linked ? undefined : own.find(isShield)) ?? actor?.items.find(isShield) ?? shield;
  const hp = stored.system.hp as Record<string, unknown> | undefined;
  const next: ItemDocument = {
    ...stored,
    system: { ...stored.system, hp: { ...hp, value: nextShield, max: hud.shieldMax } },
  };
  if (linked) {
    updateActorDoc(actor.id, { items: actor.items.map((it) => (isShield(it) ? next : it)) });
  } else if (engine) {
    const items = own.some(isShield) ? own.map((it) => (isShield(it) ? next : it)) : [...own, next];
    engine.updateToken(hud.document.id, { delta: { ...delta, items } });
    commitSceneMutation(t('game.hud.hp'), `hud:shield:${hud.document.id}`);
  }
  syncTokenResourcesForToken(hud.document.id);
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

function handleHudCommitBar(attribute: string, expr: string): void {
  const id = openTokenHudSnapshot.value?.document.id;
  if (!id) return;
  if (attribute === 'attributes.hp') commitHpForToken(id, expr);
  else if (attribute === 'attributes.shield.hp') commitShieldForToken(id, expr);
  else {
    const provider = pluginManager.registry.getTokenSyncProvider();
    const actor = getEffectiveActorForToken(openTokenHudSnapshot.value?.document);
    const bar = actor ? provider?.readBarAttribute?.(actor, attribute) : null;
    const typed = bar ? readPoolInput(expr, bar.value) : null;
    const next = bar && typed !== null ? Math.min(bar.max, typed) : null;
    if (!bar || next === null || next === bar.value) return;
    const action = provider?.getBarActionId?.(attribute, next, bar.value);
    if (action) handleHudActionForToken(id, action);
  }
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
  const tok = hudTokenDocument(tokenId);
  if (!tok || !canEditTokenDocument(tok)) return;
  const rawActor = tok.actorId
    ? (actorsList.value.find((a) => a.id === tok.actorId) ?? null)
    : null;
  const condVis = pluginManager.registry.getConditionVisual(slug);
  // A condition with a value starts at 1
  if (nextValue === true && condVis?.valued) nextValue = 1;
  const mut = buildConditionSyncMutation(tok, rawActor, slug, nextValue);
  if (mut.target === 'actor') {
    updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
  } else {
    updateTokenDelta(mut.tokenId, {
      delta: mut.delta,
      statusEffects: mut.statusEffects,
    });
  }
  syncTokenResourcesForToken(tokenId);
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

function resolveHudBatchTokenIds(targetTokenId?: string): string[] {
  if (targetTokenId) return [targetTokenId];
  const engine = engineRef.value;
  const openId = openTokenHudSnapshot.value?.document.id;
  if (!engine || !openId) return [];
  const selected = engine.tokens.getSelectedIds();
  if (selected.length > 1 && selected.includes(openId)) {
    return selected.filter((id) => {
      const tok = engine.tokens.getToken(id);
      return Boolean(tok && canEditTokenDocument(tok));
    });
  }
  return [openId];
}

function handleHudIncrementStatus(spec: ConditionVisualSpec, targetTokenId?: string): void {
  const ids = resolveHudBatchTokenIds(targetTokenId);
  for (const id of ids) {
    const hud = buildTokenHudSnapshotForId(id);
    if (!hud || !hud.canEdit) continue;
    // Damage has more to it than a value: it is written in a window of its own
    if (spec.slug === 'persistent-damage' && hud.document.actorId) {
      handleHudActionForToken(id, 'edit-persistent');
      continue;
    }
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
}

function handleHudDecrementStatus(
  spec: ConditionVisualSpec,
  targetTokenIdOrOpts?: string | { clearAll?: boolean },
  maybeOpts?: { clearAll?: boolean },
): void {
  const targetTokenId = typeof targetTokenIdOrOpts === 'string' ? targetTokenIdOrOpts : undefined;
  const opts = typeof targetTokenIdOrOpts === 'object' ? targetTokenIdOrOpts : maybeOpts;
  const ids = resolveHudBatchTokenIds(targetTokenId);
  for (const id of ids) {
    const hud = buildTokenHudSnapshotForId(id);
    if (!hud || !hud.canEdit) continue;
    if (spec.slug === 'persistent-damage' && hud.document.actorId && !opts?.clearAll) {
      handleHudActionForToken(id, 'edit-persistent');
      continue;
    }
    const existing = hud.document.statusEffects.find(
      (s) => s === spec.slug || s.startsWith(`${spec.slug}:`),
    );
    if (!existing) continue;
    if (opts?.clearAll || !spec.valued) {
      applyConditionMutationToToken(hud.document.id, spec.slug, null);
    } else {
      const curVal = Number(existing.split(':')[1] ?? '1') || 1;
      applyConditionMutationToToken(hud.document.id, spec.slug, curVal - 1 > 0 ? curVal - 1 : null);
    }
  }
}

function handleHudToggleOverlay(slug: string, targetTokenId?: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  const ids = resolveHudBatchTokenIds(targetTokenId);
  for (const id of ids) {
    const tok = engine.tokens.getToken(id);
    if (!tok || !canEditTokenDocument(tok)) continue;
    const nextOverlay = tok.overlayEffect === slug ? null : slug;
    engine.updateToken(id, { overlayEffect: nextOverlay });
    if (slug === 'dead') {
      for (const sib of siblingsOfToken(tok)) {
        if (onCanvas(sib.id)) engine.updateToken(sib.id, { overlayEffect: nextOverlay });
        else updateStoredToken(sib.id, { overlayEffect: nextOverlay });
      }
      if (isGm.value) markCombatantDefeated(id, nextOverlay === 'dead');
    }
  }
  commitSceneMutation(t('game.hud.status'));
  refreshWorkspaceState();
  syncSelectedTokenHud();
}

function handleHudBringToFront(): void {
  const engine = engineRef.value;
  const hud = openTokenHudSnapshot.value;
  if (!engine || !hud || !isGm.value) return;
  engine.tokens.bringToFront(resolveHudBatchTokenIds());
  commitSceneMutation(t('game.hud.bringToFront'));
}

function handleHudSendToBack(): void {
  const engine = engineRef.value;
  const hud = openTokenHudSnapshot.value;
  if (!engine || !hud || !isGm.value) return;
  engine.tokens.sendToBack(resolveHudBatchTokenIds());
  commitSceneMutation(t('game.hud.sendToBack'));
}

function handleHudToggleLock(): void {
  const engine = engineRef.value;
  const hud = openTokenHudSnapshot.value;
  if (!engine || !hud || !isGm.value) return;
  for (const id of resolveHudBatchTokenIds()) {
    engine.tokens.setTokenLocked(id, !hud.document.locked);
  }
  commitSceneMutation(t('game.hud.lockToken'));
  syncSelectedTokenHud();
}

function handleHudSetMovementAction(action: TokenDocument['movementAction']): void {
  const engine = engineRef.value;
  if (!engine) return;
  for (const id of resolveHudBatchTokenIds()) {
    const tok = engine.tokens.getToken(id);
    if (!tok || !canEditTokenDocument(tok)) continue;
    engine.updateToken(id, { movementAction: action });
  }
  commitSceneMutation(t('game.hud.movementAction'));
  syncSelectedTokenHud();
}

function handleHudClearStatuses(targetTokenId?: string): void {
  const engine = engineRef.value;
  if (!engine) return;
  for (const id of resolveHudBatchTokenIds(targetTokenId)) {
    const hud = buildTokenHudSnapshotForId(id);
    if (!hud || !hud.canEdit) continue;
    const rawActor = hud.document.actorId
      ? (actorsList.value.find((a) => a.id === hud.document.actorId) ?? null)
      : null;
    const mut = buildClearConditionsMutation(hud.document, rawActor);
    if (mut.target === 'actor') {
      updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
      for (const sceneTok of engine.tokens.getAllTokens()) {
        if (sceneTok.actorId === mut.actorId && sceneTok.actorLink) {
          engine.updateToken(sceneTok.id, { overlayEffect: null });
        }
      }
    } else {
      updateTokenDelta(mut.tokenId, {
        delta: mut.delta,
        statusEffects: [],
        overlayEffect: null,
      });
    }
    syncTokenResourcesForToken(hud.document.id);
  }
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

/** The button of the token HUD: all selected tokens enter the encounter or leave it together. */
function handleHudToggleCombat(): void {
  const hud = openTokenHudSnapshot.value;
  if (!hud) return;
  const tokenIds = resolveHudBatchTokenIds();
  if (hud.inCombat) takeOutOfCombat(tokenIds);
  else bringIntoCombat(tokenIds);
  syncSelectedTokenHud();
}

/** Deposits or retrieves party-member tokens around a Party token (`PartyClownCar`). */
function handleHudPartyClownCar(): void {
  const engine = engineRef.value;
  const hud = openTokenHudSnapshot.value;
  const scene = engine?.exportSceneDocument() ?? currentSceneRef.value;
  if (!engine || !hud || !scene || !isGm.value) return;
  const partyDoc = actorsList.value.find(
    (a) => a.id === hud.document.actorId && a.type === 'party',
  );
  if (!partyDoc) return;
  const details = partyDoc.system.details as { memberIds?: unknown } | undefined;
  const memberIds = Array.isArray(details?.memberIds) ? (details.memberIds as string[]) : [];
  const present = findPartyMemberTokens(engine.tokens.getAllTokens(), memberIds);

  if (present.length > 0) {
    let removed = 0;
    for (const tok of present) {
      if (engine.deleteToken(tok.id)) removed += 1;
    }
    syncOwnerTokenIdsToEngine();
    commitSceneMutation('party:retrieve');
    syncSelectedTokenHud();
    if (removed > 0) notify(t('game.hud.clownCarRetrieved', { count: removed }), 'success');
    return;
  }

  const members = memberIds
    .map((id) => actorsList.value.find((a) => a.id === id))
    .filter((a): a is ActorDocument => Boolean(a))
    .map((actor) => {
      const proto = effectivePrototype(actor);
      return { actor, width: proto.width || 1, height: proto.height || 1 };
    });
  if (members.length === 0) return;

  const placements = computePartyDepositPositions(hud.document, members, scene);
  for (const p of placements) {
    spawnActorTokenAt(p.actor.id, p.x, p.y, {
      exactPos: true,
      elevation: p.elevation,
      actorLink: true,
      select: false,
      skipCommit: true,
    });
  }
  engine.selectObject({ kind: 'token', id: hud.document.id });
  commitSceneMutation('party:deposit');
  syncSelectedTokenHud();
  notify(t('game.hud.clownCarDeposited', { count: placements.length }), 'success');
}

function handleHudStatForToken(tokenId: string, pill: TokenHudStatPill): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  if (!hud || !pill.formula) return;
  handleSheetRoll(
    {
      label: pill.label,
      formula: pill.formula,
      kind: pill.kind === 'save' ? 'save' : pill.kind === 'skill' ? 'skill' : 'check',
      check: pill.check,
      speakerAlias: hud.document.name,
    },
    hud.document.actorId ?? undefined,
  );
}

function handleHudSectionRollForToken(
  tokenId: string,
  payload: Pick<SheetRollRequest, 'label' | 'formula' | 'check'>,
): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  if (!hud || !payload.formula) return;
  handleSheetRoll(
    {
      ...payload,
      kind: 'skill',
      speakerAlias: hud.document.name,
    },
    hud.document.actorId ?? undefined,
  );
}

/** Text of a HUD card: in a window (click on the name) or in the chat (click on the icon). */
function showHudCard(tokenId: string, item: TokenHudDrawerItem, show: 'window' | 'chat'): void {
  const actionId = show === 'chat' ? item.chatActionId : item.describeActionId;
  if (actionId) {
    handleHudActionForToken(tokenId, actionId);
  } else if (show === 'chat') {
    handleHudDrawerItemForToken(tokenId, { item: { ...item, formula: undefined } });
  } else {
    openHudShortcutWindow(floatingWindows, {
      key: `card:${tokenId}:${item.id}`,
      view: { source: drawerItemSource(item), item, img: item.img ?? null, title: item.label },
      isGm: isGm.value,
      tokenId,
      onChat: () => showHudCard(tokenId, item, 'chat'),
    });
  }
}

function handleHudDrawerItemForToken(
  tokenId: string,
  ev: {
    item: TokenHudDrawerItem;
    formulaOverride?: string;
    rollDamage?: boolean;
    rollCrit?: boolean;
    variantLabel?: string;
    show?: 'window' | 'chat';
  },
): void {
  if (ev.show) {
    showHudCard(tokenId, ev.item, ev.show);
    return;
  }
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

  if ((rollDamage || rollCrit) && item.damageFormula) {
    const { damageRef } = item;
    handleSheetRoll(
      {
        label: t('sheets.chat.damageOf', { name: item.label }),
        formula: item.damageFormula,
        kind: 'damage',
        damageType: item.damageType,
        damageRef: damageRef && {
          ...damageRef,
          ...(damageRef.source === 'spell'
            ? {}
            : { outcome: rollCrit ? 'criticalSuccess' : 'success' }),
        },
        traits: item.traits,
        img: item.img ?? null,
        speakerAlias: hud.document.name,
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
        check: item.check,
        rollMode: item.rollMode,
        img: item.img ?? null,
        actionCost: item.actionCost ?? null,
        damageFormula: item.damageFormula,
        damageType: item.damageType,
        damageRef: item.damageRef,
        traits: item.traits,
        content: item.description,
        speakerAlias: hud.document.name,
      },
      item.actorId ?? hud.document.actorId ?? undefined,
    );
    return;
  }

  if (item.chatActionId) {
    handleHudActionForToken(tokenId, item.chatActionId);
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
      damageRef: item.damageRef,
      template: item.template ?? null,
      speakerAlias: hud.document.name,
    },
    item.actorId ?? hud.document.actorId ?? undefined,
  );
}

/** Question a HUD action asked; the answer runs the next action. */
const hudDialog = shallowRef<{
  dialog: TokenHudDialog;
  actorId: string | undefined;
  tokenId: string;
  run: (actionId: string) => void;
  /** Closed without an answer. */
  cancel?: () => void;
} | null>(null);

function answerHudDialog(actionId: string): void {
  const run = hudDialog.value?.run;
  hudDialog.value = null;
  run?.(actionId);
}

function closeHudDialog(): void {
  hudDialog.value?.cancel?.();
  hudDialog.value = null;
}

/** Card whose button started an action, and the button itself. */
interface CardContext {
  readonly message: ChatMessageDocument;
  readonly actionId: string;
}

function cardForHud(message: ChatMessageDocument): TokenHudViewerContext['card'] {
  const roll = (message.rolls[0] ?? {}) as Record<string, unknown>;
  const text = (key: string): string | undefined =>
    typeof roll[key] === 'string' ? roll[key] : undefined;
  const title = text('title') ?? message.flavor;
  const item = itemOfMessage(message) ?? undefined;
  const damageRef = roll['damageRef'] as RollDamageRef | undefined;
  return {
    title,
    item,
    traits: Array.isArray(roll['traits']) ? (roll['traits'] as string[]) : [],
    img: text('img'),
    damageFormula: text('damageFormula'),
    damageType: text('damageType'),
    // The next roll finds the item in this message
    damageRef: damageRef && item ? { ...damageRef, message: message.id } : damageRef,
    damageKinds: roll['damageKinds'] as StructuredRollCard['damageKinds'],
    subtitle: message.flavor.startsWith(`${title} — `)
      ? message.flavor.slice(title.length + 3)
      : undefined,
  };
}

/** Tokens the viewer acts with (`User#getActiveTokens`): the selected ones, else those of the character. */
function activeOwnTokens(): TokenDocument[] {
  const engine = engineRef.value;
  if (!engine) return [];
  const own = (tok: TokenDocument): boolean => buildTokenHudSnapshotForId(tok.id)?.canEdit === true;
  const all = engine.tokens.getAllTokens();
  const selected = new Set(engine.tokens.getSelectedIds());
  const chosen = all.filter((tok) => selected.has(tok.id) && own(tok));
  if (chosen.length > 0) return chosen;
  const characterId = selectedCharacterId.value;
  return characterId ? all.filter((tok) => tok.actorId === characterId && own(tok)) : [];
}

/**
 * Follow-up button of a chat card. The card names its token or actor; the user needs the rights to
 * edit it, exactly as in the HUD. Only `card:` actions run: a card may come from another player.
 */
function handleCardSystemAction(msg: ChatMessageDocument, rawActionId: string): void {
  if (rawActionId.startsWith(CARD_ACTION_PREFIX)) runCardAction(msg, rawActionId);
}

function runCardAction(msg: ChatMessageDocument, rawActionId: string, retried = false): void {
  const total = Number((msg.rolls[0] as Record<string, unknown> | undefined)?.['total'] ?? 0);
  const actionId = rawActionId.replace('{total}', String(total));
  const context: CardContext = { message: msg, actionId: rawActionId };
  if (cardButton(msg, rawActionId)?.bySelected) {
    const tokens = activeOwnTokens();
    if (tokens.length === 0) notify(t('game.hud.selectOwnToken'), 'warning');
    for (const tok of tokens) handleHudActionForToken(tok.id, actionId, context);
    return;
  }
  const speakerToken = msg.speaker.token
    ? (engineRef.value?.tokens.getToken(msg.speaker.token) ?? null)
    : null;
  const token =
    speakerToken && (!msg.speaker.actor || speakerToken.actorId === msg.speaker.actor)
      ? speakerToken
      : null;
  const actor =
    actorsList.value.find((a) => a.id === (token?.actorId ?? msg.speaker.actor)) ?? null;
  if (token && buildTokenHudSnapshotForId(token.id)?.canEdit) {
    handleHudActionForToken(token.id, actionId, context);
    return;
  }
  if (!actor || !ownsActor(actor)) {
    notify(t('game.hud.cardActionDenied'), 'warning');
    return;
  }
  // The token is gone or on another scene: the actor itself is changed
  const provider = pluginManager.registry.getTokenHudProvider();
  const viewer = hudViewer(actor, cardForHud(msg));
  const res = provider?.onHudAction?.(actor, actionId, sheetLocale.value, viewer);
  if (!res) return;
  if (res.pending && !retried) {
    if (res.message) notify(res.message, 'info');
    void res.pending.then(() => runCardAction(msg, rawActionId, true));
    return;
  }
  if (res.dialog) {
    hudDialog.value = {
      dialog: res.dialog,
      actorId: actor.id,
      tokenId: '',
      run: (next) => runCardAction(msg, next),
    };
    return;
  }
  if (res.refused) {
    if (res.message) notify(res.message, 'warning');
    return;
  }
  if (res.actorSystemPatch || res.actorItemsPatch) {
    updateActorDoc(actor.id, {
      ...(res.actorSystemPatch ? { system: res.actorSystemPatch } : {}),
      ...(res.actorItemsPatch ? { items: res.actorItemsPatch } : {}),
    });
  }
  if (res.receiveItems) void receiveItems(actorHolder(actor.id), res.receiveItems);
  if (res.rollRequest) handleSheetRoll({ ...res.rollRequest, speakerAlias: actor.name }, actor.id);
  if (res.chatCard) {
    handleSheetChatCard(
      { ...res.chatCard, speakerAlias: actor.name },
      actor.id,
      res.replacesCard ? msg.id : undefined,
    );
  }
  if (res.message) notify(res.message, 'info');
}

function handleHudActionForToken(
  tokenId: string,
  actionId: string,
  card?: CardContext,
  retried = false,
): void {
  const hud = buildTokenHudSnapshotForId(tokenId);
  const engine = engineRef.value;
  if (!hud || !engine || !hud.canEdit) return;
  const provider = pluginManager.registry.getTokenHudProvider();
  if (actionId.startsWith('unpin-macro:')) {
    const base = actorsList.value.find((a) => a.id === hud.document.actorId) ?? null;
    const id = actionId.slice('unpin-macro:'.length);
    if (base)
      setHudMacroIds(
        base.id,
        hudMacroIds(base).filter((m) => m !== id),
      );
    return;
  }
  if (actionId.startsWith('pin-macro:')) {
    pinHudMacro(hud.document.actorId, actionId.slice('pin-macro:'.length));
    return;
  }
  if (actionId.startsWith('edit-macro:')) {
    openMacroEditor(actionId.slice('edit-macro:'.length));
    return;
  }
  // The source data, not the prepared copy: whatever the action returns is written back to the actor.
  const rawActor = resolveEffectiveTokenActor(
    hud.document,
    actorsList.value.find((a) => a.id === hud.document.actorId) ?? null,
    (a) => a,
  );
  if (!provider?.onHudAction || !rawActor) return;
  const viewer = hudViewer(rawActor, card && cardForHud(card.message));
  const res = provider.onHudAction(rawActor, actionId, sheetLocale.value, viewer);
  if (!res) return;
  if (res.pending && !retried) {
    if (res.message) notify(res.message, 'info');
    void res.pending.then(() => handleHudActionForToken(tokenId, actionId, card, true));
    return;
  }
  if (res.refused) {
    if (res.message) notify(res.message, 'warning');
    return;
  }
  if (res.panel && hud.document.actorId) {
    if (hud.document.actorLink) {
      toggleActorPanel(hud.document.actorId, res.panel.id, res.panel.arg);
    } else {
      buildTokenSheetContext(tokenId)?.toggleActorPanel?.(res.panel.id, res.panel.arg);
    }
    return;
  }
  if (res.dialog) {
    hudDialog.value = {
      dialog: res.dialog,
      actorId: hud.document.actorId ?? undefined,
      tokenId,
      run: (next) => handleHudActionForToken(tokenId, next, card),
    };
    return;
  }
  if (res.executeMacroId) void executeMacroById(res.executeMacroId);
  if (res.openItemSheet) {
    const { itemId, actorId } = res.openItemSheet;
    const tokenSheet = hud.document.actorLink ? null : buildTokenSheetContext(tokenId);
    openItemSheet(itemId, actorId, tokenSheet ?? undefined);
  }

  if (res.actorSystemPatch || res.actorItemsPatch) {
    if (hud.document.actorLink && hud.document.actorId) {
      updateActorDoc(hud.document.actorId, {
        ...(res.actorSystemPatch ? { system: res.actorSystemPatch } : {}),
        ...(res.actorItemsPatch ? { items: res.actorItemsPatch } : {}),
      });
    } else {
      const prevDelta = JSON.parse(JSON.stringify(hud.document.delta ?? {})) as Record<
        string,
        unknown
      >;
      if (res.actorSystemPatch) prevDelta.system = res.actorSystemPatch;
      if (res.actorItemsPatch) {
        const base = actorsList.value.find((a) => a.id === hud.document.actorId);
        Object.assign(prevDelta, deltaOfItems(base, res.actorItemsPatch));
      }
      updateTokenDelta(hud.document.id, { delta: prevDelta });
      commitSceneMutation(t('game.hud.actionsTitle'));
    }
    syncTokenResourcesForToken(hud.document.id);
    editorRevision.value += 1;
    syncSelectedTokenHud();
    // An aura may have been switched on or off
    runAuraAutomation();
  }
  if (res.receiveItems) {
    const holder = tokenHolder(hud.document.id);
    if (holder) void receiveItems(holder, res.receiveItems);
  }
  if (res.tokenDispositionPatch) {
    engine.updateToken(hud.document.id, { disposition: res.tokenDispositionPatch });
    commitSceneMutation(t('game.hud.actionsTitle'));
    editorRevision.value += 1;
    syncSelectedTokenHud();
  }
  if (res.rollRequest) {
    handleSheetRoll(
      {
        ...res.rollRequest,
        speakerAlias: hud.document.name,
        speakerTokenId: hud.document.id,
        ...(cardButton(card?.message, card?.actionId ?? '')?.bySelected && card
          ? {
              check: {
                action: 'card',
                ...res.rollRequest.check,
                card: { messageId: card.message.id, actionId: card.actionId },
              },
            }
          : {}),
      },
      hud.document.actorId ?? undefined,
    );
  }
  if (res.chatCard) {
    handleSheetChatCard(
      { ...res.chatCard, speakerAlias: hud.document.name, speakerTokenId: hud.document.id },
      hud.document.actorId ?? undefined,
      res.replacesCard ? card?.message.id : undefined,
    );
  }
  if (res.describe) {
    const { title, img, traits, content } = res.describe;
    const item: TokenHudDrawerItem = {
      id: actionId,
      label: title,
      img,
      traits,
      description: content,
    };
    openHudShortcutWindow(floatingWindows, {
      key: `card:${tokenId}:${actionId}`,
      view: { source: drawerItemSource(item), item, img: img ?? null, title },
      isGm: isGm.value,
      tokenId,
      onChat: () => showHudCard(tokenId, item, 'chat'),
    });
  }
  for (const [slug, value] of Object.entries(res.conditions ?? {})) {
    applyConditionMutationToToken(hud.document.id, slug, value);
  }
  if (res.message) {
    notify(res.message, 'info');
  }
}

// --- Shortcuts of the Persistent HUD ---------------------------------------------------------------
const persistentBaseActor = computed(() => {
  const actorId = persistentHudSnapshot.value?.document.actorId;
  return actorsList.value.find((a) => a.id === actorId) ?? null;
});
const hudShortcutSets = computed(() =>
  readHudShortcuts(persistentBaseActor.value, viewerUserId.value),
);

function saveHudShortcuts(sets: HudShortcutSets): void {
  const actor = persistentBaseActor.value;
  if (!actor || !ownsActor(actor)) return;
  updateActorDoc(actor.id, { flags: hudShortcutFlags(actor, viewerUserId.value, sets) });
}

function handleSaveHudShortcuts(tab: number, slots: HudShortcutSlots): void {
  saveHudShortcuts({ ...hudShortcutSets.value, [tab]: slots });
}

async function handleFillHudShortcuts(slots: HudShortcutSlots): Promise<void> {
  const actorId = persistentBaseActor.value?.id;
  const ok = await confirmDialog({
    title: t('game.hudShortcuts.fill'),
    message: t('game.hudShortcuts.fillHint'),
  });
  if (ok && persistentBaseActor.value?.id === actorId) saveHudShortcuts({ 1: slots });
}

function handleClearHudShortcuts(tab: number, ev: MouseEvent): void {
  const actorId = persistentBaseActor.value?.id;
  const clear = (all: boolean) => async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('game.hud.clearShortcuts'),
      message: t(all ? 'game.hudShortcuts.clearAllHint' : 'game.hudShortcuts.clearSetHint'),
      danger: true,
    });
    if (!ok || persistentBaseActor.value?.id !== actorId) return;
    saveHudShortcuts(all ? {} : { ...hudShortcutSets.value, [tab]: [] });
  };
  openContextMenu({ clientX: ev.clientX, clientY: ev.clientY }, [
    { id: 'set', label: t('game.hudShortcuts.clearSet'), icon: 'circle-x', onSelect: clear(false) },
    { id: 'all', label: t('game.hudShortcuts.clearAll'), icon: 'trash-2', onSelect: clear(true) },
  ]);
}

/** Replaces this user's shortcuts with those of another owner of the actor. */
function handleCopyHudShortcuts(ev: MouseEvent): void {
  const actor = persistentBaseActor.value;
  if (!actor) return;
  const owners = worldUsersList.value.filter(
    (u) =>
      u.id !== viewerUserId.value &&
      resolveOwnership(actor.ownership, { id: u.id, role: u.role }) >= OWNERSHIP_LEVELS.OWNER,
  );
  if (owners.length === 0) {
    notify(t('game.hudShortcuts.copyNone'), 'warning');
    return;
  }
  openContextMenu(
    { clientX: ev.clientX, clientY: ev.clientY },
    owners.map((u) => ({
      id: u.id,
      label: t('game.hudShortcuts.copyFrom', { name: u.name }),
      icon: 'copy',
      onSelect: () => saveHudShortcuts(readHudShortcuts(persistentBaseActor.value, u.id)),
    })),
  );
}

function handleOpenHudShortcut(view: HudShortcutView, tab: number, slots: HudShortcutSlots): void {
  const tokenId = persistentHudSnapshot.value?.document.id;
  const actorId = persistentBaseActor.value?.id;
  const { item } = view;
  if (!tokenId) return;
  openHudShortcutWindow(floatingWindows, {
    key: `${actorId}:${tab}:${view.slot}`,
    view,
    isGm: isGm.value,
    tokenId,
    pickImage: isGm.value ? (onPick) => openFiles({ accept: 'image', onPick }) : undefined,
    onChat: item
      ? () => handleHudDrawerItemForToken(tokenId, { item: { ...item, formula: undefined } })
      : undefined,
    onSave: (custom) => {
      if (persistentBaseActor.value?.id !== actorId) return;
      const stored = hudShortcutSets.value[tab] ?? [];
      const current = stored.length > 0 ? stored : slots;
      if (current[view.slot]?.ref !== view.source.ref) return;
      const { custom: _old, ...source } = view.source;
      handleSaveHudShortcuts(
        tab,
        putShortcut(current, view.slot, custom ? { ...source, custom } : source),
      );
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
        check: payload.check,
        damageFormula: payload.damageFormula,
        damageType: payload.damageType,
        damageRef: payload.damageRef,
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
        damageRef: payload.damageRef,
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
/** The dice of the viewer's own rolls fall on the table with the values that were rolled. */
function showDiceOf(msg: ChatMessageDocument): void {
  if (msg.author !== viewerUserId.value || msg.blindRedacted) return;
  const specs = diceOfMessage(msg).map(({ faces, value }): DiceRollSpec => ({
    type: `d${faces}` as Dice3dType,
    targetValue: value,
    theme: diceTheme.value,
  }));
  if (specs.length > 0) dice3dRef.value?.rollDice(specs);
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

function macroApi(): MacroExecutionApi {
  return {
    userId: viewerUserId.value,
    sceneId: currentSceneRef.value?.id ?? null,
    chat: (txt) => handleSendChat(txt),
    roll: (formula, flavor) => {
      const line = `/r ${formula}${flavor ? ` # ${flavor}` : ''}`;
      if (remotePlayerClient()) {
        // The host rolls for a player: the result is in the chat, the macro does not get it
        handleSendChat(line);
        return 0;
      }
      const speaker = chatSpeaker();
      return Number(
        postLocalChat(withSpeakerNumbers(line, speaker), speaker).message?.rolls[0]?.['total'] ?? 0,
      );
    },
    notify: (msg) => notify(msg, 'info'),
    drawTable: (tableId) => handleRollTable(tableId),
  };
}

async function executeMacroById(macroId: string): Promise<void> {
  await macroCtrl.execute(macroId, macroApi());
  refreshWorkspaceState();
}

function whisperTargets(names: readonly string[]): string[] {
  return resolveWhisperNames(names, worldUsersList.value, actorsList.value, [
    t('game.topBar.roleGm'),
  ]);
}

/** Who speaks when the viewer writes: the selected creature, or their own character, as in Foundry. */
function chatSpeaker(): {
  scene: string | null;
  actor: string | null;
  token: string | null;
  alias: string;
} {
  const scene = currentSceneRef.value?.id ?? null;
  const selected = selectedTokenHud.value?.document;
  if (selected && canEditTokenDocument(selected)) {
    return { scene, actor: selected.actorId, token: selected.id, alias: selected.name };
  }
  const ownId =
    selectedCharacterId.value ??
    worldUsersList.value.find((u) => u.id === viewerUserId.value)?.characterId;
  const own = ownId ? actorsList.value.find((a) => a.id === ownId) : undefined;
  if (!own) return { scene, actor: null, token: null, alias: viewerName.value };
  const token = engineRef.value?.tokens.getAllTokens().find((tok) => tok.actorId === own.id);
  return { scene, actor: own.id, token: token?.id ?? null, alias: token?.name ?? own.name };
}

function explainChatError(error: ChatInputError, input: string): void {
  const reply = error.code === 'noRecipient' && /^\/reply\b/i.test(input);
  notify(
    t(`docs.chat.error.${reply ? 'noReply' : error.code}`, { detail: error.detail ?? '' }),
    'warning',
  );
}

type ChatSpeaker = ReturnType<typeof chatSpeaker>;

function postLocalChat(input: string, speaker: ChatSpeaker): ReturnType<typeof chatCtrl.postInput> {
  const posted = chatCtrl.postInput(input, {
    author: {
      id: viewerUserId.value,
      name: viewerName.value,
      role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
    defaultRollMode: chatRollMode.value,
    resolveWhisper: whisperTargets,
    speaker,
  });
  refreshWorkspaceState();
  return posted;
}

/** Posts what the viewer wrote. `giveBack` returns the text to the box when it was not posted. */
function handleSendChat(
  rawInput: string,
  giveBack?: () => void,
  speaker: ChatSpeaker = chatSpeaker(),
): void {
  const input = withSpeakerNumbers(rawInput.trim(), speaker);
  if (!input) return;
  const refuse = (error: ChatInputError): void => {
    explainChatError(error, input);
    giveBack?.();
  };
  const session = remotePlayerClient();
  let local: { kind: string; macroName?: string };
  if (session) {
    const { scene, actor, token, alias } = speaker;
    const outcome = chatInputCommand(
      input,
      chatRollMode.value,
      { sceneId: scene, actorId: actor, tokenId: token, alias },
      { resolve: whisperTargets, replyTo: () => chatCtrl.lastWhisperTo(viewerUserId.value) },
    );
    if ('error' in outcome) return refuse(outcome.error);
    if ('action' in outcome) {
      markUserSpeaking(viewerUserId.value);
      sendPlayerCommand(session, outcome.action, giveBack);
      return;
    }
    local = outcome.local;
  } else {
    const posted = postLocalChat(input, speaker);
    if (posted.error) return refuse(posted.error);
    if (posted.message) markUserSpeaking(viewerUserId.value);
    local = posted.command;
  }
  if (local.kind === 'help')
    pushToast({ title: t('docs.chat.help'), tone: 'info', timeout: 20_000 });
  else if (local.kind === 'clear') void handleClearChat();
  else if (local.kind === 'macro') {
    const found = macroCtrl.findByName(local.macroName ?? '');
    if (found) void executeMacroById(found.id);
    else {
      notify(t('docs.chat.error.noMacro', { detail: local.macroName ?? '' }), 'warning');
      giveBack?.();
    }
  }
}

const systemQuickRolls = computed(() => {
  void systemTypeLabels.value;
  return pluginManager.registry.getTokenHudProvider()?.quickRolls?.(sheetLocale.value) ?? [];
});
const quickRolls = computed(() =>
  props.showDicePanel
    ? systemQuickRolls.value.map(({ text, request }) => ({ text, label: request.label }))
    : null,
);

function rollDie(faces: number, blind: boolean): void {
  handleSendChat(`${blind ? '/br' : '/r'} 1d${faces}`);
}

/** Rolls for the only selected token, else for the character of the user. */
function rollQuick(index: number): void {
  const request = systemQuickRolls.value[index]?.request;
  if (!request) return;
  const { actor, token, alias } = chatSpeaker();
  handleSheetRoll(
    { ...request, skipDialog: 'always', speakerTokenId: token ?? undefined, speakerAlias: alias },
    actor ?? undefined,
  );
}

function handleExportChat(): void {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  const blob = new Blob([chatCtrl.exportLog('txt', viewer)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `delve-chat-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Deletes the whole log for everybody; only the GM may. */
async function handleClearChat(): Promise<void> {
  if (!isGm.value) {
    notify(t('sheets.rejectReason.FORBIDDEN'), 'warning');
    return;
  }
  const ok = await confirmDialog({
    title: t('docs.chat.clearConfirmTitle'),
    message: t('docs.chat.clearConfirm'),
    danger: true,
  });
  if (!ok) return;
  chatCtrl.clearLog();
  refreshWorkspaceState();
}

function inspectRoll(messageId: string): void {
  const message = chatMessages.value.find((m) => m.id === messageId);
  floatingWindows.open({
    id: `chat-inspect:${messageId}`,
    title: t('docs.chat.inspect.title', {
      name: message?.flavor || (message?.speaker.alias ?? ''),
    }),
    icon: 'glasses',
    width: 650,
    height: 500,
    minWidth: 420,
    minHeight: 260,
    component: RollInspector,
    props: {
      messageId,
      getMessages: () => chatMessages.value,
      getKinds: () => damageKinds.value,
      partOptions: (part: RollInspectionPart, domains: readonly string[]) =>
        pluginManager.registry.getCombatAutomation()?.partOptions?.(part, domains) ?? [],
    },
  });
}

function handleMessageCommand(messageId: string, command: ChatMessageCommand): void {
  if (command === 'inspect') {
    inspectRoll(messageId);
    return;
  }
  if (command === 'popout') {
    const message = chatMessages.value.find((m) => m.id === messageId);
    floatingWindows.open({
      id: `chat-message:${messageId}`,
      title: t('docs.chat.messageTitle', { name: message?.speaker.alias ?? '' }),
      icon: 'message-square',
      width: 340,
      height: 320,
      minWidth: 280,
      minHeight: 160,
      component: ChatMessageWindow,
      props: {
        messageId,
        getMessages: () => chatMessages.value,
        getContext: () => chatContext.value,
        handlers: {
          'roll-damage': handleFollowupDamage,
          'chat-action': handleChatCardAction,
          command: handleMessageCommand,
        },
      },
    });
    return;
  }
  const session = remotePlayerClient();
  if (session) {
    sendPlayerCommand(
      session,
      command === 'delete'
        ? { type: 'doc.delete', collection: 'ChatMessage', id: messageId }
        : { type: 'chat.reveal', messageId, visible: command === 'show' },
    );
    return;
  }
  if (command === 'delete') chatCtrl.removeMessages([messageId]);
  else {
    const gmIds = worldUsersList.value
      .filter((u) => u.role >= USER_ROLES.ASSISTANT)
      .map((u) => u.id);
    const doc = chatCtrl.updateMessage(messageId, chatVisibility(command === 'show', gmIds));
    if (doc) hostSessionRef.value?.state.upsertDocument('ChatMessage', doc);
  }
  refreshWorkspaceState();
}

function handleChatCardAction(ev: ChatCardAction): void {
  void chatCtrl.triggerCardAction({ ...ev, userId: viewerUserId.value });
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
    hasPin: (entryId, pageId) => pinOf(entryId, pageId) !== undefined,
    onJumpToPin: jumpToPin,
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
    postChatCard: (req) => handleSheetChatCard(req),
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
        const proto = effectivePrototype(actor);
        const token = engine.addToken({
          ...tokenFieldsFromPrototype(proto),
          name: entry.name ?? prototypeTokenName(actor),
          actorId: actor.id,
          x,
          y,
          width: entry.scale ? Math.max(0.5, proto.width * entry.scale) : proto.width,
          height: entry.scale ? Math.max(0.5, proto.height * entry.scale) : proto.height,
          hidden: entry.hidden ?? false,
          disposition: entry.disposition ?? proto.disposition,
          texture: {
            ...proto.texture,
            src: proto.texture.src || actor.img || '',
          },
        });
        const prepared = pluginManager.registry.runPrepareActorData(actor);
        const syncRes = pluginManager.registry.syncTokenFromActor(token, prepared, {
          ...tokenSyncOptions(actor.id),
          isCreate: true,
        });
        if (syncRes?.tokenPatch) engine.updateToken(token.id, syncRes.tokenPatch);
        const allSegments = expandMultiTokenSpawn(
          engine.tokens.getToken(token.id) ?? token,
          prepared,
          gridSize,
        );
        for (const seg of allSegments) syncTokenResourcesForToken(seg.id);
        spawned.push(...allSegments);
      });

      if (spawned.length > 0) {
        commitSceneMutation('spawn:encounter');
      }
      if (options?.addToCombat) {
        bringIntoCombat(spawned.map((token) => token.id));
        if (options.startCombat) moveCombat('start');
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
      storedPrototype: actor.prototypeToken,
      getPrototypeActor: () => {
        const found = actorsList.value.find((a) => a.id === actorId);
        return found ? { ...found, prototypeToken: effectivePrototype(found) } : null;
      },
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
/** Whether the person may put a region on the scene now; says why not. */
function mayDrawRegion(): boolean {
  if (!viewerMay('regionCreate')) notify(t('game.areaPlacement.noRight'), 'warning');
  else if (!isGm.value && gamePaused.value) notify(t('game.areaPlacement.paused'), 'warning');
  else return true;
  return false;
}

const doorReachRule = () => pluginManager.registry.getTokenSyncProvider()?.doorReach;

/** Whether the player may use this door now; says why not. The host checks it again. */
function mayUseDoor(door: WallDocument): boolean {
  const engine = engineRef.value;
  const grid = currentSceneRef.value?.grid;
  if (!viewerMay('doorToggle')) notify(t('game.doors.noRight'), 'warning');
  else if (gamePaused.value) notify(t('game.doors.paused'), 'warning');
  else if (engine && grid) {
    const selected = new Set(engine.tokens.getSelectedIds());
    const known = worldUsersList.value.find((u) => u.id === viewerUserId.value)?.characterId;
    const played = selectedCharacterId.value ?? known;
    const tokens = engine.tokens
      .getAllTokens()
      .filter(
        (token) =>
          (selected.has(token.id) || token.actorId === played) && canEditTokenDocument(token),
      );
    const rule = doorReachRule();
    if (reachesDoor({ door, grid, tokens, actorOf: getEffectiveActorForToken, rule })) return true;
    notify(t('game.doors.outOfReach'), 'warning');
  }
  return false;
}

/** A door is heard by those close to it. */
function hearDoor(
  heard: Pick<DoorSound, 'kind' | 'sound'> & { wallId: string | null; volume?: number },
) {
  const engine = engineRef.value;
  const door = engine?.getWalls().find(({ id }) => id === heard.wallId);
  const loudness = door
    ? engine!.loudnessAt(getWallMidpoint(door), DOOR_SOUND_RADIUS)
    : (heard.volume ?? 0);
  void playDoorSound(
    heard.sound,
    heard.kind,
    audioCtrl.getEffectiveVolume('environment', loudness),
  );
}

/** The person puts the area of an effect on the scene; an emanation goes around the token of its creature. */
function startPlacingArea(
  area: EffectArea,
  from: {
    name?: string;
    messageId?: string;
    tokenId?: string | null;
    actorId?: string | null;
  } = {},
): void {
  const engine = engineRef.value;
  if (!engine) return;
  if (!mayDrawRegion()) return;
  const { name, messageId, tokenId, actorId } = from;
  const known = tokenId && engine.tokens.getToken(tokenId) ? tokenId : null;
  engine.placeArea(
    { shape: area.shape, distance: area.distance, width: area.width },
    {
      name: name || undefined,
      messageId,
      tokenId:
        area.shape === 'emanation'
          ? (known ?? (actorId ? hudTokenIdForActor(actorId) : (controlledTokenIds()[0] ?? null)))
          : null,
    },
  );
  const aimed = area.shape === 'cone' || area.shape === 'line';
  notify(t(aimed ? 'game.areaPlacement.aimHint' : 'game.areaPlacement.hint'), 'info');
}

const isAreaOf =
  (message: ChatMessageDocument) =>
  (region: RegionDocument): boolean =>
    areaOrigin(region).messageId === message.id;

/** An area of the card that the viewer may remove. */
function hasTemplateOf(message: ChatMessageDocument): boolean {
  const engine = engineRef.value;
  const areas = engine?.getRegions().filter(isAreaOf(message)) ?? [];
  return areas.some(({ id }) => engine?.canEditObject({ kind: 'region', id }));
}

/** Targets of the viewer: those of other users never steer the viewer's rolls and buttons. */
function ownTargetTokens(): TokenDocument[] {
  const engine = engineRef.value;
  if (!engine) return [];
  return engine.tokens
    .getTargetsForUser(viewerUserId.value)
    .flatMap((id) => engine.tokens.getToken(id) ?? []);
}

/** Creatures the viewer deals damage to: the selected ones, or the own character; says so when nobody is. */
function damagedTokens(): TokenDocument[] {
  const tokens = controlledTokenIds().flatMap((id) => {
    const tok = engineRef.value?.tokens.getToken(id);
    return tok && canEditTokenDocument(tok) ? [tok] : [];
  });
  if (tokens.length === 0) notify(t('docs.hotbar.noTokens'), 'danger');
  return tokens;
}

function blockingShields(): readonly ShieldOption[] | null {
  const [token, ...others] = damagedTokens();
  if (!token) return null;
  const actor = others.length === 0 ? getEffectiveActorForToken(token) : null;
  const automation = pluginManager.registry.getCombatAutomation();
  return (actor && automation?.blockingShields?.(actor, sheetLocale.value)) ?? [];
}

// --- Checks against a target ---------------------------------------------------------------------------
/** Scenes of the session first: players change them while the GM looks at another scene. */
function storedScenes(): SceneDocument[] {
  const host = hostSessionRef.value?.state;
  return [...scenesById.values()].map((sc) => host?.getDocument('Scene', sc.id) ?? sc);
}

function sceneWithToken(tokenId: string): SceneDocument | null {
  return storedScenes().find((sc) => sc.tokens.some((tok) => tok.id === tokenId)) ?? null;
}

function tokenOnAnyScene(tokenId: string): TokenDocument | null {
  return (
    hudTokenDocument(tokenId) ??
    sceneWithToken(tokenId)?.tokens.find((tok) => tok.id === tokenId) ??
    null
  );
}

/** Changes a token of a scene that is not on the GM's canvas. */
function updateStoredToken(tokenId: string, patch: Partial<TokenDocument>): void {
  const scene = sceneWithToken(tokenId);
  if (!scene) return;
  const next: SceneDocument = {
    ...scene,
    tokens: scene.tokens.map((tok) => (tok.id === tokenId ? { ...tok, ...patch } : tok)),
    updatedAt: Date.now(),
  };
  scenesById.set(next.id, next);
  if (hostSessionRef.value?.state.getDocument('Scene', next.id)) {
    hostSessionRef.value.state.upsertDocument('Scene', next);
  }
  if (patch.delta) {
    const updatedTok = next.tokens.find((tok) => tok.id === tokenId);
    if (updatedTok) propagateTokenGroupDelta(updatedTok, patch.delta, false);
  }
  if (patch.delta || patch.statusEffects) queueEffectTracking();
}

// --- Regions --------------------------------------------------------------------------------------------
/** How tokens of the canvas have moved since the scene was looked at last. */
const walks = new Map<string, TokenPath>();
/** Questions of regions to whoever sits at this screen, one after the other. */
const regionQuestions = shallowRef<
  readonly {
    question: RegionQuestion;
    tokenName: string;
    resolve: (optionId: string | null) => void;
  }[]
>([]);
/** Questions the players have not answered yet. */
const askedPlayers = new Map<
  string,
  { userId: string; tokenId: string; resolve: (optionId: string | null) => void }
>();

function askHere(question: RegionQuestion): Promise<string | null> {
  return new Promise((resolve) => {
    // The token stands in another region now: the older question is void
    const isStale = (it: { question: RegionQuestion }): boolean =>
      it.question.tokenId === question.tokenId;
    for (const it of regionQuestions.value.filter(isStale)) it.resolve(null);
    const tokenName = tokenOnAnyScene(question.tokenId)?.name ?? '';
    regionQuestions.value = [
      ...regionQuestions.value.filter((it) => !isStale(it)),
      { question, tokenName, resolve },
    ];
  });
}

function answerHere(optionId: string | null): void {
  const [first, ...rest] = regionQuestions.value;
  regionQuestions.value = rest;
  first?.resolve(optionId);
}

function askPlayer(userId: string, question: RegionQuestion): Promise<string | null> {
  for (const [id, asked] of askedPlayers) {
    if (asked.tokenId !== question.tokenId) continue;
    askedPlayers.delete(id);
    asked.resolve(null);
  }
  return new Promise((resolve) => {
    if (!hostSessionRef.value?.state.askAboutRegion(userId, question)) {
      resolve(askHere(question));
      return;
    }
    askedPlayers.set(question.id, { userId, tokenId: question.tokenId, resolve });
  });
}

/** A change that nobody made by hand here: it is saved and shared, and no step to undo. */
function absorbSceneChange(before: SceneDocument): void {
  syncSceneMetaFromEngine();
  if (currentSceneRef.value) sceneHistory.absorb(currentSceneRef.value, before);
  publishActiveScene();
}

function showRegionNotice({ text, journalEntryId, journalPageId }: RegionNotice): void {
  if (text) notify(text, 'info');
  if (journalEntryId) handlePopoutJournal(journalEntryId, { initialPageId: journalPageId });
}

/** Refusals are told once in a while: a region may be entered many times. */
const refusedScripts = new Map<string, number>();

const regionRuntime = markRaw(
  new RegionRuntime({
    scene(sceneId) {
      if (sceneId === currentSceneRef.value?.id)
        return engineRef.value?.exportSceneDocument() ?? null;
      return sharedScene(sceneId) ?? scenesById.get(sceneId) ?? null;
    },
    change(sceneId, how, step) {
      const engine = engineRef.value;
      const shown = sceneId === currentSceneRef.value?.id ? engine?.exportSceneDocument() : null;
      if (engine && shown) {
        const next = how(shown);
        const before = new Map(shown.tokens.map((token) => [token.id, token]));
        for (const token of next.tokens) {
          const known = before.get(token.id);
          before.delete(token.id);
          if (known === token) continue;
          if (known) engine.updateToken(token.id, token);
          else engine.addToken(token);
          syncTokenResourcesForToken(token.id);
        }
        for (const id of before.keys()) engine.deleteToken(id);
        if (next.regions !== shown.regions) engine.setRegions(next.regions);
        if (step) commitSceneMutation(t(`game.regions.step.${step}`));
        else absorbSceneChange(shown);
      } else {
        const stored = sharedScene(sceneId) ?? scenesById.get(sceneId);
        if (!stored) return;
        const next = { ...how(stored), updatedAt: Date.now() };
        scenesById.set(sceneId, next);
        allScenesList.value = Array.from(scenesById.values());
        const host = hostSessionRef.value?.state;
        if (host) host.upsertDocument('Scene', next);
        else regionRuntime.changed(next);
      }
      if (followCombatants()) showEncounters();
    },
    isGm: (userId) => {
      const user = worldUsersList.value.find(({ id }) => id === userId);
      return user !== undefined && isGamemaster(user);
    },
    pause() {
      if (!pauseCtrl.isPaused()) handleTogglePause();
    },
    ask: (userId, question) => (userId ? askPlayer(userId, question) : askHere(question)),
    showText(sceneId, tokenId, text, audience) {
      const entries: TokenTextEntry[] = [{ kind: 'text', ...text }];
      if (sceneId === currentSceneRef.value?.id) showTokenTexts(tokenId, entries);
      hostSessionRef.value?.state.announceTokenTexts({ sceneId, tokenId, entries }, audience);
    },
    announce(sceneId, notice, gmOnly) {
      const host = hostSessionRef.value?.state;
      // The journal is for the players; the GM knows it
      showRegionNotice(host && !gmOnly ? { ...notice, journalEntryId: null } : notice);
      host?.announceRegion(sceneId, notice, gmOnly);
    },
    itemsOf: (token) => rawActorOfToken(token)?.items ?? [],
    changeItems(token, add, removeIds) {
      const shown = engineRef.value?.exportSceneDocument();
      if (tokenOnAnyScene(token.id)) changeTokenItems(token.id, add, removeIds);
      else if (token.actorLink && token.actorId) {
        const gone = new Set(removeIds);
        const items = actorsList.value.find(({ id }) => id === token.actorId)?.items ?? [];
        updateActorDoc(token.actorId, {
          items: [...items.filter((it) => !gone.has(it.id)), ...add],
        });
      }
      if (shown) absorbSceneChange(shown);
      queueEffectTracking();
    },
    async makeEffect(reference, token) {
      const item = await itemOfReference(reference);
      const actor = rawActorOfToken(token);
      if (!item || !actor) return [];
      // A condition would join the state of the creature; an item of its own can go with the region
      if (item.type === 'condition') return [item];
      return actorItems.make(actor, item);
    },
    macro: (macroId) => macroCtrl.getMacro(macroId),
    run: (script, event) => void runRegionScript(script, event),
    refused(regionId, sceneId) {
      const last = refusedScripts.get(regionId) ?? 0;
      if (Date.now() - last < 30_000) return;
      refusedScripts.set(regionId, Date.now());
      const region = storedScenes()
        .find(({ id }) => id === sceneId)
        ?.regions.find(({ id }) => id === regionId);
      notify(t('game.regions.scriptRefused', { name: region?.name ?? '' }), 'warning');
    },
    invoke(behavior, event) {
      void pluginManager.registry.invokeRegionBehavior(behavior.handlerId, event);
      // The numbers of a creature may depend on where it stands
      if (behavior.isPublic && event.tokenId) editorRevision.value += 1;
    },
    follow(userId, from, to, token) {
      const host = hostSessionRef.value?.state;
      if (host && from !== to) {
        const playing = worldUsersList.value.filter(
          (user) =>
            !isGamemaster(user) &&
            (user.id === userId ||
              (token.actorId !== null && user.characterId === token.actorId)) &&
            (host.sceneOfUser(user.id) ?? activeSceneId.value) === from,
        );
        const scene = scenesById.get(to);
        if (playing.length > 0 && scene && !sharedScene(to)) {
          host.upsertDocument('Scene', { ...scene, active: false });
          canvasBridge?.resync();
        }
        for (const { id } of playing) host.sendUserToScene(id, to);
      }
      if (userId !== null) return;
      if (currentSceneRef.value?.id !== to) handleViewScene(to);
      engineRef.value?.tokens.selectToken(token.id);
      engineRef.value?.panToToken(token.id);
    },
    showFloor(sceneId, token) {
      if (sceneId !== currentSceneRef.value?.id) return;
      if (!engineRef.value?.tokens.isSelected(token.id)) return;
      engineRef.value.showFloorAt(token.elevation);
      activeLevelId.value = engineRef.value.levels.getActiveLevel()?.id ?? null;
    },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }),
);

/** What the windows of the regions know about the game. */
const regionTools: RegionTools = {
  scenes: () => allScenesList.value,
  macros: () => macroCtrl.listMacros(),
  journals: () => journalsList.value,
  async item(reference) {
    const item = await itemOfReference(reference);
    if (!item) return null;
    const [kind, slug = ''] = reference.split('.');
    const img =
      kind === 'Condition' ? pluginManager.registry.getConditionVisual(slug)?.img : item.img;
    return { name: item.name, img: resolveEntityIcon(img, item.type) };
  },
  dropped(event) {
    const payload = readDragPayload(event);
    if (!payload) return null;
    if (payload.kind === 'Condition') {
      const value = payload.conditionValue ? `.${payload.conditionValue}` : '';
      return `Condition.${payload.slug || payload.id}${value}`;
    }
    if (payload.kind === 'CompendiumEntry') {
      return payload.documentType === 'Actor'
        ? null
        : `Compendium.${payload.packId ?? 'world'}.Item.${payload.id}`;
    }
    return payload.kind === 'Item' && !payload.actorId ? `Item.${payload.id}` : null;
  },
  handlers: () => pluginManager.registry.getRegionBehaviors(),
  sceneFields: () => pluginManager.registry.getSceneFields(),
  mayAllowScripts: () => viewerMay('regionScript'),
  openRegion: (id) => openObjectConfig({ kind: 'region', id }),
};

/** The creature of a token with what belongs to it, before anything is worked out. */
function rawActorOfToken(token: TokenDocument): ActorDocument | null {
  const actor = actorsList.value.find(({ id }) => id === token.actorId) ?? null;
  return token.actorLink ? actor : resolveEffectiveTokenActor(token, actor, (it) => it);
}

/** `Item.<id>` of this world or `Compendium.<pack>.Item.<id>`, as regions and imported scenes name it. */
async function itemOfReference(reference: string): Promise<ItemDocument | null> {
  if (reference.startsWith('Condition.')) {
    const [, slug = '', value] = reference.split('.');
    const label = conditionLabel(slug);
    return conditionOfPayload({
      kind: 'Condition',
      id: slug,
      slug,
      name: value ? `${label} ${value}` : label,
      ...(value ? { conditionValue: Number(value) } : {}),
    });
  }
  const id = reference.split('.').at(-1) ?? '';
  const own = itemsList.value.find((item) => item.id === id);
  if (own || reference.startsWith('Item.')) return own ?? null;
  const browser = pluginManager.registry.getCompendiumBrowser();
  for (const entryId of [id, `fvtt-${id}`]) {
    const found = await browser?.instantiateEntry?.(entryId, sheetLocale.value);
    if (found?.kind === 'Item') return found.doc;
  }
  return null;
}

async function runRegionScript(
  script: Pick<MacroDocument, 'name' | 'type' | 'command'>,
  event: RegionScriptEvent,
): Promise<void> {
  const { sceneId, tokenId, actorId } = event;
  const api = { ...macroApi(), sceneId, tokenId, actorId, event: { ...event } };
  const result = await macroCtrl.run({ id: event.behaviorId, ...script }, api);
  if (!result.ok) {
    notify(
      t('game.regions.scriptFailed', { name: script.name, reason: result.error ?? '' }),
      'danger',
    );
  }
  refreshWorkspaceState();
}

/** The regions of a session work from what the host has, whoever has changed it. */
function followHostedRegions(host: HostSessionController['state']): void {
  for (const scene of host.listDocuments('Scene')) regionRuntime.remember(scene);
  host.onMutation(({ collection, doc, originUserId, ways }) => {
    if (collection !== 'Scene' || !doc) return;
    const scene = doc as SceneDocument;
    const paths = new Map<string, TokenPath>();
    for (const [id, { waypoints }] of ways ?? []) {
      const height = scene.tokens.find((token) => token.id === id)?.elevation ?? 0;
      paths.set(id, {
        waypoints: waypoints?.map((p) => ({ x: p.x, y: p.y, elevation: p.elevation ?? height })),
      });
    }
    regionRuntime.changed(scene, { userId: originUserId ?? null, paths });
  });
}

/** Own tokens as this player has seen them last. */
const seenOwnTokens = new Map<string, { token: TokenDocument; sceneId: string }>();

/** A region has put a token of this player elsewhere: the view goes after it. */
function followOwnJumps(): void {
  const engine = engineRef.value;
  const sceneId = currentSceneRef.value?.id;
  if (!engine || !sceneId || !remotePlayerClient()) return;
  for (const token of engine.tokens.getAllTokens()) {
    if (!canEditTokenDocument(token)) continue;
    const known = seenOwnTokens.get(token.id);
    seenOwnTokens.set(token.id, { token, sceneId });
    if (!known || !hasJumped(known.token, token)) continue;
    const isHere =
      known.sceneId === sceneId && known.token.x === token.x && known.token.y === token.y;
    if (isHere) engine.showFloorAt(token.elevation);
    else engine.panToToken(token.id);
    activeLevelId.value = engine.levels.getActiveLevel()?.id ?? null;
  }
}

/** Where a creature stands, for the rules of the system: the environment, the terrain. */
function placeOf(actorId: string, tokenId?: string): PlaceView | null {
  const scope = pluginManager.registry.getSceneFields()?.scope;
  const current = currentSceneRef.value;
  const isThis = (token: TokenDocument): boolean =>
    tokenId ? token.id === tokenId : token.actorId === actorId && token.actorLink;
  const view = (scene: SceneDocument | null, regions: readonly RegionDocument[]): PlaceView => ({
    scene: (scope && scene?.flags[scope]) || {},
    behaviors: regions.flatMap(({ behaviors }) =>
      publicPlaces(behaviors).map(({ handlerId, config }) => ({ type: handlerId, config })),
    ),
  });
  const here = current?.tokens.find(isThis);
  if (here) return view(current, engineRef.value?.regionsOfToken(here.id) ?? []);
  if (keepsTime()) {
    for (const scene of storedScenes()) {
      const there = scene.id === current?.id ? undefined : scene.tokens.find(isThis);
      if (there) return view(scene, regionRuntime.regionsOf(there.id));
    }
  }
  return view(current, []);
}

/** All tokens of a multi-token group (troop) across the active scene or stored scenes. */
function allTokensForGroup(
  groupId: string,
  sceneId: string | null,
  linked: boolean,
): TokenDocument[] {
  const engine = engineRef.value;
  const activeId = currentSceneRef.value?.id ?? null;
  if (linked) {
    const out: TokenDocument[] = [];
    if (engine) out.push(...tokenGroupMembers(groupId, engine.tokens.getAllTokens()));
    for (const sc of storedScenes()) {
      if (sc.id === activeId && engine) continue;
      out.push(...tokenGroupMembers(groupId, sc.tokens));
    }
    return out;
  }
  if (engine && (!sceneId || sceneId === activeId)) {
    return tokenGroupMembers(groupId, engine.tokens.getAllTokens());
  }
  const target = sceneId ? storedScenes().find((sc) => sc.id === sceneId) : null;
  return target ? tokenGroupMembers(groupId, target.tokens) : [];
}

/** Other segments of a grouped token on the same scene (or all scenes if linked). */
function siblingsOfToken(token: TokenDocument): TokenDocument[] {
  const group = tokenGroupOf(token);
  if (!group) return [];
  const engine = engineRef.value;
  const onActive = Boolean(engine?.tokens.getToken(token.id));
  if (group.linked) {
    return allTokensForGroup(group.id, null, true).filter((t) => t.id !== token.id);
  }
  if (onActive && engine) {
    return tokenGroupSiblings(token, engine.tokens.getAllTokens());
  }
  const scene = sceneWithToken(token.id);
  return scene ? tokenGroupSiblings(token, scene.tokens) : [];
}

function liveTokensOfCombatant(combatant: CombatantDocument): TokenDocument[] {
  return tokensOfCombatant(
    combatant,
    engineRef.value?.tokens.getAllTokens() ?? [],
    currentSceneRef.value?.id ?? null,
  );
}

function anySceneTokensOfCombatant(combatant: CombatantDocument): TokenDocument[] {
  if (combatant.tokenGroupId) {
    const members = allTokensForGroup(
      combatant.tokenGroupId,
      combatant.sceneId,
      combatant.tokenGroupLinked,
    );
    if (members.length > 0) return members;
  }
  const single = combatant.tokenId ? tokenOnAnyScene(combatant.tokenId) : null;
  return single ? [single] : [];
}

/** Refreshes canvas bars/flashes for `tokenId` and every sibling segment in its troop group. */
function syncTokenAndGroupResources(tokenId: string, flash: 'damage' | 'heal' | null = null): void {
  syncTokenResourcesForToken(tokenId, flash);
  const tok = engineRef.value?.tokens.getToken(tokenId);
  if (!tok) return;
  for (const sib of siblingsOfToken(tok)) {
    if (onCanvas(sib.id)) syncTokenResourcesForToken(sib.id, flash);
  }
}

let propagatingTokenGroup = false;

/**
 * Propagates shared troop fields (`attributes.hp`, `hp`, `details.adjustment`) from one segment to all
 * sibling segments (and to the linked world actor when `group.linked` is true), mirroring `NPCPF2e#_preUpdate`.
 */
function propagateTokenGroupDelta(
  sourceToken: TokenDocument,
  delta: Record<string, unknown> | undefined,
  liveCanvas: boolean,
): void {
  if (propagatingTokenGroup) return;
  const group = tokenGroupOf(sourceToken);
  if (!group) return;
  const shared = extractSharedGroupSystemPatch(
    (delta?.system as Record<string, unknown> | undefined) ?? undefined,
  );
  if (!shared) return;
  propagatingTokenGroup = true;
  try {
    const engine = engineRef.value;
    for (const sib of siblingsOfToken(sourceToken)) {
      const mergedDelta = mergeSharedGroupSystemIntoDelta(sib.delta, shared);
      if (liveCanvas && engine?.tokens.getToken(sib.id)) {
        engine.updateToken(sib.id, { delta: mergedDelta });
        syncTokenResourcesForToken(sib.id);
      } else {
        updateStoredToken(sib.id, { delta: mergedDelta });
      }
    }
    if (group.linked && sourceToken.actorId) {
      const base = actorsList.value.find((a) => a.id === sourceToken.actorId);
      if (base) {
        updateActorDoc(base.id, {
          system: deepMergePlain(structuredClone(base.system) as Record<string, unknown>, shared),
        });
      }
    }
  } finally {
    propagatingTokenGroup = false;
  }
}

const onCanvas = (tokenId: string): boolean =>
  tokenId.startsWith(ACTOR_HUD_PREFIX) || Boolean(engineRef.value?.tokens.getToken(tokenId));

const checkWorld: CheckWorld = {
  automation: () => pluginManager.registry.getCombatAutomation() ?? null,
  token: tokenOnAnyScene,
  sceneOf(tokenId) {
    const engine = engineRef.value;
    const current = currentSceneRef.value;
    const scene = engine?.tokens.getToken(tokenId) && current ? current : sceneWithToken(tokenId);
    if (!scene) return null;
    return {
      tokens: scene === current && engine ? engine.tokens.getAllTokens() : scene.tokens,
      gridSize: scene.grid.size,
      gridDistance: scene.grid.distance,
    };
  },
  actorOfToken: getEffectiveActorForToken,
  sourceOfToken: (tok) =>
    resolveEffectiveTokenActor(
      tok,
      actorsList.value.find((a) => a.id === tok.actorId) ?? null,
      (a) => a,
    ),
  actor: getPreparedActorById,
  source: (id) => actorsList.value.find((a) => a.id === id) ?? null,
  message: (id) => chatCtrl.getMessage(id),
  item: (id) => itemsList.value.find((it) => it.id === id) ?? null,
  nestedItem: itemOfActor,
  hasPlayerOwner(actor) {
    const players = worldUsersList.value.filter((u) => u.role < USER_ROLES.GM);
    return players.some((u) => resolveOwnership(actor.ownership, u) >= OWNERSHIP_LEVELS.OWNER);
  },
  setting: (key) => getSystemSetting(key),
  locale: () => sheetLocale.value,
  setConditions(token, conditions) {
    for (const [slug, value] of Object.entries(conditions)) {
      if (onCanvas(token.id)) {
        applyConditionMutationToToken(token.id, slug, value);
        continue;
      }
      const tok = tokenOnAnyScene(token.id);
      if (!tok) continue;
      const base = actorsList.value.find((a) => a.id === tok.actorId) ?? null;
      const mut = buildConditionSyncMutation(tok, base, slug, value);
      if (mut.target === 'actor') {
        updateActorDoc(mut.actorId, { system: mut.systemPatch, items: mut.itemsPatch });
      } else {
        updateTokenDelta(tok.id, { delta: mut.delta, statusEffects: mut.statusEffects });
      }
    }
  },
  setSystem(token, patch) {
    const tok = tokenOnAnyScene(token.id);
    const base = actorsList.value.find((a) => a.id === tok?.actorId);
    if (!tok) return;
    if (tok.actorLink && base) {
      updateActorDoc(base.id, { system: { ...base.system, ...patch } });
      return;
    }
    const system = { ...(tok.delta?.system as Record<string, unknown> | undefined), ...patch };
    const delta = { ...tok.delta, system };
    updateTokenDelta(tok.id, { delta });
    if (!onCanvas(tok.id)) return;
    commitSceneMutation(t('game.hud.status'));
    editorRevision.value += 1;
  },
  changeItems(token, add, removeIds) {
    changeTokenItems(token.id, add, removeIds);
    if (!onCanvas(token.id)) return;
    commitSceneMutation(t('game.hud.status'));
    editorRevision.value += 1;
    syncSelectedTokenHud();
  },
  changeActorItems(actorId, add, removeIds) {
    const actor = actorsList.value.find((a) => a.id === actorId);
    if (!actor) return;
    const items = actor.items.filter((it) => !removeIds.includes(it.id));
    updateActorDoc(actorId, { items: [...items, ...add] });
  },
};

/** Damage changes creatures of any scene; the players see what happened to them. */
const damageWorld: DamageWorld = {
  ...checkWorld,
  write(
    token,
    {
      actorSystemPatch: system,
      actorItemsPatch: items,
      tokenDeltaPatch: delta,
      tokenStatusEffects,
    },
  ) {
    asDamage(() => {
      const actorId = token.actorId;
      if (actorId && (system || items)) {
        updateActorDoc(actorId, { ...(system ? { system } : {}), ...(items ? { items } : {}) });
      }
      const patch: Partial<TokenDocument> = {
        ...(delta ? { delta } : {}),
        ...(tokenStatusEffects ? { statusEffects: tokenStatusEffects } : {}),
      };
      if (delta) updateTokenDelta(token.id, patch);
      // A linked token on the canvas has followed its actor already
      else if (!onCanvas(token.id)) updateStoredToken(token.id, patch);
    });
  },
  settle(token, { hpAfter, instantDeath, healing }) {
    asDamage(() => {
      const isMarked = markDeadAtZero(token.id, hpAfter, instantDeath);
      if (!engineRef.value?.tokens.getToken(token.id)) return;
      if (isMarked || !token.actorLink) commitSceneMutation(t('game.combatAuto.damageReportTitle'));
      syncTokenAndGroupResources(token.id, healing ? 'heal' : 'damage');
    });
    syncSelectedTokenHud();
    refreshWorkspaceState();
  },
  hitPoints: (token) => resolveTokenHpState(token, getEffectiveActorForToken(token)),
  setHitPoints(token, value) {
    const actor = actorsList.value.find((a) => a.id === token.actorId) ?? null;
    const { max } = resolveTokenHpState(token, getEffectiveActorForToken(token));
    const mut = buildTokenHpMutation(token, actor, value, max);
    return mut.target === 'actor'
      ? { actorSystemPatch: mut.systemPatch }
      : { tokenDeltaPatch: mut.delta };
  },
  report(token, card, userId) {
    // Without a token the numbers of a sheet are only corrected
    if (token.id.startsWith(ACTOR_HUD_PREFIX)) return;
    const author = worldUsersList.value.find((u) => u.id === userId);
    chatCtrl.postCard(card, {
      author: {
        id: userId,
        name: author?.name ?? viewerName.value,
        role: author?.role ?? (isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER),
      },
      speaker: {
        scene: sceneWithToken(token.id)?.id ?? currentSceneRef.value?.id ?? null,
        actor: token.actorId,
        token: token.id,
        alias: token.name,
      },
    });
  },
  gmIds: gmUserIds,
  markUndone: (messageId) => patchMessageRoll(messageId, { undone: true }),
  say: (key, values) =>
    key === 'undone'
      ? t('game.combatAuto.plainUndone', values)
      : t(key === 'healing' ? 'game.combatAuto.plainHealing' : 'game.combatAuto.plainDamage', {
          actor: '{actor}',
          ...values,
        }),
};

/** Damage that waits for a bonus or a penalty (Shift). */
const pendingAdjustment = shallowRef<{ messageId: string; request: DamageRequest } | null>(null);

/** Damage goes through the host: only there is everything about the creature known. */
function dealCardDamage(messageId: string, request: DamageRequest): void {
  const session = remotePlayerClient();
  const message = checkWorld.message(messageId);
  if (session) {
    void askHost<readonly string[]>(session, {
      type: 'chat.action',
      action: 'applyDamage',
      messageId,
      ...request,
      tokenIds: [...request.tokenIds],
    }).then((warnings) => warnAll(warnings ?? []));
  } else if (message) {
    void when(applyCardDamage(damageWorld, message, request, viewerUserId.value), warnAll);
  }
}

function confirmAdjustment(amount: number): void {
  const waiting = pendingAdjustment.value;
  pendingAdjustment.value = null;
  if (!waiting) return;
  const { messageId, request } = waiting;
  // "+3" to healing is more healing
  dealCardDamage(messageId, { ...request, addend: amount * Math.sign(request.multiplier) });
}

function undoReportedDamage(messageId: string): void {
  const session = remotePlayerClient();
  const message = checkWorld.message(messageId);
  const done = (text: string | null | undefined): void => {
    if (text) notify(text, 'info');
  };
  if (session) {
    void askHost<string>(session, { type: 'chat.action', action: 'undoDamage', messageId }).then(
      done,
    );
  } else if (message) done(undoCardDamage(damageWorld, message));
}

/** Conditions and effects that follow from a check. The GM's machine does it for every roll. */
async function settleOutcome(
  message: ChatMessageDocument,
  { confirmed = false, option }: { confirmed?: boolean; option?: string } = {},
): Promise<void> {
  const roll = message.rolls[0] as Record<string, unknown> | undefined;
  if (!roll) return;
  if (!confirmed && !option) {
    endSpentEffects(checkWorld, message);
    if ((roll as unknown as StructuredRollCard).check?.initiative) setInitiativeFrom(message);
  }
  const author = worldUsersList.value.find((u) => u.id === message.author);
  const outcome = await applyOutcome(checkWorld, message, {
    hold: message.blind && author !== undefined && author.role < USER_ROLES.GM,
    confirmed,
    option,
  });
  if (!outcome) return;
  if (outcome.report || outcome.undo.length > 0) {
    patchMessageRoll(message.id, {
      ...(outcome.report ? { outcome: outcome.report } : {}),
      ...(outcome.undo.length > 0 ? { outcomeUndo: outcome.undo } : {}),
    });
  }
  for (const request of outcome.rolls) {
    chatCtrl.postStructuredRoll(
      { ...request, modifiers: undefined, raise: undefined, rollMode: message.rollMode },
      {
        author: {
          id: message.author,
          name: author?.name ?? message.speaker.alias ?? '',
          role: author?.role ?? USER_ROLES.PLAYER,
        },
        speaker: message.speaker,
      },
    );
  }
  refreshWorkspaceState();
}

/** Changes a posted roll here and for everybody who sees it. */
function patchMessageRoll(messageId: string, patch: Record<string, unknown>): void {
  const doc = chatCtrl.patchRoll(messageId, patch);
  if (doc) hostSessionRef.value?.state.upsertDocument('ChatMessage', doc);
}

function undoMessageOutcome(messageId: string): boolean {
  const message = chatCtrl.getMessage(messageId);
  if (!message || !undoOutcome(checkWorld, message)) return false;
  const outcome = (message.rolls[0] as Record<string, unknown>)['outcome'] as RollOutcomeReport;
  patchMessageRoll(messageId, { outcome: { ...outcome, undone: true } });
  return true;
}

/**
 * A link that a player rolls: it must stand in a text the player can read, and says about somebody else's
 * creature no more than the GM lets it.
 */
function linkOfPlayer(link: TextLinkRef, user: PlayerRoll['user']): TextLinkRef {
  const { params, messageId } = link;
  const loose: TextLinkRef = { params: { ...params, showdc: 'gm' } };
  if (messageId) {
    const message = chatCtrl.getMessage(messageId);
    const seen = message && filterDocumentForUser('ChatMessage', message, user);
    if (!seen) return loose;
    const written = hiddenCheckParams(message.content, params);
    return { messageId, params: written ?? params };
  }
  const { actor, item } = sourceOfText(checkWorld, link);
  const owner = actor ?? item;
  const level = owner ? resolveOwnership(owner.ownership, user) : OWNERSHIP_LEVELS.NONE;
  if (level < OWNERSHIP_LEVELS.OBSERVER) return loose;
  return level >= OWNERSHIP_LEVELS.OWNER ? link : { ...link, params: { ...params, showdc: 'gm' } };
}

/** The card of a player with links the host has checked. */
function cardWithCheckedLinks(
  card: PlayerRoll['card'],
  user: PlayerRoll['user'],
): PlayerRoll['card'] {
  const { check, damageRef } = card;
  return {
    ...card,
    ...(check?.link ? { check: { ...check, link: linkOfPlayer(check.link, user) } } : {}),
    ...(damageRef?.link
      ? { damageRef: { ...damageRef, link: linkOfPlayer(damageRef.link, user) } }
      : {}),
  };
}

/** A roll of a player as the host sees it: only the owner of a creature makes something happen with it. */
function hostedRoll({ user, card, speaker }: Pick<PlayerRoll, 'user' | 'card' | 'speaker'>): {
  owns: boolean;
  subject: CheckSubject;
  target: TokenDocument | null;
} {
  const actor = speaker.actor
    ? (actorsList.value.find((a) => a.id === speaker.actor) ?? null)
    : null;
  const owns = actor !== null && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER;
  const targets = hostSessionRef.value?.state.getTargetsOf(user.id) ?? [];
  // Damage goes to whom the attack went to, even when the player aims at somebody else by now
  const isAimed = (tokenId: string): boolean =>
    targets.includes(tokenId) ||
    (card.kind === 'damage' &&
      chatCtrl
        .getAllMessages()
        .some((m) => m.author === user.id && cardOfMessage(m)?.['targetTokenId'] === tokenId));
  const own = speaker.token ? tokenOnAnyScene(speaker.token) : null;
  const token = own?.actorId === actor?.id ? own : null;
  return {
    owns,
    subject: {
      token,
      actor: token ? getEffectiveActorForToken(token) : actor && getPreparedActorById(actor.id),
    },
    target:
      owns && card.targetTokenId && isAimed(card.targetTokenId)
        ? tokenOnAnyScene(card.targetTokenId)
        : null,
  };
}

const settleRolled = (message: ChatMessageDocument): void => void settleOutcome(message);

const rerollWorld: RerollWorld = {
  checks: checkWorld,
  chat: chatCtrl,
  setActorSystem: (actorId, system) => updateActorDoc(actorId, { system }),
  takeBack: (message) => void undoOutcome(checkWorld, message),
  say: (key, values) => t(`docs.chat.reroll.${key}`, values),
};

/** Rolls the check of a message again; the GM's machine does it for everybody. */
function rerollCheck(messageId: string, choice: RerollChoice): void {
  const session = remotePlayerClient();
  const answer = session
    ? askHost<string | null>(session, {
        type: 'chat.action',
        action: 'reroll',
        messageId,
        ...choice,
      })
    : rerollMessage(rerollWorld, messageId, choice, settleRolled);
  void when(answer, (reason) => {
    if (reason) notify(reason, 'warning');
    refreshWorkspaceState();
  });
}

/** Rolls of the players: the host adds the target's numbers, rolls and applies the result. */
const playerRollResolver: PlayerRollResolver = {
  prepare(roll) {
    const { formula } = roll;
    const card = cardWithCheckedLinks(roll.card, roll.user);
    const { owns, subject, target } = hostedRoll(roll);
    const request = requestOfCard({ ...card, check: owns ? card.check : undefined }, formula);
    // Damage of a text comes from its creature, whoever clicks on it
    const dealer = card.damageRef?.link && subjectOfLink(checkWorld, card.damageRef.link);
    return when(planRoll(checkWorld, request, subject, target, card.edits), (plan) => ({
      formula: plan.request.formula,
      card: cardOfRequest(plan.request),
      ...(plan.request.check?.initiative && isHiddenCombatant(subject.token)
        ? { rollMode: 'gmroll' }
        : {}),
      ...(dealer?.actor
        ? {
            speaker: {
              scene: roll.speaker.scene,
              actor: dealer.actor.id,
              token: dealer.token?.id ?? null,
              alias: dealer.token?.name || dealer.actor.name,
            },
          }
        : {}),
    }));
  },
  preview(roll) {
    const { owns, subject, target } = hostedRoll(roll);
    if (!owns) return null;
    const refusal =
      roll.card.check?.initiative && initiativeRefusal(subject.token, roll.speaker.alias);
    if (refusal) return refusal;
    const card = cardWithCheckedLinks(roll.card, roll.user);
    return previewForPlayer(checkWorld, requestOfCard(card, '1d20'), subject, target, card.edits);
  },
  rolled: settleRolled,
  applyDamage: ({ user, message, ...request }) =>
    applyCardDamage(damageWorld, message, request, user.id),
  undoDamage: (message) => undoCardDamage(damageWorld, message),
  setInitiative: (message) => setInitiativeFrom(message),
  actInCombat({ combatId, combatantId, act }) {
    actInCombat(combatId, combatantId, act);
    return null;
  },
  addToCombat({ combatId, tokenIds }) {
    const excluded = addTokensToCombat(encounterWorld, combatId, tokenIds);
    refreshWorkspaceState();
    return excluded;
  },
  reroll: (message, choice) =>
    when(rerollMessage(rerollWorld, message.id, choice, settleRolled), (reason) => {
      refreshWorkspaceState();
      return reason;
    }),
  damageToken: ({ user, tokenId, amount }) =>
    applyTypedDamage(damageWorld, tokenId, amount, user.id),
  prepareCard(card, { user, speaker }) {
    const actor = actorsList.value.find((a) => a.id === speaker.actor);
    const owns = actor && resolveOwnership(actor.ownership, user) >= OWNERSHIP_LEVELS.OWNER;
    return { ...card, actions: owns ? cardActions(checkWorld, actor, card.actions) : undefined };
  },
  trade: ({ user, act }) => tradeDesk?.act(user.id, act),
  answerRegion({ user, questionId, optionId }) {
    const question = askedPlayers.get(questionId);
    if (question?.userId !== user.id) return;
    askedPlayers.delete(questionId);
    question.resolve(optionId);
  },
  transferItem: ({ user, transfer }) => lootDesk.transfer(lootUser(user), transfer),
};

const linkRules = (): LinkRules => ({
  provider: pluginManager.registry.getTokenHudProvider() ?? null,
  rollData: (source) => checkWorld.automation()?.rollData?.(source) ?? {},
  locale: sheetLocale.value,
  getSetting: getSystemSetting,
});

/** Formulas and links that the viewer typed take their numbers from the creature that speaks. */
function withSpeakerNumbers(input: string, { actor, token }: ChatSpeaker): string {
  if (!/@|\[\[/.test(input)) return input;
  const source = sourceOfText(checkWorld, {
    actorId: actor ?? undefined,
    tokenId: token ?? undefined,
  });
  return settleTyped(input, source, linkRules());
}

/** Whose text a link stands in: what the window or the message says about itself. */
function textOriginOf(origin: EnricherOrigin): TextOrigin {
  const text = (key: string): string | undefined =>
    typeof origin[key] === 'string' ? (origin[key] as string) : undefined;
  return {
    actorId: text('actorId'),
    tokenId: text('tokenId'),
    itemId: text('itemId'),
    messageId: text('messageId'),
    ...(typeof origin['rank'] === 'number' ? { rank: origin['rank'] } : {}),
  };
}

const isOwnedByViewer = (doc: Pick<ActorDocument, 'ownership'>): boolean =>
  isGm.value || resolveOwnership(doc.ownership, viewerAcl()) >= OWNERSHIP_LEVELS.OWNER;

const viewerAcl = (): { id: string; role: UserRole } =>
  worldUsersList.value.find((u) => u.id === viewerUserId.value) ?? {
    id: viewerUserId.value,
    role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
  };

function linkViewer(reader: EnricherReader): TextLinkViewer {
  const source = sourceOfText(checkWorld, textOriginOf(reader.origin));
  return {
    isGm: reader.isGm,
    knowsDc: reader.knowsDc,
    mayAct: source.actor !== null && isOwnedByViewer(source.actor),
    source,
    getSetting: getSystemSetting,
  };
}

/** Links go to the chat from the texts of the viewer: a creature, an item, a message, a journal of the GM. */
function mayRepost(origin: EnricherOrigin): boolean {
  if (isGm.value) return true;
  const { messageId, ...own } = textOriginOf(origin);
  if (messageId && chatCtrl.getMessage(messageId)?.author === viewerUserId.value) return true;
  const { actor, item } = sourceOfText(checkWorld, messageId ? { messageId } : own);
  const owner = actor ?? item;
  return owner !== null && isOwnedByViewer(owner);
}

const speakerOfText = (origin: TextOrigin): ChatSpeaker | null => {
  const { actor, token } = sourceOfText(checkWorld, origin);
  if (!actor || !isOwnedByViewer(actor)) return null;
  const scene = currentSceneRef.value?.id ?? null;
  return { scene, actor: actor.id, token: token?.id ?? null, alias: token?.name || actor.name };
};

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Posts a link, so that others can roll it (`repostAction`). */
function repostLinks(posts: readonly EnricherPost[], from: EnricherOrigin): void {
  const origin = textOriginOf(from);
  const speaker = speakerOfText(origin) ?? chatSpeaker();
  const links = posts.map(({ text, name, hidden }) =>
    name ? `<span${hidden ? ' data-secret="gm"' : ''}>${escapeHtml(name)}</span> ${text}` : text,
  );
  const { itemId } = origin.messageId
    ? originOfMessage(chatCtrl.getMessage(origin.messageId)!)
    : origin;
  handleSheetChatCard(
    {
      title: '',
      content: `<p>${links.length > 1 ? checkGroup(links) : links.join('')}</p>`,
      itemId,
      speakerTokenId: speaker.token ?? undefined,
      speakerAlias: speaker.alias,
    },
    speaker.actor ?? undefined,
  );
}

interface EnricherRoller {
  readonly actor: ActorDocument;
  readonly roll: (request: SheetRollRequest) => void;
}

const SAVES: readonly string[] = ['fortitude', 'reflex', 'will'];

/**
 * Who rolls a link in a text (`inline-roll-links.ts`): whom the link names, the creature of the sheet it
 * stands in, all selected tokens, the character of the player, else the creature of the text (but never for
 * a save).
 */
function enricherRollers(
  from: EnricherOrigin,
  params: LinkParams,
  save: boolean,
): EnricherRoller[] {
  const byActor = (actor: ActorDocument | null, tokenId?: string): EnricherRoller[] =>
    actor && isOwnedByViewer(actor)
      ? [{ actor, roll: (req) => handleSheetRoll({ ...req, speakerTokenId: tokenId }, actor.id) }]
      : [];
  const { actor: owner, token } = sourceOfText(checkWorld, textOriginOf(from));
  if (params['roller'] === 'self') return byActor(owner, token?.id);
  if (params['roller'] === 'party') {
    return byActor(
      getPreparedActorById(actorsList.value.find((a) => a.type === 'party')?.id ?? null),
    );
  }
  const sheet = from['sheet'] as SheetContext | undefined;
  if (sheet?.documentType === 'Actor' && sheet.editable) {
    const actor = sheet.getDocument() as ActorDocument | null;
    if (actor && !['loot', 'party'].includes(actor.type)) return [{ actor, roll: sheet.roll }];
  }
  const selected = controlledTokenIds().flatMap((id) => {
    const tok = hudTokenDocument(id);
    const actor = tok && canEditTokenDocument(tok) ? getEffectiveActorForToken(tok) : null;
    return actor && !['loot', 'party'].includes(actor.type) ? byActor(actor, id) : [];
  });
  if (selected.length > 0) return selected;
  const own = byActor(getPreparedActorById(selectedCharacterId.value));
  return own.length > 0 || save ? own : byActor(owner, token?.id);
}

function handleEnricherCheck(
  check: ParsedCheckEnricher,
  ev: MouseEvent,
  from: EnricherOrigin,
): void {
  const rollers = enricherRollers(from, check.params, SAVES.includes(check.type.toLowerCase()));
  if (rollers.length === 0) {
    notify(t('docs.hotbar.noTokens'), 'warning');
    return;
  }
  const query = new URLSearchParams(check.params);
  const link: TextLinkRef = { ...textOriginOf(from), params: check.params };
  const answers = rollers.map(({ actor, roll }) => ({
    actor,
    roll,
    res: pluginManager.registry
      .getTokenHudProvider()
      ?.onHudAction?.(actor, `check-link:${query.toString()}`, sheetLocale.value, hudViewer(actor)),
  }));
  // Those who lack the statistic are left out; nobody has it: the roll was a mistake
  const reason = answers.every(({ res }) => res?.refused) ? answers[0]?.res?.message : undefined;
  if (reason) notify(reason, 'warning');
  for (const { actor, roll, res } of answers) {
    if (res?.refused) continue;
    const known = res?.rollRequest;
    const request: SheetRollRequest = known
      ? { ...known, ...(known.check ? { check: { ...known.check, link } } : {}) }
      : {
          label: check.label,
          formula: '1d20',
          kind: 'check',
          traits: check.traits,
          dc: check.dc ?? undefined,
          dcHidden: check.dcHidden,
        };
    roll({ ...request, skipDialog: ev.shiftKey, speakerAlias: actor.name });
  }
}

function handleEnricherDamage(
  damage: ParsedDamageEnricher,
  ev: MouseEvent,
  from: EnricherOrigin,
): void {
  const origin = textOriginOf(from);
  const source = sourceOfText(checkWorld, origin);
  const { actor, token, item } = source;
  const known = checkWorld.automation()?.prepareDamage !== undefined;
  const owner = origin.messageId
    ? chatCtrl.getMessage(origin.messageId)?.speaker.actor
    : origin.actorId;
  const mayAct = actor ? isOwnedByViewer(actor) : !owner;
  handleSheetRoll(
    {
      kind: 'damage',
      label: damage.params['name'] ?? item?.name ?? t('sheets.chat.damage'),
      formula: fillFormula(damage.formula, source, linkRules()),
      ...(known
        ? {
            damageRef: {
              source: 'text',
              item: item?.id ?? 'text',
              link: { ...origin, params: damage.params },
            },
          }
        : {
            damageType: damage.damageType ?? undefined,
            traits: damage.damageType ? [damage.damageType] : undefined,
          }),
      // Somebody else's creature: its numbers are not the player's to see
      skipDialog: mayAct ? (known ? ev.shiftKey : !ev.shiftKey) : 'always',
      speakerTokenId: token?.id,
      speakerAlias: actor?.name,
    },
    actor?.id,
  );
}

function handleEnricherTemplate({ label, ...area }: ParsedTemplateEnricher): void {
  startPlacingArea(area, { name: label });
}

function handleEnricherUuid(uuid: string, label: string): void {
  const parts = uuid.split('.');
  const lastId = parts[parts.length - 1] ?? uuid;
  const head = parts[0] ?? '';

  // `Actor.<id>.Item.<id>`: a thing somebody has
  const [, ownerId = '', kind] = parts;
  if (kind === 'Item' && (head === 'Actor' || head === 'Token')) {
    const tokenSheet = head === 'Token' ? buildTokenSheetContext(ownerId) : undefined;
    const owner = tokenSheet ? tokenSheet.getRawDocument() : actorHolder(ownerId)?.read();
    if (tokenSheet !== null && owner && itemOfActor(owner, lastId)) {
      const ownerActorId = tokenSheet ? hudTokenDocument(ownerId)?.actorId : ownerId;
      openItemSheet(lastId, ownerActorId, tokenSheet);
    } else {
      notify(t('game.loot.itemGone'), 'info');
    }
    return;
  }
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

/** A link to an action rolls for every selected creature, else for the character of the player. */
function runActionLink(slug: string, query: string, from: EnricherOrigin): void {
  const editable = (id: string | null | undefined): id is string =>
    Boolean(id && buildTokenHudSnapshotForId(id)?.canEdit);
  const { actorId, tokenId } = textOriginOf(from);
  const own = [
    hudTokenIdForActor(selectedCharacterId.value ?? ''),
    tokenId,
    hudTokenIdForActor(actorId ?? ''),
  ];
  const selected = controlledTokenIds().filter(editable);
  const rollers = selected.length > 0 ? selected : own.filter(editable).slice(0, 1);
  if (rollers.length === 0) notify(t('docs.hotbar.noTokens'), 'warning');
  for (const id of rollers)
    handleHudActionForToken(id, `act-link:${slug}${query ? `?${query}` : ''}`);
}

provideEnricherHandlers({
  onCheck: handleEnricherCheck,
  onDamage: handleEnricherDamage,
  onTemplate: (tmpl) => handleEnricherTemplate(tmpl),
  onUuid: (uuid, label) => handleEnricherUuid(uuid, label),
  onAction: (slug, query, _ev, from) => runActionLink(slug, query, from),
  onRepost: repostLinks,
  repostLabel: (from) => (mayRepost(from) ? t('docs.chat.repost') : null),
  damageTypeLabel: (slug) => traitLabel(slug),
  checkLink: (params, reader) =>
    linkRules().provider?.checkLink?.(params, sheetLocale.value, linkViewer(reader)) ?? null,
  damageLink: (params, label, reader) =>
    linkRules().provider?.damageLink?.(params, sheetLocale.value, linkViewer(reader), label) ??
    null,
  areaLink: (params, reader) =>
    pluginManager.registry
      .getTokenHudProvider()
      ?.areaLink?.(params, sheetLocale.value, linkViewer(reader)) ?? null,
  fillFormula: (formula, from) =>
    fillFormula(formula, sourceOfText(checkWorld, textOriginOf(from)), linkRules()),
  actionLink: (slug, params, isGm) =>
    pluginManager.registry
      .getTokenHudProvider()
      ?.actionLink?.(slug, params, sheetLocale.value, isGm) ?? null,
  onInlineRoll: ({ formula, mode, flavor }, _ev, from) => {
    const command = mode.startsWith('/') ? mode : '/r';
    handleSendChat(
      `${command} ${formula}${flavor ? ` # ${flavor}` : ''}`,
      undefined,
      speakerOfText(textOriginOf(from)) ?? undefined,
    );
  },
  localize: (key) => {
    const translated = t(key);
    return translated === key ? key.split('.').pop() || key : translated;
  },
});

/** Rolls what is ready to be rolled: here, or on the host when this machine belongs to a player. */
function executeResolvedRoll(req: SheetRollRequest, actorId?: string): void {
  markUserSpeaking(viewerUserId.value);
  const flavor = req.flavor ?? req.label;
  const rollMode = req.rollMode ?? chatRollMode.value;
  const card = cardOfRequest(req);
  const tokenId = req.speakerTokenId ?? selectedTokenHud.value?.document.id ?? null;
  const session = remotePlayerClient();
  if (session) {
    sendPlayerCommand(
      session,
      sheetRollCommand({
        formula: req.formula,
        flavor,
        content: req.content,
        rollMode,
        card,
        speaker: {
          sceneId: currentSceneRef.value?.id ?? null,
          actorId: actorId ?? null,
          tokenId,
          alias: req.speakerAlias ?? null,
        },
      }),
    );
  } else {
    const message = chatCtrl.postStructuredRoll(
      { ...card, label: req.label, formula: req.formula, flavor, content: req.content, rollMode },
      {
        author: {
          id: viewerUserId.value,
          name: viewerName.value,
          role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
        },
        defaultRollMode: chatRollMode.value,
        speaker: {
          scene: currentSceneRef.value?.id ?? null,
          actor: actorId ?? null,
          token: tokenId,
          alias: req.speakerAlias ?? viewerName.value,
        },
      },
    );
    refreshWorkspaceState();
    void settleOutcome(message);
  }
  if (req.spend) spendForRoll(req.spend, tokenId, actorId);
  if (req.spentText) {
    const { spentText, speakerAlias } = req;
    handleSheetChatCard({ title: spentText, content: '', speakerAlias }, actorId);
  }
}

/** Ammunition and thrown consumables go with the roll, not with the click that opened its dialog. */
function spendForRoll(
  spend: NonNullable<SheetRollRequest['spend']>,
  tokenId: string | null,
  actorId: string | undefined,
): void {
  const token = tokenId ? tokenOnAnyScene(tokenId) : null;
  const base = actorsList.value.find((a) => a.id === (token?.actorId ?? actorId)) ?? null;
  const own = token && base ? resolveEffectiveTokenActor(token, base, (a) => a) : base;
  const left = own && spend(own.items);
  if (!own || !left) return;
  if (token && !token.actorLink) {
    const kept = new Set(left.map((it) => it.id));
    const before = new Map(own.items.map((it) => [it.id, it]));
    changeTokenItems(
      token.id,
      left.filter((it) => before.get(it.id) !== it),
      own.items.filter((it) => !kept.has(it.id)).map((it) => it.id),
    );
  } else {
    updateActorDoc(own.id, { items: [...left] });
  }
  editorRevision.value += 1;
  syncSelectedTokenHud();
}

/** A roll on its way: who makes it against whom, and what its dialog shows. */
interface OpenRoll {
  readonly id: string;
  readonly request: SheetRollRequest;
  readonly actorId?: string;
  readonly subject: CheckSubject;
  readonly target: TokenDocument | null;
  readonly plan: RollPlan;
}

const openRolls = shallowRef<readonly OpenRoll[]>([]);

/** Shift at the last click or key: buttons of the HUD, the cards and the menus roll without telling. */
let clickedWithShift = false;
const noteShift = (ev: MouseEvent | KeyboardEvent): void => {
  clickedWithShift = ev.shiftKey;
};
onMounted(() => {
  window.addEventListener('click', noteShift, true);
  window.addEventListener('keydown', noteShift, true);
});
onUnmounted(() => {
  window.removeEventListener('click', noteShift, true);
  window.removeEventListener('keydown', noteShift, true);
});

/**
 * The token a creature speaks through: the named one, the selected one of this actor, or any of them on the
 * scene. A roll from a sheet belongs to its actor, whatever token is selected.
 */
function speakingToken(actorId?: string, tokenId?: string | null): TokenDocument | null {
  const tokens = engineRef.value?.tokens;
  const selected = selectedTokenHud.value?.document ?? null;
  return (
    tokens?.getToken(tokenId ?? '') ??
    (tokenId ? tokenOnAnyScene(tokenId) : null) ??
    (!actorId || selected?.actorId === actorId ? selected : null) ??
    (actorId ? (tokens?.getAllTokens().find((tok) => tok.actorId === actorId) ?? null) : null)
  );
}

function handleSheetRoll(req: SheetRollRequest, actorId?: string): void {
  const token = speakingToken(actorId, req.speakerTokenId);
  const subject: CheckSubject = {
    token,
    actor: token ? getEffectiveActorForToken(token) : getPreparedActorById(actorId ?? null),
  };
  const joining = req.check?.initiative === true;
  const isHosted = remotePlayerClient() !== null;
  const refusal = joining && !isHosted && initiativeRefusal(token, req.speakerAlias);
  if (refusal) {
    tellInitiative(refusal);
    return;
  }
  const known = req.kind === 'damage' && req.damageRef !== undefined;
  const aimed =
    known ||
    req.kind === 'attack' ||
    req.kind === 'spell' ||
    (req.check !== undefined &&
      !req.check.card &&
      checkWorld.automation()?.concernsTarget?.(req.check) !== false);
  const target =
    (req.targetTokenId ? tokenOnAnyScene(req.targetTokenId) : null) ?? ownTargetTokens()[0] ?? null;
  const request: SheetRollRequest = {
    ...req,
    ...(joining && isHiddenCombatant(token) ? { rollMode: 'gmroll' } : {}),
    speakerTokenId: token?.id,
    // The name on the scene: the actor may be called what the players do not know yet
    speakerAlias: token?.name || req.speakerAlias,
    targetTokenId: aimed ? target?.id : undefined,
    targetName: (aimed && target?.name) || req.targetName,
  };

  // Shift turns the choice of the user over. A bare damage formula is rolled at once unless asked otherwise.
  const shifted = Boolean(req.skipDialog ?? clickedWithShift);
  const asks =
    req.skipDialog !== 'always' &&
    (req.kind !== 'damage'
      ? shifted !== props.showCheckDialogs
      : known
        ? shifted !== props.showDamageDialogs
        : req.skipDialog === false);
  const roll = { id: crypto.randomUUID(), request, actorId, subject, target };
  if (!asks && isHosted && !joining) {
    executeResolvedRoll(request, actorId);
    return;
  }
  void when(planOf(roll), (plan) => {
    if (plan.refusal) {
      tellInitiative(plan.refusal);
      return;
    }
    if (plan.warning) notify(plan.warning, 'warning');
    // A miss without splash damage
    if (known && !plan.request.formula) return;
    if (asks) openRolls.value = [...openRolls.value, { ...roll, plan }];
    else executeResolvedRoll(plan.request, actorId);
  });
}

/** What the roll looks like now. A player asks the host, who alone knows the target. */
function planOf(
  { request, subject, target }: Omit<OpenRoll, 'plan'>,
  edits?: RollEdits,
): Eventually<RollPlan & { readonly refusal?: InitiativeRefusal }> {
  const session = remotePlayerClient();
  if (!session) return planRoll(checkWorld, request, subject, target, edits);
  const own = plainPlan(checkWorld, request, edits);
  const isDamage = request.kind === 'damage';
  if (isDamage ? !request.damageRef : !request.check) return own;
  return session.state
    .sendCommand<CheckPreview | DamagePreview | InitiativeRefusal | null>({
      type: 'check.prepare',
      card: cardOfRequest({ ...request, edits }),
      speaker: {
        sceneId: currentSceneRef.value?.id ?? null,
        actorId: subject.actor?.id ?? null,
        tokenId: subject.token?.id ?? null,
      },
    })
    .then(
      (preview) => {
        if (!preview) return own;
        if ('error' in preview) return { ...own, refusal: preview };
        const asked = { ...request, edits };
        return 'base' in preview
          ? { request: asked, preview: own.preview, damage: preview }
          : { request: asked, preview };
      },
      () => own,
    );
}

function editRoll(id: string, edits: RollEdits): void {
  const roll = openRolls.value.find((r) => r.id === id);
  if (!roll) return;
  const answer = planOf(roll, edits);
  latestEdits.set(id, edits);
  void when(answer, (plan) => {
    // The answer to an earlier change may come after that to a later one
    if (latestEdits.get(id) !== edits) return;
    openRolls.value = openRolls.value.map((r) => (r.id === id ? { ...r, plan } : r));
  });
}
const latestEdits = new Map<string, RollEdits>();

function closeRoll(id: string): void {
  openRolls.value = openRolls.value.filter((r) => r.id !== id);
  latestEdits.delete(id);
}

/** The board may have changed while the dialog was open: the roll is prepared once more. */
function confirmRoll(roll: OpenRoll, edits: RollEdits | undefined, rollMode: RollMode): void {
  closeRoll(roll.id);
  const session = remotePlayerClient();
  const ready = session ? roll.plan : planOf(roll, edits);
  void when(ready, ({ request }) =>
    executeResolvedRoll(
      { ...request, ...(session && request.edits ? { edits } : {}), rollMode },
      roll.actorId,
    ),
  );
}

// Register live chat card action handlers (IWR damage, Shield Block, Heal, Undo Damage, Hero Point Reroll, Place Template)
function registerChatCardActionHandlers(): () => void {
  const unsubs = [
    chatCtrl.registerCardAction(
      'applyDamage',
      ({ rollIndex = 0, multiplier = 1, adjust, shieldBlock }, msg) => {
        const { token: speakerId } = msg.speaker;
        const speaker = speakerId ? tokenOnAnyScene(speakerId) : null;
        const hitsSpeaker = cardOfMessage(msg)?.['hitsSpeaker'] === true;
        const tokenIds = !hitsSpeaker
          ? damagedTokens().map((tok) => tok.id)
          : speaker && canEditTokenDocument(speaker)
            ? [speaker.id]
            : [];
        if (tokenIds.length === 0) return;
        const request: DamageRequest = {
          rollIndex,
          multiplier,
          addend: 0,
          tokenIds,
          ...(shieldBlock ? { shieldBlock } : {}),
        };
        if (adjust) pendingAdjustment.value = { messageId: msg.id, request };
        else dealCardDamage(msg.id, request);
      },
    ),
    chatCtrl.registerCardAction('undoDamage', (_payload, msg) => undoReportedDamage(msg.id)),
    chatCtrl.registerCardAction('systemAction', (payload, msg) =>
      handleCardSystemAction(msg, payload.systemActionId ?? ''),
    ),
    chatCtrl.registerCardAction('applyOutcome', ({ systemActionId: option }, msg) => {
      const roll = msg.rolls[0] as { outcome?: RollOutcomeReport } | undefined;
      const outcome = roll?.outcome;
      if (!isGm.value || outcome?.undone) return;
      if (outcome?.options?.some((o) => o.id === option)) void settleOutcome(msg, { option });
      else if (outcome?.pending) void settleOutcome(msg, { confirmed: true });
    }),
    chatCtrl.registerCardAction('undoOutcome', (payload) => {
      if (!isGm.value || !undoMessageOutcome(payload.messageId)) return;
      notify(t('game.combatAuto.outcomeUndoneToast'), 'info');
      refreshWorkspaceState();
    }),
    chatCtrl.registerCardAction('reroll', ({ messageId, resource, keep }) =>
      rerollCheck(messageId, { resource, keep }),
    ),
    chatCtrl.registerCardAction('placeTemplate', (_payload, msg) => {
      const first = msg.rolls[0] as Record<string, unknown> | undefined;
      const area = first?.['template'] as ChatCardAreaMeta | undefined;
      if (!area || typeof area.distance !== 'number' || !isEffectAreaShape(area.shape)) return;
      const { actor: actorId, token: tokenId } = msg.speaker;
      const title = first?.['title'];
      const name = typeof title === 'string' ? title : undefined;
      startPlacingArea(area, { name, messageId: msg.id, tokenId, actorId });
    }),
    chatCtrl.registerCardAction('clearTemplates', (_payload, msg) => {
      engineRef.value?.removeRegions(isAreaOf(msg));
    }),
    chatCtrl.registerCardAction('setInitiative', (_payload, msg) => {
      const session = remotePlayerClient();
      if (!session) {
        tellInitiative(setInitiativeFrom(msg));
        return;
      }
      void session.state
        .sendCommand<InitiativeAnswer | null>({
          type: 'chat.action',
          action: 'setInitiative',
          messageId: msg.id,
        })
        .then((answer) => answer && tellInitiative(answer))
        .catch(() => {});
    }),
  ];

  return () => {
    for (const off of unsubs) off();
  };
}
const disposeChatCardActions = registerChatCardActionHandlers();

/** What became of the wish to take a check as initiative. */
type InitiativeRefusal = { readonly error: 'noEncounter' | 'noToken'; readonly name: string };
type InitiativeAnswer = { readonly name: string; readonly value: number } | InitiativeRefusal;

/** Token of the creature that made the check, when its total may become the initiative. */
function initiativeToken(msg: ChatMessageDocument): TokenDocument | null {
  const isOwn = msg.author === viewerUserId.value && !msg.blind;
  const roll = msg.rolls[0] as (StructuredRollCard & { total?: number }) | undefined;
  if (!(isGm.value || isOwn) || typeof roll?.total !== 'number' || !roll.check) return null;
  const allowed = pluginManager.registry
    .getCombatAutomation()
    ?.setsInitiative?.(roll.check, roll.traits ?? []);
  const token = allowed && msg.speaker.token ? tokenOnAnyScene(msg.speaker.token) : null;
  return token?.actorId ? token : null;
}

/** The encounter a token fights in: the GM may look at another scene. */
const encounterOf = (token: TokenDocument | null): CombatDocument | null =>
  combatCtrl.getActiveCombat((token && encounterWorld.place(token.id)?.sceneId) || undefined);

/** Puts the creature into the active encounter with the total of its check. */
function setInitiativeFrom(msg: ChatMessageDocument): InitiativeAnswer {
  const token = msg.speaker.token ? tokenOnAnyScene(msg.speaker.token) : null;
  const name = token?.name ?? msg.speaker.alias ?? '';
  const combat = encounterOf(token);
  if (!combat) return { error: 'noEncounter', name };
  const combatant = token && combatantOfToken(encounterWorld, combat.id, token.id);
  if (!combatant) return { error: 'noToken', name };
  const roll = msg.rolls[0] as (Partial<StructuredRollCard> & { total?: number }) | undefined;
  const value = Number(roll?.total ?? 0);
  combatCtrl.setInitiative(combat.id, combatant.id, value, roll?.check?.statistic ?? null);
  refreshWorkspaceState();
  syncSelectedTokenHud();
  return { name, value };
}

/** Why the creature cannot roll initiative now; the encounters are known to the host alone. */
function initiativeRefusal(
  token: TokenDocument | null,
  name?: string | null,
): InitiativeRefusal | null {
  const combat = encounterOf(token);
  if (combat && token) return null;
  return { error: combat ? 'noToken' : 'noEncounter', name: token?.name ?? name ?? '' };
}

/** Initiative of a hidden combatant is for the GM. */
const isHiddenCombatant = (token: TokenDocument | null): boolean => {
  if (!token) return false;
  const sceneId = encounterWorld.place(token.id)?.sceneId ?? null;
  return (
    (encounterOf(token)?.combatants.find((c) => combatantMatchesToken(c, token, sceneId))?.hidden ??
      token.hidden) === true
  );
};

function tellInitiative(answer: InitiativeAnswer): void {
  const { name } = answer;
  if ('error' in answer) notify(t(`docs.combat.${answer.error}`, { name }), 'danger');
  else notify(t('docs.combat.initiativeSet', { name, value: answer.value }), 'info');
}

/** Initiative is a check like any other (`Combat#rollInitiative`): with its window, card and reroll. */
/** Right click on the die of the combat panel: initiative with another statistic, this once. */
function askInitiativeStatistic({ id, tokenId, actorId }: CombatantDocument): void {
  const token = tokenId ? tokenOnAnyScene(tokenId) : null;
  const actor = token ? getEffectiveActorForToken(token) : getPreparedActorById(actorId);
  const known =
    actor &&
    pluginManager.registry.getCombatHooks()?.initiativeStatistics?.(actor, sheetLocale.value);
  if (!known) return;
  const prefix = 'initiative?';
  hudDialog.value = {
    dialog: {
      title: t('docs.combat.panel.statistic'),
      form: {
        actionPrefix: prefix,
        confirmLabel: t('docs.combat.rollOne'),
        fields: [
          {
            id: 'statistic',
            type: 'select',
            label: t('docs.combat.initiative'),
            value: known.selected,
            options: [...known.options],
          },
        ],
      },
    },
    actorId: actorId ?? undefined,
    tokenId: tokenId ?? '',
    run: (answer) => {
      const statistic = new URLSearchParams(answer.slice(prefix.length)).get('statistic');
      const combatant = activeCombat.value?.combatants.find((c) => c.id === id);
      if (combatant && statistic) rollInitiativeOf([combatant], undefined, statistic);
    },
  };
}

function rollInitiativeOf(
  combatants: readonly CombatantDocument[],
  rollMode?: RollMode,
  statistic?: string,
): void {
  const system = pluginManager.registry.getCombatHooks()?.initiativeRoll;
  for (const { tokenId, actorId, name } of combatants) {
    const token = tokenId ? tokenOnAnyScene(tokenId) : null;
    const actor = token ? getEffectiveActorForToken(token) : getPreparedActorById(actorId);
    const known = actor && system?.(actor, sheetLocale.value, statistic);
    handleSheetRoll(
      {
        label: t('docs.combat.initiative'),
        formula: '1d20',
        kind: 'check',
        ...known,
        check: { action: 'initiative', ...known?.check, initiative: true },
        ...(rollMode ? { rollMode } : {}),
        speakerTokenId: tokenId ?? undefined,
        speakerAlias: name,
      },
      actorId ?? undefined,
    );
  }
}

/** The damage buttons of an attack or spell card: a damage roll by the same speaker against the same target. */
function handleFollowupDamage(messageId: string, outcome?: DamageOutcome): void {
  const msg = chatCtrl.getAllMessages().find((m) => m.id === messageId);
  const card =
    msg && (cardOfMessage(msg) as (StructuredRollCard & Record<string, unknown>) | undefined);
  if (!msg || !card?.damageFormula) return;
  const { damageType, damageRef } = card;
  const name = card.title || msg.flavor;
  const heals = damageType === 'healing' || card.traits?.includes('healing');
  const traits = [...new Set([damageType, heals ? 'healing' : undefined])].filter(
    (trait) => trait !== undefined,
  );
  handleSheetRoll(
    {
      kind: 'damage',
      label: name
        ? t(damageType === 'healing' ? 'sheets.chat.healingOf' : 'sheets.chat.damageOf', { name })
        : t('sheets.chat.rollDamage'),
      formula: card.damageFormula,
      damageType,
      damageRef: damageRef && {
        ...damageRef,
        ...(itemOfMessage(msg) ? { message: msg.id } : {}),
        ...(outcome ? { outcome } : {}),
      },
      targetTokenId: card.targetTokenId ?? undefined,
      traits: traits.length > 0 ? traits : undefined,
      img: card.img,
      speakerAlias: msg.speaker.alias ?? undefined,
      speakerTokenId: msg.speaker.token ?? undefined,
    },
    msg.speaker.actor ?? undefined,
  );
}

/** `replaces`: the card of the chat that this one takes the place of. */
function handleSheetChatCard(req: SheetChatCardRequest, actorId?: string, replaces?: string): void {
  const { title, subtitle, itemId, item } = req;
  const rollMode = req.rollMode ?? chatRollMode.value;
  const token = actorId ? speakingToken(actorId, req.speakerTokenId) : null;
  const rank = req.damageRef?.rank;
  const known = sourceOfText(checkWorld, { actorId, tokenId: token?.id, itemId, rank });
  const source = item ? { ...known, item } : known;
  const content = settleLinks(req.content, source, linkRules());
  const look = {
    title,
    traits: req.traits,
    damageFormula: req.damageFormula,
    damageType: req.damageType,
    damageRef: req.damageRef,
    damageKinds: req.damageKinds,
    img: req.img,
    actionCost: req.actionCost,
    template: req.template,
    actions: req.actions,
    notes: req.notes,
    footer: req.footer,
    footerHidden: req.footerHidden,
    collapsed: req.collapsed,
  };
  const session = remotePlayerClient();
  if (session) {
    sendPlayerCommand(session, {
      type: 'chat.send',
      content,
      flavor: subtitle ? `${title} — ${subtitle}` : title,
      itemId,
      item,
      card: look,
      rollMode,
      replaces,
      speaker: {
        sceneId: currentSceneRef.value?.id ?? null,
        actorId: actorId ?? null,
        tokenId: token?.id ?? null,
        alias: req.speakerAlias ?? null,
      },
    });
    return;
  }
  const card = {
    ...look,
    subtitle,
    content,
    itemId,
    item,
    formula: req.formula,
    actions: cardActions(checkWorld, actorId ? getPreparedActorById(actorId) : null, req.actions),
    rollMode,
  };
  if (replaces) {
    const doc = chatCtrl.replaceCard(replaces, card);
    if (doc) hostSessionRef.value?.state.upsertDocument('ChatMessage', doc);
  } else {
    chatCtrl.postCard(card, {
      author: {
        id: viewerUserId.value,
        name: viewerName.value,
        role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
      },
      defaultRollMode: chatRollMode.value,
      speaker: {
        scene: currentSceneRef.value?.id ?? null,
        actor: actorId ?? null,
        token: token?.id ?? null,
        alias: token?.name || (req.speakerAlias ?? viewerName.value),
      },
    });
  }
  refreshWorkspaceState();
}

/** `userColorForActor`: of the user whose character it is, else of a player who owns it, else of the GM. */
function userColorOf(actor: ActorDocument | null | undefined): string | undefined {
  const users = worldUsersList.value;
  const user =
    (actor &&
      (users.find((u) => u.characterId === actor.id) ??
        users.find((u) => hasPlayerOwner(actor, [u])))) ??
    users.find((u) => u.role === USER_ROLES.GM);
  return user?.color;
}

/** What the rules of the game system want to know of a scene. */
function sceneRules(scene: SceneDocument | null): SceneRulesView {
  const scope = pluginManager.registry.getSceneFields()?.scope;
  return {
    tokenVision: scene?.tokenVision !== false,
    flags: (scope && scene?.flags[scope]) || {},
  };
}

function tokenSyncOptions(
  actorId?: string | null,
  scene: SceneDocument | null = currentSceneRef.value,
): TokenSyncContext {
  const setting = (key: string): boolean => getSystemSetting(key) !== false;
  return {
    rulesBasedVision: setting('rulesBasedVision'),
    autoscale: setting('tokensAutoscale'),
    scene: sceneRules(scene),
    userColor: userColorOf(actorsList.value.find((a) => a.id === actorId)),
  };
}

/**
 * Brings every scene token of an actor in step with it: name, portrait, conditions, bars, and what the
 * system derives (size, senses, auras, overrides). Without a patch everything derived is refreshed.
 */
function syncTokensOfActor(
  actorId: string,
  patch: Partial<ActorDocument> = { system: {}, items: [] },
): boolean {
  const engine = engineRef.value;
  const updated = actorsList.value.find((a) => a.id === actorId);
  if (!engine || !updated) return false;
  const prepared = pluginManager.registry.runPrepareActorData(updated);
  const statuses = conditionRecordToStatusEffects(
    updated.system.conditions as Record<string, unknown> | undefined,
    updated.items,
  );
  const tokenPatchFor = (
    tok: TokenDocument,
    onActiveScene: boolean,
    options: TokenSyncContext,
  ): Partial<TokenDocument> => {
    const own: Partial<TokenDocument> = {};
    if (patch.name !== undefined && (tok.actorLink || !tok.delta?.name)) own.name = updated.name;
    // Linked tokens, or unlinked ones still on default art: custom art is never replaced.
    if (
      patch.img !== undefined &&
      !tok.activeVariantId &&
      updated.img &&
      (tok.actorLink || !tok.texture.src || tok.texture.src.includes('mystery-man'))
    ) {
      own.texture = { ...tok.texture, src: updated.img };
    }
    if (patch.prototypeToken?.variants !== undefined) {
      own.variants = JSON.parse(JSON.stringify(patch.prototypeToken.variants)) as TokenVariant[];
    }
    if (tok.actorLink && (patch.system !== undefined || patch.items !== undefined)) {
      own.statusEffects = statuses;
    }
    const group = tokenGroupOf(tok);
    if (!propagatingTokenGroup && group?.linked && patch.system !== undefined) {
      const shared = extractSharedGroupSystemPatch(updated.system as Record<string, unknown>);
      if (shared) own.delta = mergeSharedGroupSystemIntoDelta(tok.delta, shared);
    }
    const effective = tok.actorLink
      ? prepared
      : onActiveScene
        ? (getEffectiveActorForToken(tok) ?? prepared)
        : (resolveEffectiveTokenActor(tok, updated, (a) => prepareForToken(a, tok.id)) ?? prepared);
    return {
      ...pluginManager.registry.syncTokenFromActor(tok, effective, options)?.tokenPatch,
      ...own,
    };
  };

  let changed = false;
  const options = tokenSyncOptions(actorId);
  for (const tok of engine.tokens.getAllTokens()) {
    if (tok.actorId !== actorId) continue;
    if (updateTokenIfChanged(tok, tokenPatchFor(tok, true, options))) changed = true;
    syncTokenResourcesForToken(tok.id);
  }
  if (isGm.value) {
    for (const scene of scenesById.values()) {
      if (scene.id === currentSceneRef.value?.id) continue;
      for (const tok of scene.tokens) {
        if (tok.actorId !== actorId) continue;
        const there = tokenSyncOptions(actorId, scene);
        const diff = tokenPatchDiff(tok, tokenPatchFor(tok, false, there));
        if (diff) updateStoredToken(tok.id, diff);
      }
    }
  }
  syncOwnerTokenIdsToEngine();
  return changed;
}

function tokenPatchDiff(
  tok: TokenDocument,
  patch: Partial<TokenDocument>,
): Partial<TokenDocument> | null {
  const changed = Object.entries(patch).filter(
    ([key, value]) => JSON.stringify(tok[key as keyof TokenDocument]) !== JSON.stringify(value),
  );
  return changed.length > 0 ? (Object.fromEntries(changed) as Partial<TokenDocument>) : null;
}

/** Applies only the fields that really differ, so a refresh does not cause redraws or network traffic. */
function updateTokenIfChanged(tok: TokenDocument, patch: Partial<TokenDocument>): boolean {
  const diff = tokenPatchDiff(tok, patch);
  if (!diff) return false;
  engineRef.value?.updateToken(tok.id, diff);
  return true;
}

/** An unlinked token whose own data (`delta`) changed: a blinded guard loses its sight, and so on. */
function syncUnlinkedToken(tokenId: string): void {
  const tok = engineRef.value?.tokens.getToken(tokenId);
  const actor = getEffectiveActorForToken(tok);
  if (!tok || tok.actorLink || !actor) return;
  const res = pluginManager.registry.syncTokenFromActor(tok, actor, tokenSyncOptions(tok.actorId));
  if (res?.tokenPatch) updateTokenIfChanged(tok, res.tokenPatch);
}

/** Documents that arrived from the network: the GM's engine re-derives tokens, players refresh bars. */
function handleRemoteActors(changedIds: readonly string[]): void {
  const engine = engineRef.value;
  if (!engine || changedIds.length === 0) return;
  if (isGm.value) {
    for (const id of changedIds) syncTokensOfActor(id);
    commitSceneMutation(t('game.history.objectEdit'), 'sync:actors');
    runAuraAutomation();
  } else {
    const ids = new Set(changedIds);
    for (const tok of engine.tokens.getAllTokens()) {
      if (tok.actorId && ids.has(tok.actorId)) syncTokenResourcesForToken(tok.id);
    }
    syncOwnerTokenIdsToEngine();
  }
  syncSelectedTokenHud();
}

/** Everyone who owns the actor; the GM sees whispers anyway. */
const ownerIdsOf = (actor: ActorDocument): string[] =>
  worldUsersList.value
    .filter(
      (u) =>
        resolveOwnership(actor.ownership, { id: u.id, role: u.role }) >= OWNERSHIP_LEVELS.OWNER,
    )
    .map((u) => u.id);

/** Lets the system react to an actor edit; what it adds to it, or `null`. */
function systemAfterChange(
  before: ActorDocument,
  after: ActorDocument,
  tokenId: string | null = null,
): ActorAdditions | null {
  const effects = pluginManager.registry.runActorChanged(before, after, sheetLocale.value);
  if (effects.length === 0) return null;
  const messages = effects.flatMap((e) => e.messages ?? []);
  for (const text of messages) {
    chatCtrl.postCard(
      { title: after.name, content: text[sheetLocale.value], whisper: ownerIdsOf(after) },
      {
        author: {
          id: viewerUserId.value,
          name: viewerName.value,
          role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
        },
        speaker: {
          scene: currentSceneRef.value?.id ?? null,
          actor: after.id,
          token: tokenId,
          alias: after.name,
        },
      },
    );
  }
  if (messages.length > 0) refreshWorkspaceState();
  const rolls = effects.flatMap((e) => e.rolls ?? []);
  if (rolls.length > 0) {
    const token = tokenId ? tokenOnAnyScene(tokenId) : tokenOfActor(after.id);
    // The creature is stored first: the roll reads what it has now
    queueMicrotask(() => {
      for (const roll of rolls) {
        handleSheetRoll(
          {
            ...roll,
            speakerAlias: token?.name || after.name,
            speakerTokenId: token?.id,
            ...(actsInSecret(token?.id) ? { rollMode: 'gmroll' } : {}),
          },
          after.id,
        );
      }
    });
  }
  return additionsOf(after, effects);
}

/** A linked token of the actor: on the canvas first, then on the other scenes. */
function tokenOfActor(actorId: string): TokenDocument | null {
  const isIts = (tok: TokenDocument): boolean => tok.actorLink && tok.actorId === actorId;
  return (
    engineRef.value?.tokens.getAllTokens().find(isIts) ??
    storedScenes()
      .flatMap((scene) => scene.tokens)
      .find(isIts) ??
    null
  );
}

/** Edits the actor an unlinked token of any scene carries in its delta, with what the system adds. */
function updateTokenDelta(tokenId: string, patch: Partial<TokenDocument>): void {
  const engine = engineRef.value;
  const isLive = Boolean(engine?.tokens.getToken(tokenId));
  const store = (change: Partial<TokenDocument>): void => {
    if (isLive) engine!.updateToken(tokenId, change);
    else updateStoredToken(tokenId, change);
  };
  const sourceActor = (): ActorDocument | null => {
    const tok = tokenOnAnyScene(tokenId);
    const base = actorsList.value.find((a) => a.id === tok?.actorId) ?? null;
    return tok && !tok.actorLink ? resolveEffectiveTokenActor(tok, base, (a) => a) : null;
  };
  const before = sourceActor();
  store(patch);
  queueEffectTracking();
  queueAuraAutomation();
  const after = sourceActor();
  const additions = before && after ? systemAfterChange(before, after, tokenId) : null;
  const stored = additions && tokenOnAnyScene(tokenId);
  if (stored) store(tokenWithAdditions(stored, after!, additions));
  // What the token shows by itself follows its actor: size, senses, icons
  if (isLive) syncUnlinkedToken(tokenId);
  const latest = isLive ? engine!.tokens.getToken(tokenId) : null;
  if (latest && (patch.delta || additions)) {
    propagateTokenGroupDelta(latest, latest.delta, true);
  }
}

function updateActorDoc(
  actorId: string,
  patch: Partial<ActorDocument> & { system?: Record<string, unknown> },
): void {
  if (patch.prototypeToken?.flags) {
    patch = {
      ...patch,
      prototypeToken: {
        ...patch.prototypeToken,
        flags: stripTokenGroupFlags(patch.prototypeToken.flags),
      },
    };
  }
  const before = actorsList.value.find((a) => a.id === actorId);
  if (before && (patch.system || patch.items)) {
    const after = { ...before, ...patch, system: patch.system ?? before.system };
    const additions = systemAfterChange(before, after);
    if (additions) patch = { ...patch, ...actorWithAdditions(after, additions) };
  }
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
  if (session) sendPlayerCommand(session, sheetUpdateCommand('Actor', actorId, patch));
  const syncedCanvas = syncTokensOfActor(actorId, patch);
  if (syncedCanvas && isGm.value) {
    commitSceneMutation(t('game.history.objectEdit'), 'sync:actors');
  }
  rebuildSearchIndex();
  editorRevision.value += 1;
  syncSelectedTokenHud();
  if (patch.items || patch.system) {
    queueEffectTracking();
    queueAuraAutomation();
    void actorItems.refresh(actorHolder(actorId));
  }
}

/**
 * Opens the appropriate sheet for a scene token:
 * - Linked token (`actorLink: true`): opens the world Actor sheet directly.
 * - Unlinked NPC token (`actorLink: false`): opens a Foundry-style Synthetic Token Actor Sheet
 *   reading/writing that specific token's `delta` (HP, conditions, effects, name) cleanly!
 */
function openTokenActorSheet(tokenId: string): void {
  if (!engineRef.value) return;
  const tok = hudTokenDocument(tokenId);
  if (!tok?.actorId) return;
  if (clickedHudTokenId.value === tokenId) clickedHudTokenId.value = null;
  const isBody = bodyOf(tok) !== null;
  if (tok.actorLink && !isBody) {
    openActorSheet(tok.actorId);
    return;
  }
  const ctx = buildTokenSheetContext(tokenId);
  const actor = ctx?.getRawDocument();
  if (!ctx || !actor) return;
  if (!isGm.value && !isBody && ctx.permission <= OWNERSHIP_LEVELS.NONE) return;
  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: ctx as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: `token:${tokenId}`,
      documentName: tok.name || (isGm.value ? actor.name : t('game.hud.unknownCreature')),
      documentType: 'Actor',
      subtype: actor.type,
    },
    { t },
  );
}

/** The actor of an unlinked token: everything done on its sheet stays with this token. */
function buildTokenSheetContext(tokenId: string): SheetContext<ActorDocument> | null {
  const shown = hudTokenDocument(tokenId);
  const baseActor = actorsList.value.find((a) => a.id === shown?.actorId) ?? bodyOf(shown);
  if (!baseActor) return null;
  const baseCtx = buildActorSheetContext(baseActor.id);

  const readToken = (): TokenDocument | null => engineRef.value?.tokens.getToken(tokenId) ?? null;
  const readActor = (prepare: typeof prepareForToken): ActorDocument | null => {
    const curTok = readToken();
    if (!curTok) return null;
    const body = bodyOf(curTok);
    if (body) return prepare(body, tokenId);
    const curBase = actorsList.value.find((a) => a.id === baseActor.id) ?? null;
    return resolveEffectiveTokenActor(curTok, curBase, prepare);
  };

  const syntheticCtx: SheetContext<ActorDocument> = {
    ...baseCtx,
    tokenId,
    getToken: () => hudTokenDocument(tokenId) ?? null,
    initiativeBlock: () => {
      const tok = readToken() ?? hudTokenDocument(tokenId);
      const sceneId = currentSceneRef.value?.id ?? null;
      return initiativeBlockOf((c) =>
        tok ? combatantMatchesToken(c, tok, sceneId) : c.tokenId === tokenId,
      );
    },
    get permission() {
      return baseCtx.permission;
    },
    get editable() {
      return baseCtx.editable;
    },
    get isLimited() {
      return baseCtx.isLimited;
    },
    get isLootable() {
      return isOpenHolder(tokenHolder(tokenId));
    },
    takeItem: (itemId) => takeForViewer(tokenHolder(tokenId), itemId),
    ...lootActions({ tokenId }),
    getDocument: () => readActor(prepareForToken),
    getRawDocument: () => readActor((a) => a),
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
          const deltaItems = Array.isArray(prevDelta.items)
            ? (prevDelta.items as ItemDocument[])
            : [];
          tokPatch.statusEffects = conditionRecordToStatusEffects(
            nextSys.conditions as Record<string, unknown>,
            deltaItems,
          );
        }
      }
      if (patch.flags !== undefined) prevDelta.flags = patch.flags;
      if (patch.items !== undefined) {
        const items = JSON.parse(JSON.stringify(patch.items)) as ItemDocument[];
        const base = actorsList.value.find((a) => a.id === baseActor.id);
        Object.assign(prevDelta, deltaOfItems(base, items));
      }
      tokPatch.delta = prevDelta;
      updateTokenDelta(tokenId, tokPatch);
      syncTokenResourcesForToken(tokenId);
      commitSceneMutation(t('game.history.objectEdit'));
      editorRevision.value += 1;
      syncSelectedTokenHud();
      const holder = tokenHolder(tokenId);
      if (holder && (patch.system || patch.items)) void actorItems.refresh(holder);
    },
    ...embeddedItemActions(
      () => {
        const curTok = readToken();
        return curTok && canEditTokenDocument(curTok) ? tokenHolder(tokenId) : null;
      },
      { tokenId },
    ),
    updateEmbeddedItem: (itemId, patch) => {
      const items = syntheticCtx.getRawDocument()?.items;
      if (!items) return;
      syntheticCtx.updateDocument({ items: items.map(withItemPatch(itemId, patch)) });
    },
    roll: (req) => handleSheetRoll({ ...req, speakerTokenId: tokenId }, baseActor.id),
    postChatCard: (req) => handleSheetChatCard({ ...req, speakerTokenId: tokenId }, baseActor.id),
    openItemSheet: (item) => openItemSheet(item.id, baseActor.id, syntheticCtx),
    showActionDialog: (dialog, run) => {
      hudDialog.value = { dialog, actorId: baseActor.id, tokenId, run };
    },
    toggleActorPanel: (panelId, arg) => {
      const actor = syntheticCtx.getDocument();
      if (actor) toggleSheetPanel(syntheticCtx, actor, panelId, arg);
    },
  };
  return syntheticCtx;
}

/** Items on a sheet: `holder` is `null` while the viewer may not change them. */
function embeddedItemActions(
  holder: () => ItemHolder | null,
  /** Whose sheet it is, for an offer to its owner. */
  party: TradeParty,
): Pick<
  SheetContext<ActorDocument>,
  'addEmbeddedItem' | 'receiveItems' | 'deleteEmbeddedItem' | 'handleDrop' | 'draggedItem'
> {
  const add = async (item: ItemDocument, options?: AddOptions): Promise<ItemDocument | null> => {
    const target = holder();
    const added = target && (await actorItems.add(target, item, options));
    if (added) holderChanged(target);
    return added;
  };
  return {
    addEmbeddedItem: (item) => void add(item),
    receiveItems: async (items) => {
      const target = holder();
      if (target) await receiveItems(target, items);
    },
    deleteEmbeddedItem: (itemId) => {
      const target = holder();
      if (target && actorItems.remove(target, [itemId])) holderChanged(target);
    },
    draggedItem: (payload) => {
      const giver = giverOfPayload(payload);
      const isForeign = giver !== null && giver.id !== holderOfParty(party)?.id;
      return isForeign && mayTakeFrom(giver) ? thingOf(giver, payload.itemId || payload.id) : null;
    },
    handleDrop: (payload: SheetDropPayload) => {
      const other = holder() ? null : holderOfParty(party);
      const target = holder() ?? (isOpenHolder(other) ? other : null);
      const giver = giverOfPayload(payload);
      const item = thingOf(giver, payload.itemId || payload.id);
      if (!target) {
        const actor = other?.read() ?? null;
        if (!giver || !item || !actor) return;
        void offerItem(giver, item, { party, actor, name: actor.name }, payload.gift === true);
        return;
      }
      const options: AddOptions = {
        targetSlot: payload.targetSlot,
        containerId: payload.targetContainerId,
        announce: ({ name }) => notify(t('sheets.itemDroppedToast', { name }), 'success'),
      };
      if (giver) {
        if (giver.id === target.id || !item) return;
        // Feats and spells are copied, and only onto a creature of one's own
        if (isGear(item) ? !mayTakeFrom(giver) : other !== null) {
          notify(t('docs.hotbar.noRights'), 'warning');
          return;
        }
        void handOver(giver, item, target, target.read()?.name ?? '', options).then((added) => {
          if (!added) return;
          holderChanged(target);
          holderChanged(giver);
        });
        return;
      }
      if (other) {
        notify(t('docs.hotbar.noRights'), 'warning');
        return;
      }
      if (
        payload.kind !== 'Item' &&
        payload.kind !== 'Condition' &&
        (payload.kind !== 'CompendiumEntry' || payload.documentType !== 'Item')
      ) {
        return;
      }
      void itemOfPayload(payload as DelveDragPayload).then((item) => item && add(item, options));
    },
  };
}

/** A picture in its own window; the host of the game can show it to the players. */
function openImage(image: { src: string; title: string }): void {
  const host = hostSessionRef.value;
  openImageWindow(floatingWindows, {
    ...image,
    onShare: host
      ? () => {
          const n = host.state.showImage(image);
          if (n > 0) notify(t('game.image.shown', { n }), 'success');
          else notify(t('game.image.noPlayers'), 'info');
        }
      : undefined,
  });
}

/** What every sheet can do with pictures and with items that are not on it. */
const sheetViews = {
  imageUrl: displaySrc,
  showImage: openImage,
  getWorldTime: () => worldTimeSec.value,
  getWorldItems: () => readableItems.value,
  viewItem: (ref: string) => void viewItemOfChoice(ref),
  droppedItem: (payload: SheetDropPayload) => itemOfPayload(payload as DelveDragPayload),
};

/** Initiative is rolled once an encounter, and only while there is one. */
function initiativeBlockOf(
  isOwn: (combatant: CombatantDocument) => boolean,
): 'noEncounter' | 'alreadyRolled' | null {
  const combat = combatCtrl.getActiveCombat();
  if (!combat) return 'noEncounter';
  return typeof combat.combatants.find(isOwn)?.initiative === 'number' ? 'alreadyRolled' : null;
}

/** Rights of the viewer as they are now: the GM may change them while the sheet is open. */
const sheetAccess = (ownership: () => Parameters<typeof resolveOwnership>[0] | undefined) => ({
  get permission(): OwnershipLevel {
    const own = ownership();
    const role = isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER;
    return own ? resolveOwnership(own, { id: viewerUserId.value, role }) : OWNERSHIP_LEVELS.NONE;
  },
  get editable(): boolean {
    return isGm.value || this.permission >= OWNERSHIP_LEVELS.OWNER;
  },
  get isLimited(): boolean {
    return !isGm.value && this.permission === OWNERSHIP_LEVELS.LIMITED;
  },
});

const withItemPatch =
  (itemId: string, patch: Partial<ItemDocument>) =>
  (item: ItemDocument): ItemDocument =>
    item.id === itemId
      ? { ...item, ...patch, system: patch.system ? { ...patch.system } : item.system }
      : item;

const actorSheetTabRequests = new Map<string, string>();

function buildActorSheetContext(actorId: string): SheetContext<ActorDocument> {
  const access = sheetAccess(() => actorsList.value.find((a) => a.id === actorId)?.ownership);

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
    ...sheetViews,
    get initialTab() {
      void editorRevision.value;
      return actorSheetTabRequests.get(actorId);
    },
    get permission() {
      return access.permission;
    },
    get editable() {
      return access.editable;
    },
    get isLimited() {
      return access.isLimited;
    },
    get isLootable() {
      return isOpenHolder(actorHolder(actorId));
    },
    takeItem: (itemId) => takeForViewer(actorHolder(actorId), itemId),
    ...lootActions({ actorId }),
    locale: sheetLocale,
    updateDocument: (patch) => {
      if (!access.editable) return;
      updateActorDoc(actorId, patch);
    },
    updateEmbeddedItem: (itemId, patch) => {
      if (!access.editable) return;
      const actor = actorsList.value.find((a) => a.id === actorId);
      if (!actor) return;
      updateActorDoc(actorId, { items: actor.items.map(withItemPatch(itemId, patch)) });
    },
    ...embeddedItemActions(() => (access.editable ? actorHolder(actorId) : null), { actorId }),
    roll: (req) => handleSheetRoll(req, actorId),
    rollActor: (otherId, req) => {
      if (!isGm.value) return;
      handleSheetRoll(req, otherId);
    },
    postChatCard: (req) => handleSheetChatCard(req, actorId),
    openItemSheet: (item) => openItemSheet(item.id, actorId),
    openPrototypeTokenConfig: () => openPrototypeTokenForActor(actorId),
    openSystemTool,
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
    showSheetToPlayers: isGm.value
      ? (tab?: string) => {
          const n =
            hostSessionRef.value?.state.showSheet({
              documentType: 'Actor',
              documentId: actorId,
              tab,
            }) ?? 0;
          if (n > 0) notify(t('game.sheet.shown', { n }), 'success');
          else notify(t('game.sheet.noPlayers'), 'info');
        }
      : undefined,
    richTextEditor: LazySheetRichTextEditor,
    getSystemSetting,
    setSystemSetting: isGm.value
      ? (key: string, value: unknown) => {
          if (key === 'activeParty' && typeof value === 'string') activateParty(value);
          else setSystemSetting(key, value);
        }
      : undefined,
    showActionDialog: (dialog, run) => {
      hudDialog.value = { dialog, actorId, tokenId: hudTokenIdForActor(actorId), run };
    },
    toggleActorPanel: (panelId, arg) => toggleActorPanel(actorId, panelId, arg),
    initiativeBlock: () => initiativeBlockOf((c) => c.actorId === actorId),
    placeTemplate: (area) => startPlacingArea(area, { actorId }),
    spawnTokenOnScene: () => spawnActorTokenAt(actorId),
    spawnActorToken: (otherId) => spawnActorTokenAt(otherId),
    openActorSheet: (otherId, tab) => openActorSheet(otherId, tab),
    dropOnActor: (targetId, payload) => {
      void handleDropItemOnActor({
        targetId,
        drag: payload as DelveDragPayload,
        shift: Boolean(payload.gift),
      });
    },
    getWorldActors: () => actorsList.value,
    updateWorldActor: (otherId, patch) => {
      const target = actorsList.value.find((a) => a.id === otherId);
      if (!access.editable && !(target && ownsActor(target))) return;
      updateActorDoc(otherId, patch);
    },
    getWorldUsers: () => worldUsersList.value,
    assignCharacterToUser: (uid) => assignCharacterToPlayer(actorId, uid),
    getExtraTabs: () => pluginManager.registry.getSheetTabs('Actor'),
  };
}

/** An item of the actor, or one the game system keeps inside another: a weapon attached to a shield. */
function itemOfActor(actor: ActorDocument | null | undefined, itemId: string): ItemDocument | null {
  return actor ? itemAmong(actor.items, itemId) : null;
}
function itemAmong(items: readonly ItemDocument[], itemId: string): ItemDocument | null {
  const own = items.find((it) => it.id === itemId);
  return own ?? pluginManager.registry.getActorItems()?.findNested?.(items, itemId) ?? null;
}
/** The items after one of them was edited, or one kept inside another. */
function withEditedItem(items: readonly ItemDocument[], next: ItemDocument): ItemDocument[] | null {
  return items.some((it) => it.id === next.id)
    ? items.map((it) => (it.id === next.id ? next : it))
    : (pluginManager.registry.getActorItems()?.replaceNested?.(items, next) ?? null);
}

function buildItemSheetContext(
  itemId: string,
  parentActorId?: string | null,
  /** Sheet of the unlinked token that has the item. */
  tokenSheet?: SheetContext<ActorDocument>,
): SheetContext<ItemDocument> {
  const readParent = (): ActorDocument | null =>
    tokenSheet
      ? tokenSheet.getRawDocument()
      : (actorsList.value.find((x) => x.id === parentActorId) ?? null);
  // An item of an actor belongs to whoever has the actor
  const access = sheetAccess(
    () =>
      (parentActorId
        ? actorsList.value.find((a) => a.id === parentActorId)
        : itemsList.value.find((i) => i.id === itemId)
      )?.ownership,
  );

  const getRawItem = (): ItemDocument | null => {
    if (parentActorId) return itemOfActor(readParent(), itemId);
    return itemAmong(itemsList.value, itemId);
  };

  return {
    documentType: 'Item',
    parentActorId: parentActorId ?? null,
    getDocument: () => {
      const raw = getRawItem();
      if (!raw) return null;
      return pluginManager.registry.runPrepareItemData(raw, parentActorId ? readParent() : null);
    },
    getRawDocument: getRawItem,
    revision: editorRevision,
    isGm: isGm.value,
    get viewerRole() {
      return viewerRole.value;
    },
    getUserColor: () => userColorOf(parentActorId ? readParent() : null),
    get permission() {
      return access.permission;
    },
    get editable() {
      return access.editable;
    },
    get isLimited() {
      return access.isLimited;
    },
    locale: sheetLocale,
    updateDocument: (patch) => {
      if (!access.editable) return;
      const own = getRawItem();
      if (!own) return;
      const next: ItemDocument = {
        ...own,
        ...patch,
        system: patch.system ? { ...patch.system } : own.system,
      };
      if (parentActorId) {
        const nextItems = withEditedItem(readParent()?.items ?? [], next);
        if (!nextItems) return;
        if (tokenSheet) tokenSheet.updateDocument({ items: nextItems });
        else updateActorDoc(parentActorId, { items: nextItems });
      } else {
        const before = itemsList.value;
        const nextItems = withEditedItem(before, { ...next, updatedAt: Date.now() });
        if (!nextItems) return;
        itemsList.value = nextItems;
        // A variant of a spell is a part of its spell
        const edited = nextItems.find((it, index) => it !== before[index]);
        const session = remotePlayerClient();
        if (session && edited) {
          const change = edited.id === own.id ? patch : { system: edited.system };
          sendPlayerCommand(session, sheetUpdateCommand('Item', edited.id, change));
        }
        rebuildSearchIndex();
        editorRevision.value += 1;
      }
    },
    addEmbeddedItem: () => undefined,
    updateEmbeddedItem: () => undefined,
    deleteEmbeddedItem: () => undefined,
    roll: tokenSheet?.roll ?? ((req) => handleSheetRoll(req, parentActorId ?? undefined)),
    postChatCard:
      tokenSheet?.postChatCard ?? ((req) => handleSheetChatCard(req, parentActorId ?? undefined)),
    openItemSheet: (it) => openItemSheet(it.id, parentActorId, tokenSheet),
    ...(parentActorId
      ? { ownerSheet: () => tokenSheet ?? buildActorSheetContext(parentActorId) }
      : {}),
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
    ...sheetViews,
    richTextEditor: LazySheetRichTextEditor,
    getSystemSetting,
    placeTemplate: (area) => startPlacingArea(area),
    openActorSheet: (otherId) => openActorSheet(otherId),
    getWorldActors: () => actorsList.value,
    getWorldUsers: () => worldUsersList.value,
    assignCharacterToUser: () => undefined,
    // What an item takes and where is up to the system: its sheet has places of its own (`droppedItem`)
    handleDrop: () => undefined,
    getExtraTabs: () => pluginManager.registry.getSheetTabs('Item'),
  };
}

function toggleActorPanel(actorId: string, panelId: string, arg: string): void {
  const actor = getPreparedActorById(actorId);
  if (!actor) return;
  toggleSheetPanel(buildActorSheetContext(actorId), actor, panelId, arg);
}

function toggleSheetPanel(
  ctx: SheetContext<ActorDocument>,
  actor: ActorDocument,
  panelId: string,
  arg: string,
): void {
  if (ctx.permission < OWNERSHIP_LEVELS.OBSERVER && !ctx.isGm) return;
  toggleActorPanelWindow(floatingWindows, {
    ctx: ctx as SheetContext<ActorDocument | ItemDocument>,
    registry: pluginManager.registry,
    actor,
    panelId,
    arg,
  });
}

function openActorSheet(actorId: string, tab?: string): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  if (!actor) return;
  if (tab) {
    actorSheetTabRequests.set(actorId, tab);
    editorRevision.value += 1;
  }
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

function openItemSheet(
  itemId: string,
  parentActorId?: string | null,
  tokenSheet?: SheetContext<ActorDocument>,
): void {
  const ctx = buildItemSheetContext(itemId, parentActorId, tokenSheet);
  const item = ctx.getRawDocument();
  if (!item) return;
  const refusal = isGm.value
    ? null
    : pluginManager.registry.getActorItems()?.sheetRefusal?.(item, sheetLocale.value);
  if (refusal) {
    notify(refusal, 'warning');
    return;
  }
  const owner = tokenSheet ? `token:${tokenSheet.tokenId}` : parentActorId;
  openDocumentSheetWindow(
    floatingWindows,
    {
      ctx: ctx as SheetContext<ActorDocument | ItemDocument>,
      registry: pluginManager.registry,
      documentId: owner ? `${owner}:${item.id}` : item.id,
      documentName: item.name,
      documentType: 'Item',
      subtype: item.type,
    },
    { t },
  );
}

function bindMacroToSlot(doc: MacroDocument, slot: number): void {
  hotbarMgr.bindSlot(slot, {
    kind: 'macro',
    targetId: doc.id,
    label: doc.name,
    img: doc.img || undefined,
  });
  hotbarChanged();
  notify(t('docs.directory.droppedHotbarToast', { slot }), 'success');
}

/** `slot`: the empty hotbar slot that was clicked, the new macro goes there. */
function openMacroEditor(macroId: string | null, slot?: number): void {
  const existing = macroId ? macroCtrl.getMacro(macroId) : null;
  openMacroEditorWindow(
    floatingWindows,
    {
      macroCtrl,
      macroId,
      macroName: existing?.name,
      onSaved: (doc) => {
        rebuildSearchIndex();
        refreshWorkspaceState();
        if (slot !== undefined && !hotbarMgr.getSlot(slot)) bindMacroToSlot(doc, slot);
      },
      onExecute: (id) => {
        void executeMacroById(id);
      },
      onBindHotbar: (doc) => {
        const empty = hotbarMgr.getCurrentPageSlots().find((s) => !s.binding);
        if (empty) bindMacroToSlot(doc, empty.slot);
      },
    },
    { t },
  );
}

function openDocumentOwnership(
  docType: 'Scene' | 'Actor' | 'Item' | 'JournalEntry' | 'Playlist' | 'Macro' | 'Region',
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
    onSave = (next) => updateSceneDoc(docId, { ownership: next });
  } else if (docType === 'Region') {
    const region = engineRef.value?.getRegions().find((r) => r.id === docId);
    if (!region) return;
    docName = region.name;
    ownership = region.ownership;
    onSave = (next) => {
      engineRef.value?.updateRegion(docId, { ownership: next });
      commitSceneMutation(t('game.windows.region.ownership'));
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
      if (updated) {
        hostSessionRef.value?.state.upsertDocument('Actor', updated);
        void localWorldStorage.putDocument(LOCAL_WORLD_ID, 'Actor', updated);
      }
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
      journalCtrl.updateEntry(docId, { ownership: next });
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
  // A teleport inside the scene leads to the same place of the copy
  for (const { behaviors } of copy.regions) {
    for (const behavior of behaviors) {
      if (behavior.type !== 'teleport') continue;
      behavior.destinations = behavior.destinations.map((to) =>
        to.sceneId === src.id ? { ...to, sceneId: copy.id } : to,
      );
    }
  }
  scenesById.set(copy.id, copy);
  sceneNavCtrl.registerScene(copy);
  allScenesList.value = Array.from(scenesById.values());
  rebuildSearchIndex();
  notify(t('docs.directory.duplicatedToast'), 'success');
}

function handleDeleteScene(id: string): void {
  if (scenesById.size <= 1) return;
  const host = hostSessionRef.value?.state;
  for (const user of worldUsersList.value) {
    if (host?.sceneOfUser(user.id) === id) host.sendUserToScene(user.id, null);
  }
  host?.deleteDocument('Scene', id);
  regionRuntime.forget(id);
  scenesById.delete(id);
  allScenesList.value = Array.from(scenesById.values());
  void localWorldStorage.deleteDocument(LOCAL_WORLD_ID, 'Scene', id);
  sceneFog.reset(id);
  for (const combat of combatCtrl.listAllCombats()) {
    if (combat.sceneId === id) combatCtrl.linkToScene(combat.id, null);
  }
  if (currentSceneRef.value?.id === id) {
    const fallback = allScenesList.value[0];
    if (fallback) loadSceneIntoCanvas(fallback);
  }
  rebuildSearchIndex();
}

function handleMoveScene(payload: { id: string; folderId: string | null }): void {
  updateSceneDoc(payload.id, { folder: payload.folderId });
}

/** Prototype token of an actor with the world's overrides (Foundry `PrototypeTokenOverrides`). */
function effectivePrototype(actor: ActorDocument): ActorDocument['prototypeToken'] {
  return applyPrototypeTokenOverrides(
    actor.prototypeToken,
    actor.type,
    worldSettings.prototypeTokenOverrides(),
  );
}

/** Prototype defaults of the game system for a new actor. */
function withPrototypeDefaults(actor: ActorDocument): ActorDocument {
  return withSystemPrototype(
    actor,
    pluginManager.registry.getTokenSyncProvider()?.getDefaultPrototypeToken?.(actor),
  );
}

function handleCreateActor(folderId: string | null): void {
  const baseDoc = createDocument('Actor', {
    name: t('docs.directory.docDefaultName', { n: actorsList.value.length + 1 }),
    type: 'character',
    folder: folderId,
    ownership: defaultOwnership(),
  });
  const doc = withPrototypeDefaults(baseDoc);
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

/**
 * Expands a newly spawned token into a contiguous multi-token group when the active game system
 * specifies one (e.g. PF2e troops spawning up to 4 contiguous 2×2 segment tokens).
 */
function expandMultiTokenSpawn(
  first: TokenDocument,
  preparedActor: ActorDocument,
  gridSize: number,
): TokenDocument[] {
  const engine = engineRef.value;
  if (!engine || tokenGroupOf(first)) return [first];
  const spec = pluginManager.registry.getTokenSyncProvider()?.getMultiTokenSpawn?.(preparedActor);
  if (!spec) return [first];
  const plan = buildMultiTokenSpawnPlan(first, spec, gridSize);
  engine.updateToken(first.id, plan.firstPatch);
  const spawned: TokenDocument[] = [engine.tokens.getToken(first.id) ?? first];
  for (const extra of plan.extraTokens) {
    const seg = engine.addToken(extra);
    const segSync = pluginManager.registry.syncTokenFromActor(seg, preparedActor, {
      ...tokenSyncOptions(preparedActor.id),
      isCreate: true,
    });
    if (segSync?.tokenPatch) engine.updateToken(seg.id, segSync.tokenPatch);
    spawned.push(engine.tokens.getToken(seg.id) ?? seg);
  }
  return spawned;
}

function spawnActorTokenAt(
  actorId: string,
  worldX?: number,
  worldY?: number,
  opts: {
    hidden?: boolean;
    exactPos?: boolean;
    elevation?: number;
    actorLink?: boolean;
    select?: boolean;
    skipCommit?: boolean;
  } = {},
): void {
  const actor = actorsList.value.find((a) => a.id === actorId);
  const engine = engineRef.value;
  if (!actor || !engine) return;
  const cam = engine.camera.getState();
  const grid = engine.exportSceneDocument()?.grid;
  const gridSize = grid?.size || 100;
  const proto = effectivePrototype(actor);
  const wPx = (proto.width || 1) * gridSize;
  const hPx = (proto.height || 1) * gridSize;

  // Snap centered on drop cursor to grid (Foundry Core 1-в-1), unless exact grid coords were given
  const rawX = opts.exactPos ? (worldX ?? cam.x) : (worldX ?? cam.x) - wPx * 0.5;
  const rawY = opts.exactPos ? (worldY ?? cam.y) : (worldY ?? cam.y) - hPx * 0.5;
  const { x, y } =
    opts.exactPos || !grid
      ? { x: rawX, y: rawY }
      : snapTokenPosition(rawX, rawY, proto.width || 1, proto.height || 1, grid);

  // Apply Foundry Prototype `appendNumber`, `prependAdjective`, and `randomImg`
  let tokenName = prototypeTokenName(actor);
  if (proto.prependAdjective) {
    const pool = t('game.hud.spawnAdjectives').split(',').filter(Boolean);
    const adj = pool[Math.floor(Math.random() * pool.length)];
    if (adj) tokenName = `${adj} ${tokenName}`;
  }
  if (proto.appendNumber) {
    const existingCount = engine.tokens.getAllTokens().filter((t) => t.actorId === actor.id).length;
    tokenName = `${tokenName} (${existingCount + 1})`;
  }

  let textureSrc = proto.texture.src || actor.img || '';
  let activeVariantId = proto.activeVariantId ?? null;
  if (proto.randomImg && proto.variants && proto.variants.length > 0) {
    const picked = proto.variants[Math.floor(Math.random() * proto.variants.length)]!;
    if (picked.src) textureSrc = picked.src;
    activeVariantId = picked.id;
  }

  const created = engine.addToken({
    ...tokenFieldsFromPrototype(proto),
    name: tokenName,
    actorId: actor.id,
    ...(opts.actorLink !== undefined ? { actorLink: opts.actorLink } : {}),
    ...(opts.elevation !== undefined ? { elevation: opts.elevation } : {}),
    x,
    y,
    hidden: Boolean(opts.hidden),
    texture: {
      ...proto.texture,
      src: textureSrc,
    },
    activeVariantId,
    statusEffects: conditionRecordToStatusEffects(
      actor.system.conditions as Record<string, unknown> | undefined,
      actor.items,
    ),
  });

  // Immediately run PF2e / System TokenSyncProvider (size, autoscale, RBV, auras, tokenOverrides) & HP bars!
  const prepared = pluginManager.registry.runPrepareActorData(actor);
  const syncRes = pluginManager.registry.syncTokenFromActor(created, prepared, {
    ...tokenSyncOptions(actor.id),
    isCreate: true,
  });
  if (syncRes?.tokenPatch) {
    engine.updateToken(created.id, syncRes.tokenPatch);
  }
  const syncedFirst = engine.tokens.getToken(created.id) ?? created;
  const allSegments = expandMultiTokenSpawn(syncedFirst, prepared, gridSize);
  for (const seg of allSegments) {
    syncTokenResourcesForToken(seg.id);
  }
  syncOwnerTokenIdsToEngine();
  if (opts.select !== false) {
    engine.selectObject({ kind: 'token', id: created.id });
  }
  if (!opts.skipCommit) {
    commitSceneMutation('add:token');
    notify(t('docs.directory.droppedTokenToast', { name: tokenName }), 'success');
  }
}

async function handleDropItemOnActor(payload: {
  targetId: string;
  drag: DelveDragPayload;
  shift: boolean;
}): Promise<void> {
  const { targetId, drag, shift } = payload;
  const actor = actorsList.value.find((a) => a.id === targetId);
  if (!actor) return;
  const giver = giverOfPayload(drag as SheetDropPayload);
  const thing = thingOf(giver, drag.itemId || drag.id);
  if (!ownsActor(actor)) {
    const item = thing;
    const chest = actorHolder(targetId);
    if (giver && item && isGear(item) && isOpenHolder(chest) && mayTakeFrom(giver)) {
      if (giver.id !== chest.id) await handOver(giver, item, chest, actor.name);
    } else if (giver && item) {
      await offerItem(
        giver,
        item,
        { party: { actorId: targetId }, actor, name: actor.name },
        shift,
      );
    } else {
      notify(t('docs.hotbar.noRights'), 'warning');
    }
    return;
  }
  const receiver = actorHolder(actor.id);
  let added: ItemDocument | null;
  if (giver) {
    const own = thing;
    if (!own || giver.id === receiver.id) return;
    if (isGear(own) && !mayTakeFrom(giver)) {
      notify(t('docs.hotbar.noRights'), 'warning');
      return;
    }
    added = await handOver(giver, own, receiver, actor.name);
    if (added) holderChanged(giver);
  } else {
    const item = await itemOfPayload(drag);
    added = item && (await actorItems.add(receiver, item));
  }
  if (!added) return;
  notify(t('docs.directory.droppedItemToast', { item: added.name, actor: actor.name }), 'success');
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

function createJournal(name: string, folder: string | null): JournalEntryDocument {
  const created = journalCtrl.createEntry({
    name: name || t('docs.directory.docDefaultName', { n: journalsList.value.length + 1 }),
    folder,
    ownership: defaultOwnership(),
  });
  rebuildSearchIndex();
  refreshWorkspaceState();
  return created;
}

function handleCreateJournal(folderId: string | null): void {
  handlePopoutJournal(createJournal('', folderId).id);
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

/** Who a card of the running encounter speaks for. */
function voiceOf(alias: string, actorId?: string | null, tokenId?: string | null): PostChatContext {
  return {
    author: {
      id: viewerUserId.value,
      name: viewerName.value,
      role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER,
    },
    defaultRollMode: chatRollMode.value,
    speaker: {
      scene: currentSceneRef.value?.id ?? null,
      actor: actorId ?? null,
      token: tokenId ?? null,
      alias,
    },
  };
}

/** Values of effects that the system has rolled. */
/** The players do not see the creature on the map, or not among the combatants: no word of its turn. */
function actsInSecret(tokenId: string | null | undefined): boolean {
  if (!tokenId) return false;
  const tok = tokenOnAnyScene(tokenId);
  const sceneId = tok ? (encounterWorld.place(tok.id)?.sceneId ?? null) : null;
  const isIt = (c: CombatantDocument): boolean =>
    c.hidden && (tok ? combatantMatchesToken(c, tok, sceneId) : c.tokenId === tokenId);
  return (
    tok?.hidden === true ||
    combatCtrl.listAllCombats().some((combat) => combat.combatants.some(isIt))
  );
}

function postEffectRolls(
  rolls: readonly EffectRoll[],
  actor: ActorDocument,
  token: TokenDocument | null,
): void {
  for (const { label, img, result } of rolls) {
    chatCtrl.postStructuredRoll(
      {
        label,
        formula: result.formula,
        evaluated: result,
        img,
        ...(actsInSecret(token?.id) ? { rollMode: 'gmroll' } : {}),
      },
      voiceOf(token?.name || actor.name, actor.id, token?.id),
    );
  }
}

function postTurnMessages(
  messages: readonly CombatTurnTickMessage[],
  { name, tokenId }: { readonly name: string; readonly tokenId?: string | null },
  actor: ActorDocument | null,
): void {
  const secret = actsInSecret(tokenId);
  for (const { title, detail, entries, tone, ownersOnly, gmOnly } of messages) {
    chatCtrl.postCard(
      {
        title,
        content: detail,
        entries,
        isDamageReport: tone === 'danger',
        ...(gmOnly || secret
          ? { whisper: gmUserIds() }
          : ownersOnly && actor
            ? { whisper: ownerIdsOf(actor) }
            : {}),
      },
      voiceOf(name, actor?.id, tokenId),
    );
  }
}

/** The creature a combatant stands for, wherever its token is. */
function fighterOf(combatant: CombatantDocument): {
  token: TokenDocument | null;
  actor: ActorDocument | null;
} {
  const token = (combatant.tokenId && tokenOnAnyScene(combatant.tokenId)) || null;
  const actorId = token?.actorId ?? combatant.actorId;
  return { token, actor: actorsList.value.find((a) => a.id === actorId) ?? null };
}

function turnInput(combatant: CombatantDocument, passed = false): CombatTurnTickInput {
  const { token, actor } = fighterOf(combatant);
  return {
    token,
    actor,
    passed,
    effectiveActor: token ? getEffectiveActorForToken(token) : getPreparedActorById(actor?.id),
    hasPlayerOwner: actor !== null && checkWorld.hasPlayerOwner(actor),
    hiddenCombatant: combatant.hidden,
    locale: sheetLocale.value,
    getSetting: (key) => getSystemSetting(key),
  };
}

/** Familiars and the like, who have no turn of their own, with their tokens on the scene of the fighter. */
function companionsOf(
  combatant: CombatantDocument,
): { token: TokenDocument | null; actor: ActorDocument }[] {
  const { token, actor } = fighterOf(combatant);
  const companions =
    actor && pluginManager.registry.getCombatAutomation()?.companionsOf?.(actor, actorsList.value);
  if (!companions?.length) return [];
  const scene = token && (onCanvas(token.id) ? null : sceneWithToken(token.id));
  const tokens = scene ? scene.tokens : (engineRef.value?.tokens.getAllTokens() ?? []);
  return companions.map((other) => ({
    actor: other,
    token: tokens.find((tok) => tok.actorId === other.id) ?? null,
  }));
}

/** A moment of the encounter changes the items of a creature: uses come back, values are rolled again. */
function tellItems(
  token: TokenDocument | null,
  actor: ActorDocument | null,
  event: EncounterEventKind,
): void {
  const source = token && !token.actorLink ? checkWorld.sourceOfToken(token) : actor;
  const result =
    source &&
    pluginManager.registry.getCombatAutomation()?.onEncounterEvent?.({ actor: source, event });
  if (!result) return;
  changeTokenItems(token?.id ?? `${ACTOR_HUD_PREFIX}${source.id}`, result.items, []);
  if (token && onCanvas(token.id)) commitSceneMutation(token.name, 'sync:effects');
  postEffectRolls(result.rolls, source, token);
}

function applyTurn(input: CombatTurnTickInput, name: string, phase: 'start' | 'end'): void {
  const automation = pluginManager.registry.getCombatAutomation();
  const { token, actor } = input;
  if (!automation || !(token || actor)) return;
  const res = phase === 'start' ? automation.runTurnStart(input) : automation.runTurnEnd(input);

  if (res.actorSystemPatch && actor) updateActorDoc(actor.id, { system: res.actorSystemPatch });
  if (token) {
    const patch: Partial<TokenDocument> = {
      ...(res.tokenDeltaPatch ? { delta: res.tokenDeltaPatch } : {}),
      ...(res.tokenStatusEffects ? { statusEffects: res.tokenStatusEffects } : {}),
    };
    if (Object.keys(patch).length > 0) {
      updateTokenDelta(token.id, patch);
      if (onCanvas(token.id)) commitSceneMutation(name);
    }
    syncTokenResourcesForToken(token.id);
  }
  for (const roll of res.rolls ?? []) {
    handleSheetRoll({ ...roll, speakerAlias: name, speakerTokenId: token?.id }, actor?.id);
  }
  postTurnMessages(res.messages, { name, tokenId: token?.id }, actor);
}

function applyTurnOf(combatant: CombatantDocument, phase: 'start' | 'end', passed: boolean): void {
  const event = phase === 'start' ? 'turn-start' : 'turn-end';
  const groupTokens = combatant.tokenGroupId ? anySceneTokensOfCombatant(combatant) : [];
  if (phase === 'end' && groupTokens.length > 1) {
    // End-of-turn conditions and effects tick per segment for multi-token troops (`CombatantPF2e#onEndTurn`).
    for (const seg of groupTokens) {
      const segActor = actorsList.value.find((a) => a.id === seg.actorId) ?? null;
      applyTurn(
        {
          ...turnInput(combatant, passed),
          token: seg,
          actor: segActor,
          effectiveActor: getEffectiveActorForToken(seg),
        },
        seg.name || combatant.name,
        'end',
      );
      tellItems(seg, segActor, event);
      runAuraAutomation({ type: event, tokenId: seg.id });
    }
  } else {
    applyTurn(turnInput(combatant, passed), combatant.name, phase);
    const { token, actor } = fighterOf(combatant);
    tellItems(token, actor, event);
    if (token) runAuraAutomation({ type: event, tokenId: token.id });
  }
  for (const other of companionsOf(combatant)) {
    if (phase === 'end') {
      applyTurn(
        { ...turnInput(combatant), ...other, effectiveActor: null },
        other.token?.name ?? other.actor.name,
        'end',
      );
    }
    tellItems(other.token, other.actor, event);
  }
}

/** PF2e tracker: whether players can read a combatant's name; `null` while the setting is off. */
/** Something the tracker shows about the tokens has changed. */
const combatRevision = ref(0);
let combatRefresh: ReturnType<typeof setTimeout> | null = null;
function refreshCombatRows(reason: string): void {
  if (combatRefresh || !activeCombat.value || reason === 'dragMove' || reason === 'marquee') return;
  combatRefresh = setTimeout(() => {
    combatRefresh = null;
    combatRevision.value += 1;
  }, 50);
}

const combatantActor = ({ tokenId, actorId }: CombatantDocument): ActorDocument | undefined => {
  const id = (tokenId && tokenOnAnyScene(tokenId)?.actorId) || actorId;
  return actorsList.value.find((actor) => actor.id === id);
};

/** Whether the person at this screen has a right of the world. */
function viewerMay(key: WorldPermissionKey): boolean {
  void worldSettings.revision.value;
  const id = viewerUserId.value;
  const role = isGm.value
    ? USER_ROLES.GM
    : (lobbyPlayers.value.find((player) => player.userId === id)?.role ?? USER_ROLES.PLAYER);
  return worldSettings.hasPermission({ id, role }, key);
}

const mayPing = computed(() => viewerMay('pingMap'));
const worldClock = computed(() => {
  void worldSettings.revision.value;
  return parseWorldClock(worldSettings.get(WORLD_CLOCK));
});
const darknessSynced = computed(
  () => currentSceneRef.value !== null && isDarknessSynced(currentSceneRef.value, worldClock.value),
);
/** Up to which darkness a rule of the game system lights the whole scene; `null`: the scene decides. */
const managedLightMax = computed(() => {
  void worldSettings.revision.value;
  const rule = pluginManager.registry.getTokenSyncProvider()?.globalLight;
  return rule?.isManaged(sceneRules(currentSceneRef.value)) ? rule.darknessMax : null;
});
watch(
  [engineRef, managedLightMax],
  ([engine, darknessMax]) =>
    engine?.setManagedGlobalLight(darknessMax === null ? null : { darknessMax }),
  { immediate: true },
);
const sceneLayers = computed(() =>
  getVisibleSceneLayers({
    isGm: isGm.value,
    may: viewerMay,
    clock: worldClock.value.showButton && (isGm.value || worldClock.value.playersCanView),
    templateMode: toolParams.value.templateMode,
    darknessFixed: darknessSynced.value || currentSceneRef.value?.darknessLock === true,
    globalLightManaged: managedLightMax.value !== null,
  }),
);
watch(sceneLayers, (layers) => {
  if (!layers.some(({ tools }) => tools.some(({ action }) => action === 'darknessAdjuster'))) {
    darknessAdjusterOpen.value = false;
  }
  // The right to the layer in use has just been taken away
  if (!layers.some((layer) => layer.id === activeLayer.value)) handleSelectLayer('tokens');
});

/** Hit points for whoever may see them; for the rest how badly it is hurt, if the world lets it. */
function healthOfCombatant(
  { tokenId }: CombatantDocument,
  observed: boolean,
): CombatRowHealth | null {
  const token = tokenId ? tokenOnAnyScene(tokenId) : null;
  const actor = getEffectiveActorForToken(token);
  const read = pluginManager.registry.getTokenSyncProvider()?.readBarAttribute;
  // Of a creature the viewer does not know, the token alone tells how much is left
  if (!token || (actor ? read && !read(actor, 'attributes.hp') : observed)) return null;
  const { current: hp, max, temp } = resolveTokenHpState(token, actor);
  const { locale, healthStatuses, allyHealth, enemyHealth } = tokenDisplayPolicy.value;
  if (!observed) {
    const shownTo = token.disposition === 'friendly' ? allyHealth : enemyHealth;
    if (shownTo === 'none' || !worldSettings.healthStatus(sheetLocale.value).enabled) return null;
  }
  const total = hp + temp;
  const stamina = observed && actor ? read?.(actor, 'attributes.hp.sp') : null;
  return {
    value: observed ? total : null,
    hp,
    max,
    temp,
    hue: healthHue(total, max),
    status: computeHealthEstimate(total, max, locale, healthStatuses).label,
    stamina: stamina
      ? { value: stamina.value, max: stamina.max, hue: healthHue(stamina.value, stamina.max) }
      : null,
  };
}

const combatRows = computed<CombatRow[]>(() => {
  void editorRevision.value;
  void combatRevision.value;
  void resolvedAssetUrls.value;
  const engine = engineRef.value;
  const setsNames = getSystemSetting('tokenSetsNameVisibility') === true;
  const users = new Map(worldUsersList.value.map((user) => [user.id, user.name]));
  const party = new Set(partyMembers.value.map((actor) => actor.id));
  return buildCombatRows(activeCombat.value, {
    isGm: isGm.value,
    viewerId: viewerUserId.value,
    token: (id) => engine?.tokens.getToken(id) ?? null,
    tokens: (combatant) => liveTokensOfCombatant(combatant),
    isHovered: (id) => engine?.tokens.getVisualState(id)?.hovered === true,
    image: (combatant) => {
      if (combatant.img) return resolveMediaUrl(combatant.img);
      // Without a picture: the same coat of arms as on the token
      const { tokenId, actorId, name } = combatant;
      const token = tokenId ? tokenOnAnyScene(tokenId) : null;
      return portraitFor(
        token?.actorId || actorId || tokenId || combatant.id,
        token?.name ?? name,
        '',
      );
    },
    runs: (combatant) => {
      const actor = combatantActor(combatant);
      return isGm.value || (actor !== undefined && ownsActor(actor));
    },
    observes: (combatant) => {
      const actor = combatantActor(combatant);
      if (hudSettings.value.trackerPartyObserved && actor && party.has(actor.id)) return true;
      return mayObserve(combatant);
    },
    isOfPlayer: (combatant) => {
      const actor = combatantActor(combatant);
      return actor !== undefined && checkWorld.hasPlayerOwner(actor);
    },
    health: healthOfCombatant,
    isDefeated: (combatant) => combatCtrl.isDefeated(combatant),
    isParty: (combatant) => {
      const actor = combatantActor(combatant);
      return actor !== undefined && (party.has(actor.id) || checkWorld.hasPlayerOwner(actor));
    },
    effects: (id) =>
      (engine?.getShownEffects(id) ?? []).map(({ key, slug, name, valStr, iconUrl }) => ({
        key,
        name: name ?? conditionLabel(slug),
        value: valStr,
        img: iconUrl,
      })),
    resource: (combatant) => {
      const attribute = worldSettings.get<string>(COMBAT_RESOURCE);
      const actor = attribute ? combatantActor(combatant) : undefined;
      // What the enemies have left is for the GM
      if (!attribute || !actor || !(isGm.value || checkWorld.hasPlayerOwner(actor))) return null;
      const token = combatant.tokenId ? tokenOnAnyScene(combatant.tokenId) : null;
      const bar = pluginManager.registry
        .getTokenSyncProvider()
        ?.readBarAttribute?.(getEffectiveActorForToken(token) ?? actor, attribute);
      return bar ? String(bar.value) : null;
    },
    nameShown: ({ tokenId, ...combatant }) => {
      const token = setsNames && tokenId ? engine?.tokens.getToken(tokenId) : null;
      // The names of the party are always known
      if (!token || combatantActor({ tokenId, ...combatant })?.type === 'character') return null;
      return token.displayName === 'always' || token.displayName === 'hover';
    },
    targeting: (id) =>
      (engine?.tokens.getVisualState(id)?.targets ?? []).map(({ userId, color }) => ({
        userId,
        name: users.get(userId) ?? (userId === viewerUserId.value ? viewerName.value : ''),
        color,
      })),
  });
});

const combatPanelShown = computed(() => {
  const { trackerEnabled, trackerStarted } = hudSettings.value;
  const viewer = { isGm: isGm.value, onlyStarted: trackerStarted };
  return trackerEnabled && panelShown(activeCombat.value, combatRows.value, viewer);
});
const combatPanelHeight = ref(0);
/** The effects above it get smaller icons. */
const combatPanelTall = computed(() => combatPanelHeight.value > window.innerHeight / 2 - 60);

/** The key of the second set of buttons on the combat panel is down (`combat.alternate`). */
const alternateHeld = ref(false);
function noteAlternate(ev: KeyboardEvent): void {
  if (!hotkeyMgr.isHeldBy('combat.alternate', ev)) return;
  alternateHeld.value = ev.type === 'keydown' && isGm.value && !isTypingIn(ev.target);
}
const dropAlternate = (): void => {
  alternateHeld.value = false;
};
onMounted(() => {
  window.addEventListener('keydown', noteAlternate, true);
  window.addEventListener('keyup', noteAlternate, true);
  window.addEventListener('blur', dropAlternate);
});
onUnmounted(() => {
  window.removeEventListener('keydown', noteAlternate, true);
  window.removeEventListener('keyup', noteAlternate, true);
  window.removeEventListener('blur', dropAlternate);
});

/** Threat and award of the encounter, for the GM alone. */
const encounterMetrics = computed<EncounterMetrics | null>(() => {
  void editorRevision.value;
  void combatRevision.value;
  const metrics = isGm.value ? pluginManager.registry.getCombatHooks()?.metrics : undefined;
  if (!metrics || !activeCombat.value) return null;
  const fighters = new Map<string, EncounterFighter>();
  for (const { tokenId } of activeCombat.value.combatants) {
    const token = tokenId ? tokenOnAnyScene(tokenId) : null;
    const actor = token && getEffectiveActorForToken(token);
    if (actor)
      fighters.set(token.actorLink ? actor.id : token.id, {
        actor,
        disposition: token.disposition,
      });
  }
  const party = partyMembers.value.map((actor) => getPreparedActorById(actor.id) ?? actor);
  return metrics([...fighters.values()], party, sheetLocale.value);
});

// Kept aside: the actors the threat is counted from are prepared with it
watch(
  () => encounterMetrics.value?.threat.slug ?? null,
  (threat) => {
    encounterThreat = threat;
    encounterView = null;
    editorRevision.value += 1;
  },
);

/** Sounds of the encounter, if the GM has chosen files for them. */
function announceTurn(before: CombatDocument | null, combat: CombatDocument | null): void {
  const event = combatSoundEvent(before, combat, {
    isGm: isGm.value,
    runs: (combatant) => {
      const actor = combatantActor(combatant);
      return actor !== undefined && ownsActor(actor);
    },
    skips: (combatant) =>
      combatant.initiative === null ||
      (worldSettings.get('combatSkipDefeated') !== false && combatCtrl.isDefeated(combatant)),
  });
  if (event) playInterfaceSound(parseCombatSounds(worldSettings.get(COMBAT_SOUNDS))[event]);
}

function playInterfaceSound(src: string): void {
  const { masterVolume, masterMuted, channels } = audioCtrl.getMixerState();
  const { volume, muted } = channels.interface;
  void playSoundFile(src, masterMuted || muted ? 0 : masterVolume * volume);
}

function openCombatSettings(): void {
  if (!isGm.value) return;
  const { registry } = pluginManager;
  const revised = <T,>(read: () => T): T => {
    void worldSettings.revision.value;
    return read();
  };
  const marker = () => parseTurnMarker(worldSettings.get(COMBAT_TURN_MARKER));
  const sounds = () => parseCombatSounds(worldSettings.get(COMBAT_SOUNDS));
  openCombatTrackerConfigWindow(
    floatingWindows,
    {
      get entries() {
        const all = revised(() => registry.listSettings().filter((entry) => entry.combat));
        const isCore = (entry: { pluginId: string }): boolean => entry.pluginId === CORE_NAMESPACE;
        return { before: all.filter(isCore), after: all.filter((entry) => !isCore(entry)) };
      },
      get resource() {
        return revised(() => worldSettings.get<string>(COMBAT_RESOURCE) ?? '');
      },
      get resources() {
        const options = registry
          .getTokenSyncProvider()
          ?.getTrackedAttributeOptions?.(null, sheetLocale.value);
        return [{ value: '', label: t('game.windows.none') }, ...(options ?? [])];
      },
      get marker() {
        return revised(marker);
      },
      get sounds() {
        return revised(sounds);
      },
      change: ({ pluginId, key, value }) => registry.setSetting(pluginId, key, value),
      setResource: (attribute) => worldSettings.set(COMBAT_RESOURCE, attribute),
      setMarker: (patch) => worldSettings.set(COMBAT_TURN_MARKER, { ...marker(), ...patch }),
      setSounds: (patch) => worldSettings.set(COMBAT_SOUNDS, { ...sounds(), ...patch }),
      pickFile: (accept, onPick) => openFiles({ accept, onPick }),
      play: playInterfaceSound,
    },
    { t },
  );
}

/** Same steps as PF2e `CombatantPF2e#toggleNameVisibility`. */
const NAME_TOGGLES: Readonly<Record<TokenDocument['displayName'], TokenDocument['displayName']>> = {
  always: 'owner',
  control: 'hover',
  hover: 'ownerHover',
  none: 'hover',
  owner: 'always',
  ownerHover: 'hover',
};

function toggleCombatantName(combatantId: string): void {
  const combatant = activeCombat.value?.combatants.find((c) => c.id === combatantId);
  const toks = combatant ? liveTokensOfCombatant(combatant) : [];
  if (toks.length === 0) return;
  const nextDisplay = NAME_TOGGLES[toks[0]!.displayName];
  for (const tok of toks) {
    engineRef.value?.updateToken(tok.id, { displayName: nextDisplay });
  }
  commitSceneMutation(t('docs.combat.toggleName'));
}

// --- Encounters ----------------------------------------------------------------------------------------
const encounterWorld: EncounterWorld = {
  tracker: combatCtrl,
  place(tokenId) {
    const live = engineRef.value?.tokens.getToken(tokenId);
    const current = currentSceneRef.value;
    if (live && current) return { token: live, sceneId: current.id };
    const scene = sceneWithToken(tokenId);
    const stored =
      scene?.id === current?.id ? null : scene?.tokens.find((tok) => tok.id === tokenId);
    if (scene && stored) return { token: stored, sceneId: scene.id };
    // While the world is being opened nothing is known about its tokens
    return scenesById.size === 0 || !engineRef.value ? undefined : null;
  },
  groupTokens(groupId, sceneId, linked) {
    if (scenesById.size === 0 || !engineRef.value) return undefined;
    return allTokensForGroup(groupId, sceneId, linked);
  },
  actorOf: (token) => actorsList.value.find((actor) => actor.id === token.actorId) ?? null,
  hasPlayerOwner: (actor) => checkWorld.hasPlayerOwner(actor),
  excludedAs: (actor) =>
    pluginManager.registry
      .getCombatHooks()
      ?.excludes?.(getPreparedActorById(actor.id) ?? actor, sheetLocale.value) ?? null,
  membersOf: (actor) => pluginManager.registry.getCombatHooks()?.membersOf?.(actor) ?? null,
  tokenOf(actorId, sceneId) {
    const tokens =
      sceneId === currentSceneRef.value?.id
        ? engineRef.value?.tokens.getAllTokens()
        : storedScenes().find((scene) => scene.id === sceneId)?.tokens;
    return tokens?.find((token) => token.actorId === actorId && token.actorLink) ?? null;
  },
};

for (const event of [
  'onCombatStart',
  'onRoundStart',
  'onTurnStart',
  'onTurnEnd',
  'onCombatEnd',
] as const) {
  combatCtrl.on(event, (payload) => {
    if (!keepsTime()) return;
    try {
      pluginManager.registry.getCombatHooks()?.[event]?.(payload);
    } catch (err) {
      console.warn(`Delve: ${event} of the game system failed`, err);
    }
    const idsOf = (one: CombatantDocument): string[] =>
      anySceneTokensOfCombatant(one).map((it) => it.id);
    const { combat, combatant, round } = payload;
    if (event === 'onRoundStart') {
      const ids = combat.combatants.flatMap(idsOf);
      if (round > 1) regionRuntime.turn('tokenRoundEnd', ids);
      regionRuntime.turn('tokenRoundStart', ids);
    } else if (combatant && event === 'onTurnStart') {
      regionRuntime.turn('tokenTurnStart', idsOf(combatant));
    } else if (combatant && event === 'onTurnEnd') {
      regionRuntime.turn('tokenTurnEnd', idsOf(combatant));
    }
  });
}

/** Brings the encounters in step with the tokens of the world; `true` when something has changed. */
function followCombatants(): boolean {
  if (!keepsTime()) return false;
  let changed = false;
  const off = combatCtrl.onChange(() => (changed = true));
  const turns = followWorld(encounterWorld);
  off();
  for (const turn of turns) settleTurn(turn);
  return changed;
}

/** Foundry `Combatant#toggleDefeated` with everything the change sets off. */
function markCombatantDefeated(tokenId: string, defeated: boolean): void {
  const tok = tokenOnAnyScene(tokenId);
  const sceneId = tok ? (encounterWorld.place(tok.id)?.sceneId ?? null) : null;
  let changed = false;
  for (const combat of combatCtrl.listAllCombats()) {
    const combatant = combat.combatants.find((c) =>
      tok ? combatantMatchesToken(c, tok, sceneId) : c.tokenId === tokenId,
    );
    if (!combatant || combatant.defeated === defeated) continue;
    combatCtrl.updateCombatant(combat.id, combatant.id, { defeated });
    changed = true;
  }
  if (!changed || !defeated) return;
  const tokens = engineRef.value?.tokens;
  const targetIds = tok ? [tok.id, ...siblingsOfToken(tok).map((s) => s.id)] : [tokenId];
  for (const tid of targetIds) {
    if (tokens?.getTargetsForUser(viewerUserId.value).includes(tid)) {
      tokens.toggleTarget(tid, viewerUserId.value);
    }
  }
  const token = tok;
  const actor = token && getEffectiveActorForToken(token);
  if (!actor) return;
  const rollMode = checkWorld.hasPlayerOwner(actor) ? 'public' : 'gmroll';
  const notes = pluginManager.registry
    .getCombatAutomation()
    ?.deathNotes?.(actor, sheetLocale.value);
  for (const card of notes ?? []) {
    handleSheetChatCard(
      { ...card, rollMode, speakerAlias: token.name, speakerTokenId: tokenId },
      actor.id,
    );
  }
}

/** The skull of the tracker is the one on the token (and every segment of a troop). */
function toggleDefeated(combat: CombatDocument, combatantId: string): void {
  const combatant = combat.combatants.find((c) => c.id === combatantId);
  if (!combatant) return;
  const defeated = !combatCtrl.isDefeated(combatant);
  const toks = anySceneTokensOfCombatant(combatant);
  if (toks.length === 0) {
    combatCtrl.updateCombatant(combat.id, combatantId, { defeated });
    return;
  }
  const mark: Partial<TokenDocument> = { overlayEffect: defeated ? 'dead' : null };
  let onActive = false;
  for (const token of toks) {
    if (onCanvas(token.id)) {
      engineRef.value?.updateToken(token.id, mark);
      onActive = true;
    } else updateStoredToken(token.id, mark);
  }
  if (onActive) commitSceneMutation(t('game.hud.status'));
  markCombatantDefeated(toks[0]!.id, defeated);
}

function tellExcluded(excluded: readonly EncounterExclusion[] | null | undefined): void {
  for (const { name, kind } of excluded ?? []) {
    notify(t('docs.combat.excluded', { name, kind }), 'info');
  }
}

/** The GM opens an encounter when there is none; a player joins with their own creatures. */
function bringIntoCombat(tokenIds: readonly string[]): void {
  const session = remotePlayerClient();
  const combat = combatCtrl.getActiveCombat();
  if (session) {
    if (!combat) {
      notify(t('docs.combat.noEncounter'), 'warning');
      return;
    }
    void askHost<EncounterExclusion[]>(session, {
      type: 'combat.add',
      combatId: combat.id,
      tokenIds: [...tokenIds],
    }).then(tellExcluded);
    return;
  }
  const { id } = combat ?? combatCtrl.createCombat({ activate: true });
  tellExcluded(addTokensToCombat(encounterWorld, id, tokenIds));
  refreshWorkspaceState();
}

function takeOutOfCombat(tokenIds: readonly string[]): void {
  const combat = combatCtrl.getActiveCombat();
  if (!combat) return;
  const session = remotePlayerClient();
  if (session) {
    const sceneId = currentSceneRef.value?.id ?? null;
    const toks = tokenIds.map((id) => tokenOnAnyScene(id)).filter((t): t is TokenDocument => !!t);
    for (const c of combat.combatants) {
      if (
        (c.tokenId && tokenIds.includes(c.tokenId)) ||
        toks.some((tok) => combatantMatchesToken(c, tok, sceneId))
      ) {
        requestCombatAct(c.id, 'remove');
      }
    }
    return;
  }
  for (const turn of removeTokensFromCombat(encounterWorld, combat.id, tokenIds)) settleTurn(turn);
  refreshWorkspaceState();
}

/** Every change of a turn comes here: ends of turns, passing time and durations hang on it. */
function settleTurn(change: TurnChange | null): void {
  if (!change) return;
  if (change.noneRemaining) notify(t('docs.combat.noneRemaining'), 'warning');
  clearMovement(
    turnTakers(change).flatMap((c) => {
      const ids = anySceneTokensOfCombatant(c).map((t) => t.id);
      return ids.length > 0 ? ids : c.tokenId ? [c.tokenId] : [];
    }),
  );
  const roundSeconds = pluginManager.registry.getCombatAutomation()?.roundSeconds ?? 0;
  for (const step of turnSteps(change)) {
    if (step.kind === 'time') {
      if (change.rounds !== 0) passWorldTime(worldTimeSec.value + change.rounds * roundSeconds);
      else trackEffects();
    } else if (step.kind === 'event') {
      const { token, actor } = fighterOf(step.combatant);
      tellItems(token, actor, step.event);
    } else if (step.kind === 'card') {
      if (combatCtrl.isDefeated(step.combatant)) continue;
      const input = turnInput(step.combatant);
      const card = pluginManager.registry.getCombatAutomation()?.turnCard?.(input);
      if (card) postTurnMessages([card], step.combatant, input.actor);
    } else applyTurnOf(step.combatant, step.kind, step.passed);
  }
}

function moveCombat(move: TurnMove): void {
  const combat = combatCtrl.getActiveCombat();
  if (!combat || !keepsTime()) return;
  settleTurn(combatCtrl.move(combat.id, move));
  refreshWorkspaceState();
}

/** On the GM's machine, for the GM or for the player who runs the combatant. */
function actInCombat(combatId: string, combatantId: string, act: CombatantAct): void {
  const acts: Record<CombatantAct, () => TurnChange | null> = {
    endTurn: () => combatCtrl.move(combatId, 'nextTurn'),
    previousTurn: () => combatCtrl.move(combatId, 'previousTurn'),
    delay: () => combatCtrl.delay(combatId, combatantId),
    join: () => combatCtrl.join(combatId, combatantId),
    remove: () => combatCtrl.removeCombatant(combatId, combatantId),
  };
  settleTurn(acts[act]());
  refreshWorkspaceState();
  syncSelectedTokenHud();
}

function requestCombatAct(combatantId: string, act: CombatantAct): void {
  const combat = combatCtrl.getActiveCombat();
  if (!combat) return;
  const session = remotePlayerClient();
  if (session)
    sendPlayerCommand(session, { type: 'combat.act', combatId: combat.id, combatantId, act });
  else actInCombat(combat.id, combatantId, act);
}

async function endCombat(): Promise<void> {
  const combat = combatCtrl.getActiveCombat();
  if (!combat || !keepsTime()) return;
  const ok = await confirmDialog({
    title: t('docs.combat.endTitle'),
    message: t('docs.combat.endConfirm'),
    danger: true,
  });
  if (!ok || !combatCtrl.deleteCombat(combat.id)) return;
  if (combat.started) trackEffects(combat);
  encounterGone();
  refreshWorkspaceState();
}

/** Nobody stays a target for the next fight. */
function encounterGone(): void {
  engineRef.value?.tokens.clearTargets(viewerUserId.value);
  syncSelectedTokenHud();
}

function handleSidebarCombatAction(action: SidebarCombatAction): void {
  if (action.type === 'create') {
    combatCtrl.createCombat({ activate: true });
    refreshWorkspaceState();
    return;
  }
  if (action.type === 'settings') {
    openCombatSettings();
    return;
  }
  if (action.type === 'select') {
    combatCtrl.setActiveCombat(action.id);
    refreshWorkspaceState();
    return;
  }
  const active = activeCombat.value;
  if (!active) return;
  const combatantId = 'id' in action ? action.id : null;
  const combatant = active.combatants.find((c) => c.id === combatantId);
  switch (action.type) {
    case 'roll': {
      const { target, secret } = action;
      rollInitiativeOf(
        typeof target === 'string'
          ? combatCtrl.combatantsWithoutInitiative(active.id, target)
          : active.combatants.filter((c) => c.id === target.id),
        secret ? (isGm.value ? 'gmroll' : 'blindroll') : undefined,
      );
      return;
    }
    case 'roll-with':
      if (combatant) askInitiativeStatistic(combatant);
      return;
    case 'turn':
      moveCombat(action.move);
      return;
    case 'end':
      void endCombat();
      return;
    case 'act':
      requestCombatAct(action.id, action.act);
      return;
    case 'hover': {
      const tokens = engineRef.value?.tokens;
      const visible = combatant
        ? liveTokensOfCombatant(combatant).find(
            (tok) => engineRef.value?.isTokenInView(tok.id) && !tokens?.isSelected(tok.id),
          )
        : undefined;
      tokens?.setHoveredToken(visible ? visible.id : null);
      return;
    }
    case 'token':
    case 'pan':
    case 'ping':
    case 'target':
      if (combatant)
        pointAtCombatant(combatant, action.type, action.type === 'target' && action.add);
      return;
    case 'sheet':
      if (combatant && mayObserve(combatant)) openCombatantSheet(combatant);
      return;
    case 'configure':
      if (combatant) configureCombatant(active.id, combatant);
      return;
    case 'reset':
      combatCtrl.resetInitiative(active.id);
      break;
    case 'clear-movement':
      clearMovement(
        active.combatants.flatMap((c) => {
          const ids = anySceneTokensOfCombatant(c).map((t) => t.id);
          return ids.length > 0 ? ids : c.tokenId ? [c.tokenId] : [];
        }),
      );
      break;
    case 'link':
      combatCtrl.linkToScene(active.id, action.linked ? (currentSceneRef.value?.id ?? null) : null);
      break;
    case 'drop':
      if (combatant?.initiative === null) {
        notify(t('docs.combat.unrolled', { name: combatant.name }), 'danger');
        return;
      }
      combatCtrl.dropCombatant(active.id, action.id, action.toIndex);
      break;
    case 'initiative': {
      const value = typedInitiative(action.text, combatant?.initiative ?? null);
      if (value === null) return;
      combatCtrl.setInitiative(active.id, action.id, value);
      break;
    }
    case 'clear-initiative':
      combatCtrl.updateCombatant(active.id, action.id, { initiative: null });
      break;
    case 'toggle':
      if (action.what === 'name') toggleCombatantName(action.id);
      else if (action.what === 'defeated') toggleDefeated(active, action.id);
      else if (combatant)
        combatCtrl.updateCombatant(active.id, action.id, { hidden: !combatant.hidden });
      break;
  }
  syncSelectedTokenHud();
  refreshWorkspaceState();
}

function mayObserve(combatant: CombatantDocument): boolean {
  const actor = combatantActor(combatant);
  if (isGm.value || !actor) return isGm.value;
  const viewer = { id: viewerUserId.value, role: USER_ROLES.PLAYER };
  return resolveOwnership(actor.ownership, viewer) >= OWNERSHIP_LEVELS.OBSERVER;
}

function openCombatantSheet({ tokenId, actorId }: CombatantDocument): void {
  if (tokenId && engineRef.value?.tokens.getToken(tokenId)) openTokenActorSheet(tokenId);
  else if (actorId) openActorSheet(actorId);
}

/** Buttons of a combatant that work with its token(s) on the scene (pings all segments for troops). */
function pointAtCombatant(
  combatant: CombatantDocument,
  what: 'token' | 'pan' | 'ping' | 'target',
  addTarget: boolean,
): void {
  const engine = engineRef.value;
  const visibleTokens = engine
    ? liveTokensOfCombatant(combatant).filter((tok) => engine.isTokenInView(tok.id))
    : [];
  const token = visibleTokens[0] ?? null;
  if (what === 'token' && !mayObserve(combatant)) return;
  if (!engine || !token) {
    notify(t('docs.combat.notVisible'), 'warning');
    return;
  }
  if (what === 'ping') {
    for (const seg of visibleTokens) pingToken(seg);
    return;
  }
  if (what === 'target') {
    const viewer = viewerUserId.value;
    const targeted = engine.tokens.getTargetsForUser(viewer).includes(token.id);
    if (targeted && !addTarget) engine.tokens.clearTargets(viewer);
    else engine.tokens.toggleTarget(token.id, viewer, viewerColor.value, addTarget);
    return;
  }
  if (what === 'token' && canEditTokenDocument(token)) engine.tokens.selectToken(token.id);
  engine.flyToToken(token.id);
}

function configureCombatant(combatId: string, { id, name }: CombatantDocument): void {
  openCombatantConfigWindow(floatingWindows, {
    id,
    title: t('docs.combat.config.title', { name }),
    getCombatant: () =>
      combatsList.value.flatMap((combat) => combat.combatants).find((c) => c.id === id) ?? null,
    update: (patch) => {
      combatCtrl.updateCombatant(combatId, id, patch);
      // An own name or picture given up: the ones of the token come back
      followCombatants();
      refreshWorkspaceState();
    },
    pickImage: (onPick) => openFiles({ accept: 'image', onPick }),
  });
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
    const doc = withPrototypeDefaults(
      createDocument('Actor', { name: entry.name, type: 'npc', img: entry.img ?? '' }),
    );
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
/** Panels lie over the canvas inside the same pane: what is dropped on them is not for the map below. */
const isOverCanvas = (ev: DragEvent): boolean =>
  ev.target instanceof Node && canvasHost.value?.contains(ev.target) === true;

function handleCanvasDragOver(ev: DragEvent): void {
  const engine = engineRef.value;
  const hostEl = canvasHost.value;
  if (!engine || !hostEl) return;
  if (!isOverCanvas(ev)) {
    engine.setDropTargetToken(null);
    return;
  }
  const rect = hostEl.getBoundingClientRect();
  const hitTok = engine.hitTestTokenAtScreen(ev.clientX - rect.left, ev.clientY - rect.top);
  engine.setDropTargetToken(hitTok?.id ?? null);
}

function handleCanvasDragLeave(): void {
  engineRef.value?.setDropTargetToken(null);
}

/** Gives an item to the actor of a token; `false` when it was refused or its question was closed. */
async function applyDroppedItemDocToToken(
  targetToken: TokenDocument,
  itemDoc: ItemDocument,
  /** Whoever gives it away; keeps it when `copy` is set. */
  giver: ItemHolder | null = null,
  copy = false,
): Promise<boolean> {
  const holder = tokenHolder(targetToken.id);
  let name = itemDoc.name;
  if (holder) {
    const added = giver
      ? await handOver(giver, itemDoc, holder, targetToken.name, copy ? { copy, quantity: 1 } : {})
      : await actorItems.add(holder, itemDoc);
    if (!added) return false;
    name = added.name;
  } else {
    embedOnToken(targetToken, itemDoc);
  }
  syncTokenResourcesForToken(targetToken.id);
  commitSceneMutation(t('game.hud.status'));
  editorRevision.value += 1;
  syncSelectedTokenHud();
  const names = { effect: name, item: name, target: targetToken.name };
  // Only what changes the creature is shown on its token
  const isEffect =
    conditionVisuals.value.some((c) => c.slug === itemDoc.system.slug) ||
    ['effect', 'condition', 'affliction'].includes(itemDoc.type);
  const message = giver
    ? 'game.hud.transferredItem'
    : isEffect
      ? 'game.hud.droppedEffectToast'
      : 'game.hud.droppedItemToast';
  notify(t(message, names), 'success');
  return true;
}

/** Puts an item on the token itself: it has no actor. */
function embedOnToken(targetToken: TokenDocument, itemDoc: ItemDocument): void {
  const mut = buildEmbedItemOnTokenMutation(targetToken, null, itemDoc);
  if (mut.target === 'tokenDelta') {
    updateTokenDelta(mut.tokenId, { delta: mut.delta, statusEffects: mut.statusEffects });
  }
}

/** Gives a dropped condition, effect or item to a token's actor; false when the payload is something else. */
function dropPayloadOnToken(
  payload: DelveDragPayload,
  targetToken: TokenDocument,
  ev: DragEvent,
): boolean {
  if (payload.kind === 'Condition' && targetToken.actorId) {
    void applyDroppedItemDocToToken(targetToken, conditionOfPayload(payload));
    return true;
  }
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
    return true;
  }

  // An item of the Items menu; the other cards are actions, which cannot be given away
  const hudItem = payload.kind === 'SystemAction' && payload.actionKind === 'item';
  if (
    hudItem ||
    payload.kind === 'Item' ||
    payload.kind === 'Effect' ||
    (payload.kind === 'CompendiumEntry' && payload.documentType !== 'Actor')
  ) {
    // Actor-to-Actor item transfer when dragging an inventory item from another actor onto a token!
    const srcToken = payload.tokenId ? tokenOnAnyScene(payload.tokenId) : null;
    // Two unlinked tokens of one actor carry things of their own
    const ownDelta = srcToken && !srcToken.actorLink ? srcToken : null;
    const sameOwner = ownDelta
      ? ownDelta.id === targetToken.id
      : payload.actorId === targetToken.actorId && targetToken.actorLink;
    if (payload.actorId && !sameOwner) {
      const giver = giverOfPayload(payload as SheetDropPayload);
      const srcItem = thingOf(giver, payload.itemId || payload.id);
      if (giver && srcItem && mayTakeFrom(giver)) {
        // The giver loses what it hands over unless Shift asked for a copy of one piece
        const copies = ev.shiftKey && ownsHolder(giver) && giver.read() !== null;
        void applyDroppedItemDocToToken(targetToken, srcItem, giver, copies);
        return true;
      }
    }

    if (hudItem) return false;

    const worldItem = itemsList.value.find((i) => i.id === payload.id);
    if (worldItem) {
      void applyDroppedItemDocToToken(targetToken, worldItem);
      return true;
    }
    if (payload.rawDocument && typeof payload.rawDocument === 'object') {
      const doc = createDocument('Item', payload.rawDocument as Partial<ItemDocument>);
      void applyDroppedItemDocToToken(targetToken, doc);
      return true;
    }
    const sysBrowser = pluginManager.registry.getCompendiumBrowser();
    if (sysBrowser?.instantiateEntry) {
      void sysBrowser.instantiateEntry(payload.id, sheetLocale.value).then((res) => {
        if (res?.kind === 'Item') {
          void applyDroppedItemDocToToken(targetToken, res.doc);
          return;
        }
        // Fallback if UUID matched a known condition slug by name/id
        const slug = (payload.slug || payload.id).trim().toLowerCase().replace(/\s+/g, '-');
        if (conditionVisuals.value.some((c) => c.slug === slug)) {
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
      return true;
    }
    const fallbackItem = createDocument('Item', {
      name: payload.name,
      type: 'effect',
      img: payload.img ?? '',
    });
    void applyDroppedItemDocToToken(targetToken, fallbackItem);
    return true;
  }
  return false;
}

function handleCanvasDrop(ev: DragEvent): void {
  const engine = engineRef.value;
  const hostEl = canvasHost.value;
  if (!engine || !hostEl) return;
  engine.setDropTargetToken(null);
  if (!isOverCanvas(ev)) return;

  const dropRect = hostEl.getBoundingClientRect();
  const dropPoint = engine.camera.screenToWorld(
    ev.clientX - dropRect.left,
    ev.clientY - dropRect.top,
  );
  const deviceFiles = Array.from(ev.dataTransfer?.files ?? []);
  if (deviceFiles.length > 0) {
    if (isGm.value) void dropDeviceFiles(deviceFiles, dropPoint, ev);
    return;
  }

  const payload = readDragPayload(ev);
  if (!payload) return;
  if (payload.kind === 'File') {
    const file = assetLibrary.snapshot().files.find(({ hash }) => hash === payload.id);
    const { shiftKey: free, altKey: hidden } = ev;
    if (file) void dropTile(file, dropPoint, { tileSize: payload.tileSize, free, hidden });
    return;
  }
  // Dragged off the hotbar: the slot is emptied, the macro itself stays (`Canvas#_onDrop`)
  if (payload.fromSlot !== undefined) {
    handleClearHotbarSlot(payload.fromSlot);
    return;
  }

  const targetToken = engine.hitTestTokenAtScreen(
    ev.clientX - dropRect.left,
    ev.clientY - dropRect.top,
  );

  // 1. Drop Condition / Effect / Item directly onto a Token (from chat, compendium, directory, or HUD!)
  if (
    targetToken &&
    (canEditTokenDocument(targetToken)
      ? dropPayloadOnToken(payload, targetToken, ev)
      : offerToToken(payload, targetToken, ev.shiftKey))
  ) {
    return;
  }

  const worldPt = dropPoint;
  if (payload.kind === 'JournalEntry') {
    dropJournalOnMap(payload, worldPt, ev.shiftKey);
    return;
  }

  // 2. Canvas empty-space drops (GM or TOKEN_CREATE role permission): spawn Actor token (`Alt+Drop` = hidden!)
  if (!viewerMay('tokenCreate')) return;

  if (payload.kind === 'Actor') {
    spawnActorTokenAt(payload.id, worldPt.x, worldPt.y, { hidden: isGm.value && ev.altKey });
  } else if (payload.kind === 'CompendiumEntry' && payload.documentType === 'Actor') {
    const sysBrowser = pluginManager.registry.getCompendiumBrowser();
    if (sysBrowser?.instantiateEntry) {
      void sysBrowser.instantiateEntry(payload.id, sheetLocale.value).then((res) => {
        if (res?.kind === 'Actor') {
          actorsList.value = [...actorsList.value, res.doc];
          spawnActorTokenAt(res.doc.id, worldPt.x, worldPt.y, { hidden: isGm.value && ev.altKey });
          rebuildSearchIndex();
        }
      });
    } else {
      const doc = withPrototypeDefaults(
        createDocument('Actor', { name: payload.name, type: 'npc', img: payload.img ?? '' }),
      );
      actorsList.value = [...actorsList.value, doc];
      spawnActorTokenAt(doc.id, worldPt.x, worldPt.y, { hidden: isGm.value && ev.altKey });
      rebuildSearchIndex();
    }
  }
}

// --- Hotbar ------------------------------------------------------------------------------------------
const hotbarLabels = computed(() => ({
  strike: t('game.hudShortcuts.strike'),
  damage: t('game.hudShortcuts.damage'),
  crit: t('game.hudShortcuts.crit'),
}));

function hotbarChanged(): void {
  refreshWorkspaceState();
  saveHotbar(HUD_WORLD_KEY, {
    page: hotbarMgr.getPage(),
    locked: hotbarLocked.value,
    slots: hotbarMgr.getBindings(),
  });
}

function handleClearHotbarSlot(slot: number): void {
  if (hotbarLocked.value) return;
  hotbarMgr.clearSlot(slot);
  hotbarChanged();
}

const hotbarProps = computed(() => ({
  page: hotbarPage.value,
  totalPages: HOTBAR_PAGES,
  slots: hotbarSlots.value,
  locked: hotbarLocked.value,
}));

const hotbarEvents = {
  'prev-page': () => {
    hotbarMgr.prevPage();
    hotbarChanged();
  },
  'next-page': () => {
    hotbarMgr.nextPage();
    hotbarChanged();
  },
  'toggle-lock': () => {
    hotbarLocked.value = !hotbarLocked.value;
    hotbarChanged();
  },
  'activate-slot': (slot: number) => handleActivateHotbarSlot(slot),
  'link-slot-chat': (slot: number) => handleLinkHotbarSlotToChat(slot),
  'edit-macro': (id: string) => openMacroEditor(id),
  'clear-slot': handleClearHotbarSlot,
  'drop-on-slot': handleDropOnHotbarSlot,
  'open-macro-editor': () => openMacroEditor(null),
  'new-macro': (slot: number) => openMacroEditor(null, slot),
};

function handleDropOnHotbarSlot(payload: { slot: number; drag: DelveDragPayload }): void {
  if (hotbarLocked.value) {
    notify(t('docs.hotbar.locked'), 'warning');
    return;
  }
  if (payload.drag.fromSlot !== undefined) {
    hotbarMgr.moveSlot(payload.drag.fromSlot, payload.slot);
    hotbarChanged();
    return;
  }
  const ownerToken = hudTokenDocument(
    payload.drag.tokenId ?? hudTokenIdForActor(payload.drag.actorId ?? ''),
  );
  const drawers =
    ownerToken && buildHudModel(ownerToken, getEffectiveActorForToken(ownerToken))?.drawers;
  const binding = dragPayloadToHotbarBinding(withHudCard(payload.drag, drawers ?? []));
  if (!binding) {
    notify(t('docs.hotbar.cannotBind'), 'warning');
    return;
  }
  // Auto-resolve color icon if a document/item was dragged without an explicit resolved img
  if (!binding.img && (binding.kind === 'item' || binding.kind === 'action')) {
    binding.img = resolveEntityIcon(null, binding.actionKind ?? 'equipment') ?? undefined;
  }
  // A linked actor is the same on every scene; an unlinked token is an actor of its own
  if (binding.tokenId && hudTokenDocument(binding.tokenId)?.actorLink !== false) {
    delete binding.tokenId;
  }
  hotbarMgr.bindSlot(payload.slot, binding);
  hotbarChanged();
  notify(t('docs.directory.droppedHotbarToast', { slot: payload.slot }), 'success');
}

/** Tokens a toggled condition or effect goes to (`getActiveTokens`): selected ones, or the own character. */
function controlledTokenIds(): string[] {
  const selected = engineRef.value?.tokens.getSelectedIds() ?? [];
  if (selected.length > 0) return selected;
  const own = worldUsersList.value.find((u) => u.id === viewerUserId.value)?.characterId;
  const tok = own && engineRef.value?.tokens.getAllTokens().find((tk) => tk.actorId === own);
  return tok ? [tok.id] : [];
}

async function toggleHotbarEffect(binding: HotbarSlotBinding): Promise<void> {
  const tokens = controlledTokenIds().flatMap((id) => {
    const tok = hudTokenDocument(id);
    return tok && canEditTokenDocument(tok) ? [tok] : [];
  });
  if (tokens.length === 0) {
    notify(t('docs.hotbar.noTokens'), 'warning');
    return;
  }
  if (binding.kind === 'condition') {
    for (const tok of tokens) {
      const on = tok.statusEffects.some((s) => s.split(':')[0] === binding.targetId);
      applyConditionMutationToToken(tok.id, binding.targetId, on ? null : true);
    }
    return;
  }
  const browser = pluginManager.registry.getCompendiumBrowser();
  const stored =
    binding.rawDocument ?? itemsList.value.find((it) => it.id === binding.targetId) ?? null;
  const found = stored
    ? { kind: 'Item' as const, doc: createDocument('Item', stored as Partial<ItemDocument>) }
    : await browser?.instantiateEntry?.(binding.targetId, sheetLocale.value);
  if (found?.kind !== 'Item') {
    notify(t('docs.hotbar.cardGone', { name: binding.label }), 'warning');
    return;
  }
  const keyOf = (it: ItemDocument): string => String(it.system.slug ?? it.name);
  for (const tok of tokens) {
    const actor = getEffectiveActorForToken(tok);
    const present = actor?.items.filter(
      (it) => it.type === found.doc.type && keyOf(it) === keyOf(found.doc),
    );
    if (present?.length) {
      const holder = tokenHolder(tok.id);
      if (holder)
        actorItems.remove(
          holder,
          present.map((it) => it.id),
        );
      editorRevision.value += 1;
      syncSelectedTokenHud();
    } else {
      await applyDroppedItemDocToToken(tok, found.doc);
    }
  }
}

/** Token whose HUD answers for a slot: selected one of the actor, the stored token, then the actor itself. */
function hotbarTokenId({ actorId, tokenId }: HotbarSlotBinding): string | null {
  if (!actorId) return null;
  const selected = (engineRef.value?.tokens.getSelectedIds() ?? []).find(
    (id) => hudTokenDocument(id)?.actorId === actorId,
  );
  if (selected && (!tokenId || selected !== tokenId)) return selected;
  if (tokenId && hudTokenDocument(tokenId)) return tokenId;
  if (selected) return selected;
  const id = hudTokenIdForActor(actorId);
  return hudTokenDocument(id) ? id : null;
}

function hotbarView(binding: HotbarSlotBinding): { tokenId: string; view: HudShortcutView } | null {
  const tokenId = hotbarTokenId(binding);
  const tok = tokenId ? hudTokenDocument(tokenId) : null;
  const actor = tok ? getEffectiveActorForToken(tok) : null;
  const model = tok ? buildHudModel(tok, actor) : null;
  if (!tokenId || !model || !binding.hud) {
    notify(t('docs.hotbar.noActor', { name: binding.label }), 'warning');
    return null;
  }
  if (!buildTokenHudSnapshotForId(tokenId)?.canEdit) {
    notify(t('docs.hotbar.noRights'), 'warning');
    return null;
  }
  const view = resolveShortcut(
    binding.slot,
    binding.hud,
    model.drawers ?? [],
    macrosList.value,
    hotbarLabels.value,
  );
  if (view.inactive) {
    notify(t('docs.hotbar.cardGone', { name: binding.label }), 'warning');
    return null;
  }
  return { tokenId, view };
}

const hotbarRadial = ref<InstanceType<typeof HudRadialMenu> | null>(null);
let hotbarRadialToken: string | null = null;

function runHudShortcut(tokenId: string, run: HudShortcutRun): void {
  if (run.type === 'action') handleHudActionForToken(tokenId, run.actionId);
  else if (run.type === 'macro') void executeMacroById(run.macroId);
  else handleHudDrawerItemForToken(tokenId, run.payload);
}

function runHotbarHud(run: HudShortcutRun): void {
  if (hotbarRadialToken) runHudShortcut(hotbarRadialToken, run);
}

function useHotbarCard(binding: HotbarSlotBinding): void {
  const found = hotbarView(binding);
  if (!found) return;
  const { use, item } = found.view;
  // The attack of a character opens in a window of its own (`rollActionMacro`)
  const owner = hudTokenDocument(found.tokenId);
  if (item?.panel && owner?.actorLink && owner.actorId) {
    toggleActorPanel(owner.actorId, item.panel.id, item.panel.arg);
  } else if (!use) {
    notify(t('docs.hotbar.cardUnavailable', { name: binding.label }), 'warning');
  } else if (use.type === 'radial') {
    hotbarRadialToken = found.tokenId;
    const slot = document.querySelector(`[data-hotbar-slot="${binding.slot}"]`);
    void hotbarRadial.value?.open(slot, use.sections);
  } else {
    runHudShortcut(found.tokenId, use);
  }
}

/** A thing without a card in the HUD of its creature: the slot puts its text into the chat (`rollItemMacro`). */
function showSlotItem({ actorId, itemId, label }: HotbarSlotBinding): void {
  const owner = actorId ? getPreparedActorById(actorId) : null;
  if (!owner?.items.some((it) => it.id === itemId)) {
    notify(t('docs.hotbar.cardUnavailable', { name: label }), 'warning');
    return;
  }
  handleHudActionForToken(hudTokenIdForActor(owner.id), `item-to-chat:${itemId}`);
}

function handleActivateHotbarSlot(slot: number): void {
  const binding = hotbarMgr.getSlot(slot);
  if (!binding) return;
  if (binding.kind === 'hud') {
    useHotbarCard(binding);
  } else if (binding.kind === 'condition' || binding.kind === 'effect') {
    void toggleHotbarEffect(binding);
  } else if (binding.kind === 'macro') {
    if (!macrosList.value.some((m) => m.id === binding.targetId)) {
      notify(t('docs.hotbar.macroGone', { name: binding.label }), 'warning');
      return;
    }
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
    showSlotItem(binding);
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
            });
            return;
          }
          handleSheetChatCard({
            title: binding.label,
            subtitle: binding.subtitle,
            content: binding.subtitle || binding.label,
            img: binding.img,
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
    });
  } else {
    handleSendChat(binding.label);
  }
}

function handleLinkHotbarSlotToChat(slot: number): void {
  const binding = hotbarMgr.getSlot(slot);
  if (!binding) return;
  if (binding.kind === 'hud') {
    const found = hotbarView(binding);
    if (found?.view.item) showHudCard(found.tokenId, found.view.item, 'chat');
    return;
  }
  if (binding.kind === 'action') {
    showSlotItem(binding);
    return;
  }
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
    combatRows: combatRows.value,
    encounterMetrics: encounterMetrics.value,
    mayPing: mayPing.value,
    scenes: allScenesList.value,
    activeSceneId: activeSceneId.value,
    activePartyId: partyActor.value?.id ?? null,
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
    hasCharacterBuilder: hasCharacterBuilder.value,
    systemTools: systemToolsList.value,
    documentTypeLabel,
    actorMenu,
    resolveEntityIcon,
    chatContext: chatContext.value,
    quickRolls: quickRolls.value,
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
        'send-chat': (text: string, giveBack: () => void) => handleSendChat(text, giveBack),
        'roll-die': rollDie,
        'quick-roll': rollQuick,
        'message-command': handleMessageCommand,
        'roll-damage': handleFollowupDamage,
        'chat-action': handleChatCardAction,
        'export-chat': () => handleExportChat(),
        'clear-chat': () => void handleClearChat(),
        'combat-action': (action: SidebarCombatAction) => handleSidebarCombatAction(action),
        'doc-action': (action: SidebarDocAction) => handleSidebarDocAction(action),
        'drop-item-on-actor': (ev: { targetId: string; drag: DelveDragPayload; shift: boolean }) =>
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
  hostSessionRef.value?.state.setPausedAsHost(gamePaused.value);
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
        tokenMoveValidator: createWallMoveValidator(),
        doorUseValidator: ({ scene, wall, user }) =>
          reachesDoor({
            door: wall,
            grid: scene.grid,
            tokens: scene.tokens.filter((token) =>
              canControlToken(
                token,
                actorsList.value.find(({ id }) => id === token.actorId),
                user,
              ),
            ),
            actorOf: getEffectiveActorForToken,
            rule: doorReachRule(),
          }),
        rollResolver: playerRollResolver,
        actorView: (...args) => pluginManager.registry.getActorView()?.(...args) ?? null,
        tokenRemains: (token, actor) => {
          const provider = lootProvider();
          if (!provider || actor.type === 'character') return null;
          const own = token.actorLink ? actor : resolveEffectiveTokenActor(token, actor, (a) => a);
          return own && provider.remains(own, token);
        },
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
    for (const other of [...scenesById.values(), { ...scene, active: true }]) {
      const active = other.id === scene.id;
      controller.state.upsertDocument('Scene', { ...other, active }, { broadcast: false });
    }

    const liveActors =
      actorsList.value.length > 0
        ? actorsList.value
        : await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
    for (const actor of liveActors) {
      controller.state.upsertDocument('Actor', actor, { broadcast: false });
    }
    await seedDelveIntoHost(controller);

    controller.state.onRosterChange((list) => {
      lobbyPlayers.value = list;
    });

    hostSessionRef.value = controller;
    tradeDesk = createTradeDesk(controller);
    documentBridge?.dispose();
    documentBridge = bindHostDocuments(controller.state, makeDocumentSink());
    if (engineRef.value) {
      canvasBridge = bindHostToCanvas({
        host: controller.state,
        canvas: engineRef.value,
        getSceneId: () => currentSceneRef.value?.id ?? null,
        getViewerId: () => viewerUserId.value,
        onTokensChanged: refreshRemoteTokens,
        onPlacedChanged: syncSceneMetaFromEngine,
        onOtherScene: (scene) => {
          scenesById.set(scene.id, scene);
        },
        onSceneFollowed: (before, after) => sceneHistory.absorb(after, before),
        onDoorSound: hearDoor,
      });
      joinPresence({
        listen: (heard) => controller.state.onEphemeral((_peerId, msg) => heard(msg)),
        send: (msg) => controller.state.showAsHost(msg),
      });
    }
    followHostedRegions(controller.state);
    fogArchive.attach(controller.state);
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
      joinTable(client.state, engineRef.value);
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

/** Tokens the session changed on this canvas: their bars, owners and HUDs follow. */
function refreshRemoteTokens(ids: readonly string[]): void {
  for (const id of ids) syncTokenResourcesForToken(id);
  followOwnJumps();
  syncOwnerTokenIdsToEngine();
  syncSelectedTokenHud();
  syncActiveTurnMarkers();
  runAuraAutomation();
  queueEffectTracking();
}

/** Workspace state the session document bridge keeps in step with the host. */
function makeDocumentSink(): SessionDocumentSink {
  return {
    getActors: () => actorsList.value,
    setActors: (next) => {
      actorsList.value = next;
    },
    pause: {
      isPaused: () => pauseCtrl.isPaused(),
      applyRemote: (paused) => {
        pauseCtrl.setPaused(paused, 'host', true);
        gamePaused.value = paused;
      },
    },
    time: {
      get: () => worldTimeSec.value,
      applyRemote: (seconds) => {
        worldTimeSec.value = seconds;
        editorRevision.value += 1;
      },
    },
    chat: chatCtrl,
    users: {
      get: () => worldUsersList.value,
      set: (next) => {
        worldUsersList.value = next;
      },
    },
    combats: {
      tracker: combatCtrl,
      onRemote() {
        const before = activeCombat.value?.id;
        showEncounters();
        if (before && !combatCtrl.getCombat(before)) encounterGone();
        else syncSelectedTokenHud();
      },
    },
    items: {
      get: () => itemsList.value,
      set: (next) => {
        itemsList.value = next;
        rebuildSearchIndex();
        editorRevision.value += 1;
      },
      onChange: (listener) => watch(itemsList, listener),
    },
    journals: {
      controller: journalCtrl,
      onRemote() {
        rebuildSearchIndex();
        refreshWorkspaceState();
        editorRevision.value += 1;
      },
    },
    settings: {
      worldDocuments: () => worldSettings.worldDocuments(),
      applyRemote: (docs) => worldSettings.applyRemote(docs),
    },
    onChanged: ({ actors, actorIds }) => {
      if (actors) {
        handleRemoteActors([...actorIds]);
        queueEffectTracking();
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
  gameIsForeign = true;
  documentBridge?.dispose();
  documentBridge = bindClientDocuments(client, makeDocumentSink());
  followSessionScenes(client);
  client.onPreload(loadPictures);
  client.onImageShown((image) => openImageWindow(floatingWindows, image));
  client.onSheetShown((sheet) => {
    if (sheet.documentType === 'Actor') openActorSheet(sheet.documentId, sheet.tab);
    else if (sheet.documentType === 'JournalEntry') {
      handlePopoutJournal(sheet.documentId, { initialPageId: sheet.tab ?? null });
    }
  });
  client.onTradeEvent(trading.receive);
  client.onRegionQuestion((question) => {
    void askHere(question).then((optionId) => {
      void client.answerRegion(question.id, optionId).catch(() => {});
    });
  });
  client.onRegionNotice(showRegionNotice);
}

/** The session a player is connected to (not the GM's own hosted one). */
function remotePlayerClient(): ClientSessionController | null {
  return !isGm.value && !hostSessionRef.value ? clientSessionRef.value : null;
}

/** Sends a command to the host; its refusal is shown here, and the answer is `undefined` then. */
function askHost<T>(
  client: ClientSessionController,
  action: ClientCommandAction,
  onRejected?: () => void,
): Promise<T | null | undefined> {
  return client.state.sendCommand<T | null>(action).catch((err: unknown) => {
    onRejected?.();
    const text = err instanceof Error ? err.message : String(err);
    const key = `sheets.rejectReason.${text.split(':')[0]}`;
    const known = t(key);
    notify(t('sheets.commandRejected', { reason: known === key ? text : known }), 'danger');
    return undefined;
  });
}

function sendPlayerCommand(
  client: ClientSessionController,
  action: ClientCommandAction,
  onRejected?: () => void,
): void {
  void askHost(client, action, onRejected);
}

/** Shows the scene of the table on the canvas of a player and sends the host what they do there. */
function joinTable(client: ClientSessionController['state'], engine: VttCanvasEngine): void {
  canvasBridge = bindClientToCanvas({
    client,
    canvas: engine,
    getViewerId: () => viewerUserId.value,
    showScene: showSessionScene,
    onTokensChanged: refreshRemoteTokens,
    onPlacedChanged: followPlaced,
    onSceneFollowed: () => syncSceneMetaFromEngine(),
    showTokenTexts,
    onDoorSound: hearDoor,
    onDoorRefused: (door, code) => {
      if (code === 'LOCKED') hearDoor({ wallId: door.id, kind: 'test', sound: door.doorSound });
      else if (code === 'OUT_OF_REACH') notify(t('game.doors.outOfReach'), 'warning');
      else if (code === 'PAUSED') notify(t('game.doors.paused'), 'warning');
    },
  });
  joinPresence({
    listen: (heard) => client.onEphemeral(heard),
    send: (msg) => void client.sendEphemeral(msg, true),
  });
}

function joinPresence(link: Pick<PresenceOptions, 'listen' | 'send'>): void {
  presence?.dispose();
  presence = new Presence({
    canvas: { setRemoteRuler: (userId, ruler) => engineRef.value?.setRemoteRuler(userId, ruler) },
    getViewer: () => ({ id: viewerUserId.value, color: viewerColor.value }),
    getSceneId: () => currentSceneRef.value?.id ?? null,
    may: viewerMay,
    onCursors: (cursors) => (remoteCursors.value = cursors),
    ...link,
  });
}

function closeActiveSessions(): void {
  for (const sim of simulatedPeers) sim.disconnect();
  simulatedPeers.length = 0;

  tradeDesk?.dispose();
  tradeDesk = null;
  trading.reset();

  canvasBridge?.dispose();
  canvasBridge = null;
  presence?.dispose();
  presence = null;
  fogArchive.attach(null);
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
  sessionScenes.value = null;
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
    joinTable(client.state, engineRef.value);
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
  hasCharacterBuilder.value = Boolean(pluginManager.registry.getCharacterBuilder());
  systemToolsList.value = pluginManager.registry.getSystemTools();
  conditionVisuals.value = pluginManager.registry.getConditionVisuals();
  applyDeadIcon();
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
      getEncounter: encounterNow,
      getPlace: placeOf,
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
    for (const j of journals) journalCtrl.loadEntry(j);
    await delveClient.warmImages(
      journals.flatMap((j) => [j.img, ...j.pages.map((p) => (p.type === 'text' ? p.content : ''))]),
    );
  }
  if (collections.includes('Actor')) {
    const known = new Set(actorsList.value.map((a) => a.id));
    const actors = (await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor')).map((a) =>
      a.delveSync && !known.has(a.id) ? withPrototypeDefaults(a) : a,
    );
    const added = actors.filter((a) => a.delveSync && !known.has(a.id));
    if (added.length > 0) {
      await localWorldStorage.putDocumentsBatch(LOCAL_WORLD_ID, 'Actor', added);
    }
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
      const shared = sharedScene(sc.id);
      if (shared) host?.state.upsertDocument('Scene', { ...sc, active: shared.active });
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
    if (world) passWorldTime(world.worldTime);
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

/** Moves the clock, and with it the light of a scene that follows the time of day. */
function passWorldTime(seconds: number): void {
  const before = clockDate(worldClock.value, worldTimeSec.value);
  worldTimeSec.value = Math.max(0, seconds);
  if (!keepsTime()) return;
  leadDarkness(
    darknessSteps(
      before,
      clockDate(worldClock.value, worldTimeSec.value),
      worldClock.value,
      globalDarkness.value,
    ),
  );
  hostSessionRef.value?.state.setWorldTimeAsHost(worldTimeSec.value);
  trackEffects();
}

let nextDarknessStep: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(nextDarknessStep));

/** Takes the darkness of the scene from step to step; what the clock does is no step to undo. */
function leadDarkness([step, ...rest]: DarknessStep[]): void {
  clearTimeout(nextDarknessStep);
  if (!step || !keepsTime() || !darknessSynced.value) return;
  const before = currentSceneRef.value;
  const changed = engineRef.value?.setGlobalDarkness(step.level, step.fadeMs) === true;
  if (changed) {
    syncSceneMetaFromEngine();
    if (currentSceneRef.value) sceneHistory.absorb(currentSceneRef.value, before);
    publishActiveScene();
  }
  if (rest.length > 0) {
    nextDarknessStep = setTimeout(() => leadDarkness(rest), changed ? step.fadeMs : 0);
  }
}

// A scene that has just been opened, or begins to follow the time of day, is as dark as the hour
watch(
  () => (darknessSynced.value ? currentSceneRef.value?.id : undefined),
  (sceneId) => {
    if (!sceneId) return;
    const now = clockDate(worldClock.value, worldTimeSec.value);
    leadDarkness([{ level: darknessAt(now, worldClock.value), fadeMs: 0 }]);
  },
);

// The clock of the world
const calendars = (): CalendarRegistration[] => {
  const known = pluginManager.registry.getCalendars();
  return known.length > 0 ? known : [EARTH_CALENDAR];
};
const setWorldClock = (patch: Partial<WorldClockSettings>): void =>
  worldSettings.set(WORLD_CLOCK, { ...worldClock.value, ...patch });

/** Time passes for the effects of the world. */
async function moveWorldClock(seconds: number): Promise<void> {
  passWorldTime(worldTimeSec.value + seconds);
  if (!delveState.value.boundWorldId) return;
  await syncCurrentWorkspaceToStorage();
  await delveClient.notifyLocalChange('World', LOCAL_WORLD_ID);
}

function toggleWorldClock(): void {
  if (floatingWindows.stack.list().some(({ id }) => id === WORLD_CLOCK_WINDOW)) {
    void floatingWindows.close(WORLD_CLOCK_WINDOW);
    return;
  }
  if (isGm.value && !worldClock.value.startedOn) {
    setWorldClock({ startedOn: new Date().toISOString().slice(0, 10) });
  }
  const now = (): Date => clockDate(worldClock.value, worldTimeSec.value);
  openWorldClockWindow(
    floatingWindows,
    {
      get isGm() {
        return isGm.value;
      },
      get date() {
        return describeDate(now(), calendarOf(worldClock.value, calendars()), sheetLocale.value);
      },
      get time() {
        return describeTime(now(), worldClock.value.hours, sheetLocale.value);
      },
      advance: (seconds) => void moveWorldClock(seconds),
      advanceTo: (target, back) =>
        void moveWorldClock(secondsTo(target, now(), worldClock.value, back)),
      openSettings: configureWorldClock,
    },
    { t },
  );
}

function configureWorldClock(): void {
  openWorldClockSettingsWindow(
    floatingWindows,
    {
      get settings() {
        return worldClock.value;
      },
      get calendar() {
        return calendarOf(worldClock.value, calendars()).id;
      },
      get calendars() {
        return calendars();
      },
      get locale() {
        return sheetLocale.value;
      },
      change: setWorldClock,
      resetTime: () =>
        void confirmDialog({
          title: t('game.clock.reset'),
          message: t('game.clock.resetConfirm'),
          danger: true,
        }).then((confirmed) => {
          if (confirmed) void moveWorldClock(-worldTimeSec.value);
        }),
    },
    { t },
  );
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
  passWorldTime(next.worldTime);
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
  await chatLog.flush();
  await encounterStore.flush();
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

let shownEncounters = -1;

/** Puts the encounters of the viewed scene on the screen. */
function showEncounters(): void {
  if (shownEncounters === combatCtrl.version) return;
  shownEncounters = combatCtrl.version;
  combatsList.value = combatCtrl.listCombats();
  activeCombat.value = combatCtrl.getActiveCombat();
  // Rules count on the round and on the order (`EncounterPF2e#resetActors`), sheets on who has rolled
  editorRevision.value += 1;
}

function refreshWorkspaceState(): void {
  const viewer = { id: viewerUserId.value, role: isGm.value ? USER_ROLES.GM : USER_ROLES.PLAYER };
  gamePaused.value = pauseCtrl.isPaused();
  chatMessages.value = chatCtrl.getMessagesForUser(viewer, {
    actorsById: new Map(actorsList.value.map((actor) => [actor.id, actor])),
  });
  chatLog.queue();
  followCombatants();
  showEncounters();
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
  const migration = await migrateStoredWorld(localWorldStorage, LOCAL_WORLD_ID);
  if (migration.failed.length > 0) {
    console.warn('Delve: some documents could not be migrated', migration.failed);
    notify(t('game.migrationFailed', { count: migration.failed.length }), 'warning');
  }
  const scenes = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Scene');
  scenesById.clear();
  for (const sc of scenes) {
    scenesById.set(sc.id, sc);
    sceneNavCtrl.registerScene(sc);
  }
  actorsList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Actor');
  itemsList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'Item');
  worldUsersList.value = await localWorldStorage.listDocuments(LOCAL_WORLD_ID, 'User');
  const gmUser = worldUsersList.value.find((u) => u.role === USER_ROLES.GM);
  // What the GM posts has a real author: players see the name and can whisper back
  if (gmUser && isGm.value) viewerUserId.value = gmUser.id;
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
  await chatLog.load();
  await encounterStore.load();
  await fogArchive.load();

  journalCtrl.onShowToPlayers((ev) => {
    handlePopoutJournal(ev.entryId, {
      initialPageId: ev.pageId,
      readOnly: !isGm.value,
      handout: true,
    });
    // Those who may open the entry get its window
    hostSessionRef.value?.state.showSheet({
      documentType: 'JournalEntry',
      documentId: ev.entryId,
      ...(ev.pageId ? { tab: ev.pageId } : {}),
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

  chatCtrl.onMessage((msg, history) => {
    if (!history) showDiceOf(msg);
  });
  chatCtrl.onBubble((b) => {
    const engine = engineRef.value;
    if (worldSettings.get<boolean>('chatBubbles') === false || !engine) return;
    if (b.sceneId !== currentSceneRef.value?.id || !engine.isTokenInView(b.tokenId)) return;
    activeBubbles.value = [...activeBubbles.value.filter((item) => item.tokenId !== b.tokenId), b];
    if (worldSettings.get<boolean>('chatBubblesPan') !== false) {
      engine.flyToToken(b.tokenId, Math.max(1, engine.camera.getState().scale));
    }
    window.setTimeout(
      () => {
        activeBubbles.value = activeBubbles.value.filter((item) => item !== b);
      },
      Math.max(2500, b.expiresAt - b.createdAt),
    );
  });
  passWorldTime(props.world.worldTime ?? 0);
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
const isTypingIn = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (/^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable);

const isModalOpen = (): boolean => document.querySelector('[aria-modal="true"]') !== null;

function onGlobalKeyDown(ev: KeyboardEvent): void {
  if (ev.defaultPrevented) return;
  // A dialog over the game keeps the keys to itself; the quick search closes with its own
  if (isModalOpen() && !quickInsertOpen.value) return;
  const isTyping = isTypingIn(ev.target);

  if (ev.key === 'Escape' && dismissCanvasUi()) {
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
      const chosen = sceneLayers.value[index - 1];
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
    case 'chat.focus':
      sidebarCollapsed.value = false;
      sidebarTab.value = 'chat';
      void nextTick(() => sidebarRef.value?.focusChat());
      return true;
    case 'edit.undo':
      if (!isGm.value && !remotePlayerClient()) return false;
      handleUndo();
      return true;
    case 'edit.redo':
      if (!isGm.value && !remotePlayerClient()) return false;
      handleRedo();
      return true;
    case 'hud.setActor':
      if (hudSettings.value.persistentDisplay === 'disabled') return false;
      if (hudSettings.value.persistentSelection !== 'manual') return false;
      handleSetPersistentActor();
      return true;
    case 'hud.filter':
      if (!document.querySelector('[data-testid="persistent-hud-drawer"]')) return false;
      hudFilterSignal.value += 1;
      return true;
    case 'canvas.fit':
      engineRef.value?.fitToScene();
      return true;
    case 'canvas.gmVision':
      if (!isGm.value) return false;
      toggleGmVision();
      return true;
    case 'token.target':
      engineRef.value?.toggleTargetAtCursor(false);
      return true;
    case 'object.delete': {
      const eng = engineRef.value;
      if (!eng) return false;
      if (eng.getActiveLayer() === 'tokens') {
        const selIds = eng.tokens.getSelectedIds();
        const hasCombatant =
          activeCombat.value &&
          shouldConfirmCombatantDelete(
            selIds,
            activeCombat.value.combatants,
            eng.tokens.getAllTokens(),
            currentSceneRef.value?.id,
          );
        if (hasCombatant) {
          void confirmDialog({
            title: t('game.windows.deleteObject'),
            message: t('game.hud.confirmDeleteCombatant'),
            danger: true,
          }).then((ok) => {
            if (ok) eng.deleteSelectedObject();
          });
          return true;
        }
      }
      const { length: count } = eng.getSelectedObjects();
      if (eng.getActiveLayer() === 'regions' && count > 0) {
        void confirmDialog({
          title: t('game.windows.deleteObject'),
          message: t('game.clear.count', { count }),
          danger: true,
        }).then((ok) => ok && eng.deleteSelectedObject());
        return true;
      }
      return eng.deleteSelectedObject();
    }
    case 'game.pause':
      if (!isGm.value) return false;
      handleTogglePause();
      return true;
    case 'combat.nextTurn':
    case 'combat.prevTurn':
      if (!activeCombat.value || !isGm.value) return false;
      moveCombat(action === 'combat.nextTurn' ? 'nextTurn' : 'previousTurn');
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
  openHealthStatus,
  openPrototypeOverrides,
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
    return sceneLayers.value.map((layer) => layer.labelKey);
  },
  get onlineUserIds() {
    return new Set(lobbyPlayers.value.filter((p) => p.online).map((p) => p.userId));
  },
  setMasterVolume(volume: number) {
    audioCtrl.setMasterVolume(volume);
    audioMixer.value = audioCtrl.getMixerState();
  },
  publishUsers(users, removedIds) {
    const gone = new Set(removedIds);
    const byId = new Map([...worldUsersList.value, ...users].map((u) => [u.id, u]));
    worldUsersList.value = [...byId.values()].filter((u) => !gone.has(u.id));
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
  sceneFog.flush();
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
  chatLog.dispose();
  encounterStore.dispose();
  document.documentElement.style.removeProperty('--dui-toast-offset');
  window.removeEventListener('keydown', onGlobalKeyDown);
  closeActiveSessions();
  delveClient.dispose();
  engineRef.value?.destroy();
  engineRef.value = null;
}

/**
 * One step of Escape on the canvas, as in Foundry: a template being placed, then the token HUDs, then
 * (GM) the selection. False when nothing was open, so the game menu may open.
 */
function dismissCanvasUi(): boolean {
  const engine = engineRef.value;
  if (engine?.cancelWorkflow()) return true;
  if (objectHudRef.value) {
    objectHudRef.value = null;
    return true;
  }
  if (darknessAdjusterOpen.value) {
    darknessAdjusterOpen.value = false;
    return true;
  }
  if (clickedHudTokenId.value || tokenHudTokenId.value) {
    clickedHudTokenId.value = null;
    tokenHudTokenId.value = null;
    closeHudSidebar();
    return true;
  }
  if (closeHudSidebar()) return true;
  if (engine && isGm.value && engine.tokens.getSelectedIds().length > 0) {
    engine.tokens.clearSelection();
    syncSelectedTokenHud();
    return true;
  }
  return engine?.releaseObjects() ?? false;
}

function hasOpenLegacyModal(): boolean {
  return quickInsertOpen.value || lobbyOpen.value || delveSyncOpen.value || sdkModalOpen.value;
}

function closeTopLegacyModal(): boolean {
  if (quickInsertOpen.value) {
    quickInsertOpen.value = false;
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
  dismissCanvasUi,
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

  const engine: VttCanvasEngine = markRaw(
    new VttCanvasEngine({
      container: canvasHost.value,
      initialProfile: profile.value,
      isGm: isGm.value,
      viewerId: viewerUserId.value,
      viewerColor: viewerColor.value,
      appHotkeys: true,
      onDiagnostics: (stats) => {
        diagnostics.value = stats;
      },
      onGridCalibrated: (res: CalibrationResult) => {
        notify(t('game.topBar.gridCalibrated', { size: res.size }), 'success');
      },
      onNoteHover: (preview) => {
        hoveredNote.value = preview;
      },
      onNotePlace: askForNote,
      onPinsInView: (any) => {
        pinsInView.value = any;
      },
      onHearing: (sounds, fadeMs) => ambientPlayer.hear(sounds, fadeMs),
      onCanvasPress: handleCanvasPress,
      onTokenClick: handleTokenClick,
      onTokenHover: (tokId) => {
        scheduleTooltip(tokId);
        if (hudSettings.value.tokenActivation !== 'hover') return;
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
        }, hudSettings.value.tooltipDelay);
      },
      onDarknessShown: (level) => {
        globalDarkness.value = Math.round(level * 100) / 100;
      },
      onSelectionChange: () => {
        chosenHudTokenId.value = null;
        syncSelectedTokenHud();
      },
      onObjectDoubleClick: (ref) => {
        if (ref.kind === 'token') {
          const tok = engine.tokens.getToken(ref.id);
          if (tok?.actorId) {
            // Players reach for the things of others (`reachEnforcement` of PF2e)
            const holder = tokenHolder(tok.id);
            const actor = holder?.read();
            if (
              actor &&
              isOpenHolder(holder) &&
              lootProvider()?.checksReach(actor) &&
              tok.disposition !== 'secret'
            ) {
              const targetVis = engine.tokens.getVisualState(tok.id);
              const gridCfg = engine.exportSceneDocument()?.grid ?? {
                type: 'square' as const,
                size: 100,
                distance: 5,
                units: 'ft',
                color: '#c9b07a',
                alpha: 0.2,
                offsetX: 0,
                offsetY: 0,
                thickness: 1,
                style: 'solidLines' as const,
                diagonals: '5-10-5' as const,
              };
              const ownVisuals = engine.tokens
                .getVisibleTokensSorted()
                .filter((v) => canEditTokenDocument(v.document));
              const inReach =
                targetVis &&
                ownVisuals.some((v) => {
                  const own = getEffectiveActorForToken(v.document);
                  const reach = (own && tradeProvider()?.reach(own, v.document)) ?? 5;
                  return computeTokenDistanceUnits(v, targetVis, gridCfg) <= reach;
                });
              if (!inReach) {
                const token = tok.name || t('game.hud.unknownCreature');
                notify(t('game.hud.outOfReach', { token }), 'warning');
                return;
              }
            }
            openTokenActorSheet(tok.id);
            return;
          }
        }
        if (ref.kind === 'note') void openPin(ref.id);
        else if (engine.canEditObject(ref)) openObjectConfig(ref);
      },
      onObjectDoubleRightClick: (ref) => {
        objectHudRef.value = null;
        if (ref.kind === 'note' && activeLayer.value !== 'notes') return;
        // The first click has switched it: it goes back to what it was
        if (ref.kind === 'light' || ref.kind === 'sound') engine.toggleObjects(ref, 'hidden');
        if (
          engine.canEditObject(ref) ||
          (ref.kind === 'token' && engine.tokens.canControlToken(ref.id))
        ) {
          openObjectConfig(ref);
        }
      },
      onTogglePause: () => {
        if (isGm.value) handleTogglePause();
      },
      onToolStateChange: followToolState,
      areKeysBlocked: isModalOpen,
      onActiveObjectSelect: (ref) => {
        if (ref?.id !== objectHudRef.value?.id) objectHudRef.value = null;
      },
      onOpenControlledSheet: (tokenId) => {
        openTokenActorSheet(tokenId);
      },
      getTokenSpeed: (tokenId, action): number => {
        const tok = engineRef.value?.tokens.getToken(tokenId);
        const actor = tok ? getEffectiveActorForToken(tok) : null;
        const syncProv = pluginManager.registry.getTokenSyncProvider();
        if (actor && syncProv?.getMovementSpeed) {
          return syncProv.getMovementSpeed(actor, action);
        }
        return DEFAULT_TOKEN_SPEED;
      },
      onObjectContextMenu: (ev) => {
        handleCanvasContextMenu(ev);
      },
      onWriteDrawing: writeDrawing,
      onTilePictureChange: () => {
        if (objectHudRef.value) tokenHudCameraTick.value += 1;
      },
      onSceneMutated: (reason) => {
        commitSceneMutation(reason);
        // A new sound or tile gets its file right away
        const added = engine.getSelectedObject();
        if (added && (reason === 'add:sound' || reason === 'add:tile')) {
          openObjectConfig(added, true);
        }
        // So is a new region, but not the area of an effect
        const region = reason === 'add:region' ? engine.getRegions().at(-1) : undefined;
        if (region && !areaOrigin(region).shape)
          openObjectConfig({ kind: 'region', id: region.id });
        if (reason === 'move:token' || reason === 'add:token') runAuraAutomation();
      },
      onFogExplored: (cells) => {
        if (remotePlayerClient()) canvasBridge?.exploreFog(cells);
        else if (isGm.value) sceneFog.explored(cells);
      },
      onFogPainted: (mode, cells) => sceneFog.paint(mode, cells),
      onPointerMoved: (world) => {
        presence?.pointerMoved(world);
      },
      onRulerChange: (ruler) => presence?.rulerChanged(ruler),
      mayDrawRegion,
      mayUseDoor,
      onCameraChange: () => {
        if (
          remoteCursors.value.length > 0 ||
          tokenHudTokenId.value ||
          objectHudRef.value ||
          writtenDrawing.value ||
          selectedTokenHud.value ||
          hoveredTokenId.value ||
          tooltipTokenId.value ||
          clickedHudTokenId.value ||
          activeBubbles.value.length > 0
        ) {
          tokenHudCameraTick.value += 1;
        }
      },
    }),
  );
  engine.setTokenDisplayPolicy(worldSettings.tokenDisplayPolicy(sheetLocale.value));
  engine.setTurnMarker(parseTurnMarker(worldSettings.get(COMBAT_TURN_MARKER)));
  engineRef.value = engine;
  engine.tokens.on('tokens:changed', ({ reason }) => refreshCombatRows(reason));
  engine.tokens.on('tokens:moved', ({ moves }) => {
    for (const { id, waypoints } of moves) walks.set(id, { waypoints });
  });
  // The host writes down the moves of the players
  engine.tokens.recordsMovement = (id) => keepsTime() && tokensInFight().has(id);
  engine.setTerrainCostResolver((tokenId, distance, difficulty) => {
    const tok = tokenId ? engine.tokens.getToken(tokenId) : null;
    const gridDistance = currentSceneRef.value?.grid.distance ?? 5;
    const { getTerrainCost } = pluginManager.registry.getTokenSyncProvider() ?? {};
    return (
      getTerrainCost?.(tok ? getEffectiveActorForToken(tok) : null, {
        distance,
        difficulty,
        gridDistance,
      }) ?? distance * difficulty
    );
  });
  engine.setTokenReachResolver((id) => {
    const provider = pluginManager.registry.getCombatAutomation();
    const tok = engine.tokens.getToken(id);
    if (!tok) return null;
    if (provider?.getFlankingReach) {
      return provider.getFlankingReach(tok, getEffectiveActorForToken(tok), (key) =>
        getSystemSetting(key),
      );
    }
    return (currentSceneRef.value?.grid.distance ?? 5) * Math.max(1, Math.round(tok.width));
  });
  engine.setUsePathfinding(pathfindingEnabled.value);
  engine.setShowMapNotes(showMapNotes.value);
  engine.setGmVision(isGm.value && gmVision.value);
  handlePatchToolParams({
    ...toolParams.value,
    drawingStyle: loadDrawingStyle(viewerUserId.value, viewerColor.value),
  });
  engine.setNoteRights((note) => {
    const entry = note.entryId ? journalCtrl.getEntry(note.entryId) : null;
    return (
      viewerMay('noteCreate') && (!note.entryId || (!!entry && ownsEntry(entry, currentViewer())))
    );
  });
  engine.pings.on('ping:created', keepPingsClearOfPanels);
  engine.doors.on('door:sound', hearDoor);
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
  engineRef.value?.setDropTargetToken(null);
}

onUnmounted(() => {
  window.removeEventListener('dragend', onGlobalDragEnd);
  clearTimeout(auraTimer);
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
      @wheel="onStageWheel"
    >
      <div
        ref="canvasHost"
        class="canvas-stage"
        data-tour="game-canvas"
        @pointermove.capture.passive="trackHudModifier"
        @pointerdown.capture="onCanvasPointerDown"
      />

      <GameTopBar
        :scenes="navScenes"
        :viewed-scene-id="currentSceneRef?.id ?? ''"
        :active-scene-id="navActiveId"
        :has-notes="(scene) => sceneNotesOf(scene) !== undefined"
        :is-gm="isGm"
        :paused="gamePaused"
        :can-undo="historySteps.undoCount > 0"
        :can-redo="historySteps.redoCount > 0"
        :undo-count="historySteps.undoCount"
        :redo-count="historySteps.redoCount"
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
        @open-scene-notes="openSceneNotes"
        @toggle-scene-navigation="toggleSceneNavigation"
        @sort-scenes="sortScenes"
        @duplicate-scene="handleDuplicateScene"
        @reset-scene-fog="resetSceneFog"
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
        :active-tool-mode="activeToolMode"
        :params="toolParams"
        :levels="levels"
        :active-level-id="activeLevelId"
        @patch-params="handlePatchToolParams"
        @select-level="handleSelectLevel"
      />

      <SceneLayersPanel
        :layers="sceneLayers"
        :active-layer="activeLayer"
        :active-tool-mode="activeToolMode"
        :params="toolParams"
        :toggles="activeToggles"
        :darkness="globalDarkness"
        :show-clips="showToolClips"
        :has-pins="pinsInView"
        @select-layer="handleSelectLayer"
        @select-tool="handleSelectTool"
        @trigger-action="handleTriggerLayerAction"
        @preview-darkness="previewDarkness"
        @set-darkness="handleSetDarkness"
      />

      <CanvasObjectHud
        v-if="objectHud && objectHudRef"
        :key="objectHudRef.id"
        v-bind="objectHud"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        @commit-elevation="setObjectElevation"
        @sort="(toFront) => objectHudRef && engineRef?.sortObjects(objectHudRef, toFront)"
        @toggle="(field) => objectHudRef && engineRef?.toggleObjects(objectHudRef, field)"
        @play="playTile"
      />

      <DrawingTextEditor
        v-if="writtenDrawing && writtenPlace"
        :key="writtenDrawing.id"
        :place="writtenPlace"
        :is-new="writtenDrawing.isNew"
        @done="finishWriting"
        @cancel="finishWriting(null)"
      />

      <PlayersDock
        :players="dockPlayers"
        :has-persistent-hud="Boolean(persistentHudSnapshot) || showEmptyHud"
        :class="{ 'mobile-character-visible': mobileTab === 'character' }"
      />

      <CombatPanel
        v-if="combatPanelShown && activeCombat"
        :combat="activeCombat"
        :rows="combatRows"
        :is-gm="isGm"
        :may-ping="mayPing"
        :metrics="encounterMetrics"
        :collapsed="hudSettings.trackerCollapsed"
        :scaled="hudSettings.trackerScaling"
        :alternate="alternateHeld"
        :defeated-img="deadOverlayIcon ?? ''"
        @action="handleSidebarCombatAction"
        @toggle-collapsed="setHudSetting('trackerCollapsed', !hudSettings.trackerCollapsed)"
        @height="combatPanelHeight = $event"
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

      <RemoteCursors
        v-if="namedCursors.length > 0"
        :cursors="namedCursors"
        :view="sceneOnScreen"
        :smooth="profile !== 'eco'"
      />
      <ChatBubbles v-if="placedBubbles.length > 0" :bubbles="placedBubbles" />

      <CanvasTokenHud
        v-if="openTokenHudSnapshot"
        :token="openTokenHudSnapshot"
        :is-gm="isGm"
        :game-paused="gamePaused"
        :conditions="conditionVisuals"
        :locked="openHudLockedStatuses"
        :dead-icon-url="resolveMediaUrl(deadOverlayIcon)"
        :locale="locale === 'en' ? 'en' : 'ru'"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        @commit-bar="handleHudCommitBar"
        @commit-elevation="handleHudCommitElevation"
        @bring-to-front="handleHudBringToFront"
        @send-to-back="handleHudSendToBack"
        @toggle-lock="handleHudToggleLock"
        @set-movement-action="handleHudSetMovementAction"
        @increment-status="handleHudIncrementStatus"
        @decrement-status="(spec, opts) => handleHudDecrementStatus(spec, opts)"
        @toggle-overlay="handleHudToggleOverlay"
        @clear-statuses="handleHudClearStatuses"
        @toggle-combat="handleHudToggleCombat"
        @party-clown-car="handleHudPartyClownCar"
        @toggle-target="
          () => {
            if (openTokenHudSnapshot && engineRef) {
              engineRef.tokens.toggleTarget(
                openTokenHudSnapshot.document.id,
                viewerUserId,
                viewerColor,
                false,
              );
              engineRef.rings.triggerFlash(openTokenHudSnapshot.document.id, 'target');
              syncSelectedTokenHud();
            }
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
        @select="
          (v) => selectedTokenHud && handleSelectTokenVariant(selectedTokenHud.document.id, v)
        "
      />

      <!-- pf2e-hud Tooltip: distance and health status of the hovered token -->
      <TokenHoverTooltip
        v-if="hoveredTokenTooltipData"
        :data="hoveredTokenTooltipData"
        :is-gm="isGm"
        :policy="tokenDisplayPolicy"
        :show-status="showTooltipStatus"
      />

      <!-- pf2e-hud Token HUD: left click on an owned token -->
      <TokenActionHud
        v-if="tokenActionHudData"
        :data="tokenActionHudData"
        :mode="hudSettings.tokenMode"
        :bridged="hudSettings.tokenActivation === 'hover'"
        :viewport-width="canvasViewportSize.width"
        :viewport-height="canvasViewportSize.height"
        :always-filter="hudSettings.alwaysFilter"
        :filter-signal="hudFilterSignal"
        @hover-enter="handleTokenHudHoverEnter"
        @hover-leave="handleTokenHudHoverLeave"
        @commit-hp="(expr) => tokenActionHudId && commitHpForToken(tokenActionHudId, expr)"
        @commit-shield="(expr) => tokenActionHudId && commitShieldForToken(tokenActionHudId, expr)"
        @trigger-stat="(pill) => tokenActionHudId && handleHudStatForToken(tokenActionHudId, pill)"
        @trigger-drawer-item="
          (ev) => tokenActionHudId && handleHudDrawerItemForToken(tokenActionHudId, ev)
        "
        @trigger-section-roll="
          (p) => tokenActionHudId && handleHudSectionRollForToken(tokenActionHudId, p)
        "
        @hud-action="(id) => tokenActionHudId && handleHudActionForToken(tokenActionHudId, id)"
        @open-sheet="tokenActionHudId && openTokenActorSheet(tokenActionHudId)"
        @next-speed="
          tokenActionHudData &&
          handleHudNextSpeed(tokenActionHudData.token, tokenActionHudData.model)
        "
        @use-resolve="
          (ev) =>
            tokenActionHudData &&
            handleHudUseResolve(tokenActionHudData.token.id, tokenActionHudData.model, ev)
        "
        @pick-alliance="
          (ev) => tokenActionHudData && handleHudPickAlliance(tokenActionHudData.token.id, ev)
        "
        @show-notes="
          tokenActionHudData &&
          handleHudShowNotes(tokenActionHudData.token, tokenActionHudData.model)
        "
        @pin-to-persistent="tokenActionHudId && setPersistentToken(tokenActionHudId)"
      />

      <!-- PF2e Effects Panel: afflictions, conditions, effects -->
      <EffectsPanel
        v-if="effectsPanelData"
        :class="{ compact: combatPanelTall }"
        :style="
          combatPanelHeight > 0
            ? { maxHeight: `calc(100% - ${combatPanelHeight + 80}px)` }
            : undefined
        "
        :actor-name="effectsPanelData.name"
        :conditions="effectsPanelData.conditions"
        :effects="effectsPanelData.effects"
        :is-gm="isGm"
        can-edit
        @hud-action="
          (id) => effectsPanelData && handleHudActionForToken(effectsPanelData.tokenId, id)
        "
        @increase-condition="(slug) => handleEffectsPanelCondition(slug, 'increase')"
        @decrease-condition="(slug) => handleEffectsPanelCondition(slug, 'decrease')"
        @condition-to-chat="(slug) => handleEffectsPanelCondition(slug, 'chat')"
      />

      <!-- PF2e HUD Persistent Bottom-Left HUD (Large Portrait + Colored Stats + 6 Multi-Column Sidebars + 2×5 Shortcuts + Docked Hotbar) -->
      <CanvasActionHud
        v-if="persistentHudSnapshot"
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
        :selection-mode="hudSettings.persistentSelection"
        :display="hudSettings.persistentDisplay === 'middle' ? 'middle' : 'left'"
        :show-effects="hudSettings.showEffects"
        :shift-effect="hudSettings.shiftEffect"
        :clean-portrait="hudSettings.cleanPortrait"
        :avatar="persistentHudAvatar"
        :flash="persistentHudFlash"
        :model="persistentHudModel"
        :status-effects="persistentHudSnapshot.document.statusEffects"
        :conditions="conditionVisuals"
        :locale="locale === 'en' ? 'en' : 'ru'"
        :variants="persistentHudVariants"
        :active-variant-id="persistentHudSnapshot.document.activeVariantId"
        :resolve-variant-src="resolveMediaUrl"
        :actions="selectedTokenActions"
        :always-filter="hudSettings.alwaysFilter"
        :filter-signal="hudFilterSignal"
        :shortcuts="hudShortcutSets"
        :shortcut-slots="hudSettings.shortcutSlots"
        :auto-fill="hudSettings.autoFill"
        :shortcuts-locked="hotbarLocked"
        :macros="macrosList"
        @trigger-action="handleActionHudTrigger"
        @trigger-drawer-item="
          (ev) =>
            persistentHudSnapshot &&
            handleHudDrawerItemForToken(persistentHudSnapshot.document.id, ev)
        "
        @trigger-section-roll="
          (p) =>
            persistentHudSnapshot &&
            handleHudSectionRollForToken(persistentHudSnapshot.document.id, p)
        "
        @trigger-stat="
          (pill) =>
            persistentHudSnapshot && handleHudStatForToken(persistentHudSnapshot.document.id, pill)
        "
        @hud-action="
          (id) =>
            persistentHudSnapshot && handleHudActionForToken(persistentHudSnapshot.document.id, id)
        "
        @commit-hp="
          (expr) =>
            persistentHudSnapshot && commitHpForToken(persistentHudSnapshot.document.id, expr)
        "
        @commit-shield="
          (expr) =>
            persistentHudSnapshot && commitShieldForToken(persistentHudSnapshot.document.id, expr)
        "
        @set-actor="handleSetPersistentActor"
        @unset-actor="handleUnsetPersistentActor"
        @edit-avatar="openAvatarEditor(persistentHudSnapshot.document.actorId)"
        @toggle-clean="setHudSetting('cleanPortrait', !hudSettings.cleanPortrait)"
        @toggle-effects="setHudSetting('showEffects', !hudSettings.showEffects)"
        @pan-to-token="handlePingActor(persistentHudSnapshot.document.id)"
        @next-speed="handleHudNextSpeed(persistentHudSnapshot.document, persistentHudModel)"
        @use-resolve="
          (ev) =>
            persistentHudSnapshot &&
            handleHudUseResolve(persistentHudSnapshot.document.id, persistentHudModel, ev)
        "
        @pick-alliance="
          (ev) =>
            persistentHudSnapshot && handleHudPickAlliance(persistentHudSnapshot.document.id, ev)
        "
        @show-notes="handleHudShowNotes(persistentHudSnapshot.document, persistentHudModel)"
        @drop-item="handleHudPortraitDrop"
        @open-sheet="
          persistentHudSnapshot && openTokenActorSheet(persistentHudSnapshot.document.id)
        "
        @select-variant="
          (v) =>
            persistentHudSnapshot && handleSelectTokenVariant(persistentHudSnapshot.document.id, v)
        "
        @increment-status="
          (spec) =>
            persistentHudSnapshot &&
            handleHudIncrementStatus(spec, persistentHudSnapshot.document.id)
        "
        @decrement-status="
          (spec) =>
            persistentHudSnapshot &&
            handleHudDecrementStatus(spec, persistentHudSnapshot.document.id)
        "
        @clear-statuses="
          persistentHudSnapshot && handleHudClearStatuses(persistentHudSnapshot.document.id)
        "
        @run-macro="(id) => void executeMacroById(id)"
        @save-shortcuts="handleSaveHudShortcuts"
        @copy-shortcuts="handleCopyHudShortcuts"
        @fill-shortcuts="handleFillHudShortcuts"
        @clear-shortcuts="handleClearHudShortcuts"
        @open-shortcut="handleOpenHudShortcut"
        @shortcut-refused="(reason) => notify(t(`game.hudShortcuts.refused.${reason}`), 'warning')"
      >
        <template #hotbar>
          <GameHotbar v-bind="hotbarProps" has-persistent-hud docked v-on="hotbarEvents" />
        </template>
      </CanvasActionHud>

      <!-- pf2e-hud Persistent HUD without an actor: owned actors, patch bar -->
      <PersistentHudEmpty
        v-if="showEmptyHud"
        :actors="ownedActorCards"
        :is-gm="isGm"
        :manual-selection="hudSettings.persistentSelection === 'manual'"
        :has-saved-actor="Boolean(hudWorld.savedActorId || hudWorld.savedTokenId)"
        :locked="hudSettings.lockOwned"
        :party-name="partyActor?.name ?? null"
        :journal-name="hudJournalName"
        :tools="patchTools"
        :middle="hudSettings.persistentDisplay === 'middle'"
        @set-actor="handleSetPersistentActor"
        @select-actor="handleSelectOwnedActor"
        @ping-actor="handlePingActor"
        @pin="handlePinOwnedActor"
        @unpin="(id) => updateHudWorld({ favorites: hudWorld.favorites.filter((f) => f !== id) })"
        @toggle-lock="setHudSetting('lockOwned', !hudSettings.lockOwned)"
        @patch="handlePatchAction"
      >
        <template #hotbar>
          <GameHotbar v-bind="hotbarProps" has-persistent-hud docked v-on="hotbarEvents" />
        </template>
      </PersistentHudEmpty>

      <HudRadialMenu ref="hotbarRadial" @run="runHotbarHud" />

      <Dice3dOverlay ref="dice3dRef" :profile="profile" :theme="diceTheme" />

      <GameHotbar
        v-if="!persistentHudSnapshot && !showEmptyHud"
        v-bind="hotbarProps"
        v-on="hotbarEvents"
      />

      <div v-if="hoveredNote?.excerpt" class="note-preview">
        <p>{{ hoveredNote.excerpt }}</p>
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
        ref="sidebarRef"
        :collapsed="sidebarCollapsed"
        :active-tab="sidebarTab"
        :is-gm="isGm"
        :core-version="SDK_PACKAGE_VERSION"
        :messages="chatMessages"
        :roll-mode="chatRollMode"
        :combats="combatsList"
        :active-combat="activeCombat"
        :combat-rows="combatRows"
        :encounter-metrics="encounterMetrics"
        :may-ping="mayPing"
        :scenes="allScenesList"
        :active-scene-id="activeSceneId"
        :active-party-id="partyActor?.id ?? null"
        :actors="listedActors"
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
        :has-character-builder="hasCharacterBuilder"
        :system-tools="systemToolsList"
        :document-type-label="documentTypeLabel"
        :actor-menu="actorMenu"
        :journal-menu="journalMenu"
        :resolve-entity-icon="resolveEntityIcon"
        :chat-context="chatContext"
        :quick-rolls="quickRolls"
        :get-module-display-name="getModuleDisplayName"
        :get-module-description="getModuleDescription"
        @toggle-collapse="sidebarCollapsed = !sidebarCollapsed"
        @change-tab="sidebarTab = $event"
        @popout-tab="handlePopoutSidebarTab"
        @change-roll-mode="chatRollMode = $event"
        @send-chat="handleSendChat"
        @roll-die="rollDie"
        @quick-roll="rollQuick"
        @roll-damage="handleFollowupDamage"
        @message-command="handleMessageCommand"
        @chat-action="handleChatCardAction"
        @export-chat="handleExportChat"
        @clear-chat="handleClearChat"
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

    <HudActionDialog
      :dialog="hudDialog?.dialog ?? null"
      :actor-id="hudDialog?.actorId"
      :token-id="hudDialog?.tokenId"
      @run="answerHudDialog"
      @close="closeHudDialog"
    />
    <NewNoteDialog
      v-if="newNoteAt"
      :with-entry="isGm"
      :folders="foldersList.filter((folder) => folder.type === 'JournalEntry')"
      @confirm="createNote"
      @cancel="newNoteAt = null"
    />
    <RegionQuestionDialog
      :question="regionQuestions[0]?.question ?? null"
      :token-name="regionQuestions[0]?.tokenName ?? ''"
      @answer="answerHere"
    />
    <ItemChoiceDialog
      v-for="(open, index) in itemQuestions"
      :key="open.id"
      :question="open.question"
      :busy="open.busy"
      :shift="index"
      @answer="open.answer($event)"
      @drop="dropOnItemQuestion(open, $event)"
      @view="viewItemOfChoice"
      @close="open.answer(null)"
    />
    <DamageAdjustDialog
      v-if="pendingAdjustment"
      :healing="pendingAdjustment.request.multiplier < 0"
      @confirm="confirmAdjustment"
      @cancel="pendingAdjustment = null"
    />
    <template v-for="(roll, index) in openRolls" :key="roll.id">
      <DamageDialog
        v-if="roll.plan.damage"
        :preview="roll.plan.damage"
        :kinds="damageKinds"
        :default-roll-mode="roll.request.rollMode ?? chatRollMode"
        :show-by-default="showDamageDialogs"
        :shift="index"
        :target-name="roll.request.targetTokenId ? roll.target?.name : null"
        :roller-name="roll.request.speakerAlias"
        :modifier-types="checkWorld.automation()?.modifierTypes"
        :trait-label="traitLabel"
        @cancel="closeRoll(roll.id)"
        @edit="editRoll(roll.id, $event)"
        @confirm="(edits, mode) => confirmRoll(roll, edits, mode)"
        @show-by-default="emit('update:showDamageDialogs', $event)"
      />
      <CheckDialog
        v-else
        :title="roll.request.label"
        :preview="roll.plan.preview"
        :default-roll-mode="roll.request.rollMode ?? chatRollMode"
        :show-by-default="showCheckDialogs"
        :shift="index"
        :target-name="roll.request.targetName"
        :roller-name="roll.request.speakerAlias"
        :is-check="isCheckFormula(roll.request.formula)"
        :modifier-types="checkWorld.automation()?.modifierTypes"
        :trait-label="traitLabel"
        @cancel="closeRoll(roll.id)"
        @edit="editRoll(roll.id, $event)"
        @confirm="(edits, mode) => confirmRoll(roll, edits, mode)"
        @show-by-default="emit('update:showCheckDialogs', $event)"
      />
    </template>
  </div>
</template>

<style scoped>
.game-workspace {
  --game-topbar-h: 44px;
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
  top: calc(var(--game-topbar-h) + 12px);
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
  top: calc(var(--game-topbar-h) + 12px);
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
  margin: 0;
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
