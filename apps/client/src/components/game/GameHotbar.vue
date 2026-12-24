<script setup lang="ts">
import { ref } from 'vue';
import type { HotbarSlotBinding } from '@delve/shared';
import {
  DuiIcon,
  DuiIconButton,
  openContextMenu,
  useI18n,
  vTooltip,
  type MenuEntry,
} from '@delve/ui';
import { readDragPayload, writeDragPayload, type DelveDragPayload } from '../../state/dragDrop';

export interface HotbarSlotView {
  slot: number;
  hotkey: string;
  binding: HotbarSlotBinding | null;
}

const props = withDefaults(
  defineProps<{
    page: number;
    totalPages: number;
    slots: readonly HotbarSlotView[];
    locked?: boolean;
    hasPersistentHud?: boolean;
    docked?: boolean;
  }>(),
  { locked: false, hasPersistentHud: false, docked: false },
);

const emit = defineEmits<{
  'prev-page': [];
  'next-page': [];
  'toggle-lock': [];
  'activate-slot': [slot: number];
  'link-slot-chat': [slot: number];
  'edit-macro': [macroId: string];
  'clear-slot': [slot: number];
  'drop-on-slot': [payload: { slot: number; drag: DelveDragPayload }];
  'open-macro-editor': [];
  /** Click on an empty slot. */
  'new-macro': [slot: number];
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
    case 'action':
    case 'hud':
      return 'swords';
    case 'condition':
    case 'effect':
      return 'sparkles';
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

function slotTooltip(item: HotbarSlotView): string {
  if (!item.binding) return t('docs.hotbar.emptySlot', { key: item.hotkey });
  return item.binding.subtitle
    ? `${item.binding.label} — ${item.binding.subtitle}`
    : item.binding.label;
}

function onSlotDragStart(ev: DragEvent, item: HotbarSlotView): void {
  if (props.locked || !item.binding) {
    ev.preventDefault();
    return;
  }
  const b = item.binding;
  writeDragPayload(ev, {
    hud: b.hud,
    tokenId: b.tokenId,
    rawDocument: b.rawDocument,
    kind:
      b.kind === 'condition'
        ? 'Condition'
        : b.kind === 'effect'
        ? 'Effect'
        : b.kind === 'macro'
        ? 'Macro'
        : b.kind === 'journal'
          ? 'JournalEntry'
          : b.kind === 'actor'
            ? 'Actor'
            : b.kind === 'scene'
              ? 'Scene'
              : b.kind === 'playlist'
                ? 'Playlist'
                : b.kind === 'rollTable'
                  ? 'RollTable'
                  : b.kind === 'action' || b.kind === 'hud'
                    ? 'SystemAction'
                    : 'Item',
    id: b.targetId,
    name: b.label,
    img: b.img ?? null,
    fromSlot: item.slot,
    actorId: b.actorId,
    itemId: b.itemId,
    actionKind: b.actionKind,
    formula: b.formula,
    damageFormula: b.damageFormula,
    subtitle: b.subtitle,
  });
}

function onSlotDrop(ev: DragEvent, slot: number): void {
  dragOverSlot.value = null;
  const payload = readDragPayload(ev);
  if (!payload) return;
  emit('drop-on-slot', { slot, drag: payload });
}

function onSlotContextMenu(ev: MouseEvent, item: HotbarSlotView): void {
  const b = item.binding;
  if (!b) return;
  const entries: MenuEntry[] = [
    {
      id: 'hb-exec',
      label: t('docs.hotbar.executeSlot'),
      icon: 'play',
      onSelect: () => emit('activate-slot', item.slot),
    },
    {
      id: 'hb-chat',
      label: t('docs.hotbar.sendToChat'),
      icon: 'message-square',
      onSelect: () => emit('link-slot-chat', item.slot),
    },
  ];
  if (b.kind === 'macro') {
    entries.push({
      id: 'hb-edit',
      label: t('docs.hotbar.editMacro'),
      icon: 'pencil',
      onSelect: () => emit('edit-macro', b.targetId),
    });
  }
  if (!props.locked) {
    entries.push(
      { separator: true },
      {
        id: 'hb-clear',
        label: t('docs.hotbar.clearSlot'),
        icon: 'trash-2',
        danger: true,
        onSelect: () => emit('clear-slot', item.slot),
      },
    );
  }
  openContextMenu(ev, entries);
}
</script>

<template>
  <section
    class="game-hotbar"
    :class="{ 'with-hud': hasPersistentHud && !docked, docked }"
    :aria-label="t('docs.hotbar.label')"
    data-testid="game-hotbar"
  >
    <div class="page-ctrl">
      <DuiIconButton
        icon="chevron-left"
        size="sm"
        :label="t('docs.hotbar.prevPage')"
        @click="emit('prev-page')"
      />
      <span class="page-num">{{ `${page}/${totalPages}` }}</span>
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
        v-tooltip="slotTooltip(item)"
        type="button"
        class="hb-slot"
        :class="{
          filled: Boolean(item.binding),
          'has-img': Boolean(item.binding?.img),
          'drag-over': dragOverSlot === item.slot && !locked,
        }"
        :data-hotbar-slot="item.slot"
        :draggable="Boolean(item.binding) && !locked"
        @click="item.binding ? emit('activate-slot', item.slot) : !locked && emit('new-macro', item.slot)"
        @contextmenu.prevent="onSlotContextMenu($event, item)"
        @dragstart="onSlotDragStart($event, item)"
        @dragover.prevent="!locked && (dragOverSlot = item.slot)"
        @dragleave="dragOverSlot = null"
        @drop.prevent.stop="onSlotDrop($event, item.slot)"
      >
        <span class="hb-key">{{ item.hotkey }}</span>
        <template v-if="item.binding">
          <img
            v-if="item.binding.img"
            :src="item.binding.img"
            :alt="item.binding.label"
            class="hb-img"
            draggable="false"
          />
          <DuiIcon v-else :name="kindIcon(item.binding.kind)" :size="16" />
          <!-- With an image the name is in the tooltip, as in Foundry: a label would cover the picture -->
          <span v-if="!item.binding.img" class="hb-label">{{ item.binding.label }}</span>
        </template>
      </button>
    </div>

    <div class="hb-tools">
      <DuiIconButton
        :icon="locked ? 'lock' : 'lock-open'"
        size="sm"
        :class="{ 'lock-active': locked }"
        :label="locked ? t('docs.hotbar.unlock') : t('docs.hotbar.lock')"
        data-testid="hotbar-lock-btn"
        @click="emit('toggle-lock')"
      />
      <DuiIconButton
        icon="plus"
        size="sm"
        :label="t('docs.hotbar.newMacro')"
        @click="emit('open-macro-editor')"
      />
    </div>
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
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  box-shadow: var(--dui-shadow-2), var(--dui-brass-outline);
  max-width: calc(100% - 250px);
  overflow-x: auto;
  scrollbar-width: none;
}

.game-hotbar.with-hud {
  left: auto;
  right: 10px;
  transform: none;
  max-width: calc(100% - 532px);
}

.game-hotbar.docked {
  position: static;
  left: auto;
  right: auto;
  bottom: auto;
  transform: none;
  max-width: none;
  width: 100%;
  padding: 3px 6px;
  gap: 5px;
  border-radius: var(--dui-radius-sm);
}

.game-hotbar.docked .slot-row {
  gap: 3px;
}

.game-hotbar.docked .hb-slot {
  width: 36px;
  height: 36px;
}

@media (max-width: 1460px) {
  .game-hotbar.docked {
    padding: 2px 5px;
    gap: 4px;
  }

  .game-hotbar.docked .hb-slot {
    width: 32px;
    height: 32px;
  }
}

.page-ctrl,
.hb-tools {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--dui-text-muted);
  white-space: nowrap;
}

.page-num {
  min-width: 28px;
  text-align: center;
  font-weight: 700;
  color: var(--dui-accent);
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
  width: 42px;
  height: 42px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  overflow: hidden;
  cursor: pointer;
}

@media (max-width: 1520px) {
  .game-hotbar:not(.with-hud):not(.docked) {
    left: calc(244px + (100% - 256px) / 2);
    transform: translateX(-50%);
    max-width: calc(100% - 256px);
  }

  .game-hotbar.with-hud {
    left: auto;
    right: 10px;
    transform: none;
    gap: 3px;
    padding: 4px 5px;
    max-width: calc(100% - 524px);
  }

  .game-hotbar.with-hud .slot-row {
    gap: 2px;
  }

  .game-hotbar.with-hud .hb-slot {
    width: 31px;
    height: 31px;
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
  border-color: var(--dui-border-brass);
  background: var(--dui-raised);
}

.hb-slot.has-img {
  padding: 0;
}

.hb-slot.filled:hover {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.hb-slot.drag-over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.hb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hb-key {
  position: absolute;
  top: 1px;
  left: 3px;
  z-index: 2;
  font-size: 9px;
  font-weight: 700;
  color: var(--dui-text);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
  font-variant-numeric: tabular-nums;
}

.hb-label {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  padding: 1px 2px;
  background: rgba(16, 16, 20, 0.78);
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 8.5px;
  text-align: center;
}

.lock-active {
  color: var(--dui-accent);
}
</style>
