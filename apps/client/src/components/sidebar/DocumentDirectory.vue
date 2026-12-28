<script setup lang="ts">
import { computed, ref } from 'vue';
import type { FolderDocument, FolderTreeNode } from '@delve/shared';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiTextField,
  confirmDialog,
  openContextMenu,
  pushToast,
  searchKey,
  useI18n,
  vTooltip,
  type MenuEntry,
} from '@delve/ui';
import {
  readDragPayload,
  writeDragPayload,
  type DelveDragPayload,
  type DragDocumentKind,
} from '../../state/dragDrop';
import type { DirectoryItem, FlattenedDirectoryRow } from './directoryTypes';

const props = withDefaults(
  defineProps<{
    documentKind: DragDocumentKind;
    icon: string;
    items: readonly DirectoryItem[];
    folders: readonly FolderDocument[];
    isGm: boolean;
    createLabel?: string;
    primaryActionIcon?: string;
    primaryActionLabel?: string;
    acceptDropItem?: boolean;
    /** Further lines of the menu of an entry. */
    extraMenu?: (id: string) => readonly MenuEntry[];
  }>(),
  {
    createLabel: undefined,
    primaryActionIcon: undefined,
    primaryActionLabel: undefined,
    acceptDropItem: false,
    extraMenu: undefined,
  },
);

const emit = defineEmits<{
  open: [id: string];
  create: [folderId: string | null];
  duplicate: [id: string];
  delete: [id: string];
  ownership: [id: string];
  'primary-action': [id: string];
  'move-to-folder': [payload: { id: string; folderId: string | null }];
  'create-folder': [payload: { name: string; parentId: string | null; color: string }];
  'update-folder': [payload: { id: string; name?: string; color?: string }];
  'delete-folder': [id: string];
  'drop-item-on-doc': [payload: { targetId: string; drag: DelveDragPayload; shift: boolean }];
}>();

const { t } = useI18n();

const search = ref('');
const sortMode = ref<'name' | 'manual' | 'updated'>('name');
const collapsedFolders = ref<Set<string>>(new Set());
const dragOverFolderId = ref<string | null>(null);
const dragOverDocId = ref<string | null>(null);

const FOLDER_COLORS = ['#c9b07a', '#6b9ed9', '#5fb878', '#d96b6b', '#b18aff', '#e09b52'];

function norm(input: string): string {
  return searchKey(input);
}

const sortLabel = computed(() => {
  if (sortMode.value === 'name') return t('docs.directory.sortName');
  if (sortMode.value === 'updated') return t('docs.directory.sortUpdated');
  return t('docs.directory.sortManual');
});

function cycleSort(): void {
  sortMode.value =
    sortMode.value === 'name' ? 'manual' : sortMode.value === 'manual' ? 'updated' : 'name';
}

function sortItems(list: readonly DirectoryItem[]): DirectoryItem[] {
  const copy = [...list];
  if (sortMode.value === 'manual') {
    copy.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  } else if (sortMode.value === 'updated') {
    copy.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, 'ru'));
  } else {
    copy.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }
  return copy;
}

const filteredItems = computed(() => {
  const q = norm(search.value);
  if (!q) return sortItems(props.items);
  return sortItems(
    props.items.filter(
      (item) =>
        norm(item.name).includes(q) ||
        (item.subtitle ? norm(item.subtitle).includes(q) : false) ||
        (item.badge ? norm(item.badge).includes(q) : false),
    ),
  );
});

const rows = computed<FlattenedDirectoryRow[]>(() => {
  const q = norm(search.value);
  const itemById = new Map(filteredItems.value.map((i) => [i.id, i]));
  const byFolderId = new Map<string, FolderTreeNode>();

  for (const f of props.folders) {
    byFolderId.set(f.id, { folder: f, depth: 0, children: [], itemIds: [] });
  }

  const uncategorized: DirectoryItem[] = [];
  for (const item of filteredItems.value) {
    if (item.folder && byFolderId.has(item.folder)) {
      byFolderId.get(item.folder)!.itemIds.push(item.id);
    } else {
      uncategorized.push(item);
    }
  }

  const roots: FolderTreeNode[] = [];
  for (const node of byFolderId.values()) {
    if (node.folder.parentId && byFolderId.has(node.folder.parentId)) {
      byFolderId.get(node.folder.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const countSubtree = (node: FolderTreeNode): number =>
    node.itemIds.length + node.children.reduce((acc, c) => acc + countSubtree(c), 0);

  const out: FlattenedDirectoryRow[] = [];
  const walk = (nodes: FolderTreeNode[], depth: number): void => {
    const sorted = [...nodes].sort(
      (a, b) => a.folder.sort - b.folder.sort || a.folder.name.localeCompare(b.folder.name, 'ru'),
    );
    for (const node of sorted) {
      const totalInBranch = countSubtree(node);
      if (q && totalInBranch === 0 && !norm(node.folder.name).includes(q)) continue;
      out.push({
        kind: 'folder',
        key: `f:${node.folder.id}`,
        depth,
        folder: node.folder,
        childCount: totalInBranch,
      });
      const isExpanded = Boolean(q) || !collapsedFolders.value.has(node.folder.id);
      if (isExpanded) {
        walk(node.children, depth + 1);
        for (const id of node.itemIds) {
          const doc = itemById.get(id);
          if (doc) {
            out.push({
              kind: 'item',
              key: `i:${doc.id}`,
              depth: depth + 1,
              item: doc,
            });
          }
        }
      }
    }
  };

  walk(roots, 0);
  for (const doc of uncategorized) {
    out.push({ kind: 'item', key: `i:${doc.id}`, depth: 0, item: doc });
  }
  return out;
});

function toggleFolder(id: string): void {
  const next = new Set(collapsedFolders.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsedFolders.value = next;
}

function handleCreateFolder(parentId: string | null = null): void {
  const nextNum = props.folders.length + 1;
  const color = FOLDER_COLORS[props.folders.length % FOLDER_COLORS.length] ?? '#c9b07a';
  emit('create-folder', {
    name: t('docs.directory.folderDefaultName', { n: nextNum }),
    parentId,
    color,
  });
}

function exportJson(item: DirectoryItem): void {
  const payload = item.rawDocument ?? { id: item.id, name: item.name };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${item.name.replace(/[^\p{L}\p{N}_-]+/gu, '_') || item.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
  pushToast({ tone: 'success', title: t('docs.directory.exportedToast') });
}

async function confirmDelete(item: DirectoryItem): Promise<void> {
  const ok = await confirmDialog({
    title: t('docs.directory.deleteConfirmTitle'),
    message: t('docs.directory.deleteConfirmBody', { name: item.name }),
    confirmLabel: t('docs.directory.delete'),
    danger: true,
  });
  if (ok) emit('delete', item.id);
}

function openItemMenu(ev: MouseEvent, item: DirectoryItem): void {
  const folderChildren: MenuEntry[] = [
    {
      id: 'folder-none',
      label: t('docs.directory.noFolder'),
      icon: 'folder-open',
      checked: item.folder === null,
      onSelect: () => emit('move-to-folder', { id: item.id, folderId: null }),
    },
    ...props.folders.map((f) => ({
      id: `folder-${f.id}`,
      label: f.name,
      icon: 'folder',
      checked: item.folder === f.id,
      onSelect: () => emit('move-to-folder', { id: item.id, folderId: f.id }),
    })),
  ];

  const entries: MenuEntry[] = [
    {
      id: 'open',
      label: t('docs.directory.open'),
      icon: 'external-link',
      onSelect: () => emit('open', item.id),
    },
  ];

  if (props.primaryActionLabel) {
    entries.push({
      id: 'primary',
      label: props.primaryActionLabel,
      icon: props.primaryActionIcon ?? 'play',
      onSelect: () => emit('primary-action', item.id),
    });
  }

  if (props.isGm) {
    entries.push(
      { separator: true },
      {
        id: 'move-folder',
        label: t('docs.directory.moveToFolder'),
        icon: 'folder',
        children: folderChildren,
      },
      {
        id: 'ownership',
        label: t('docs.directory.ownership'),
        icon: 'key-round',
        onSelect: () => emit('ownership', item.id),
      },
      {
        id: 'duplicate',
        label: t('docs.directory.duplicate'),
        icon: 'copy',
        onSelect: () => emit('duplicate', item.id),
      },
      {
        id: 'export',
        label: t('docs.directory.exportJson'),
        icon: 'download',
        onSelect: () => exportJson(item),
      },
      { separator: true },
      {
        id: 'delete',
        label: t('docs.directory.delete'),
        icon: 'trash-2',
        danger: true,
        onSelect: () => {
          void confirmDelete(item);
        },
      },
    );
  }
  entries.push(...(props.extraMenu?.(item.id) ?? []));

  openContextMenu(ev, entries);
}

function openFolderMenu(ev: MouseEvent, folder: FolderDocument): void {
  if (!props.isGm) return;
  const colorEntries: MenuEntry[] = FOLDER_COLORS.map((hex) => ({
    id: `col-${hex}`,
    label: hex,
    icon: 'palette',
    checked: folder.color === hex,
    onSelect: () => emit('update-folder', { id: folder.id, color: hex }),
  }));

  const entries: MenuEntry[] = [
    {
      id: 'add-doc',
      label: props.createLabel ?? t('docs.directory.createDoc'),
      icon: 'plus',
      onSelect: () => emit('create', folder.id),
    },
    {
      id: 'add-sub',
      label: t('docs.directory.createSubfolder'),
      icon: 'folder-plus',
      onSelect: () => handleCreateFolder(folder.id),
    },
    {
      id: 'recolor',
      label: t('docs.directory.recolorFolder'),
      icon: 'palette',
      children: colorEntries,
    },
    { separator: true },
    {
      id: 'delete-folder',
      label: t('docs.directory.deleteFolder'),
      icon: 'trash-2',
      danger: true,
      onSelect: () => emit('delete-folder', folder.id),
    },
  ];
  openContextMenu(ev, entries);
}

function onItemDragStart(ev: DragEvent, item: DirectoryItem): void {
  writeDragPayload(ev, {
    kind: props.documentKind,
    id: item.id,
    name: item.name,
    img: item.img ?? null,
    documentType: props.documentKind,
  });
}

function onFolderDrop(ev: DragEvent, folderId: string | null): void {
  dragOverFolderId.value = null;
  if (!props.isGm) return;
  const payload = readDragPayload(ev);
  if (!payload || payload.kind !== props.documentKind) return;
  emit('move-to-folder', { id: payload.id, folderId });
}

function onItemDrop(ev: DragEvent, target: DirectoryItem): void {
  dragOverDocId.value = null;
  if (!props.acceptDropItem) return;
  const payload = readDragPayload(ev);
  // A thing from an inventory comes as a card of its owner
  const isItem =
    payload?.kind === 'Item' ||
    payload?.kind === 'CompendiumUuid' ||
    payload?.documentType === 'Item' ||
    (payload?.kind === 'SystemAction' && payload.actionKind === 'item');
  if (!payload || !isItem) return;
  emit('drop-item-on-doc', { targetId: target.id, drag: payload, shift: ev.shiftKey });
}
</script>

<template>
  <section class="doc-dir" :data-directory-kind="documentKind">
    <div class="dir-head">
      <div class="dir-search">
        <DuiTextField
          v-model="search"
          type="search"
          icon="search"
          size="sm"
          clearable
          :placeholder="t('docs.directory.searchPlaceholder')"
        />
      </div>
      <div class="dir-actions">
        <DuiButton
          v-if="isGm"
          variant="primary"
          icon="plus"
          size="sm"
          @click="emit('create', null)"
        >
          {{ createLabel ?? t('docs.directory.createDoc') }}
        </DuiButton>
        <DuiIconButton
          v-if="isGm"
          icon="folder-plus"
          size="sm"
          :label="t('docs.directory.createFolder')"
          @click="handleCreateFolder(null)"
        />
        <DuiIconButton
          icon="arrow-up-down"
          size="sm"
          :label="`${t('docs.directory.sortToggle')}: ${sortLabel}`"
          @click="cycleSort"
        />
      </div>
    </div>

    <div class="dir-list" @dragover.prevent @drop.self="onFolderDrop($event, null)">
      <div v-if="rows.length === 0" class="dir-empty">
        <DuiIcon :name="icon" :size="20" />
        <span>{{ search ? t('docs.directory.noMatches') : t('docs.directory.empty') }}</span>
      </div>

      <template v-for="row in rows" :key="row.key">
        <div
          v-if="row.kind === 'folder' && row.folder"
          class="folder-row"
          :class="{ 'drag-over': dragOverFolderId === row.folder.id }"
          :style="{
            paddingLeft: `${8 + row.depth * 14}px`,
            borderLeftColor: row.folder.color || 'var(--dui-accent)',
          }"
          @click="toggleFolder(row.folder.id)"
          @contextmenu.prevent="openFolderMenu($event, row.folder)"
          @dragover.prevent="dragOverFolderId = row.folder.id"
          @dragleave="dragOverFolderId = null"
          @drop.prevent.stop="onFolderDrop($event, row.folder.id)"
        >
          <DuiIcon
            :name="collapsedFolders.has(row.folder.id) && !search ? 'folder' : 'folder-open'"
            :size="15"
          />
          <span class="folder-name">{{ row.folder.name }}</span>
          <span class="folder-count">{{ row.childCount ?? 0 }}</span>
        </div>

        <div
          v-else-if="row.kind === 'item' && row.item"
          class="doc-row"
          :class="{
            active: row.item.active,
            'drag-over': dragOverDocId === row.item.id,
          }"
          :style="{ paddingLeft: `${8 + row.depth * 14}px` }"
          :data-doc-id="row.item.id"
          :draggable="!row.item.nameOnly"
          @click="emit('open', row.item.id)"
          @contextmenu.prevent="openItemMenu($event, row.item)"
          @dragstart="onItemDragStart($event, row.item)"
          @dragover.prevent="acceptDropItem && (dragOverDocId = row.item.id)"
          @dragleave="dragOverDocId = null"
          @drop.prevent.stop="onItemDrop($event, row.item)"
        >
          <DuiAvatar v-if="row.item.img" :name="row.item.name" :src="row.item.img" size="sm" />
          <span v-else class="doc-thumb">
            <DuiIcon :name="icon" :size="15" />
          </span>

          <div class="doc-meta">
            <div class="doc-title-line">
              <span class="doc-name">{{ row.item.name }}</span>
              <span
                v-if="row.item.delveSynced"
                v-tooltip="t('docs.directory.syncedDelve')"
                class="delve-sync-dot"
                :aria-label="t('docs.directory.syncedDelve')"
              >
                <DuiIcon name="globe" :size="12" />
              </span>
            </div>
            <span v-if="row.item.subtitle" class="doc-sub">{{ row.item.subtitle }}</span>
          </div>

          <DuiBadge v-if="row.item.badge" :tone="row.item.badgeTone ?? 'neutral'">
            {{ row.item.badge }}
          </DuiBadge>

          <DuiIconButton
            v-if="primaryActionIcon && primaryActionLabel"
            :icon="primaryActionIcon"
            size="sm"
            :label="primaryActionLabel"
            @click.stop="emit('primary-action', row.item.id)"
          />
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.doc-dir {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.dir-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 8px 0;
}

.dir-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.dir-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0 8px 10px;
}

.dir-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 28px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
  text-align: center;
}

.folder-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  border-left-width: 3px;
  background: var(--dui-raised);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
  font-weight: 600;
  cursor: pointer;
}

.folder-row.drag-over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.folder-name {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.folder-count {
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.doc-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid transparent;
  background: var(--dui-bg);
  color: var(--dui-text);
  cursor: pointer;
}

.doc-row:hover {
  border-color: var(--dui-border-strong);
  background: var(--dui-raised);
}

.doc-row.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.doc-row.drag-over {
  border-color: var(--dui-success);
  background: var(--dui-success-soft);
}

.doc-thumb {
  width: 28px;
  height: 28px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  border: 1px solid var(--dui-border);
  color: var(--dui-text-muted);
}

.doc-meta {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.doc-title-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.doc-name {
  font-size: var(--dui-text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.delve-sync-dot {
  color: var(--dui-accent);
  display: inline-flex;
  flex: none;
}

.doc-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
