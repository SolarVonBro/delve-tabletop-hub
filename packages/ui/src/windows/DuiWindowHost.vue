<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';
import DuiWindow from './DuiWindow.vue';
import { useWindows } from './windows';

const props = withDefaults(
  defineProps<{
    /** Screen edges taken by fixed UI (sidebar, top bar): windows stay out of them. */
    inset?: { top?: number; right?: number; bottom?: number; left?: number };
    closeOnEscape?: boolean;
  }>(),
  { inset: () => ({}), closeOnEscape: true },
);

const manager = useWindows();
/** Fresh copies on every change: the stack mutates its objects, props must see new ones. */
const windows = computed(() => {
  void manager.version.value;
  return manager.stack.list().map((w) => ({ ...w }));
});

function updateArea(): void {
  const i = props.inset;
  const top = i.top ?? 0;
  const left = i.left ?? 0;
  manager.setWorkArea({
    x: left,
    y: top,
    width: Math.max(320, window.innerWidth - left - (i.right ?? 0)),
    height: Math.max(240, window.innerHeight - top - (i.bottom ?? 0)),
  });
}

function isEditable(el: Element | null): el is HTMLElement {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable ||
      el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'checkbox'))
  );
}

/** Esc: first leaves a text field, then closes the focused window. */
function onKey(ev: KeyboardEvent): void {
  if (!props.closeOnEscape || ev.key !== 'Escape' || ev.defaultPrevented) return;
  const active = document.activeElement;
  const inWindow = active?.closest('.dui-window');
  if (isEditable(active) && inWindow) {
    active.blur();
    ev.preventDefault();
    return;
  }
  if (!manager.stack.top()) return;
  ev.preventDefault();
  void manager.closeTop();
}

watch(() => props.inset, updateArea, { deep: true });
onMounted(() => {
  updateArea();
  window.addEventListener('resize', updateArea, { passive: true });
  document.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', updateArea);
  document.removeEventListener('keydown', onKey);
});
</script>

<template>
  <div class="dui-window-layer">
    <DuiWindow v-for="win in windows" :key="win.id" :win="win" :manager="manager">
      <component
        :is="manager.content(win.id)?.component"
        v-if="manager.content(win.id)"
        v-bind="manager.content(win.id)?.props"
        :window-id="win.id"
      />
    </DuiWindow>
  </div>
</template>

<style scoped>
.dui-window-layer {
  position: fixed;
  inset: 0;
  z-index: var(--dui-z-windows);
  pointer-events: none;
}
.dui-window-layer > :deep(.dui-window) {
  pointer-events: auto;
}
</style>
