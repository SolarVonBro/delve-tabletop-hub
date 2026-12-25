<script setup lang="ts">
import { computed, onBeforeUnmount, provide } from 'vue';
import DuiIconButton from '../components/DuiIconButton.vue';
import DuiIcon from '../icons/DuiIcon.vue';
import { useI18n } from '../i18n/i18n';
import { WINDOW_ID_KEY, type WindowManager } from './windows';
import { TITLE_BAR_HEIGHT, type WindowState } from './windowStack';

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

const props = defineProps<{ win: WindowState; manager: WindowManager }>();
const { t } = useI18n();
// A window keeps its id for as long as it is open
provide(WINDOW_ID_KEY, props.win.id);
/** Buttons of the content; there are none while the content is not shown. */
const controls = computed(() => {
  void props.manager.version.value;
  return props.win.minimized ? [] : (props.manager.content(props.win.id)?.controls?.() ?? []);
});
const titleId = computed(() => `dui-win-${props.win.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`);

let frame = 0;
let pending: (() => void) | null = null;
let cleanup: (() => void) | null = null;

function schedule(fn: () => void): void {
  pending = fn;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const run = pending;
    pending = null;
    run?.();
  });
}

function track(ev: PointerEvent, onMove: (e: PointerEvent) => void): void {
  const target = ev.currentTarget as HTMLElement;
  target.setPointerCapture?.(ev.pointerId);
  const move = (e: PointerEvent) => onMove(e);
  const up = () => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    target.removeEventListener('pointercancel', up);
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      pending?.();
      pending = null;
    }
    props.manager.stack.commit(props.win.id);
    cleanup = null;
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  cleanup = up;
}

function startDrag(ev: PointerEvent): void {
  if (ev.button !== 0 || props.win.maximized) return;
  ev.preventDefault();
  const dx = ev.clientX - props.win.x;
  const dy = ev.clientY - props.win.y;
  track(ev, (e) =>
    schedule(() =>
      props.manager.stack.move(props.win.id, e.clientX - dx, e.clientY - dy, { snap: !e.altKey }),
    ),
  );
}

function startResize(ev: PointerEvent, edge: Edge): void {
  if (ev.button !== 0) return;
  ev.preventDefault();
  ev.stopPropagation();
  const start = {
    x: props.win.x,
    y: props.win.y,
    width: props.win.width,
    height: props.win.height,
  };
  const sx = ev.clientX;
  const sy = ev.clientY;
  const edges = {
    left: edge.includes('w'),
    right: edge.includes('e'),
    top: edge.startsWith('n'),
    bottom: edge.startsWith('s'),
  };
  track(ev, (e) =>
    schedule(() => {
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      const rect = { ...start };
      if (edges.right) rect.width = start.width + dx;
      if (edges.bottom) rect.height = start.height + dy;
      if (edges.left) {
        rect.x = start.x + dx;
        rect.width = start.width - dx;
      }
      if (edges.top) {
        rect.y = start.y + dy;
        rect.height = start.height - dy;
      }
      props.manager.stack.resize(props.win.id, rect, edges, { snap: !e.altKey });
    }),
  );
}

onBeforeUnmount(() => {
  cleanup?.();
  if (frame) cancelAnimationFrame(frame);
});
</script>

<template>
  <section
    class="dui-window"
    :class="{
      minimized: win.minimized,
      maximized: win.maximized,
      top: manager.stack.top()?.id === win.id,
    }"
    role="dialog"
    :aria-labelledby="titleId"
    :style="{
      transform: `translate(${win.x}px, ${win.y}px)`,
      width: `${win.width}px`,
      height: win.minimized ? `${TITLE_BAR_HEIGHT}px` : win.autoHeight ? 'auto' : `${win.height}px`,
      maxHeight: win.autoHeight ? `calc(100vh - ${win.y}px)` : undefined,
      zIndex: win.z,
    }"
    @pointerdown.capture="manager.stack.focus(win.id)"
    @focusin="manager.stack.focus(win.id)"
  >
    <header class="bar" @pointerdown="startDrag" @dblclick="manager.stack.toggleMinimize(win.id)">
      <DuiIcon v-if="win.icon" :name="win.icon" :size="16" class="icon" />
      <h2 :id="titleId" class="title">{{ win.title }}</h2>
      <div class="actions" @pointerdown.stop @dblclick.stop>
        <DuiIconButton
          v-for="control in controls"
          :key="control.id"
          :icon="control.icon"
          :label="control.label"
          size="sm"
          :data-testid="`window-control-${control.id}`"
          @click="control.onClick($event.currentTarget as HTMLElement)"
        />
        <span v-if="controls.length > 0" class="split" aria-hidden="true" />
        <DuiIconButton
          :icon="win.minimized ? 'chevrons-down' : 'chevrons-up'"
          :label="win.minimized ? t('ui.window.expand') : t('ui.window.collapse')"
          size="sm"
          @click="manager.stack.toggleMinimize(win.id)"
        />
        <DuiIconButton
          v-if="win.resizable"
          :icon="win.maximized ? 'minimize-2' : 'maximize-2'"
          :label="win.maximized ? t('ui.window.restore') : t('ui.window.maximize')"
          size="sm"
          @click="manager.stack.toggleMaximize(win.id)"
        />
        <DuiIconButton
          icon="x"
          :label="t('ui.window.close')"
          kbd="Esc"
          size="sm"
          @click="manager.close(win.id)"
        />
      </div>
    </header>
    <div v-if="!win.minimized" class="body">
      <button
        v-if="win.suspended"
        type="button"
        class="suspended"
        @click="manager.stack.focus(win.id)"
      >
        <DuiIcon name="hourglass" :size="22" :stroke-width="1.5" />
        <span>{{ t('ui.window.suspended') }}</span>
        <span class="hint">{{ t('ui.window.resume') }}</span>
      </button>
      <slot v-else />
    </div>
    <template v-if="win.resizable && !win.minimized && !win.maximized">
      <div
        v-for="edge in EDGES"
        :key="edge"
        class="handle"
        :class="`h-${edge}`"
        aria-hidden="true"
        @pointerdown="startResize($event, edge)"
      />
    </template>
  </section>
</template>

<style scoped>
.dui-window {
  position: fixed;
  left: 0;
  top: 0;
  display: flex;
  flex-direction: column;
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-lg);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  color: var(--dui-text);
  contain: layout style;
}
.dui-window.top {
  border-color: var(--dui-border-brass-strong);
}
.dui-window.maximized {
  border-radius: 0;
}
.bar {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  height: 40px;
  flex: none;
  padding: 0 var(--dui-space-1) 0 var(--dui-space-3);
  border-bottom: 1px solid var(--dui-border-brass);
  background: var(--dui-header-grad);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
  border-radius: var(--dui-radius-lg) var(--dui-radius-lg) 0 0;
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.bar::after {
  content: '';
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: -1px;
  height: 1px;
  pointer-events: none;
  background: linear-gradient(
    90deg,
    transparent,
    var(--dui-border-brass-strong) 30%,
    var(--dui-border-brass-strong) 70%,
    transparent
  );
}
.minimized .bar {
  border-bottom: 0;
  border-radius: var(--dui-radius-lg);
}
.minimized .bar::after {
  display: none;
}
.maximized .bar {
  cursor: default;
  border-radius: 0;
}
.bar:active {
  cursor: grabbing;
}
.icon {
  color: var(--dui-accent);
}
.title {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-bold);
  letter-spacing: 0.015em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.actions {
  display: flex;
  gap: 2px;
  cursor: default;
}
.split {
  width: 1px;
  margin: 6px 4px;
  background: var(--dui-divider);
}
.body {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}
.suspended {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--dui-space-2);
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--dui-text-secondary);
  cursor: pointer;
}
.suspended .hint {
  font-size: var(--dui-text-sm);
  color: var(--dui-accent);
}
.handle {
  position: absolute;
  touch-action: none;
}
.h-n,
.h-s {
  left: 8px;
  right: 8px;
  height: 6px;
  cursor: ns-resize;
}
.h-n {
  top: -3px;
}
.h-s {
  bottom: -3px;
}
.h-e,
.h-w {
  top: 8px;
  bottom: 8px;
  width: 6px;
  cursor: ew-resize;
}
.h-e {
  right: -3px;
}
.h-w {
  left: -3px;
}
.h-ne,
.h-nw,
.h-se,
.h-sw {
  width: 12px;
  height: 12px;
}
.h-ne {
  top: -4px;
  right: -4px;
  cursor: nesw-resize;
}
.h-sw {
  bottom: -4px;
  left: -4px;
  cursor: nesw-resize;
}
.h-nw {
  top: -4px;
  left: -4px;
  cursor: nwse-resize;
}
.h-se {
  bottom: -4px;
  right: -4px;
  cursor: nwse-resize;
}
</style>
