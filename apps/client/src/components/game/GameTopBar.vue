<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ConnectionQuality, ConnectionRoute, ConnectionState } from '@delve/networking';
import { OWNERSHIP_LEVELS, type SceneDocument } from '@delve/shared';
import {
  DuiBadge,
  DuiIcon,
  DuiIconButton,
  DuiLogo,
  openContextMenu,
  useI18n,
  vTooltip,
  type MenuEntry,
} from '@delve/ui';
import ConnectionIndicator from './ConnectionIndicator.vue';

const props = defineProps<{
  scenes: readonly SceneDocument[];
  viewedSceneId: string;
  activeSceneId: string;
  isGm: boolean;
  /** The scene has a journal the viewer may read. */
  hasNotes: (scene: SceneDocument) => boolean;
  paused: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  connectedPlayersCount: number;
  networkConnected: boolean;
  rttMs: number | null;
  /** The player's own link (null for the host or offline play). */
  selfConnection?: {
    state: ConnectionState;
    quality: ConnectionQuality;
    route: ConnectionRoute;
    rttMs: number;
  } | null;
  delveConnected: boolean;
  sidebarOpen: boolean;
  showDiagnosticsToggle: boolean;
  diagnosticsVisible: boolean;
}>();

const emit = defineEmits<{
  'open-menu': [];
  'view-scene': [sceneId: string];
  'activate-scene': [sceneId: string];
  'preload-scene': [sceneId: string];
  'open-scene-notes': [sceneId: string];
  'toggle-scene-navigation': [sceneId: string];
  'sort-scenes': [sceneIds: string[]];
  'duplicate-scene': [sceneId: string];
  'reset-scene-fog': [sceneId: string];
  'delete-scene': [sceneId: string];
  'create-scene': [];
  'create-scene-from-image': [];
  'open-files': [];
  'configure-scene': [sceneId: string];
  'toggle-pause': [];
  undo: [];
  redo: [];
  'open-network': [];
  'open-delve': [];
  'open-quick-insert': [];
  'open-modules': [];
  'fit-scene': [];
  'toggle-diagnostics': [];
  'toggle-sidebar': [];
}>();

const { t } = useI18n();

/** As in Foundry the GM has the scenes of the bar and the two in use; the others are in the directory. */
const visibleScenes = computed(() =>
  props.scenes
    .filter(
      ({ id, navigation }) =>
        navigation || id === props.viewedSceneId || id === props.activeSceneId,
    )
    .sort((a, b) => a.navOrder - b.navOrder || a.sort - b.sort || a.createdAt - b.createdAt),
);

// The GM puts the bar in order by dragging
const dragged = ref<string | null>(null);
const dropAt = ref<string | null>(null);
function dropScene(): void {
  const [from, to] = [dragged.value, dropAt.value];
  dragged.value = null;
  dropAt.value = null;
  if (!from || !to || from === to) return;
  const ids = visibleScenes.value.map(({ id }) => id);
  const place = ids.indexOf(to);
  ids.splice(ids.indexOf(from), 1);
  ids.splice(place, 0, from);
  emit('sort-scenes', ids);
}

function sceneLabel(scene: SceneDocument): string {
  return scene.navName?.trim() || scene.name;
}

const isForGmOnly = ({ ownership }: SceneDocument): boolean =>
  ![ownership.default, ...Object.values(ownership.users)].some(
    (level) => level >= OWNERSHIP_LEVELS.LIMITED,
  );

function onSceneContextMenu(ev: MouseEvent, scene: SceneDocument): void {
  const notes: MenuEntry = {
    id: 'notes',
    label: t('game.topBar.sceneNotes'),
    icon: 'scroll-text',
    onSelect: () => emit('open-scene-notes', scene.id),
  };
  const ownNotes = props.hasNotes(scene) ? [notes] : [];
  if (!props.isGm) {
    if (ownNotes.length > 0) openContextMenu(ev, ownNotes);
    return;
  }
  const entries: MenuEntry[] = [
    {
      id: 'activate',
      label: t('game.topBar.activateScene'),
      icon: 'globe',
      disabled: scene.id === props.activeSceneId,
      onSelect: () => emit('activate-scene', scene.id),
    },
    {
      id: 'view',
      label: t('game.topBar.viewScene'),
      icon: 'eye',
      disabled: scene.id === props.viewedSceneId,
      onSelect: () => emit('view-scene', scene.id),
    },
    {
      id: 'cfg',
      label: t('game.topBar.configureScene'),
      icon: 'settings',
      onSelect: () => emit('configure-scene', scene.id),
    },
    ...ownNotes,
    {
      id: 'preload',
      label: t('game.topBar.preloadScene'),
      icon: 'download',
      onSelect: () => emit('preload-scene', scene.id),
    },
    {
      id: 'navigation',
      label: t('game.topBar.toggleNavigation'),
      icon: scene.navigation ? 'eye-off' : 'eye',
      disabled: scene.id === props.activeSceneId,
      onSelect: () => emit('toggle-scene-navigation', scene.id),
    },
    { separator: true },
    {
      id: 'dup',
      label: t('game.topBar.duplicateScene'),
      icon: 'copy',
      onSelect: () => emit('duplicate-scene', scene.id),
    },
    {
      id: 'fog',
      label: t('game.topBar.resetSceneFog'),
      icon: 'eye-off',
      onSelect: () => emit('reset-scene-fog', scene.id),
    },
    { separator: true },
    {
      id: 'del',
      label: t('game.topBar.deleteScene'),
      icon: 'trash-2',
      danger: true,
      disabled: props.scenes.length <= 1,
      onSelect: () => emit('delete-scene', scene.id),
    },
  ];
  openContextMenu(ev, entries);
}
</script>

<template>
  <header class="game-topbar">
    <div class="topbar-left">
      <button
        v-tooltip="t('game.topBar.menu')"
        type="button"
        class="brand-btn"
        :aria-label="t('game.topBar.menu')"
        data-tour="game-menu"
        @click="emit('open-menu')"
      >
        <DuiLogo :size="20" :show-wordmark="false" />
        <DuiIcon name="menu" :size="15" />
      </button>

      <nav class="scene-nav" :aria-label="t('game.topBar.scenes')" data-tour="game-scenes">
        <button
          v-for="scene in visibleScenes"
          :key="scene.id"
          type="button"
          class="scene-pill"
          :class="{
            viewed: scene.id === viewedSceneId,
            active: scene.id === activeSceneId,
            'drop-at': dragged !== null && dropAt === scene.id && dragged !== scene.id,
          }"
          :draggable="isGm"
          @dragstart="dragged = scene.id"
          @dragover="dragged !== null && ($event.preventDefault(), (dropAt = scene.id))"
          @dragend="((dragged = null), (dropAt = null))"
          @drop.prevent.stop="dropScene"
          @click="emit('view-scene', scene.id)"
          @dblclick="isGm && emit('configure-scene', scene.id)"
          @contextmenu="onSceneContextMenu($event, scene)"
        >
          <span v-if="scene.id === activeSceneId" class="active-dot" aria-hidden="true" />
          <DuiIcon
            v-if="isGm && isForGmOnly(scene)"
            v-tooltip="t('game.topBar.onlyGmSees')"
            name="lock"
            :size="11"
            :aria-label="t('game.topBar.onlyGmSees')"
          />
          <span class="scene-name">{{ sceneLabel(scene) }}</span>
        </button>

        <DuiIconButton
          v-if="isGm"
          icon="plus"
          size="sm"
          :label="t('game.topBar.createScene')"
          data-tour="game-create-scene"
          @click="emit('create-scene')"
        />
        <DuiIconButton
          v-if="isGm"
          icon="image"
          size="sm"
          :label="t('files.sceneFromImage')"
          data-testid="topbar-scene-from-image"
          @click="emit('create-scene-from-image')"
        />
        <DuiIconButton
          v-if="isGm"
          icon="settings"
          size="sm"
          :label="t('game.topBar.configureScene')"
          @click="emit('configure-scene', viewedSceneId)"
        />
      </nav>
    </div>

    <div class="topbar-right">
      <button
        v-tooltip="t('game.topBar.pauseTitle')"
        type="button"
        class="status-pill"
        :class="{ paused }"
        :disabled="!isGm"
        @click="emit('toggle-pause')"
      >
        <DuiIcon :name="paused ? 'pause' : 'play'" :size="14" />
        <span v-if="paused">{{ t('game.topBar.paused') }}</span>
      </button>

      <div v-if="isGm" class="history-group">
        <DuiIconButton
          icon="undo-2"
          size="sm"
          :disabled="!canUndo"
          :label="`${t('game.topBar.undo')} (${undoCount})`"
          @click="emit('undo')"
        />
        <DuiIconButton
          icon="redo-2"
          size="sm"
          :disabled="!canRedo"
          :label="`${t('game.topBar.redo')} (${redoCount})`"
          @click="emit('redo')"
        />
      </div>

      <button
        v-tooltip="isGm ? t('game.topBar.networkHost') : t('game.topBar.networkClient')"
        type="button"
        class="status-pill"
        :class="{ online: networkConnected }"
        @click="emit('open-network')"
      >
        <ConnectionIndicator
          v-if="selfConnection"
          :quality="selfConnection.quality"
          :route="selfConnection.route"
          :rtt-ms="selfConnection.rttMs"
          data-testid="topbar-connection"
        />
        <DuiIcon v-else :name="networkConnected ? 'wifi' : 'wifi-off'" :size="14" />
        <span>{{ t('game.topBar.playersOnline', { count: connectedPlayersCount }) }}</span>
        <span v-if="rttMs !== null && rttMs > 0" class="rtt">
          {{ t('game.topBar.rttMs', { ms: Math.round(rttMs) }) }}
        </span>
      </button>

      <DuiIconButton
        v-if="isGm"
        icon="globe"
        size="sm"
        :label="t('game.topBar.delveSync')"
        :class="{ 'accent-btn': delveConnected }"
        @click="emit('open-delve')"
      />

      <DuiIconButton
        icon="search"
        size="sm"
        :label="t('game.topBar.quickInsert')"
        @click="emit('open-quick-insert')"
      />

      <DuiIconButton
        v-if="isGm"
        icon="package"
        size="sm"
        :label="t('game.topBar.modules')"
        @click="emit('open-modules')"
      />

      <DuiIconButton
        v-if="isGm"
        icon="folder-open"
        size="sm"
        :label="t('files.title')"
        data-testid="topbar-files"
        data-tour="game-files"
        @click="emit('open-files')"
      />

      <DuiIconButton
        icon="maximize-2"
        size="sm"
        :label="t('game.topBar.fitScene')"
        @click="emit('fit-scene')"
      />

      <DuiIconButton
        v-if="showDiagnosticsToggle"
        icon="bug"
        size="sm"
        :label="t('game.topBar.diagnostics')"
        :class="{ 'accent-btn': diagnosticsVisible }"
        @click="emit('toggle-diagnostics')"
      />

      <DuiBadge :tone="isGm ? 'accent' : 'neutral'">
        {{ isGm ? t('game.topBar.roleGm') : t('game.topBar.rolePlayer') }}
      </DuiBadge>

      <DuiIconButton
        :icon="sidebarOpen ? 'panel-right-close' : 'panel-right-open'"
        size="sm"
        :label="t('game.topBar.sidebarToggle')"
        @click="emit('toggle-sidebar')"
      />
    </div>
  </header>
</template>

<style scoped>
.game-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--game-topbar-h, 44px);
  z-index: 25;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 10px;
  background: var(--dui-header-grad);
  border-bottom: 1px solid var(--dui-border-brass);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
}

.topbar-left,
.topbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.topbar-left {
  flex: 1 1 auto;
}

.topbar-right {
  flex: none;
}

.brand-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text);
  cursor: pointer;
}

.brand-btn:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.scene-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.scene-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.scene-pill:hover {
  color: var(--dui-text);
  border-color: var(--dui-border-strong);
}

.scene-pill.viewed {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
  font-weight: 600;
}

.scene-pill.drop-at {
  border-color: var(--dui-accent);
  border-style: dashed;
}

.active-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dui-success);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  white-space: nowrap;
  cursor: pointer;
}

.status-pill.paused {
  background: var(--dui-warning-soft);
  color: var(--dui-warning);
  border-color: var(--dui-warning);
  font-weight: 600;
}

.status-pill.online {
  color: var(--dui-text);
}

.rtt {
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.history-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.accent-btn {
  color: var(--dui-accent);
}
</style>
