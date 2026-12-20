<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import DuiVirtualList from './DuiVirtualList.vue';
import { flattenTree, type FlatRow, type TreeNode } from './tree';

const props = withDefaults(
  defineProps<{
    nodes: readonly TreeNode[];
    /** Open folder ids. */
    expanded: string[];
    selected?: string | null;
    filter?: string;
    label: string;
    rowHeight?: number;
  }>(),
  { selected: null, filter: '', rowHeight: 32 },
);
const emit = defineEmits<{
  'update:expanded': [value: string[]];
  'update:selected': [value: string];
  activate: [node: TreeNode];
  contextmenu: [node: TreeNode, event: MouseEvent];
}>();
const { t } = useI18n();
const base = useId();
const list = ref<{ scrollToIndex(index: number): void } | null>(null);

const expandedSet = computed(() => new Set(props.expanded));
const rows = computed(() => flattenTree(props.nodes, expandedSet.value, props.filter));
const cursor = ref(0);

watch(rows, (r) => {
  const sel = props.selected ? r.findIndex((x) => x.node.id === props.selected) : -1;
  cursor.value = sel >= 0 ? sel : Math.min(cursor.value, Math.max(0, r.length - 1));
});

function rowId(i: number): string {
  return `${base}-r${i}`;
}

function toggle(row: FlatRow): void {
  if (!row.hasChildren || props.filter) return;
  const set = new Set(props.expanded);
  if (set.has(row.node.id)) set.delete(row.node.id);
  else set.add(row.node.id);
  emit('update:expanded', [...set]);
}

function select(i: number): void {
  const row = rows.value[i];
  if (!row) return;
  cursor.value = i;
  emit('update:selected', row.node.id);
  list.value?.scrollToIndex(i);
}

function onClick(row: FlatRow, i: number): void {
  select(i);
  if (row.hasChildren) toggle(row);
  else emit('activate', row.node);
}

function onKey(ev: KeyboardEvent): void {
  const r = rows.value;
  if (!r.length) return;
  const i = cursor.value;
  const row = r[i];
  switch (ev.key) {
    case 'ArrowDown':
      ev.preventDefault();
      select(Math.min(r.length - 1, i + 1));
      break;
    case 'ArrowUp':
      ev.preventDefault();
      select(Math.max(0, i - 1));
      break;
    case 'Home':
      ev.preventDefault();
      select(0);
      break;
    case 'End':
      ev.preventDefault();
      select(r.length - 1);
      break;
    case 'ArrowRight':
      ev.preventDefault();
      if (row?.hasChildren && !row.expanded) toggle(row);
      else if (row?.hasChildren) select(i + 1);
      break;
    case 'ArrowLeft':
      ev.preventDefault();
      if (row?.hasChildren && row.expanded) toggle(row);
      else if (row?.parentId) select(r.findIndex((x) => x.node.id === row.parentId));
      break;
    case 'Enter':
      ev.preventDefault();
      if (row) {
        if (row.hasChildren) toggle(row);
        else emit('activate', row.node);
      }
      break;
  }
}
</script>

<template>
  <div
    class="dui-tree"
    role="tree"
    :aria-label="label"
    tabindex="0"
    :aria-activedescendant="rows.length ? rowId(cursor) : undefined"
    @keydown="onKey"
  >
    <DuiVirtualList
      ref="list"
      :items="rows"
      :item-height="rowHeight"
      :item-key="(r) => r.node.id"
      role="presentation"
    >
      <template #default="{ item: row, index }">
        <div
          :id="rowId(index)"
          class="item"
          :class="{
            selected: row.node.id === selected,
            cursor: index === cursor,
            match: row.match,
          }"
          role="treeitem"
          :aria-level="row.depth + 1"
          :aria-expanded="row.hasChildren ? row.expanded : undefined"
          :aria-selected="row.node.id === selected"
          :style="{ paddingLeft: `${0.5 + row.depth * 1.125}rem`, '--stripe': row.node.color }"
          @click="onClick(row, index)"
          @contextmenu.prevent="
            select(index);
            emit('contextmenu', row.node, $event);
          "
        >
          <span
            class="twisty"
            :aria-label="
              row.hasChildren
                ? row.expanded
                  ? t('ui.tree.collapse')
                  : t('ui.tree.expand')
                : undefined
            "
          >
            <DuiIcon
              v-if="row.hasChildren"
              :name="row.expanded ? 'chevron-down' : 'chevron-right'"
              :size="14"
            />
          </span>
          <DuiIcon
            :name="
              row.node.icon ??
              (row.hasChildren ? (row.expanded ? 'folder-open' : 'folder') : 'file')
            "
            :size="16"
            class="node-icon"
            :style="row.node.color ? { color: row.node.color } : undefined"
          />
          <span class="label"
            ><slot name="row" :node="row.node" :depth="row.depth">{{ row.node.label }}</slot></span
          >
        </div>
      </template>
    </DuiVirtualList>
  </div>
</template>

<style scoped>
.dui-tree {
  height: 100%;
  min-height: 0;
  outline: none;
  border-radius: var(--dui-radius-md);
}
.dui-tree:focus-visible {
  box-shadow: var(--dui-focus-ring);
}
.item {
  display: flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  padding-right: var(--dui-space-2);
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text);
  cursor: pointer;
  user-select: none;
}
.item:hover {
  background: var(--dui-hover);
}
.dui-tree:focus-visible .item.cursor {
  box-shadow: inset 0 0 0 1px var(--dui-accent);
}
.item.selected {
  background: var(--dui-accent-soft);
}
.item.match .label {
  color: var(--dui-accent);
}
.twisty {
  display: inline-grid;
  place-items: center;
  width: 1rem;
  flex: none;
  color: var(--dui-text-muted);
}
.node-icon {
  color: var(--dui-text-secondary);
}
.label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
