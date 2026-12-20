<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import type { ManagedWindowState } from '@delve/shared';

const props = defineProps<{
  win: ManagedWindowState;
}>();

const emit = defineEmits<{
  (e: 'focus', id: string): void;
  (e: 'move', payload: { id: string; x: number; y: number }): void;
  (e: 'toggleMinimize', id: string): void;
  (e: 'close', id: string): void;
}>();

function onHeaderMouseDown(ev: MouseEvent): void {
  emit('focus', props.win.id);
  const startX = ev.clientX;
  const startY = ev.clientY;
  const origX = props.win.x;
  const origY = props.win.y;

  const onMove = (moveEv: MouseEvent) => {
    emit('move', {
      id: props.win.id,
      x: origX + (moveEv.clientX - startX),
      y: origY + (moveEv.clientY - startY),
    });
  };
  const onUp = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}
</script>

<template>
  <section
    class="float-win"
    :style="{
      left: `${win.x}px`,
      top: `${win.y}px`,
      width: `${win.width}px`,
      height: win.minimized ? 'auto' : `${win.height}px`,
      zIndex: win.zIndex,
    }"
    @mousedown="emit('focus', win.id)"
  >
    <header class="win-header" @mousedown.prevent="onHeaderMouseDown">
      <strong class="win-title">{{ win.title }}</strong>
      <div class="win-actions" @mousedown.stop>
        <button class="win-btn" @click="emit('toggleMinimize', win.id)">
          <DuiIcon :name="win.minimized ? 'chevrons-down' : 'chevrons-up'" :size="14" />
        </button>
        <button class="win-btn" aria-label="Закрыть" @click="emit('close', win.id)">
          <DuiIcon name="x" :size="14" />
        </button>
      </div>
    </header>
    <div v-if="!win.minimized" class="win-body">
      <slot />
    </div>
  </section>
</template>

<style scoped>
.float-win {
  position: fixed;
  display: flex;
  flex-direction: column;
  background: var(--delve-surface);
  border: 1px solid var(--delve-accent);
  border-radius: 10px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.5);
  overflow: hidden;
  color: var(--delve-text);
}

.win-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.48rem 0.7rem;
  background: var(--delve-surface-elevated);
  border-bottom: 1px solid var(--delve-border);
  cursor: move;
  user-select: none;
}

.win-title {
  font-size: 0.84rem;
  color: var(--delve-accent);
}

.win-actions {
  display: inline-flex;
  gap: 0.25rem;
}

.win-btn {
  background: transparent;
  border: 1px solid var(--delve-border);
  color: var(--delve-text-muted);
  border-radius: 5px;
  padding: 0.1rem 0.42rem;
  font-size: 0.72rem;
  cursor: pointer;
}

.win-btn:hover {
  border-color: var(--delve-accent);
  color: var(--delve-text);
}

.win-body {
  flex: 1;
  overflow: auto;
  padding: 0.75rem 0.9rem;
  font-size: 0.82rem;
}
</style>
