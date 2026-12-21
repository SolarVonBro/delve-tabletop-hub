<script setup lang="ts">
import { ref } from 'vue';
import type { HotbarSlotBinding } from '@delve/shared';
import { DuiIcon, DuiIconButton, useI18n, vTooltip } from '@delve/ui';
import { readDragPayload, writeDragPayload, type DelveDragPayload } from '../../state/dragDrop';

export interface HotbarSlotView {
  slot: number;
  hotkey: string;
  binding: HotbarSlotBinding | null;
}

defineProps<{
  page: number;
  totalPages: number;
  slots: readonly HotbarSlotView[];
}>();

const emit = defineEmits<{
  'prev-page': [];
  'next-page': [];
  'activate-slot': [slot: number];
  'clear-slot': [slot: number];
  'drop-on-slot': [payload: { slot: number; drag: DelveDragPayload }];
  'open-macro-editor': [];
}>();

const { t } = useI18n();
const dragOverSlot = ref<number | null>(null);

function kindIcon(kind: HotbarSlotBinding['kind']): string {
  switch (kind) {
    case 'macro':
      return 'terminal';
    case 'rollTable':
      return 'dices';
    case 'item':
      return 'backpack';
    case 'journal':
      return 'book-open';
    case 'actor':
      return 'user';
    case 'scene':
      return 'map';
    case 'playlist':
      return 'music';
    default:
      return 'sparkles';
  }
}

function onSlotDragStart(ev: DragEvent, item: HotbarSlotView): void {
  if (!item.binding) return;
  writeDragPayload(ev, {
    kind:
      item.binding.kind === 'macro'
        ? 'Macro'
        : item.binding.kind === 'journal'
          ? 'JournalEntry'
          : item.binding.kind === 'actor'
            ? 'Actor'
            : item.binding.kind === 'scene'
              ? 'Scene'
              : item.binding.kind === 'playlist'
                ? 'Playlist'
                : item.binding.kind === 'rollTable'
                  ? 'RollTable'
                  : 'Item',
    id: item.binding.targetId,
    name: item.binding.label,
    img: item.binding.img ?? null,
    fromSlot: item.slot,
  });
}

function onSlotDrop(ev: DragEvent, slot: number): void {
  dragOverSlot.value = null;
  const payload = readDragPayload(ev);
  if (!payload) return;
  emit('drop-on-slot', { slot, drag: payload });
}
</script>

<template>
  <section class="game-hotbar" :aria-label="t('docs.hotbar.label')">
    <div class="page-ctrl">
      <DuiIconButton
        icon="chevron-left"
        size="sm"
        :label="t('docs.hotbar.prevPage')"
        @click="emit('prev-page')"
      />
      <span class="page-num">{{ t('docs.hotbar.pageLabel', { page, total: totalPages }) }}</span>
      <DuiIconButton
        icon="chevron-right"
        size="sm"
        :label="t('docs.hotbar.nextPage')"
        @click="emit('next-page')"
      />
    </div>

    <div class="slot-row">
      <button
        v-for="item in slots"
        :key="item.slot"
        v-tooltip="
          item.binding ? item.binding.label : t('docs.hotbar.emptySlot', { key: item.hotkey })
        "
        type="button"
        class="hb-slot"
        :class="{ filled: Boolean(item.binding), 'drag-over': dragOverSlot === item.slot }"
        :data-hotbar-slot="item.slot"
        :draggable="Boolean(item.binding)"
        @click="item.binding && emit('activate-slot', item.slot)"
        @contextmenu.prevent="item.binding && emit('clear-slot', item.slot)"
        @dragstart="onSlotDragStart($event, item)"
        @dragover.prevent="dragOverSlot = item.slot"
        @dragleave="dragOverSlot = null"
        @drop.prevent="onSlotDrop($event, item.slot)"
      >
        <span class="hb-key">{{ item.hotkey }}</span>
        <template v-if="item.binding">
          <DuiIcon :name="kindIcon(item.binding.kind)" :size="15" />
          <span class="hb-label">{{ item.binding.label }}</span>
        </template>
      </button>
    </div>

    <DuiIconButton
      icon="plus"
      size="sm"
      :label="t('docs.hotbar.newMacro')"
      @click="emit('open-macro-editor')"
    />
  </section>
</template>

<style scoped>
.game-hotbar {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
  box-shadow: var(--dui-shadow-2);
  max-width: calc(100% - 250px);
  overflow-x: auto;
  scrollbar-width: none;
}

.page-ctrl {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--dui-text-muted);
  white-space: nowrap;
}

.page-num {
  min-width: 46px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.slot-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

.hb-slot {
  position: relative;
  flex: none;
  width: 40px;
  height: 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  color: var(--dui-text-muted);
  cursor: pointer;
}

@media (max-width: 1520px) {
  .game-hotbar {
    left: calc(244px + (100% - 256px) / 2);
    transform: translateX(-50%);
    max-width: calc(100% - 256px);
  }
}

@media (max-width: 1220px) {
  .hb-slot {
    width: 36px;
    height: 36px;
  }
}

.hb-slot.filled {
  color: var(--dui-text);
  background: var(--dui-raised);
}

.hb-slot.filled:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.hb-slot.drag-over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.hb-key {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 9px;
  color: var(--dui-text-muted);
  font-variant-numeric: tabular-nums;
}

.hb-label {
  max-width: 38px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 9px;
}
</style>
