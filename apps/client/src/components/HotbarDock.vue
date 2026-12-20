<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import type { HotbarSlotBinding } from '@delve/shared';

defineProps<{
  page: number;
  totalPages: number;
  slots: Array<{ slot: number; hotkey: string; binding: HotbarSlotBinding | null }>;
}>();

const emit = defineEmits<{
  (e: 'prevPage'): void;
  (e: 'nextPage'): void;
  (e: 'activateSlot', slot: number): void;
  (e: 'clearSlot', slot: number): void;
  (e: 'openMacroEditor'): void;
}>();
</script>

<template>
  <footer class="hotbar-dock">
    <div class="page-ctrl">
      <button class="page-btn" title="Предыдущая страница" @click="emit('prevPage')">
        <DuiIcon name="chevron-up" :size="14" />
      </button>
      <span class="page-num">{{ page }}/{{ totalPages }}</span>
      <button class="page-btn" title="Следующая страница" @click="emit('nextPage')">
        <DuiIcon name="chevron-down" :size="14" />
      </button>
    </div>

    <div class="slots">
      <button
        v-for="item in slots"
        :key="item.slot"
        class="slot-btn"
        :class="{ filled: Boolean(item.binding) }"
        :title="
          item.binding
            ? `${item.binding.label} (клавиша ${item.hotkey}, ПКМ — очистить)`
            : `Пустой слот ${item.slot} (клавиша ${item.hotkey})`
        "
        @click="item.binding ? emit('activateSlot', item.slot) : emit('openMacroEditor')"
        @contextmenu.prevent="emit('clearSlot', item.slot)"
      >
        <span class="key-hint">{{ item.hotkey }}</span>
        <span class="slot-label">{{ item.binding ? item.binding.label : '+' }}</span>
      </button>
    </div>

    <button
      class="new-macro-btn"
      title="Создать или редактировать макросы"
      @click="emit('openMacroEditor')"
    >
      <DuiIcon name="zap" :size="14" /> Макрос
    </button>
  </footer>
</template>

<style scoped>
.hotbar-dock {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.35rem 0.5rem;
  border-radius: 10px;
  background: color-mix(in srgb, var(--delve-surface) 92%, transparent);
  border: 1px solid var(--delve-border);
  backdrop-filter: blur(8px);
  z-index: 19;
}

.page-ctrl {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.1rem;
}

.page-btn {
  background: transparent;
  border: none;
  color: var(--delve-text-muted);
  font-size: 0.62rem;
  cursor: pointer;
  padding: 0 0.25rem;
}

.page-btn:hover {
  color: var(--delve-accent);
}

.page-num {
  font-size: 0.66rem;
  font-weight: 600;
  color: var(--delve-accent);
}

.slots {
  display: flex;
  gap: 0.26rem;
}

.slot-btn {
  position: relative;
  width: 52px;
  height: 44px;
  padding: 0.22rem;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text-muted);
  cursor: pointer;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  overflow: hidden;
}

.slot-btn.filled {
  border-color: color-mix(in srgb, var(--delve-accent) 65%, var(--delve-border));
  color: var(--delve-text);
}

.slot-btn:hover {
  border-color: var(--delve-accent);
}

.key-hint {
  position: absolute;
  top: 2px;
  left: 4px;
  font-size: 0.62rem;
  color: var(--delve-accent);
  font-weight: 600;
}

.slot-label {
  font-size: 0.62rem;
  line-height: 1.15;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.new-macro-btn {
  padding: 0.35rem 0.55rem;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-accent);
  font-size: 0.72rem;
  cursor: pointer;
  white-space: nowrap;
}

.new-macro-btn:hover {
  border-color: var(--delve-accent);
}
</style>
