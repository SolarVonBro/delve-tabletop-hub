<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { resolveDelveImages } from '@delve/delve-sync';
import { computed, ref } from 'vue';
import {
  buildJournalToc,
  enrichJournalHtml,
  type AudioChannel,
  type AudioChannelState,
  type CardsDocument,
  type ChatCardActionType,
  type ChatMessageDocument,
  type CombatDocument,
  type CompendiumPackDocument,
  type DelveMusicRoomState,
  type FolderDocument,
  type JournalEntryDocument,
  type PlaylistDocument,
  type RollMode,
  type RollTableDocument,
} from '@delve/shared';

export type SidebarTabId =
  'chat' | 'combat' | 'journals' | 'tables' | 'cards' | 'compendiums' | 'audio';

const props = defineProps<{
  collapsed: boolean;
  activeTab: SidebarTabId;
  isGm: boolean;
  viewerUserId: string;
  // Chat
  messages: ChatMessageDocument[];
  rollMode: RollMode;
  // Combat
  combats: CombatDocument[];
  activeCombat: CombatDocument | null;
  // Journals
  journals: JournalEntryDocument[];
  // Tables
  tables: RollTableDocument[];
  // Cards
  cardStacks: CardsDocument[];
  // Compendiums & Folders
  folders: FolderDocument[];
  packs: CompendiumPackDocument[];
  // Audio & Delve Music Room
  playlists: PlaylistDocument[];
  mixer: {
    masterVolume: number;
    masterMuted: boolean;
    channels: Record<AudioChannel, AudioChannelState>;
  };
  delveRoom: DelveMusicRoomState;
  /** Delve gallery image id → cached object URL (pictures inside synced wiki articles). */
  delveImageUrls?: Record<string, string>;
}>();

const emit = defineEmits<{
  (e: 'toggleCollapse'): void;
  (e: 'changeTab', tab: SidebarTabId): void;
  (e: 'changeRollMode', mode: RollMode): void;
  (e: 'sendChat', text: string): void;
  (
    e: 'chatAction',
    payload: { messageId: string; action: ChatCardActionType; amount?: number },
  ): void;
  (e: 'exportChat'): void;
  (e: 'clearChat'): void;
  // Combat
  (e: 'createCombat'): void;
  (e: 'selectCombat', id: string): void;
  (e: 'rollInit', target: 'all' | 'npcs' | 'pcs'): void;
  (e: 'startCombat'): void;
  (e: 'nextTurn'): void;
  (e: 'prevTurn'): void;
  (e: 'endCombat'): void;
  (e: 'delayTurn', combatantId: string): void;
  (e: 'resumeTurn', combatantId: string): void;
  (e: 'moveCombatant', payload: { id: string; toIndex: number }): void;
  (e: 'toggleCombatantHidden', id: string): void;
  (e: 'toggleCombatantDefeated', id: string): void;
  // Journals
  (e: 'createJournal', name: string): void;
  (e: 'addJournalPage', payload: { entryId: string; name: string }): void;
  (e: 'updateJournalPage', payload: { entryId: string; pageId: string; content: string }): void;
  (e: 'showJournalToPlayers', payload: { entryId: string; pageId: string | null }): void;
  (e: 'popoutJournal', entryId: string): void;
  (e: 'inlineRoll', formula: string): void;
  // Tables
  (e: 'rollTable', tableId: string): void;
  (e: 'resetTable', tableId: string): void;
  // Cards
  (e: 'createPresetDeck', preset: 'hero-points' | 'crit-fumble' | 'harrow'): void;
  (e: 'shuffleDeck', stackId: string): void;
  (e: 'dealCard', payload: { fromId: string; toId: string }): void;
  (e: 'playCard', payload: { fromId: string; toId: string; cardId: string }): void;
  (e: 'flipCard', payload: { stackId: string; cardId: string }): void;
  (e: 'recallDeck', deckId: string): void;
  // Compendiums
  (e: 'togglePackLock', packId: string): void;
  (e: 'openQuickInsert'): void;
  // Audio
  (e: 'setChannelVolume', payload: { channel: AudioChannel; volume: number }): void;
  (e: 'togglePlaylist', playlistId: string): void;
  (e: 'nextPlaylistTrack', playlistId: string): void;
  (e: 'toggleDelvePlay'): void;
  (e: 'skipDelveTrack'): void;
  (e: 'toggleDelveAmbient', layerId: string): void;
  (e: 'setDelveAmbientVol', payload: { layerId: string; volume: number }): void;
}>();

const TABS: Array<{ id: SidebarTabId; icon: string; title: string }> = [
  { id: 'chat', icon: 'message-square', title: 'Чат и броски' },
  { id: 'combat', icon: 'swords', title: 'Трекер боя' },
  { id: 'journals', icon: 'scroll-text', title: 'Журналы' },
  { id: 'tables', icon: 'dices', title: 'Таблицы бросков' },
  { id: 'cards', icon: 'layers', title: 'Колоды карт' },
  { id: 'compendiums', icon: 'library', title: 'Компендиумы и папки' },
  { id: 'audio', icon: 'music', title: 'Аудио и Комната Delve' },
];

// --- Virtualized Chat State ---
const chatInput = ref('');
const chatScrollTop = ref(0);
const CHAT_ROW_ESTIMATE = 78;
const CHAT_VIEWPORT_HEIGHT = 480;
const CHAT_OVERSCAN = 8;

const virtualChat = computed(() => {
  const total = props.messages.length;
  const start = Math.max(0, Math.floor(chatScrollTop.value / CHAT_ROW_ESTIMATE) - CHAT_OVERSCAN);
  const visibleCount = Math.ceil(CHAT_VIEWPORT_HEIGHT / CHAT_ROW_ESTIMATE) + CHAT_OVERSCAN * 2;
  const end = Math.min(total, start + visibleCount);
  return {
    items: props.messages.slice(start, end),
    topSpacer: start * CHAT_ROW_ESTIMATE,
    bottomSpacer: Math.max(0, (total - end) * CHAT_ROW_ESTIMATE),
  };
});

function onChatScroll(ev: Event): void {
  const el = ev.target as HTMLElement;
  chatScrollTop.value = el.scrollTop;
}

function submitChat(): void {
  const text = chatInput.value.trim();
  if (!text) return;
  emit('sendChat', text);
  chatInput.value = '';
}

function getRollTotal(msg: ChatMessageDocument): number | null {
  const first = msg.rolls[0];
  if (!first) return null;
  const val = Number(first['total']);
  return Number.isFinite(val) ? val : null;
}

// --- Journal Local Selection ---
const selectedJournalId = ref<string>('');
const selectedPageId = ref<string>('');
const newJournalName = ref('');
const journalEditMode = ref(false);
const journalDraftHtml = ref('');

const activeJournal = computed(() => {
  if (props.journals.length === 0) return null;
  return props.journals.find((j) => j.id === selectedJournalId.value) ?? props.journals[0]!;
});

const activeJournalToc = computed(() =>
  activeJournal.value ? buildJournalToc(activeJournal.value) : [],
);

const activePage = computed(() => {
  const j = activeJournal.value;
  if (!j || j.pages.length === 0) return null;
  return j.pages.find((p) => p.id === selectedPageId.value) ?? j.pages[0]!;
});

const enrichedPageHtml = computed(() => {
  const page = activePage.value;
  if (!page || page.type !== 'text') return '';
  const urls = props.delveImageUrls ?? {};
  return resolveDelveImages(
    enrichJournalHtml(page.content, {
      viewer: { id: props.viewerUserId, role: props.isGm ? 4 : 1 },
    }).html,
    (id) => urls[id] ?? null,
  );
});

function startEditPage(): void {
  if (!activePage.value || activePage.value.type !== 'text') return;
  journalDraftHtml.value = activePage.value.content;
  journalEditMode.value = true;
}

function insertSecretSnippet(): void {
  journalDraftHtml.value += '\n<section class="secret">Секрет мастера: скрыто от игроков</section>';
}

function saveEditPage(): void {
  if (!activeJournal.value || !activePage.value) return;
  emit('updateJournalPage', {
    entryId: activeJournal.value.id,
    pageId: activePage.value.id,
    content: journalDraftHtml.value,
  });
  journalEditMode.value = false;
}

function onEnrichedClick(ev: MouseEvent): void {
  const target = ev.target as HTMLElement | null;
  if (!target) return;
  const formula = target.getAttribute('data-formula') ?? target.getAttribute('data-damage');
  if (formula) {
    emit('inlineRoll', formula);
    return;
  }
  const check = target.getAttribute('data-check');
  if (check) {
    emit('inlineRoll', '1d20');
  }
}

// --- Cards Helpers ---
const decks = computed(() => props.cardStacks.filter((s) => s.type === 'deck'));
const hands = computed(() => props.cardStacks.filter((s) => s.type === 'hand'));
const piles = computed(() => props.cardStacks.filter((s) => s.type === 'pile'));
</script>

<template>
  <aside class="right-sidebar" :class="{ collapsed }">
    <div class="tab-rail">
      <button
        class="rail-btn"
        :title="collapsed ? 'Развернуть панель' : 'Свернуть панель'"
        @click="emit('toggleCollapse')"
      >
        <DuiIcon :name="collapsed ? 'chevron-left' : 'chevron-right'" :size="16" />
      </button>
      <button
        v-for="tab in TABS"
        :key="tab.id"
        class="rail-btn"
        :class="{ active: !collapsed && activeTab === tab.id }"
        :title="tab.title"
        @click="
          if (collapsed) emit('toggleCollapse');
          emit('changeTab', tab.id);
        "
      >
        <DuiIcon :name="tab.icon" :size="20" />
      </button>
    </div>

    <div v-if="!collapsed" class="panel-content">
      <!-- CHAT TAB -->
      <section v-if="activeTab === 'chat'" class="pane chat-pane">
        <header class="pane-head">
          <strong>Чат и Кости</strong>
          <div class="head-actions">
            <button class="mini-btn" title="Экспорт лога (.md)" @click="emit('exportChat')">
              Экспорт
            </button>
            <button class="mini-btn" title="Очистить чат" @click="emit('clearChat')">
              Очистить
            </button>
          </div>
        </header>

        <div class="chat-feed" @scroll="onChatScroll">
          <div :style="{ height: `${virtualChat.topSpacer}px` }" />
          <article
            v-for="msg in virtualChat.items"
            :key="msg.id"
            class="chat-card"
            :class="[msg.style, { blind: msg.blindRedacted, whisper: msg.whisper.length > 0 }]"
          >
            <div class="card-meta">
              <strong>{{ msg.speaker.alias || 'Игрок' }}</strong>
              <span class="mode-tag">{{ msg.rollMode }}</span>
            </div>
            <div v-if="msg.flavor" class="card-flavor">{{ msg.flavor }}</div>
            <div v-if="msg.blindRedacted" class="card-body muted">
              <DuiIcon name="lock" :size="14" /> Слепой бросок отправлен мастеру
            </div>
            <div v-else class="card-body">{{ msg.content }}</div>

            <details v-if="msg.rolls.length > 0 && !msg.blindRedacted" class="roll-details">
              <summary>
                <DuiIcon name="dices" :size="14" /> {{ String(msg.rolls[0]?.['formula'] ?? '') }} =
                <strong>{{ getRollTotal(msg) }}</strong>
              </summary>
              <div class="roll-breakdown">
                {{ String(msg.rolls[0]?.['breakdown'] ?? '') }}
              </div>
            </details>

            <div v-if="getRollTotal(msg) !== null && !msg.blindRedacted" class="card-actions">
              <button
                class="chip-btn"
                @click="
                  emit('chatAction', {
                    messageId: msg.id,
                    action: 'applyDamage',
                    amount: getRollTotal(msg) ?? 0,
                  })
                "
              >
                −Урон
              </button>
              <button
                class="chip-btn"
                @click="
                  emit('chatAction', {
                    messageId: msg.id,
                    action: 'applyHalfDamage',
                    amount: Math.floor((getRollTotal(msg) ?? 0) / 2),
                  })
                "
              >
                ½
              </button>
              <button
                class="chip-btn"
                @click="
                  emit('chatAction', {
                    messageId: msg.id,
                    action: 'applyDoubleDamage',
                    amount: (getRollTotal(msg) ?? 0) * 2,
                  })
                "
              >
                ×2
              </button>
              <button
                class="chip-btn"
                @click="
                  emit('chatAction', {
                    messageId: msg.id,
                    action: 'applyHealing',
                    amount: getRollTotal(msg) ?? 0,
                  })
                "
              >
                +Леч
              </button>
            </div>
          </article>
          <div :style="{ height: `${virtualChat.bottomSpacer}px` }" />
        </div>

        <footer class="chat-composer">
          <select
            :value="rollMode"
            @change="emit('changeRollMode', ($event.target as HTMLSelectElement).value as RollMode)"
          >
            <option value="public">Общий бросок</option>
            <option value="gmroll">Только мастеру</option>
            <option value="blindroll">Слепой бросок</option>
            <option value="selfroll">Только себе</option>
          </select>
          <div class="input-row">
            <input
              v-model="chatInput"
              type="text"
              placeholder="/r 1d20+7, /ic, /w Мастер, [[/r 2d6]]..."
              @keydown.enter="submitChat"
            />
            <button class="primary-mini" @click="submitChat">Отпр.</button>
          </div>
        </footer>
      </section>

      <!-- COMBAT TRACKER TAB -->
      <section v-else-if="activeTab === 'combat'" class="pane">
        <header class="pane-head">
          <strong>Трекер боя</strong>
          <button class="mini-btn" @click="emit('createCombat')">+ Бой</button>
        </header>

        <div v-if="combats.length > 1" class="sub-row">
          <select
            :value="activeCombat?.id"
            @change="emit('selectCombat', ($event.target as HTMLSelectElement).value)"
          >
            <option v-for="(c, i) in combats" :key="c.id" :value="c.id">
              Столкновение #{{ i + 1 }} (Раунд {{ c.round }})
            </option>
          </select>
        </div>

        <template v-if="activeCombat">
          <div class="btn-row">
            <button class="mini-btn" @click="emit('rollInit', 'all')">
              <DuiIcon name="dices" :size="14" /> Все
            </button>
            <button class="mini-btn" @click="emit('rollInit', 'npcs')">
              <DuiIcon name="dices" :size="14" /> NPC
            </button>
            <button class="mini-btn" @click="emit('rollInit', 'pcs')">
              <DuiIcon name="dices" :size="14" /> Игроки
            </button>
          </div>

          <ul class="list-box">
            <li
              v-for="(c, idx) in activeCombat.combatants"
              v-show="isGm || !c.hidden"
              :key="c.id"
              class="combatant-row"
              :class="{
                active: activeCombat.started && activeCombat.turn === idx,
                defeated: c.defeated,
                delayed: c.delayed,
              }"
            >
              <div class="c-info">
                <span class="init-badge">{{ c.initiative ?? '—' }}</span>
                <div>
                  <strong>{{ c.name }}</strong>
                  <span class="sub-tag">
                    {{ c.isNpc ? 'NPC' : 'PC' }}
                    <template v-if="c.delayed"> · Отложен</template>
                    <template v-if="c.hidden"> · Скрыт</template>
                  </span>
                </div>
              </div>
              <div class="c-actions">
                <button
                  v-if="c.delayed"
                  class="icon-btn"
                  title="Вернуть в текущий ход"
                  @click="emit('resumeTurn', c.id)"
                >
                  ↩
                </button>
                <button
                  v-else
                  class="icon-btn"
                  title="Отложить ход (Delay)"
                  @click="emit('delayTurn', c.id)"
                >
                  <DuiIcon name="hourglass" :size="16" />
                </button>
                <button
                  v-if="idx > 0"
                  class="icon-btn"
                  title="Выше"
                  @click="emit('moveCombatant', { id: c.id, toIndex: idx - 1 })"
                >
                  <DuiIcon name="arrow-up" :size="16" />
                </button>
                <button
                  v-if="idx < activeCombat.combatants.length - 1"
                  class="icon-btn"
                  title="Ниже"
                  @click="emit('moveCombatant', { id: c.id, toIndex: idx + 1 })"
                >
                  <DuiIcon name="arrow-down" :size="16" />
                </button>
                <button
                  v-if="isGm"
                  class="icon-btn"
                  title="Скрыть/показать"
                  @click="emit('toggleCombatantHidden', c.id)"
                >
                  <DuiIcon name="eye" :size="16" />
                </button>
                <button
                  class="icon-btn"
                  title="Повержен"
                  @click="emit('toggleCombatantDefeated', c.id)"
                >
                  <DuiIcon name="skull" :size="16" />
                </button>
              </div>
            </li>
          </ul>

          <div class="btn-row">
            <button
              v-if="!activeCombat.started"
              class="primary-mini full"
              @click="emit('startCombat')"
            >
              Начать бой
            </button>
            <template v-else>
              <button class="mini-btn" @click="emit('prevTurn')">
                <DuiIcon name="chevron-left" :size="14" /> Пред.
              </button>
              <button class="primary-mini" @click="emit('nextTurn')">
                След. ход <DuiIcon name="chevron-right" :size="14" />
              </button>
              <button class="mini-btn" @click="emit('endCombat')">Стоп</button>
            </template>
          </div>
        </template>
      </section>

      <!-- JOURNALS TAB -->
      <section v-else-if="activeTab === 'journals'" class="pane">
        <header class="pane-head">
          <strong>Журналы (TipTap / Delve)</strong>
          <button
            v-if="activeJournal"
            class="mini-btn"
            title="Открыть в отдельном окне"
            @click="emit('popoutJournal', activeJournal.id)"
          >
            ⧉ Окно
          </button>
        </header>

        <div class="input-row">
          <input v-model="newJournalName" type="text" placeholder="Новый журнал..." />
          <button
            class="mini-btn"
            @click="
              if (newJournalName.trim()) {
                emit('createJournal', newJournalName.trim());
                newJournalName = '';
              }
            "
          >
            +
          </button>
        </div>

        <select
          v-if="journals.length > 0"
          :value="activeJournal?.id"
          @change="
            selectedJournalId = ($event.target as HTMLSelectElement).value;
            selectedPageId = '';
            journalEditMode = false;
          "
        >
          <option v-for="j in journals" :key="j.id" :value="j.id">{{ j.name }}</option>
        </select>

        <template v-if="activeJournal">
          <div class="toc-list">
            <button
              v-for="item in activeJournalToc"
              :key="item.pageId"
              class="toc-item"
              :class="{ active: activePage?.id === item.pageId }"
              :style="{ paddingLeft: `${(item.level - 1) * 10 + 6}px` }"
              @click="
                selectedPageId = item.pageId;
                journalEditMode = false;
              "
            >
              {{ item.name }}
            </button>
            <button
              class="mini-btn"
              @click="emit('addJournalPage', { entryId: activeJournal.id, name: 'Новая страница' })"
            >
              + Стр.
            </button>
          </div>

          <div class="btn-row">
            <button
              v-if="isGm"
              class="primary-mini"
              @click="
                emit('showJournalToPlayers', {
                  entryId: activeJournal.id,
                  pageId: activePage?.id ?? null,
                })
              "
            >
              <DuiIcon name="eye" :size="14" /> Показать игрокам
            </button>
            <button
              v-if="!journalEditMode && activePage?.type === 'text'"
              class="mini-btn"
              @click="startEditPage"
            >
              Редактировать
            </button>
            <template v-else-if="journalEditMode">
              <button class="mini-btn" @click="insertSecretSnippet">+ Секрет ГМ</button>
              <button class="primary-mini" @click="saveEditPage">Сохранить</button>
            </template>
          </div>

          <textarea
            v-if="journalEditMode"
            v-model="journalDraftHtml"
            rows="8"
            class="journal-editor"
          />
          <div v-else class="journal-viewer" @click="onEnrichedClick" v-html="enrichedPageHtml" />
        </template>
      </section>

      <!-- ROLL TABLES TAB -->
      <section v-else-if="activeTab === 'tables'" class="pane">
        <header class="pane-head">
          <strong>Таблицы бросков</strong>
        </header>
        <div v-for="t in tables" :key="t.id" class="card-block">
          <div class="block-head">
            <strong>{{ t.name }}</strong>
            <span class="sub-tag"
              >{{ t.formula }} · {{ t.replacement ? 'С повт.' : 'Без повт.' }}</span
            >
          </div>
          <ul class="compact-list">
            <li v-for="r in t.results" :key="r.id" :class="{ drawn: r.drawn }">
              <span>{{ r.range[0] }}–{{ r.range[1] }}</span>
              <span>{{ r.text }}</span>
            </li>
          </ul>
          <div class="btn-row">
            <button class="primary-mini" @click="emit('rollTable', t.id)">
              <DuiIcon name="dices" :size="14" /> Бросить
            </button>
            <button v-if="!t.replacement" class="mini-btn" @click="emit('resetTable', t.id)">
              Сбросить
            </button>
          </div>
        </div>
      </section>

      <!-- CARDS TAB -->
      <section v-else-if="activeTab === 'cards'" class="pane">
        <header class="pane-head">
          <strong>Колоды, Руки и Сброс</strong>
        </header>
        <div class="btn-row">
          <button class="mini-btn" @click="emit('createPresetDeck', 'hero-points')">
            + Героизм
          </button>
          <button class="mini-btn" @click="emit('createPresetDeck', 'crit-fumble')">+ Криты</button>
          <button class="mini-btn" @click="emit('createPresetDeck', 'harrow')">+ Harrow 54</button>
        </div>

        <div v-for="deck in decks" :key="deck.id" class="card-block">
          <div class="block-head">
            <strong><DuiIcon name="layers" :size="14" /> {{ deck.name }}</strong>
            <span class="sub-tag">
              Осталось: {{ deck.cards.filter((c) => !c.drawn).length }} / {{ deck.cards.length }}
            </span>
          </div>
          <div class="btn-row">
            <button class="mini-btn" @click="emit('shuffleDeck', deck.id)">Перемешать</button>
            <button
              v-if="hands[0]"
              class="primary-mini"
              @click="emit('dealCard', { fromId: deck.id, toId: hands[0].id })"
            >
              Раздать в руку
            </button>
            <button class="mini-btn" @click="emit('recallDeck', deck.id)">Собрать</button>
          </div>
        </div>

        <div v-for="hand in hands" :key="hand.id" class="card-block">
          <div class="block-head">
            <strong><DuiIcon name="hand" :size="14" /> {{ hand.name }}</strong>
            <span class="sub-tag">{{ hand.cards.length }} карт</span>
          </div>
          <ul class="compact-list">
            <li v-for="card in hand.cards" :key="card.id">
              <span>{{ card.face === null ? 'Рубашкой вверх' : card.name }}</span>
              <span class="inline-btns">
                <button
                  class="icon-btn"
                  title="Перевернуть"
                  @click="emit('flipCard', { stackId: hand.id, cardId: card.id })"
                >
                  <DuiIcon name="refresh-cw" :size="16" />
                </button>
                <button
                  v-if="piles[0]"
                  class="icon-btn"
                  title="Сыграть в сброс"
                  @click="emit('playCard', { fromId: hand.id, toId: piles[0].id, cardId: card.id })"
                >
                  <DuiIcon name="play" :size="16" />
                </button>
              </span>
            </li>
          </ul>
        </div>

        <div v-for="pile in piles" :key="pile.id" class="card-block">
          <div class="block-head">
            <strong><DuiIcon name="folder" :size="14" /> {{ pile.name }}</strong>
            <span class="sub-tag">{{ pile.cards.length }} в сбросе</span>
          </div>
        </div>
      </section>

      <!-- COMPENDIUMS & FOLDERS TAB -->
      <section v-else-if="activeTab === 'compendiums'" class="pane">
        <header class="pane-head">
          <strong>Компендиумы и Папки</strong>
          <button class="primary-mini" @click="emit('openQuickInsert')">
            <DuiIcon name="search" :size="14" /> Ctrl+K
          </button>
        </header>

        <div class="card-block">
          <strong>Папки мира ({{ folders.length }})</strong>
          <ul class="compact-list">
            <li v-for="f in folders" :key="f.id">
              <span>
                <span class="folder-dot" :style="{ background: f.color ?? '#c9b07a' }" />
                {{ f.name }}
              </span>
              <span class="sub-tag">{{ f.type }}</span>
            </li>
          </ul>
        </div>

        <div class="card-block">
          <strong>Компендиумы ({{ packs.length }})</strong>
          <ul class="compact-list">
            <li v-for="p in packs" :key="p.id">
              <span>{{ p.label }} ({{ p.entryCount }})</span>
              <button class="icon-btn" @click="emit('togglePackLock', p.id)">
                <DuiIcon :name="p.locked ? 'lock' : 'lock-open'" :size="16" />
              </button>
            </li>
          </ul>
        </div>
      </section>

      <!-- AUDIO & DELVE MUSIC ROOM TAB -->
      <section v-else-if="activeTab === 'audio'" class="pane">
        <header class="pane-head">
          <strong>Аудио и Комната Delve</strong>
        </header>

        <div class="card-block">
          <strong>Микшер каналов</strong>
          <label class="slider-row">
            <span>Музыка</span>
            <input
              type="range"
              min="0"
              max="100"
              :value="Math.round(mixer.channels.music.volume * 100)"
              @input="
                emit('setChannelVolume', {
                  channel: 'music',
                  volume: Number(($event.target as HTMLInputElement).value) / 100,
                })
              "
            />
          </label>
          <label class="slider-row">
            <span>Окружение</span>
            <input
              type="range"
              min="0"
              max="100"
              :value="Math.round(mixer.channels.environment.volume * 100)"
              @input="
                emit('setChannelVolume', {
                  channel: 'environment',
                  volume: Number(($event.target as HTMLInputElement).value) / 100,
                })
              "
            />
          </label>
          <label class="slider-row">
            <span>SFX</span>
            <input
              type="range"
              min="0"
              max="100"
              :value="Math.round(mixer.channels.interface.volume * 100)"
              @input="
                emit('setChannelVolume', {
                  channel: 'interface',
                  volume: Number(($event.target as HTMLInputElement).value) / 100,
                })
              "
            />
          </label>
        </div>

        <!-- NATIVE DELVE MUSIC ROOM -->
        <div class="card-block delve-room">
          <div class="block-head">
            <strong><DuiIcon name="music" :size="14" /> Музыкальная комната Delve</strong>
            <span class="sub-tag">{{ delveRoom.connected ? 'Синхронизирована' : 'Офлайн' }}</span>
          </div>
          <div v-if="delveRoom.currentTrack" class="track-now">
            <div>
              <strong>{{ delveRoom.currentTrack.title }}</strong>
              <div class="sub-tag">
                {{ delveRoom.roomName }} · YouTube ID: {{ delveRoom.currentTrack.videoId }}
              </div>
            </div>
            <div class="btn-row">
              <button class="primary-mini" @click="emit('toggleDelvePlay')">
                <DuiIcon :name="delveRoom.playing ? 'pause' : 'play'" :size="14" />
                {{ delveRoom.playing ? 'Пауза' : 'Играть' }}
              </button>
              <button class="mini-btn" @click="emit('skipDelveTrack')">
                <DuiIcon name="skip-forward" :size="14" /> Далее
              </button>
            </div>
          </div>

          <div class="ambient-layers">
            <span class="sub-tag">Фоновые слои комнаты:</span>
            <div v-for="layer in delveRoom.ambientLayers" :key="layer.id" class="layer-row">
              <button
                class="mini-btn"
                :class="{ active: layer.enabled }"
                @click="emit('toggleDelveAmbient', layer.id)"
              >
                <DuiIcon :name="layer.icon" :size="14" /> {{ layer.name }}
              </button>
              <input
                type="range"
                min="0"
                max="100"
                :value="Math.round(layer.volume * 100)"
                @input="
                  emit('setDelveAmbientVol', {
                    layerId: layer.id,
                    volume: Number(($event.target as HTMLInputElement).value) / 100,
                  })
                "
              />
            </div>
          </div>
        </div>

        <div v-for="pl in playlists" :key="pl.id" class="card-block">
          <div class="block-head">
            <strong>{{ pl.name }}</strong>
            <span class="sub-tag">{{ pl.playing ? 'Играет' : 'Стоп' }}</span>
          </div>
          <div class="btn-row">
            <button class="mini-btn" @click="emit('togglePlaylist', pl.id)">
              <DuiIcon :name="pl.playing ? 'square' : 'play'" :size="14" />
              {{ pl.playing ? 'Стоп' : 'Пуск' }}
            </button>
            <button class="mini-btn" @click="emit('nextPlaylistTrack', pl.id)">
              <DuiIcon name="skip-forward" :size="14" /> Трек
            </button>
          </div>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.right-sidebar {
  display: flex;
  flex-direction: row-reverse;
  width: 345px;
  background: var(--delve-surface);
  border-left: 1px solid var(--delve-border);
  color: var(--delve-text);
  z-index: 15;
  flex-shrink: 0;
}

.right-sidebar.collapsed {
  width: 40px;
}

.tab-rail {
  width: 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.3rem;
  padding: 0.45rem 0.25rem;
  border-left: 1px solid var(--delve-border);
  background: var(--delve-bg);
}

.rail-btn {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--delve-text-muted);
  cursor: pointer;
  font-size: 0.88rem;
}

.rail-btn:hover,
.rail-btn.active {
  border-color: var(--delve-accent);
  background: var(--delve-surface-elevated);
  color: var(--delve-accent);
}

.panel-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  padding: 0.65rem 0.72rem;
  overflow-y: auto;
  font-size: 0.78rem;
}

.pane-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--delve-accent);
  padding-bottom: 0.35rem;
  border-bottom: 1px solid var(--delve-border);
}

.head-actions,
.btn-row,
.input-row,
.inline-btns {
  display: flex;
  gap: 0.32rem;
  align-items: center;
}

.btn-row {
  flex-wrap: wrap;
}

.chat-feed {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding-right: 0.15rem;
}

.chat-card {
  padding: 0.45rem 0.55rem;
  border-radius: 8px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
}

.chat-card.roll {
  border-left: 3px solid var(--delve-accent);
}

.chat-card.whisper,
.chat-card.blind {
  border-left: 3px solid #9d7cd8;
}

.card-meta {
  display: flex;
  justify-content: space-between;
  font-size: 0.74rem;
  margin-bottom: 0.2rem;
}

.mode-tag,
.sub-tag {
  font-size: 0.68rem;
  color: var(--delve-text-muted);
}

.card-flavor {
  font-style: italic;
  color: var(--delve-accent);
  font-size: 0.74rem;
}

.card-body {
  line-height: 1.35;
}

.muted {
  color: var(--delve-text-muted);
}

.roll-details {
  margin-top: 0.28rem;
  padding: 0.25rem 0.4rem;
  border-radius: 6px;
  background: var(--delve-bg);
  font-size: 0.75rem;
}

.roll-breakdown {
  margin-top: 0.22rem;
  color: var(--delve-text-muted);
  font-family: monospace;
  font-size: 0.7rem;
}

.card-actions {
  display: flex;
  gap: 0.25rem;
  margin-top: 0.35rem;
}

.chip-btn,
.mini-btn,
.primary-mini,
.icon-btn {
  border-radius: 6px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.7rem;
  padding: 0.18rem 0.42rem;
  cursor: pointer;
}

.primary-mini {
  background: var(--delve-accent);
  color: #1c1c1e;
  border-color: var(--delve-accent);
  font-weight: 600;
}

.primary-mini.full {
  width: 100%;
  padding: 0.35rem;
}

.mini-btn.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.chat-composer {
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
  padding-top: 0.4rem;
  border-top: 1px solid var(--delve-border);
}

input[type='text'],
select,
textarea {
  width: 100%;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 6px;
  padding: 0.32rem 0.48rem;
  font-size: 0.76rem;
}

.list-box,
.compact-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.combatant-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.4rem 0.45rem;
  border-radius: 7px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
}

.combatant-row.active {
  border-color: var(--delve-accent);
  background: rgba(201, 176, 122, 0.14);
}

.combatant-row.defeated {
  opacity: 0.48;
}

.c-info {
  display: flex;
  align-items: center;
  gap: 0.45rem;
}

.c-info strong {
  display: block;
}

.init-badge {
  min-width: 24px;
  text-align: center;
  font-weight: 700;
  color: var(--delve-accent);
}

.c-actions {
  display: inline-flex;
  gap: 0.16rem;
}

.toc-list {
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
}

.toc-item {
  text-align: left;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 5px;
  padding: 0.24rem 0.45rem;
  font-size: 0.74rem;
  cursor: pointer;
}

.toc-item.active {
  border-color: var(--delve-accent);
  color: var(--delve-accent);
}

.journal-viewer {
  padding: 0.55rem;
  border-radius: 7px;
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  line-height: 1.45;
}

.journal-viewer :deep(section.secret) {
  margin-top: 0.4rem;
  padding: 0.35rem 0.5rem;
  border-left: 3px solid #d97757;
  background: rgba(217, 119, 87, 0.12);
}

.journal-viewer :deep(.delve-inline-roll),
.journal-viewer :deep(.delve-check-btn),
.journal-viewer :deep(.delve-damage-btn) {
  background: rgba(201, 176, 122, 0.18);
  border: 1px solid var(--delve-accent);
  color: var(--delve-accent);
  border-radius: 5px;
  padding: 0.08rem 0.35rem;
  font-size: 0.72rem;
  cursor: pointer;
}

.card-block {
  padding: 0.55rem;
  border-radius: 8px;
  background: var(--delve-surface-elevated);
  border: 1px solid var(--delve-border);
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.block-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.4rem;
}

.compact-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.4rem;
  padding: 0.2rem 0;
  border-bottom: 1px dashed var(--delve-border);
}

.compact-list li.drawn {
  opacity: 0.45;
  text-decoration: line-through;
}

.folder-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 0.35rem;
}

.slider-row,
.layer-row {
  display: grid;
  grid-template-columns: 1fr 90px;
  align-items: center;
  gap: 0.4rem;
}

.delve-room {
  border-color: color-mix(in srgb, var(--delve-accent) 60%, var(--delve-border));
}

.ambient-layers {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
</style>
