<script setup lang="ts">
import { computed, ref } from 'vue';
import type {
  ActorDocument,
  AudioChannel,
  AudioChannelState,
  CardsDocument,
  ChatMessageDocument,
  CombatDocument,
  CompendiumPackDocument,
  DelveMusicRoomState,
  FolderDocument,
  ItemDocument,
  JournalEntryDocument,
  MacroDocument,
  PlaylistDocument,
  RollMode,
  RollTableDocument,
  SceneDocument,
} from '@delve/shared';
import type {
  InstalledPluginRecord,
  SidebarTabRegistration,
  SystemToolRegistration,
} from '@delve/sdk';
import { DuiButton, DuiIcon, DuiIconButton, useI18n, vTooltip } from '@delve/ui';
import type { DelveDragPayload } from '../../state/dragDrop';
import type { DirectoryItem } from './directoryTypes';
import DocumentDirectory from './DocumentDirectory.vue';
import ChatTab from './ChatTab.vue';
import type { ChatCardAction, ChatCardContext, ChatMessageCommand, DamageOutcome } from './chat/chatContext';
import CombatTab from './CombatTab.vue';
import CompendiumsTab from './CompendiumsTab.vue';
import PlaylistsTab from './PlaylistsTab.vue';
import SettingsSidebarTab from './SettingsSidebarTab.vue';
import TablesTab from './TablesTab.vue';
import CardsTab from './CardsTab.vue';
import type { QuickRoll } from '../../state/chatDice';
import { portraitFor } from '../../state/portraits';

export type CoreSidebarTabId =
  | 'chat'
  | 'combat'
  | 'scenes'
  | 'actors'
  | 'items'
  | 'journals'
  | 'compendiums'
  | 'playlists'
  | 'macros'
  | 'settings';

export type GameSidebarTabId = CoreSidebarTabId | string;
export type DirectoryDocKind = 'Scene' | 'Actor' | 'Item' | 'JournalEntry' | 'Playlist' | 'Macro';

export type SidebarCombatAction =
  | { type: 'create' }
  | { type: 'select'; id: string }
  | { type: 'roll-init'; target: 'all' | 'npcs' | { id: string } }
  | { type: 'reset-init' }
  | { type: 'start' }
  | { type: 'next-turn' }
  | { type: 'prev-turn' }
  | { type: 'end' }
  | { type: 'delay'; combatantId: string }
  | { type: 'resume'; combatantId: string }
  | { type: 'move'; id: string; toIndex: number }
  | { type: 'toggle-hidden'; id: string }
  | { type: 'toggle-name'; id: string }
  | { type: 'toggle-defeated'; id: string };

export type SidebarDocAction =
  | { type: 'open'; kind: DirectoryDocKind; id: string }
  | { type: 'primary'; kind: DirectoryDocKind; id: string }
  | { type: 'create'; kind: DirectoryDocKind; folderId: string | null }
  | { type: 'duplicate'; kind: DirectoryDocKind; id: string }
  | { type: 'delete'; kind: DirectoryDocKind; id: string }
  | { type: 'ownership'; kind: DirectoryDocKind; id: string }
  | { type: 'move'; kind: DirectoryDocKind; id: string; folderId: string | null };

export type SidebarAudioAction =
  | { type: 'set-channel-volume'; channel: AudioChannel; volume: number }
  | { type: 'toggle-playlist'; id: string }
  | { type: 'next-track'; id: string }
  | { type: 'toggle-delve-play' }
  | { type: 'skip-delve-track' }
  | { type: 'toggle-delve-ambient'; layerId: string }
  | { type: 'set-delve-ambient-vol'; layerId: string; volume: number };

export type SidebarFolderAction =
  | {
      type: 'create';
      folderType: FolderDocument['type'];
      name: string;
      parentId: string | null;
      color: string;
    }
  | { type: 'update'; id: string; name?: string; color?: string }
  | { type: 'delete'; id: string };

export type SidebarModuleAction =
  | { type: 'create-table' }
  | { type: 'roll-table'; id: string }
  | { type: 'reset-table'; id: string }
  | { type: 'create-preset-deck'; preset: 'hero-points' | 'crit-fumble' | 'harrow' }
  | { type: 'shuffle-deck'; id: string }
  | { type: 'deal-card'; fromId: string; toId: string }
  | { type: 'play-card'; fromId: string; toId: string; cardId: string }
  | { type: 'flip-card'; stackId: string; cardId: string }
  | { type: 'recall-deck'; id: string };

export type SidebarSettingsModal =
  'settings' | 'game-menu' | 'invite' | 'delve' | 'modules' | 'rule-builder';

interface TabDef {
  id: string;
  icon: string;
  label: string;
}

const props = defineProps<{
  collapsed: boolean;
  activeTab: GameSidebarTabId;
  /** When true, hides the icon tab strip so the tab renders standalone inside a Pop-out DuiWindow. */
  popoutMode?: boolean;
  /** Optional SDK entity icon resolver so world Item thumbnails show official color icons. */
  resolveEntityIcon?: (img: string | null | undefined, category?: string) => string | null;
  chatContext: ChatCardContext;
  /** `null` = the user does not want the panel of dice. */
  quickRolls?: readonly QuickRoll[] | null;
  isGm: boolean;
  coreVersion: string;
  // Chat
  messages: readonly ChatMessageDocument[];
  rollMode: RollMode;
  // Combat
  combats: readonly CombatDocument[];
  nameVisibility?: Readonly<Record<string, boolean>> | null;
  activeCombat: CombatDocument | null;
  // Documents
  scenes: readonly SceneDocument[];
  activeSceneId: string;
  actors: readonly ActorDocument[];
  items: readonly ItemDocument[];
  journals: readonly JournalEntryDocument[];
  playlists: readonly PlaylistDocument[];
  macros: readonly MacroDocument[];
  folders: readonly FolderDocument[];
  packs: readonly CompendiumPackDocument[];
  // Optional built-in module data
  tables: readonly RollTableDocument[];
  cardStacks: readonly CardsDocument[];
  // Audio & Delve Room
  mixer: {
    masterVolume: number;
    masterMuted: boolean;
    channels: Record<AudioChannel, AudioChannelState>;
  };
  delveRoom: DelveMusicRoomState;
  // SDK dynamic tabs & modules
  sdkTabs: readonly SidebarTabRegistration[];
  installedModules: readonly InstalledPluginRecord[];
  enabledModuleIds: readonly string[];
  hasRuleBuilder: boolean;
  hasCharacterBuilder?: boolean;
  systemTools?: readonly SystemToolRegistration[];
  /** Display name of a document subtype registered by the game system (`npc` -> NPC). */
  documentTypeLabel?: (kind: 'Actor' | 'Item', type: string) => string;
  getModuleDisplayName: (id: string, fallback: string) => string;
  getModuleDescription: (id: string, fallback: string) => string;
}>();

const emit = defineEmits<{
  'toggle-collapse': [];
  'change-tab': [tab: GameSidebarTabId];
  'popout-tab': [payload: { id: GameSidebarTabId; label: string; icon: string }];
  // Chat
  'change-roll-mode': [mode: RollMode];
  'send-chat': [text: string, giveBack: () => void];
  'roll-die': [faces: number, blind: boolean];
  'quick-roll': [index: number];
  'message-command': [messageId: string, command: ChatMessageCommand];
  'roll-damage': [messageId: string, outcome?: DamageOutcome];
  'chat-action': [action: ChatCardAction];
  'export-chat': [];
  'clear-chat': [];
  // Grouped domain actions
  'combat-action': [action: SidebarCombatAction];
  'doc-action': [action: SidebarDocAction];
  'drop-item-on-actor': [payload: { targetId: string; drag: DelveDragPayload }];
  'folder-action': [action: SidebarFolderAction];
  // Compendiums
  'open-compendium-pack': [pack: CompendiumPackDocument];
  'open-compendium-browser': [];
  'open-character-builder': [];
  'open-system-tool': [toolId: string];
  'open-quick-search': [];
  'toggle-pack-lock': [packId: string];
  // Audio & Delve Music Room
  'audio-action': [action: SidebarAudioAction];
  // Settings & Modules
  'open-settings-modal': [modal: SidebarSettingsModal];
  'toggle-module': [payload: { id: string; enable: boolean }];
  // Built-in optional modules (Tables & Cards)
  'module-action': [action: SidebarModuleAction];
}>();

const { t, locale } = useI18n();

const chatTabRef = ref<InstanceType<typeof ChatTab> | null>(null);
defineExpose({ focusChat: () => chatTabRef.value?.focusInput() });

const visibleSystemTools = computed(() =>
  (props.systemTools ?? []).filter((tool) => props.isGm || !tool.gmOnly),
);

function systemToolLabel(tool: SystemToolRegistration): string {
  return locale.value === 'en' && tool.labelEn ? tool.labelEn : tool.label;
}

/**
 * Exact canonical tab order from docs/UI_UX_SPEC.md §7:
 * Chat · Combat · Scenes · Actors · Items · Journal · Compendiums · Playlists · Macros · Settings
 * + dynamic module tabs registered via SDK (e.g. Roll Tables, Card Decks when enabled).
 */
const tabs = computed<TabDef[]>(() => {
  const core: TabDef[] = [
    { id: 'chat', icon: 'message-square', label: t('docs.tabs.chat') },
    { id: 'combat', icon: 'swords', label: t('docs.tabs.combat') },
    { id: 'scenes', icon: 'map', label: t('docs.tabs.scenes') },
    { id: 'actors', icon: 'users', label: t('docs.tabs.actors') },
    { id: 'items', icon: 'backpack', label: t('docs.tabs.items') },
    { id: 'journals', icon: 'book-open', label: t('docs.tabs.journals') },
    { id: 'compendiums', icon: 'library', label: t('docs.tabs.compendiums') },
    { id: 'playlists', icon: 'music', label: t('docs.tabs.playlists') },
    { id: 'macros', icon: 'terminal', label: t('docs.tabs.macros') },
    { id: 'settings', icon: 'settings', label: t('docs.tabs.settings') },
  ];
  const dynamic = props.sdkTabs.map((tab) => ({
    id: tab.id,
    icon: tab.icon,
    label: tab.label.includes('.') ? t(tab.label) : tab.label,
  }));
  return [...core, ...dynamic];
});

const foldersByType = (type: FolderDocument['type']) =>
  props.folders.filter((f) => f.type === type);

const sceneItems = computed<DirectoryItem[]>(() =>
  props.scenes.map((sc) => ({
    id: sc.id,
    name: sc.name,
    folder: sc.folder,
    sort: sc.sort,
    updatedAt: sc.updatedAt,
    img: sc.background.src || null,
    subtitle: `${sc.width}×${sc.height}`,
    badge: sc.id === props.activeSceneId ? t('game.topBar.activeBadge') : undefined,
    badgeTone: sc.id === props.activeSceneId ? 'success' : 'neutral',
    delveSynced: Boolean(sc.delveSync && sc.delveSync.syncDirection !== 'none'),
    active: sc.id === props.activeSceneId,
    ownership: sc.ownership,
    rawDocument: sc as unknown as Record<string, unknown>,
  })),
);

const actorItems = computed<DirectoryItem[]>(() =>
  props.actors.map((a) => ({
    id: a.id,
    name: a.name,
    folder: a.folder,
    sort: a.sort,
    updatedAt: a.updatedAt,
    img: portraitFor(a.id, a.name, a.img),
    subtitle: props.documentTypeLabel?.('Actor', a.type) ?? a.type,
    delveSynced: Boolean(a.delveSync && a.delveSync.syncDirection !== 'none'),
    ownership: a.ownership,
    rawDocument: a as unknown as Record<string, unknown>,
  })),
);

const itemItems = computed<DirectoryItem[]>(() =>
  props.items.map((it) => ({
    id: it.id,
    name: it.name,
    folder: it.folder,
    sort: it.sort,
    updatedAt: it.updatedAt,
    img: props.resolveEntityIcon?.(it.img, it.type) ?? (it.img || null),
    subtitle: props.documentTypeLabel?.('Item', it.type) ?? it.type,
    ownership: it.ownership,
    rawDocument: it as unknown as Record<string, unknown>,
  })),
);

const journalItems = computed<DirectoryItem[]>(() =>
  props.journals.map((j) => ({
    id: j.id,
    name: j.name,
    folder: j.folder,
    sort: j.sort,
    updatedAt: j.updatedAt,
    img: j.img || null,
    subtitle: `${j.pages.length}`,
    delveSynced: Boolean(j.delveSync && j.delveSync.syncDirection !== 'none'),
    ownership: j.ownership,
    rawDocument: j as unknown as Record<string, unknown>,
  })),
);

const macroItems = computed<DirectoryItem[]>(() =>
  props.macros.map((m) => ({
    id: m.id,
    name: m.name,
    folder: m.folder,
    sort: m.sort,
    updatedAt: m.updatedAt,
    img: m.img || null,
    badge: m.type,
    ownership: m.ownership,
    rawDocument: m as unknown as Record<string, unknown>,
  })),
);
</script>

<template>
  <aside
    class="game-sidebar"
    :class="{ collapsed: collapsed && !popoutMode, 'popout-mode': popoutMode }"
    data-tour="game-sidebar"
  >
    <nav v-if="!popoutMode" class="tab-strip" :aria-label="t('docs.tabs.navLabel')">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        v-tooltip="`${tab.label} (${t('docs.tabs.popoutHint')})`"
        type="button"
        class="tab-btn"
        :class="{ active: activeTab === tab.id && !collapsed }"
        :aria-label="tab.label"
        :aria-pressed="activeTab === tab.id && !collapsed"
        :data-sidebar-tab="tab.id"
        :data-tour="`game-tab-${tab.id}`"
        @click="
          if (collapsed) emit('toggle-collapse');
          emit('change-tab', tab.id);
        "
        @contextmenu.prevent="emit('popout-tab', { id: tab.id, label: tab.label, icon: tab.icon })"
      >
        <DuiIcon :name="tab.icon" :size="16" />
      </button>

      <div class="tab-spacer" />

      <DuiIconButton
        :icon="collapsed ? 'panel-right-open' : 'panel-right-close'"
        size="sm"
        :label="t('game.topBar.sidebarToggle')"
        @click="emit('toggle-collapse')"
      />
    </nav>

    <div v-if="!collapsed || popoutMode" class="tab-body">
      <ChatTab
        v-if="activeTab === 'chat'"
        ref="chatTabRef"
        :messages="messages"
        :roll-mode="rollMode"
        :quick-rolls="quickRolls"
        v-bind="chatContext"
        @roll-die="(faces, blind) => emit('roll-die', faces, blind)"
        @quick-roll="emit('quick-roll', $event)"
        @change-roll-mode="emit('change-roll-mode', $event)"
        @send-chat="(text, giveBack) => emit('send-chat', text, giveBack)"
        @message-command="(id, command) => emit('message-command', id, command)"
        @roll-damage="(id, outcome) => emit('roll-damage', id, outcome)"
        @chat-action="emit('chat-action', $event)"
        @export-chat="emit('export-chat')"
        @clear-chat="emit('clear-chat')"
      />

      <CombatTab
        v-else-if="activeTab === 'combat'"
        :combats="combats"
        :active-combat="activeCombat"
        :is-gm="isGm"
        :name-visibility="nameVisibility"
        @toggle-name="emit('combat-action', { type: 'toggle-name', id: $event })"
        @create-combat="emit('combat-action', { type: 'create' })"
        @select-combat="emit('combat-action', { type: 'select', id: $event })"
        @roll-init="emit('combat-action', { type: 'roll-init', target: $event })"
        @reset-init="emit('combat-action', { type: 'reset-init' })"
        @start-combat="emit('combat-action', { type: 'start' })"
        @next-turn="emit('combat-action', { type: 'next-turn' })"
        @prev-turn="emit('combat-action', { type: 'prev-turn' })"
        @end-combat="emit('combat-action', { type: 'end' })"
        @delay-turn="emit('combat-action', { type: 'delay', combatantId: $event })"
        @resume-turn="emit('combat-action', { type: 'resume', combatantId: $event })"
        @move-combatant="emit('combat-action', { type: 'move', ...$event })"
        @toggle-hidden="emit('combat-action', { type: 'toggle-hidden', id: $event })"
        @toggle-defeated="emit('combat-action', { type: 'toggle-defeated', id: $event })"
      />

      <DocumentDirectory
        v-else-if="activeTab === 'scenes'"
        document-kind="Scene"
        icon="map"
        :items="sceneItems"
        :folders="foldersByType('Scene')"
        :is-gm="isGm"
        :create-label="t('docs.directory.sceneCreate')"
        primary-action-icon="globe"
        :primary-action-label="t('docs.directory.activate')"
        @open="emit('doc-action', { type: 'open', kind: 'Scene', id: $event })"
        @primary-action="emit('doc-action', { type: 'primary', kind: 'Scene', id: $event })"
        @create="emit('doc-action', { type: 'create', kind: 'Scene', folderId: $event })"
        @duplicate="emit('doc-action', { type: 'duplicate', kind: 'Scene', id: $event })"
        @delete="emit('doc-action', { type: 'delete', kind: 'Scene', id: $event })"
        @ownership="emit('doc-action', { type: 'ownership', kind: 'Scene', id: $event })"
        @move-to-folder="emit('doc-action', { type: 'move', kind: 'Scene', ...$event })"
        @create-folder="emit('folder-action', { type: 'create', folderType: 'Scene', ...$event })"
        @update-folder="emit('folder-action', { type: 'update', ...$event })"
        @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
      />

      <div v-else-if="activeTab === 'actors'" class="actors-tab-wrap">
        <div
          v-if="(hasCharacterBuilder && isGm) || visibleSystemTools.length > 0"
          class="builder-bar"
        >
          <DuiButton
            v-if="hasCharacterBuilder && isGm"
            variant="primary"
            icon="wand-sparkles"
            size="sm"
            @click="emit('open-character-builder')"
          >
            {{ t('sheets.createCharacterWizard') }}
          </DuiButton>
          <DuiButton
            v-for="tool in visibleSystemTools"
            :key="tool.id"
            variant="secondary"
            :icon="tool.icon"
            size="sm"
            :data-testid="`actors-tool-${tool.id}`"
            @click="emit('open-system-tool', tool.id)"
          >
            {{ systemToolLabel(tool) }}
          </DuiButton>
        </div>
        <DocumentDirectory
          document-kind="Actor"
          icon="user"
          :items="actorItems"
          :folders="foldersByType('Actor')"
          :is-gm="isGm"
          :create-label="t('docs.directory.sceneActorCreate')"
          primary-action-icon="user-plus"
          :primary-action-label="t('game.tools.tokenPlace')"
          accept-drop-item
          @open="emit('doc-action', { type: 'open', kind: 'Actor', id: $event })"
          @primary-action="emit('doc-action', { type: 'primary', kind: 'Actor', id: $event })"
          @create="emit('doc-action', { type: 'create', kind: 'Actor', folderId: $event })"
          @duplicate="emit('doc-action', { type: 'duplicate', kind: 'Actor', id: $event })"
          @delete="emit('doc-action', { type: 'delete', kind: 'Actor', id: $event })"
          @ownership="emit('doc-action', { type: 'ownership', kind: 'Actor', id: $event })"
          @move-to-folder="emit('doc-action', { type: 'move', kind: 'Actor', ...$event })"
          @drop-item-on-doc="emit('drop-item-on-actor', $event)"
          @create-folder="emit('folder-action', { type: 'create', folderType: 'Actor', ...$event })"
          @update-folder="emit('folder-action', { type: 'update', ...$event })"
          @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
        />
      </div>

      <DocumentDirectory
        v-else-if="activeTab === 'items'"
        document-kind="Item"
        icon="backpack"
        :items="itemItems"
        :folders="foldersByType('Item')"
        :is-gm="isGm"
        :create-label="t('docs.directory.sceneItemCreate')"
        @open="emit('doc-action', { type: 'open', kind: 'Item', id: $event })"
        @create="emit('doc-action', { type: 'create', kind: 'Item', folderId: $event })"
        @duplicate="emit('doc-action', { type: 'duplicate', kind: 'Item', id: $event })"
        @delete="emit('doc-action', { type: 'delete', kind: 'Item', id: $event })"
        @ownership="emit('doc-action', { type: 'ownership', kind: 'Item', id: $event })"
        @move-to-folder="emit('doc-action', { type: 'move', kind: 'Item', ...$event })"
        @create-folder="emit('folder-action', { type: 'create', folderType: 'Item', ...$event })"
        @update-folder="emit('folder-action', { type: 'update', ...$event })"
        @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
      />

      <DocumentDirectory
        v-else-if="activeTab === 'journals'"
        document-kind="JournalEntry"
        icon="book-open"
        :items="journalItems"
        :folders="foldersByType('JournalEntry')"
        :is-gm="isGm"
        :create-label="t('docs.directory.sceneJournalCreate')"
        @open="emit('doc-action', { type: 'open', kind: 'JournalEntry', id: $event })"
        @create="emit('doc-action', { type: 'create', kind: 'JournalEntry', folderId: $event })"
        @duplicate="emit('doc-action', { type: 'duplicate', kind: 'JournalEntry', id: $event })"
        @delete="emit('doc-action', { type: 'delete', kind: 'JournalEntry', id: $event })"
        @ownership="emit('doc-action', { type: 'ownership', kind: 'JournalEntry', id: $event })"
        @move-to-folder="emit('doc-action', { type: 'move', kind: 'JournalEntry', ...$event })"
        @create-folder="
          emit('folder-action', { type: 'create', folderType: 'JournalEntry', ...$event })
        "
        @update-folder="emit('folder-action', { type: 'update', ...$event })"
        @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
      />

      <CompendiumsTab
        v-else-if="activeTab === 'compendiums'"
        :packs="packs"
        :is-gm="isGm"
        @open-pack="emit('open-compendium-pack', $event)"
        @open-browser="emit('open-compendium-browser')"
        @open-quick-search="emit('open-quick-search')"
        @toggle-lock="emit('toggle-pack-lock', $event)"
      />

      <PlaylistsTab
        v-else-if="activeTab === 'playlists'"
        :playlists="playlists"
        :folders="foldersByType('Playlist')"
        :mixer="mixer"
        :delve-room="delveRoom"
        :is-gm="isGm"
        @set-channel-volume="emit('audio-action', { type: 'set-channel-volume', ...$event })"
        @toggle-playlist="emit('audio-action', { type: 'toggle-playlist', id: $event })"
        @next-track="emit('audio-action', { type: 'next-track', id: $event })"
        @create-playlist="
          emit('doc-action', { type: 'create', kind: 'Playlist', folderId: $event })
        "
        @duplicate-playlist="
          emit('doc-action', { type: 'duplicate', kind: 'Playlist', id: $event })
        "
        @delete-playlist="emit('doc-action', { type: 'delete', kind: 'Playlist', id: $event })"
        @ownership-playlist="
          emit('doc-action', { type: 'ownership', kind: 'Playlist', id: $event })
        "
        @move-playlist="emit('doc-action', { type: 'move', kind: 'Playlist', ...$event })"
        @create-folder="
          emit('folder-action', { type: 'create', folderType: 'Playlist', ...$event })
        "
        @update-folder="emit('folder-action', { type: 'update', ...$event })"
        @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
        @toggle-delve-play="emit('audio-action', { type: 'toggle-delve-play' })"
        @skip-delve-track="emit('audio-action', { type: 'skip-delve-track' })"
        @toggle-delve-ambient="
          emit('audio-action', { type: 'toggle-delve-ambient', layerId: $event })
        "
        @set-delve-ambient-vol="emit('audio-action', { type: 'set-delve-ambient-vol', ...$event })"
      />

      <DocumentDirectory
        v-else-if="activeTab === 'macros'"
        document-kind="Macro"
        icon="terminal"
        :items="macroItems"
        :folders="foldersByType('Macro')"
        :is-gm="isGm"
        :create-label="t('docs.directory.sceneMacroCreate')"
        primary-action-icon="play"
        :primary-action-label="t('docs.directory.execute')"
        @open="emit('doc-action', { type: 'open', kind: 'Macro', id: $event })"
        @primary-action="emit('doc-action', { type: 'primary', kind: 'Macro', id: $event })"
        @create="emit('doc-action', { type: 'create', kind: 'Macro', folderId: $event })"
        @duplicate="emit('doc-action', { type: 'duplicate', kind: 'Macro', id: $event })"
        @delete="emit('doc-action', { type: 'delete', kind: 'Macro', id: $event })"
        @ownership="emit('doc-action', { type: 'ownership', kind: 'Macro', id: $event })"
        @move-to-folder="emit('doc-action', { type: 'move', kind: 'Macro', ...$event })"
        @create-folder="emit('folder-action', { type: 'create', folderType: 'Macro', ...$event })"
        @update-folder="emit('folder-action', { type: 'update', ...$event })"
        @delete-folder="emit('folder-action', { type: 'delete', id: $event })"
      />

      <SettingsSidebarTab
        v-else-if="activeTab === 'settings'"
        :is-gm="isGm"
        :core-version="coreVersion"
        :modules="installedModules"
        :enabled-module-ids="enabledModuleIds"
        :has-rule-builder="hasRuleBuilder"
        :system-tools="visibleSystemTools"
        :get-module-display-name="getModuleDisplayName"
        :get-module-description="getModuleDescription"
        @open-settings="emit('open-settings-modal', 'settings')"
        @open-game-menu="emit('open-settings-modal', 'game-menu')"
        @open-invite="emit('open-settings-modal', 'invite')"
        @open-delve="emit('open-settings-modal', 'delve')"
        @open-modules="emit('open-settings-modal', 'modules')"
        @open-rule-builder="emit('open-settings-modal', 'rule-builder')"
        @open-system-tool="emit('open-system-tool', $event)"
        @toggle-module="emit('toggle-module', $event)"
      />

      <TablesTab
        v-else-if="activeTab === 'tables'"
        :tables="tables"
        :is-gm="isGm"
        @create-table="emit('module-action', { type: 'create-table' })"
        @roll-table="emit('module-action', { type: 'roll-table', id: $event })"
        @reset-table="emit('module-action', { type: 'reset-table', id: $event })"
      />

      <CardsTab
        v-else-if="activeTab === 'cards'"
        :stacks="cardStacks"
        :is-gm="isGm"
        @create-preset="emit('module-action', { type: 'create-preset-deck', preset: $event })"
        @shuffle-deck="emit('module-action', { type: 'shuffle-deck', id: $event })"
        @deal-card="emit('module-action', { type: 'deal-card', ...$event })"
        @play-card="emit('module-action', { type: 'play-card', ...$event })"
        @flip-card="emit('module-action', { type: 'flip-card', ...$event })"
        @recall-deck="emit('module-action', { type: 'recall-deck', id: $event })"
      />
    </div>
  </aside>
</template>

<style scoped>
.game-sidebar {
  display: flex;
  flex-direction: row-reverse;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--dui-surface-grad);
  border-left: 1px solid var(--dui-border-brass);
  color: var(--dui-text);
}

.game-sidebar.popout-mode {
  border-left: none;
}

.game-sidebar.collapsed {
  width: 42px;
}

.tab-strip {
  width: 42px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px 4px;
  border-left: 1px solid var(--dui-border-brass);
  background: var(--dui-header-grad);
  overflow-y: auto;
  scrollbar-width: none;
}

.tab-btn {
  width: 32px;
  height: 32px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.tab-btn:hover {
  background: var(--dui-panel);
  color: var(--dui-text);
}

.tab-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.tab-spacer {
  flex: 1 1 auto;
}

.tab-body {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.actors-tab-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.builder-bar {
  padding: 8px 8px 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
