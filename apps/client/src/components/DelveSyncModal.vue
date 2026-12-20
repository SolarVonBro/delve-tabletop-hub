<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { computed, ref, watch } from 'vue';
import type { ConflictResolution, SyncConflict } from '@delve/delve-sync';
import type { DelveClientState } from '../delve/delveClient';

/**
 * Phase 13 — Delve Platform: sign-in, launcher lists (worlds, games, music rooms), the live two-way
 * sync status, the conflict dialog («Оставить версию VTT / Принять из вики Delve / Объединить»),
 * map import, calendar binding and session export.
 */
const props = defineProps<{
  open: boolean;
  state: DelveClientState;
  journals: Array<{ id: string; name: string; linked: boolean }>;
  campaignDefaultTitle: string;
  /** `World.worldTime`, seconds. */
  worldTime: number;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'sign-in-email', payload: { email: string; password: string }): void;
  (e: 'sign-in-google'): void;
  (e: 'sign-in-key', key: string): void;
  (e: 'reset-password', email: string): void;
  (e: 'sign-out'): void;
  (e: 'refresh-lists'): void;
  (e: 'bind-world', worldId: string): void;
  (e: 'unbind-world'): void;
  (e: 'sync-now', full: boolean): void;
  (e: 'resolve-conflict', payload: { key: string; resolution: ConflictResolution }): void;
  (e: 'import-map', mapId: string): void;
  (e: 'bind-calendar', calendarId: string | null): void;
  (e: 'publish-journal', journalId: string): void;
  (e: 'bind-room', roomId: string): void;
  (e: 'unbind-room'): void;
  (e: 'export-session', payload: { campaignId: string; title: string }): void;
  (e: 'advance-time', deltaSeconds: number): void;
  (e: 'set-roster', source: string): void;
}>();

type Tab = 'account' | 'sync' | 'conflicts' | 'music';
const tab = ref<Tab>('account');
const email = ref('');
const password = ref('');
const connectionKey = ref('');
const showKey = ref(false);
const sessionCampaign = ref('');
const sessionTitle = ref('');
const publishId = ref('');
const selectedConflict = ref<string | null>(null);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    if (!props.state.user) tab.value = 'account';
    else if (props.state.conflicts.length) tab.value = 'conflicts';
    else if (props.state.boundWorldId) tab.value = 'sync';
    sessionTitle.value = props.campaignDefaultTitle;
  },
);

const ROLE_LABELS: Record<string, string> = {
  owner: 'Владелец',
  master: 'Мастер',
  player: 'Игрок',
};
const STATUS_LABELS: Record<string, string> = {
  idle: 'Синхронизировано',
  syncing: 'Синхронизация…',
  offline: 'Офлайн — изменения в очереди',
  error: 'Ошибка',
  stopped: 'Остановлено',
};

const statusLabel = computed(() => STATUS_LABELS[props.state.stats?.status ?? 'stopped'] ?? '—');
const conflict = computed<SyncConflict | null>(
  () =>
    props.state.conflicts.find((c) => c.key === selectedConflict.value) ??
    props.state.conflicts[0] ??
    null,
);
const unpublished = computed(() => props.journals.filter((j) => !j.linked));
const boundCampaigns = computed(() =>
  props.state.campaigns.filter(
    (c) => !props.state.boundWorldId || !c.worldId || c.worldId === props.state.boundWorldId,
  ),
);

const isMaster = computed(
  () => props.state.boundRole === 'owner' || props.state.boundRole === 'master',
);
const gameTimeLabel = computed(() => {
  const t = Math.max(0, Math.floor(props.worldTime));
  const day = Math.floor(t / 86_400) + 1;
  const hh = String(Math.floor((t % 86_400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
  return `Сутки ${day}, ${hh}:${mm}`;
});
const TIME_STEPS: Array<{ label: string; seconds: number }> = [
  { label: '−1 ч', seconds: -3600 },
  { label: '+1 ч', seconds: 3600 },
  { label: '+8 ч (отдых)', seconds: 8 * 3600 },
  { label: '+1 сутки', seconds: 86_400 },
];

const fmtTime = (ms: number | undefined): string =>
  ms ? new Date(ms).toLocaleTimeString('ru-RU') : '—';

function preview(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function fieldLabel(key: string): string {
  const labels: Record<string, string> = {
    name: 'Название',
    html: 'Текст',
    gmNotes: 'Заметки мастера',
    lat: 'Широта',
    lng: 'Долгота',
    day: 'День',
  };
  return labels[key] ?? key;
}

function changedFields(c: SyncConflict): string[] {
  const keys = new Set([...Object.keys(c.local), ...Object.keys(c.remote)]);
  return [...keys].filter((k) => JSON.stringify(c.local[k]) !== JSON.stringify(c.remote[k]));
}

function resolve(resolution: ConflictResolution): void {
  if (!conflict.value) return;
  emit('resolve-conflict', { key: conflict.value.key, resolution });
  selectedConflict.value = null;
}
</script>

<template>
  <div v-if="open" class="dl-backdrop" @click.self="emit('close')">
    <section class="dl-modal" role="dialog" aria-label="Delve Platform">
      <header class="dl-header">
        <div>
          <h2>Delve Platform · Автосинхронизация</h2>
          <p class="subtitle">
            Вики-статьи ↔ журналы, персонажи и NPC ↔ акторы, карты ↔ сцены, календарь ↔ игровое
            время, музыкальные комнаты ↔ плеер. Секреты мастера остаются у мастера.
          </p>
        </div>
        <button class="close-btn" aria-label="Закрыть" @click="emit('close')">
          <DuiIcon name="x" :size="18" />
        </button>
      </header>

      <div v-if="!state.configured" class="warn-box">
        Ключ Firebase не настроен. Укажите <code>VITE_DELVE_FIREBASE_API_KEY</code> в
        <code>apps/client/.env.local</code> (см. <code>.env.example</code>) и перезапустите клиент.
      </div>

      <template v-else>
        <nav class="tabs">
          <button class="tab-btn" :class="{ active: tab === 'account' }" @click="tab = 'account'">
            Аккаунт и миры
          </button>
          <button
            class="tab-btn"
            :class="{ active: tab === 'sync' }"
            :disabled="!state.boundWorldId"
            @click="tab = 'sync'"
          >
            Синхронизация
          </button>
          <button
            class="tab-btn"
            :class="{ active: tab === 'conflicts', alert: state.conflicts.length > 0 }"
            :disabled="!state.boundWorldId"
            @click="tab = 'conflicts'"
          >
            Конфликты ({{ state.conflicts.length }})
          </button>
          <button
            class="tab-btn"
            :class="{ active: tab === 'music' }"
            :disabled="!state.user"
            @click="tab = 'music'"
          >
            Музыка
          </button>
        </nav>

        <div v-if="state.error" class="error-box">{{ state.error }}</div>
        <div v-else-if="state.info" class="info-box">{{ state.info }}</div>
        <div v-if="!state.online" class="warn-box">
          Нет сети: изменения сохраняются локально и уйдут в Delve при подключении.
        </div>

        <!-- ACCOUNT -->
        <div v-if="tab === 'account'" class="tab-body">
          <template v-if="!state.user">
            <p class="hint">Тот же аккаунт, что и на сайте Delve.</p>
            <button class="btn primary wide" :disabled="state.busy" @click="emit('sign-in-google')">
              Войти через Google
            </button>
            <div class="divider"><span>или</span></div>
            <form class="form-grid" @submit.prevent="emit('sign-in-email', { email, password })">
              <label class="field">
                <span>Email</span>
                <input v-model="email" type="email" autocomplete="username" required />
              </label>
              <label class="field">
                <span>Пароль</span>
                <input
                  v-model="password"
                  type="password"
                  autocomplete="current-password"
                  required
                />
              </label>
              <div class="row">
                <button class="btn primary" type="submit" :disabled="state.busy">Войти</button>
                <button
                  class="btn"
                  type="button"
                  :disabled="!email || state.busy"
                  @click="emit('reset-password', email)"
                >
                  Забыли пароль?
                </button>
              </div>
            </form>
            <button class="link-btn" type="button" @click="showKey = !showKey">
              Ключ подключения Foundry (dwf1:…)
            </button>
            <form
              v-if="showKey"
              class="form-grid"
              @submit.prevent="emit('sign-in-key', connectionKey)"
            >
              <label class="field">
                <span>Ключ из настроек мира Delve</span>
                <input v-model="connectionKey" type="password" placeholder="dwf1:…" required />
              </label>
              <button class="btn" type="submit" :disabled="state.busy">Подключить мир</button>
            </form>
          </template>

          <template v-else>
            <div class="user-row">
              <div>
                <strong>{{
                  state.user.displayName || state.user.email || 'Пользователь Delve'
                }}</strong>
                <span class="muted">{{ state.user.email }}</span>
              </div>
              <div class="row">
                <button class="btn" :disabled="state.busy" @click="emit('refresh-lists')">
                  Обновить
                </button>
                <button class="btn" @click="emit('sign-out')">Выйти</button>
              </div>
            </div>

            <h3>Мои миры</h3>
            <p v-if="!state.worlds.length" class="muted">
              Миров пока нет — создайте мир на сайте Delve.
            </p>
            <ul class="list">
              <li
                v-for="w in state.worlds"
                :key="w.id"
                :class="{ bound: w.id === state.boundWorldId }"
              >
                <div>
                  <strong>{{ w.name }}</strong>
                  <span class="badge">{{ ROLE_LABELS[w.role] ?? w.role }}</span>
                  <span v-if="w.system" class="muted">· {{ w.system }}</span>
                </div>
                <button
                  v-if="w.id === state.boundWorldId"
                  class="btn"
                  @click="emit('unbind-world')"
                >
                  Отвязать
                </button>
                <button
                  v-else
                  class="btn primary"
                  :disabled="state.busy"
                  @click="emit('bind-world', w.id)"
                >
                  Синхронизировать
                </button>
              </li>
            </ul>

            <h3>Мои игры</h3>
            <p v-if="!state.campaigns.length" class="muted">Нет игр.</p>
            <ul class="list">
              <li v-for="c in state.campaigns" :key="c.id">
                <div>
                  <strong>{{ c.name }}</strong>
                  <span class="muted"
                    >· {{ c.worldName || 'без мира' }} · {{ c.memberUids.length }} уч.</span
                  >
                </div>
                <div class="row">
                  <button
                    v-if="c.worldId && c.worldId !== state.boundWorldId"
                    class="btn"
                    :disabled="state.busy"
                    @click="emit('bind-world', c.worldId)"
                  >
                    Мир игры
                  </button>
                  <button
                    v-if="c.roomId && c.roomId !== state.boundRoomId"
                    class="btn"
                    :disabled="state.busy"
                    @click="emit('bind-room', c.roomId)"
                  >
                    Комната
                  </button>
                </div>
              </li>
            </ul>
          </template>
        </div>

        <!-- SYNC -->
        <div v-else-if="tab === 'sync'" class="tab-body">
          <div class="status-card">
            <div>
              <span class="dot" :class="state.stats?.status ?? 'stopped'" />
              <strong>{{ state.boundWorldName }}</strong>
              <span class="badge">{{ ROLE_LABELS[state.boundRole ?? ''] ?? '—' }}</span>
            </div>
            <div class="muted">
              {{ statusLabel }}<template v-if="state.progress"> · {{ state.progress }}</template>
            </div>
            <div class="stats">
              <span>Связей: {{ state.stats?.links ?? 0 }}</span>
              <span>В очереди: {{ state.stats?.pending ?? 0 }}</span>
              <span>Загрузка: {{ fmtTime(state.stats?.lastPullAt) }}</span>
              <span>Отправка: {{ fmtTime(state.stats?.lastPushAt) }}</span>
              <span title="Firestore: чтения / записи за сеанс (лимиты Spark)"
                >R/W: {{ state.stats?.reads ?? 0 }} / {{ state.stats?.writes ?? 0 }}</span
              >
            </div>
            <div class="row">
              <button class="btn primary" :disabled="state.busy" @click="emit('sync-now', false)">
                Синхронизировать сейчас
              </button>
              <button class="btn" :disabled="state.busy" @click="emit('sync-now', true)">
                Полная пересинхронизация
              </button>
            </div>
          </div>

          <template v-if="isMaster">
            <h3>Состав стола</h3>
            <p class="muted">
              Игроки получают пользователей VTT по аккаунту Delve: свои персонажи, статьи «для
              избранных» и вход в сессию по аккаунту (с проверкой через Delve, без пароля).
            </p>
            <div class="row">
              <select
                :value="state.rosterSource ?? ''"
                :disabled="state.busy"
                aria-label="Состав стола"
                @change="emit('set-roster', ($event.target as HTMLSelectElement).value)"
              >
                <option value="" disabled>Выберите игру…</option>
                <option v-for="c in boundCampaigns" :key="c.id" :value="c.id">
                  Игра «{{ c.name }}»
                </option>
                <option value="world">Все участники мира</option>
              </select>
            </div>
          </template>

          <h3>Карты Delve → сцены</h3>
          <p v-if="!state.maps.length" class="muted">В мире нет интерактивных карт.</p>
          <ul class="list">
            <li v-for="m in state.maps" :key="m.id">
              <strong>{{ m.name }}</strong>
              <button class="btn" :disabled="state.busy" @click="emit('import-map', m.id)">
                {{ m.linked ? 'Обновить и открыть' : 'Импортировать сцену' }}
              </button>
            </li>
          </ul>

          <h3>Календарь ↔ игровое время</h3>
          <div class="row">
            <select
              :value="state.calendarId ?? ''"
              :disabled="state.busy || !state.calendars.length"
              @change="emit('bind-calendar', ($event.target as HTMLSelectElement).value || null)"
            >
              <option value="">— не связан —</option>
              <option v-for="c in state.calendars" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
            <span class="muted"
              >Смена суток в VTT двигает дату в Delve и наоборот; день и ночь сцены следуют
              времени.</span
            >
          </div>
          <div class="row time-row">
            <strong>{{ gameTimeLabel }}</strong>
            <template v-if="isMaster">
              <button
                v-for="step in TIME_STEPS"
                :key="step.label"
                class="btn"
                :disabled="state.busy"
                @click="emit('advance-time', step.seconds)"
              >
                {{ step.label }}
              </button>
            </template>
          </div>

          <h3>Опубликовать журнал VTT в вики</h3>
          <div class="row">
            <select v-model="publishId" :disabled="!unpublished.length">
              <option value="">— выберите журнал —</option>
              <option v-for="j in unpublished" :key="j.id" :value="j.id">{{ j.name }}</option>
            </select>
            <button
              class="btn"
              :disabled="!publishId || state.busy"
              @click="emit('publish-journal', publishId)"
            >
              Опубликовать
            </button>
          </div>

          <h3>Итоги сессии → журнал игры</h3>
          <div class="row">
            <select v-model="sessionCampaign" :disabled="!boundCampaigns.length">
              <option value="">— игра —</option>
              <option v-for="c in boundCampaigns" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
            <input v-model="sessionTitle" type="text" placeholder="Название сессии" />
            <button
              class="btn"
              :disabled="!sessionCampaign || !sessionTitle || state.busy"
              @click="emit('export-session', { campaignId: sessionCampaign, title: sessionTitle })"
            >
              Экспортировать чат
            </button>
          </div>
        </div>

        <!-- CONFLICTS -->
        <div v-else-if="tab === 'conflicts'" class="tab-body">
          <p v-if="!conflict" class="muted">Конфликтов нет — обе стороны согласованы.</p>
          <template v-else>
            <div class="row wrap">
              <button
                v-for="c in state.conflicts"
                :key="c.key"
                class="chip"
                :class="{ active: c.key === conflict.key }"
                @click="selectedConflict = c.key"
              >
                {{ c.title }}
              </button>
            </div>
            <p class="hint">
              «{{ conflict.title }}» изменили и в VTT, и на сайте Delve. Выберите, какую версию
              сохранить.
            </p>
            <div v-for="field in changedFields(conflict)" :key="field" class="diff">
              <h4>{{ fieldLabel(field) }}</h4>
              <div class="diff-cols">
                <div>
                  <span class="badge">VTT</span>
                  <pre>{{ preview(conflict.local[field]) }}</pre>
                </div>
                <div>
                  <span class="badge">Delve</span>
                  <pre>{{ preview(conflict.remote[field]) }}</pre>
                </div>
              </div>
            </div>
            <div class="row">
              <button class="btn" :disabled="state.busy" @click="resolve('local')">
                Оставить версию VTT
              </button>
              <button class="btn" :disabled="state.busy" @click="resolve('remote')">
                Принять из вики Delve
              </button>
              <button class="btn primary" :disabled="state.busy" @click="resolve('merge')">
                Объединить
              </button>
            </div>
          </template>
        </div>

        <!-- MUSIC -->
        <div v-else class="tab-body">
          <p class="hint">
            Комната Delve играет во встроенном плеере; кнопки плеера управляют комнатой для всех
            слушателей.
          </p>
          <div v-if="state.boundRoomId" class="status-card">
            <div>
              <span class="dot idle" /> <strong>{{ state.boundRoomName }}</strong>
            </div>
            <button class="btn" @click="emit('unbind-room')">Отключить комнату</button>
          </div>
          <p v-if="!state.rooms.length" class="muted">Нет музыкальных комнат.</p>
          <ul class="list">
            <li v-for="r in state.rooms" :key="r.id" :class="{ bound: r.id === state.boundRoomId }">
              <div>
                <strong>{{ r.name }}</strong>
                <span v-if="r.campaignName" class="muted">· {{ r.campaignName }}</span>
              </div>
              <button
                v-if="r.id !== state.boundRoomId"
                class="btn"
                :disabled="state.busy"
                @click="emit('bind-room', r.id)"
              >
                Подключить
              </button>
            </li>
          </ul>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.dl-backdrop {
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
.dl-modal {
  width: min(780px, 96vw);
  max-height: 90vh;
  overflow-y: auto;
  background: var(--delve-surface);
  border: 1px solid var(--delve-border);
  border-radius: 14px;
  padding: 1.25rem 1.4rem;
  color: var(--delve-text);
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}
.dl-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  margin-bottom: 1rem;
}
.dl-header h2 {
  margin: 0;
  font-size: 1.15rem;
  color: var(--delve-accent);
}
.subtitle,
.hint,
.muted {
  font-size: 0.78rem;
  color: var(--delve-text-muted);
}
.subtitle {
  margin: 0.25rem 0 0;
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
  flex-wrap: wrap;
}
.tab-btn,
.chip {
  background: transparent;
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  border-radius: 999px;
  padding: 0.3rem 0.8rem;
  cursor: pointer;
  font-size: 0.8rem;
}
.tab-btn.active,
.chip.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}
.tab-btn.alert {
  border-color: var(--delve-danger);
  color: var(--delve-danger);
}
.tab-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
.tab-body h3 {
  margin: 1.1rem 0 0.5rem;
  font-size: 0.9rem;
  color: var(--delve-accent);
}
.form-grid {
  display: grid;
  gap: 0.6rem;
  margin: 0.6rem 0;
}
.field {
  display: grid;
  gap: 0.25rem;
  font-size: 0.8rem;
}
input,
select {
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 6px;
  padding: 0.4rem 0.55rem;
  font: inherit;
  font-size: 0.85rem;
}
.row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}
.btn {
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 6px;
  padding: 0.38rem 0.8rem;
  cursor: pointer;
  font-size: 0.82rem;
}
.btn.primary {
  background: var(--delve-accent);
  border-color: var(--delve-accent);
  color: #1c1c1e;
  font-weight: 600;
}
.btn.wide {
  width: 100%;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.link-btn {
  background: none;
  border: none;
  color: var(--delve-accent);
  cursor: pointer;
  font-size: 0.78rem;
  padding: 0.3rem 0;
}
.divider {
  text-align: center;
  font-size: 0.75rem;
  color: var(--delve-text-muted);
  margin: 0.8rem 0 0.2rem;
}
.user-row,
.list li,
.status-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  border: 1px solid var(--delve-border);
  border-radius: 8px;
  padding: 0.55rem 0.75rem;
  background: var(--delve-bg);
}
.status-card {
  flex-direction: column;
  align-items: stretch;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 0.4rem;
}
.list li.bound {
  border-color: var(--delve-accent);
}
.badge {
  display: inline-block;
  margin-left: 0.4rem;
  font-size: 0.7rem;
  padding: 0.05rem 0.45rem;
  border-radius: 999px;
  border: 1px solid var(--delve-border);
  color: var(--delve-accent);
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.9rem;
  font-size: 0.75rem;
  color: var(--delve-text-muted);
}
.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 0.4rem;
  background: var(--delve-text-muted);
}
.dot.idle {
  background: var(--delve-success);
}
.dot.syncing {
  background: var(--delve-accent);
}
.dot.offline,
.dot.error {
  background: var(--delve-danger);
}
.diff {
  margin: 0.6rem 0;
}
.diff h4 {
  margin: 0 0 0.3rem;
  font-size: 0.8rem;
}
.diff-cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
.diff pre {
  margin: 0.3rem 0 0;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 0.74rem;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  border-radius: 6px;
  padding: 0.45rem;
}
.error-box,
.warn-box,
.info-box {
  border-radius: 8px;
  padding: 0.5rem 0.75rem;
  font-size: 0.8rem;
  margin-bottom: 0.75rem;
}
.error-box {
  border: 1px solid var(--delve-danger);
  color: var(--delve-danger);
}
.warn-box {
  border: 1px solid var(--delve-accent);
  color: var(--delve-accent);
}
.info-box {
  border: 1px solid var(--delve-success);
  color: var(--delve-success);
}
.wrap {
  flex-wrap: wrap;
}
.time-row {
  margin-top: 0.5rem;
}
code {
  font-size: 0.78rem;
}
</style>
