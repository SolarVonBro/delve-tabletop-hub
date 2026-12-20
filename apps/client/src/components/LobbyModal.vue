<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { computed, ref, watch } from 'vue';
import { USER_ROLES, type UserRole } from '@delve/shared';
import type {
  AssetTransferProgress,
  AuthMethod,
  HostSessionInfo,
  LobbyCharacterChoice,
  LobbyPlayerInfo,
  TransportKind,
} from '@delve/networking';

const props = defineProps<{
  open: boolean;
  initialTab: 'host' | 'join';
  initialJoinCode: string;
  worldTitle: string;
  hostInfo: HostSessionInfo | null;
  clientConnected: boolean;
  clientRoomCode: string;
  clientTransport: TransportKind;
  clientRttMs: number;
  players: LobbyPlayerInfo[];
  availableCharacters: LobbyCharacterChoice[];
  selectedCharacterId: string | null;
  assetProgress: AssetTransferProgress | null;
  errorText: string;
  busy: boolean;
  /** Desktop host: addresses of the built-in LAN server (players on the same network open them). */
  lanUrls?: string[];
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (
    e: 'openHost',
    payload: {
      worldTitle: string;
      roomCode: string;
      password: string;
      signalingUrl: string;
      lanUrl: string;
    },
  ): void;
  (e: 'closeHost'): void;
  (e: 'simulatePeer'): void;
  (
    e: 'joinSession',
    payload: {
      roomCodeOrUrl: string;
      signalingUrl: string;
      authMethod: AuthMethod;
      displayName: string;
      email: string;
      password: string;
    },
  ): void;
  (e: 'leaveSession'): void;
  (e: 'selectCharacter', actorId: string | null): void;
  (e: 'copyLink', url: string): void;
}>();

const activeTab = ref<'host' | 'join'>(props.initialTab);
const hostTitle = ref(props.worldTitle || 'Таверна Полуночи');
const hostRoomCode = ref('');
const hostPassword = ref('');
const hostSignalingUrl = ref('');
const hostLanUrl = ref('');

const joinCodeInput = ref(props.initialJoinCode);
const joinSignalingUrl = ref('');
const joinAuthMethod = ref<AuthMethod>('guest');
const joinDisplayName = ref('Игрок');
const joinEmail = ref('');
const joinPassword = ref('');

watch(
  () => props.initialTab,
  (next) => {
    activeTab.value = next;
  },
);

watch(
  () => props.initialJoinCode,
  (next) => {
    if (next) {
      joinCodeInput.value = next;
      activeTab.value = 'join';
    }
  },
);

const ROLE_LABELS: Record<UserRole, string> = {
  [USER_ROLES.NONE]: 'Нет',
  [USER_ROLES.PLAYER]: 'Игрок',
  [USER_ROLES.TRUSTED]: 'Доверенный',
  [USER_ROLES.ASSISTANT]: 'Ассистент',
  [USER_ROLES.GM]: 'Мастер',
};

const TRANSPORT_LABELS: Record<TransportKind, string> = {
  'webrtc-p2p': 'WebRTC P2P',
  'webrtc-turn': 'Auto-TURN',
  'lan-ws': 'LAN WS',
  relay: 'Relay',
  memory: 'Локально',
};

const assetKb = computed(() => {
  if (!props.assetProgress) return '0';
  return ((props.assetProgress.bytesFromHost + props.assetProgress.bytesFromCdn) / 1024).toFixed(0);
});

function submitHost(): void {
  emit('openHost', {
    worldTitle: hostTitle.value.trim() || 'Мир Delve',
    roomCode: hostRoomCode.value.trim(),
    password: hostPassword.value,
    signalingUrl: hostSignalingUrl.value.trim(),
    lanUrl: hostLanUrl.value.trim(),
  });
}

function submitJoin(): void {
  emit('joinSession', {
    roomCodeOrUrl: joinCodeInput.value.trim(),
    signalingUrl: joinSignalingUrl.value.trim(),
    authMethod: joinAuthMethod.value,
    displayName: joinDisplayName.value.trim() || 'Игрок',
    email: joinEmail.value.trim(),
    password: joinPassword.value,
  });
}
</script>

<template>
  <div v-if="open" class="lobby-backdrop" @click.self="emit('close')">
    <section class="lobby-modal">
      <header class="lobby-header">
        <div>
          <h2>Лобби и Zero-Config Мультиплеер</h2>
          <p class="subtitle">
            WebRTC P2P + Auto-TURN + LAN WebSocket · Подключение по коду <code>DLV-XXXX</code> без
            VPN и проброса портов
          </p>
        </div>
        <button class="close-btn" aria-label="Закрыть" @click="emit('close')">
          <DuiIcon name="x" :size="18" />
        </button>
      </header>

      <nav class="tabs">
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'host' }"
          @click="activeTab = 'host'"
        >
          Открыть доступ (Мастер)
        </button>
        <button
          class="tab-btn"
          :class="{ active: activeTab === 'join' }"
          @click="activeTab = 'join'"
        >
          Войти в игру (Игрок)
        </button>
      </nav>

      <div v-if="errorText" class="error-box">{{ errorText }}</div>

      <!-- HOST TAB -->
      <div v-if="activeTab === 'host'" class="tab-body">
        <template v-if="!hostInfo">
          <div class="form-grid">
            <label class="field">
              <span>Название мира</span>
              <input v-model="hostTitle" type="text" placeholder="Хроники Дельвы" />
            </label>
            <label class="field">
              <span>Код комнаты (пусто = случайный DLV-XXXX)</span>
              <input v-model="hostRoomCode" type="text" placeholder="DLV-8F2K" />
            </label>
            <label class="field">
              <span>Пароль сессии (опционально)</span>
              <input v-model="hostPassword" type="password" placeholder="Без пароля" />
            </label>
            <label class="field">
              <span>Signaling Worker URL (пусто = локальный режим)</span>
              <input
                v-model="hostSignalingUrl"
                type="text"
                placeholder="wss://signaling.delve.app/ws"
              />
            </label>
            <label class="field full">
              <span>LAN WebSocket адрес (опционально для локальной сети &lt; 2 мс)</span>
              <input v-model="hostLanUrl" type="text" placeholder="ws://192.168.1.42:8787" />
            </label>
          </div>
          <div class="actions">
            <button class="primary-btn" :disabled="busy" @click="submitHost">
              {{ busy ? 'Открываем сессию…' : 'Открыть доступ игрокам' }}
            </button>
          </div>
        </template>

        <template v-else>
          <div class="session-banner">
            <div class="code-block">
              <span class="label">Код комнаты</span>
              <strong class="room-code">{{ hostInfo.roomCode }}</strong>
              <span class="meta">
                {{ hostInfo.hasPassword ? 'С паролем' : 'Без пароля' }} ·
                {{ hostInfo.hasTurn ? 'Auto-TURN активен' : 'P2P / Локальный хост' }}
              </span>
            </div>
            <div class="share-actions">
              <button class="primary-btn" @click="emit('copyLink', hostInfo.joinUrl)">
                Скопировать ссылку
              </button>
              <button class="secondary-btn" @click="emit('simulatePeer')">
                + Тестовый игрок (P2P)
              </button>
              <button class="danger-btn" @click="emit('closeHost')">Закрыть доступ</button>
            </div>
          </div>

          <div class="join-link-box">
            <code>{{ hostInfo.joinUrl }}</code>
          </div>
          <div v-if="lanUrls?.length" class="join-link-box lan-box">
            <span class="label">В локальной сети (без интернета):</span>
            <code v-for="url in lanUrls" :key="url">{{ url }}#join/{{ hostInfo.roomCode }}</code>
          </div>
        </template>
      </div>

      <!-- JOIN TAB -->
      <div v-else class="tab-body">
        <template v-if="!clientConnected">
          <div class="auth-switch">
            <button
              class="pill-btn"
              :class="{ active: joinAuthMethod === 'delve' }"
              @click="joinAuthMethod = 'delve'"
            >
              Аккаунт Delve
            </button>
            <button
              class="pill-btn"
              :class="{ active: joinAuthMethod === 'guest' }"
              @click="joinAuthMethod = 'guest'"
            >
              Быстрый гостевой вход
            </button>
          </div>

          <div class="form-grid">
            <label class="field">
              <span>Код комнаты или ссылка</span>
              <input v-model="joinCodeInput" type="text" placeholder="DLV-8F2K или #join/..." />
            </label>
            <label class="field">
              <span>Имя игрока</span>
              <input v-model="joinDisplayName" type="text" placeholder="Ваше имя" />
            </label>
            <label v-if="joinAuthMethod === 'delve'" class="field">
              <span>Email аккаунта Delve</span>
              <input v-model="joinEmail" type="email" placeholder="player@delve.app" />
            </label>
            <label class="field">
              <span>Пароль игры (если задан мастером)</span>
              <input v-model="joinPassword" type="password" placeholder="Опционально" />
            </label>
            <label class="field full">
              <span>Signaling Worker URL</span>
              <input
                v-model="joinSignalingUrl"
                type="text"
                placeholder="wss://signaling.delve.app/ws (или оставьте пустым при локальном хосте)"
              />
            </label>
          </div>

          <div class="actions">
            <button
              class="primary-btn"
              :disabled="busy || !joinCodeInput.trim()"
              @click="submitJoin"
            >
              {{ busy ? 'Подключение…' : 'Войти в сессию' }}
            </button>
          </div>
        </template>

        <template v-else>
          <div class="session-banner">
            <div class="code-block">
              <span class="label">Подключено к комнате</span>
              <strong class="room-code">{{ clientRoomCode }}</strong>
              <span class="meta">
                Транспорт: {{ TRANSPORT_LABELS[clientTransport] }} · Пинг: {{ clientRttMs }} мс
              </span>
            </div>
            <div class="share-actions">
              <button class="primary-btn" @click="emit('close')">Перейти к карте</button>
              <button class="danger-btn" @click="emit('leaveSession')">Отключиться</button>
            </div>
          </div>

          <div v-if="assetProgress" class="asset-bar">
            <span>
              Ассеты (SHA-256 кэш): готово {{ assetProgress.completed }} /
              {{ assetProgress.totalRequested }}
            </span>
            <span>
              Из локального кэша (0 Б): {{ assetProgress.cacheHits }} · Сеть: {{ assetKb }} КБ
            </span>
          </div>

          <div v-if="availableCharacters.length > 0" class="character-picker">
            <h3>Выбор персонажа</h3>
            <div class="char-grid">
              <button
                v-for="ch in availableCharacters"
                :key="ch.actorId"
                class="char-card"
                :class="{ active: selectedCharacterId === ch.actorId }"
                @click="emit('selectCharacter', ch.actorId)"
              >
                <strong>{{ ch.name }}</strong>
                <span class="char-meta">
                  {{ selectedCharacterId === ch.actorId ? 'Выбран вами' : 'Доступен' }}
                </span>
              </button>
            </div>
          </div>
        </template>
      </div>

      <!-- PLAYER ROSTER (visible whenever connected as host or client) -->
      <div v-if="players.length > 0" class="roster">
        <h3>Участники сессии ({{ players.length }})</h3>
        <table>
          <thead>
            <tr>
              <th>Игрок</th>
              <th>Роль</th>
              <th>Вход</th>
              <th>Транспорт</th>
              <th>Пинг</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in players" :key="p.userId">
              <td>
                <span class="color-dot" :style="{ background: p.color }" />
                {{ p.name }}
              </td>
              <td>{{ ROLE_LABELS[p.role] }}</td>
              <td>{{ p.authMethod === 'delve' ? 'Delve' : 'Гость' }}</td>
              <td>
                <span class="badge">{{ TRANSPORT_LABELS[p.transportKind] }}</span>
              </td>
              <td>{{ p.rttMs }} мс</td>
              <td>
                <span class="online-dot" :class="{ online: p.online }" />
                {{ p.online ? 'В сети' : 'Офлайн' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.lobby-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(10, 10, 12, 0.72);
  backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 50;
  padding: 1rem;
}

.lobby-modal {
  width: min(740px, 96vw);
  max-height: 90vh;
  overflow-y: auto;
  background: var(--delve-surface);
  border: 1px solid var(--delve-border);
  border-radius: 14px;
  padding: 1.25rem 1.4rem;
  color: var(--delve-text);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}

.lobby-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1rem;
}

.lobby-header h2 {
  margin: 0;
  font-size: 1.15rem;
  color: var(--delve-accent);
}

.subtitle {
  margin: 0.25rem 0 0;
  font-size: 0.78rem;
  color: var(--delve-text-muted);
}

.close-btn {
  background: transparent;
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  border-radius: 6px;
  padding: 0.25rem 0.55rem;
  cursor: pointer;
}

.tabs {
  display: flex;
  gap: 0.5rem;
  border-bottom: 1px solid var(--delve-border);
  padding-bottom: 0.6rem;
  margin-bottom: 1rem;
}

.tab-btn {
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  border-radius: 8px;
  padding: 0.4rem 0.85rem;
  font-size: 0.82rem;
  cursor: pointer;
}

.tab-btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
  font-weight: 600;
}

.error-box {
  background: rgba(210, 82, 82, 0.16);
  border: 1px solid rgba(210, 82, 82, 0.55);
  color: #f3a6a6;
  padding: 0.55rem 0.75rem;
  border-radius: 8px;
  font-size: 0.8rem;
  margin-bottom: 0.9rem;
}

.auth-switch {
  display: flex;
  gap: 0.45rem;
  margin-bottom: 0.85rem;
}

.pill-btn {
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  border-radius: 999px;
  padding: 0.28rem 0.75rem;
  font-size: 0.76rem;
  cursor: pointer;
}

.pill-btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
  font-size: 0.76rem;
  color: var(--delve-text-muted);
}

.field.full {
  grid-column: 1 / -1;
}

.field input {
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 8px;
  padding: 0.48rem 0.65rem;
  font-size: 0.84rem;
}

.field input:focus {
  outline: none;
  border-color: var(--delve-accent);
}

.actions {
  margin-top: 1rem;
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.primary-btn,
.secondary-btn,
.danger-btn {
  border-radius: 8px;
  padding: 0.45rem 0.9rem;
  font-size: 0.82rem;
  cursor: pointer;
  border: 1px solid transparent;
}

.primary-btn {
  background: var(--delve-accent);
  color: #1c1c1e;
  font-weight: 600;
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.secondary-btn {
  background: var(--delve-surface-elevated);
  border-color: var(--delve-border);
  color: var(--delve-text);
}

.danger-btn {
  background: rgba(196, 75, 75, 0.18);
  border-color: rgba(196, 75, 75, 0.5);
  color: #f09595;
}

.session-banner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.85rem;
  padding: 0.9rem 1rem;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-accent);
  border-radius: 10px;
}

.code-block {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.code-block .label {
  font-size: 0.72rem;
  color: var(--delve-text-muted);
}

.room-code {
  font-size: 1.35rem;
  letter-spacing: 0.08em;
  color: var(--delve-accent);
}

.code-block .meta {
  font-size: 0.75rem;
  color: var(--delve-text-muted);
}

.share-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.join-link-box {
  margin-top: 0.65rem;
  padding: 0.48rem 0.7rem;
  border-radius: 8px;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  font-size: 0.78rem;
  overflow-x: auto;
}

.asset-bar {
  margin-top: 0.75rem;
  padding: 0.5rem 0.75rem;
  border-radius: 8px;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  display: flex;
  justify-content: space-between;
  font-size: 0.76rem;
  color: var(--delve-text-muted);
}

.character-picker {
  margin-top: 1rem;
}

.character-picker h3,
.roster h3 {
  margin: 0 0 0.55rem;
  font-size: 0.85rem;
  color: var(--delve-accent);
}

.char-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 0.55rem;
}

.char-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.2rem;
  padding: 0.6rem 0.75rem;
  border-radius: 8px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  cursor: pointer;
}

.char-card.active {
  border-color: var(--delve-accent);
  box-shadow: inset 0 0 0 1px var(--delve-accent);
}

.char-meta {
  font-size: 0.72rem;
  color: var(--delve-text-muted);
}

.roster {
  margin-top: 1.15rem;
  border-top: 1px solid var(--delve-border);
  padding-top: 0.9rem;
}

.roster table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.78rem;
}

.roster th,
.roster td {
  text-align: left;
  padding: 0.4rem 0.5rem;
  border-bottom: 1px solid var(--delve-border);
}

.roster th {
  color: var(--delve-text-muted);
  font-weight: 500;
}

.color-dot,
.online-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 0.4rem;
  vertical-align: middle;
}

.online-dot {
  background: #888;
}

.online-dot.online {
  background: var(--delve-success);
}

.badge {
  padding: 0.12rem 0.42rem;
  border-radius: 999px;
  background: rgba(201, 176, 122, 0.16);
  color: var(--delve-accent);
  font-size: 0.72rem;
}
.lan-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.lan-box .label {
  font-size: 12px;
  opacity: 0.75;
}
</style>
