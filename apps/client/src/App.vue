<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import {
  GRID_TYPES,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  PERFORMANCE_PROFILES,
  USER_ROLES,
  createDocument,
  defaultI18n,
  type GridType,
  type MeasuredTemplateDocument,
  type PerformanceProfile,
  type SceneDocument,
  type SceneLevel,
} from '@delve/shared';
import {
  VttCanvasEngine,
  createBenchmark8kScene,
  createMultiStoryTavernScene,
  type CalibrationResult,
  type CanvasToolMode,
  type NoteHoverPreview,
  type RenderDiagnostics,
  type StatusIconLayout,
  type WallPresetType,
} from '@delve/engine';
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
import LobbyModal from './components/LobbyModal.vue';

const canvasHost = ref<HTMLElement | null>(null);
const engineRef = shallowRef<VttCanvasEngine | null>(null);
const diagnostics = shallowRef<RenderDiagnostics | null>(null);
const hoveredNote = shallowRef<NoteHoverPreview | null>(null);
const levels = shallowRef<SceneLevel[]>([]);
const activeLevelId = ref<string>('all');

const activeDemo = ref<'tavern' | 'citadel8k'>('tavern');
const profile = ref<PerformanceProfile>('balanced');
const gridType = ref<GridType>('square');
const toolMode = ref<CanvasToolMode>('select');
const wallPreset = ref<WallPresetType>('normal');
const templateType = ref<MeasuredTemplateDocument['t']>('cone');
const usePathfinding = ref(true);
const darknessPct = ref(25);
const fogEnabled = ref(false);
const sharedFog = ref(true);
const statusLayout = ref<StatusIconLayout>('grid');
const isGm = ref(true);
const theme = ref<'dark' | 'light'>('dark');
const showDiagnostics = ref(true);
const toastText = ref('');

// Phase 5 — Zero-Config Multiplayer Lobby & Session State
const lobbyOpen = ref(false);
const lobbyInitialTab = ref<'host' | 'join'>('host');
const lobbyInitialJoinCode = ref('');
const lobbyBusy = ref(false);
const lobbyError = ref('');

const currentSceneRef = shallowRef<SceneDocument | null>(null);
const hostSessionRef = shallowRef<HostSessionController | null>(null);
const clientSessionRef = shallowRef<ClientSessionController | null>(null);
const simulatedPeers: ClientSessionController[] = [];

const hostInfo = shallowRef<HostSessionInfo | null>(null);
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
  hostSessionRef.value?.state.upsertDocument('Scene', demo.scene);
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
}

function toggleStatusLayout(): void {
  statusLayout.value = statusLayout.value === 'grid' ? 'radial' : 'grid';
  engineRef.value?.setStatusIconLayout(statusLayout.value);
}

function toggleTheme(): void {
  theme.value = theme.value === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme.value);
}

function fitScene(): void {
  engineRef.value?.fitToScene();
}

async function openHostSession(payload: {
  worldTitle: string;
  roomCode: string;
  password: string;
  signalingUrl: string;
  lanUrl: string;
}): Promise<void> {
  lobbyError.value = '';
  lobbyBusy.value = true;
  try {
    closeActiveSessions();
    const storage = new MemoryStorageAdapter();
    await storage.open();

    const scene = currentSceneRef.value ?? createMultiStoryTavernScene().scene;
    const world = createDocument('World', {
      title: payload.worldTitle,
      activeSceneId: scene.id,
    });
    const gmUser = createDocument('User', {
      name: 'Мастер',
      role: USER_ROLES.GM,
      color: '#c9b07a',
    });

    const controller = markRaw(
      new HostSessionController({
        world,
        gmUser,
        storage,
        roomCode: payload.roomCode || undefined,
        password: payload.password || null,
        signalingUrl: payload.signalingUrl || null,
        lanUrl: payload.lanUrl || null,
        publicBaseUrl: window.location.origin + window.location.pathname,
      }),
    );

    // Seed current scene + playable hero characters for lobby selection
    controller.state.upsertDocument('Scene', scene, { broadcast: false });
    for (const token of scene.tokens.filter((t) => !t.hidden && t.disposition === 'friendly')) {
      const hero = createDocument('Actor', {
        id: token.actorId ?? undefined,
        name: token.name,
        type: 'character',
        ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
      });
      controller.state.upsertDocument('Actor', hero, { broadcast: false });
    }

    controller.state.onRosterChange((list) => {
      lobbyPlayers.value = list;
    });

    const info = await controller.open();
    hostSessionRef.value = controller;
    hostInfo.value = info;
    lobbyPlayers.value = controller.getPlayers();
    showToast(`Сессия ${info.roomCode} открыта!`);
  } catch (err) {
    lobbyError.value = err instanceof Error ? err.message : 'Не удалось открыть сессию.';
  } finally {
    lobbyBusy.value = false;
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
  lobbyPlayers.value = [];
}

onMounted(async () => {
  document.documentElement.setAttribute('data-theme', theme.value);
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
    }),
  );
  engineRef.value = engine;
  engine.setUsePathfinding(usePathfinding.value);

  await engine.init();
  loadDemoScene(activeDemo.value);

  // Auto-open Join Lobby if opened via `#join/DLV-XXXX` invitation link
  const hashCode = parseJoinCode(window.location.hash);
  if (hashCode) {
    lobbyInitialJoinCode.value = hashCode;
    lobbyInitialTab.value = 'join';
    lobbyOpen.value = true;
  }
});

onUnmounted(() => {
  closeActiveSessions();
  engineRef.value?.destroy();
  engineRef.value = null;
});
</script>

<template>
  <div class="vtt-shell">
    <header class="vtt-toolbar">
      <div class="brand">
        <span class="brand-dot" />
        <strong>Delve Tabletop Hub</strong>
        <select
          :value="activeDemo"
          @change="
            loadDemoScene(($event.target as HTMLSelectElement).value as 'tavern' | 'citadel8k')
          "
        >
          <option value="tavern">Таверна (2 этажа · Levels · Regions)</option>
          <option value="citadel8k">Цитадель 8K (50 токенов · Туман)</option>
        </select>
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
        <button
          class="btn"
          :class="{ active: Boolean(hostInfo) || clientConnected }"
          @click="lobbyOpen = true"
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

    <div ref="canvasHost" class="canvas-stage" />

    <LobbyModal
      :open="lobbyOpen"
      :initial-tab="lobbyInitialTab"
      :initial-join-code="lobbyInitialJoinCode"
      :world-title="activeDemo === 'tavern' ? 'Таверна Полуночи' : 'Цитадель 8K'"
      :host-info="hostInfo"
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

    <div v-if="toastText" class="toast-banner">{{ toastText }}</div>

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
          {{ diagnostics.rendererType.toUpperCase() }} (DPR {{ diagnostics.resolution.toFixed(2) }})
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
        <span>Токены / выбр / цели</span>
        <strong>
          {{ diagnostics.tokenCount }} / {{ diagnostics.selectedTokenCount }} /
          {{ diagnostics.targetedTokenCount }}
        </strong>
      </div>
      <p class="diag-hint">
        Перетаскивание токена включает линейку PF2e (5-10-5) · ПКМ/Space — точка маршрута · Пинг +
        Shift (ГМ) — перетянуть камеру
      </p>
    </aside>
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

.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--delve-accent);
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

.canvas-stage {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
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
