<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import { isTopDialog, pushDialog, removeDialog } from './dialogStack';
import DuiIconButton from './DuiIconButton.vue';
import { focusableIn, trapTab } from './focusTrap';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    description?: string;
    /** `xl`: wide windows with their own navigation (Settings). */
    size?: 'sm' | 'compact' | 'md' | 'lg' | 'xl';
    /** Esc, the close button and a click on the backdrop close it. */
    dismissable?: boolean;
    /** Off: no backdrop, the page behind stays usable and the header moves the window. */
    modal?: boolean;
    /** Selector of the element focused on open (defaults to the first field or button). */
    initialFocus?: string;
    /** How many windows of the same kind lie under this one: it is moved aside to leave them visible. */
    shift?: number;
  }>(),
  {
    description: undefined,
    size: 'md',
    dismissable: true,
    modal: true,
    initialFocus: undefined,
    shift: 0,
  },
);
const emit = defineEmits<{ 'update:open': [value: boolean]; close: [] }>();
const { t } = useI18n();
const uid = useId();
const panel = ref<HTMLElement | null>(null);
let returnTo: HTMLElement | null = null;

function close(): void {
  emit('update:open', false);
  emit('close');
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    if (props.dismissable) close();
    return;
  }
  if (props.modal && panel.value) trapTab(ev, panel.value);
}

/**
 * The focus can be on the page: there is no backdrop, or the focused button of the dialog has gone.
 * Escape still closes this window before anything else.
 */
function onPageKey(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape' || ev.defaultPrevented || !isTopDialog(dialogId)) return;
  if (!props.dismissable && !props.modal) return;
  ev.preventDefault();
  if (props.dismissable) close();
}
const dialogId = Symbol('dialog');
function leave(): void {
  removeDialog(dialogId);
  document.removeEventListener('keydown', onPageKey);
}
watch(
  () => props.open,
  (isOpen) => {
    if (typeof document === 'undefined') return;
    leave();
    if (!isOpen) return;
    pushDialog(dialogId);
    document.addEventListener('keydown', onPageKey);
  },
  { immediate: true },
);
onBeforeUnmount(leave);

const offset = ref({ x: 0, y: 0 });
function onHeaderDown(ev: PointerEvent): void {
  if (props.modal || ev.button !== 0 || (ev.target as Element).closest('button')) return;
  const header = ev.currentTarget as HTMLElement;
  const box = panel.value?.getBoundingClientRect();
  if (!box) return;
  const start = { x: ev.clientX - offset.value.x, y: ev.clientY - offset.value.y };
  const home = { x: box.left - offset.value.x, y: box.top - offset.value.y };
  const move = (e: PointerEvent): void => {
    // The header must stay within reach
    offset.value = {
      x: Math.max(80 - home.x - box.width, Math.min(window.innerWidth - 80 - home.x, e.clientX - start.x)),
      y: Math.max(-home.y, Math.min(window.innerHeight - 40 - home.y, e.clientY - start.y)),
    };
  };
  const stop = (): void => {
    header.removeEventListener('pointermove', move);
    header.removeEventListener('pointerup', stop);
    header.removeEventListener('pointercancel', stop);
  };
  header.setPointerCapture(ev.pointerId);
  header.addEventListener('pointermove', move);
  header.addEventListener('pointerup', stop);
  header.addEventListener('pointercancel', stop);
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      offset.value = { x: props.shift * 28, y: props.shift * 28 };
      returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      await nextTick();
      const root = panel.value;
      if (!root) return;
      const target =
        (props.initialFocus ? root.querySelector<HTMLElement>(props.initialFocus) : null) ??
        focusableIn(root).find((el) => !el.classList.contains('dui-dialog-close')) ??
        root;
      target.focus();
    } else if (returnTo?.isConnected) {
      returnTo.focus();
      returnTo = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => returnTo?.isConnected && returnTo.focus());
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="dui-dialog-scrim" :class="{ free: !modal }" @pointerdown.self="dismissable && close()">
      <div
        ref="panel"
        class="dui-dialog"
        :class="`s-${size}`"
        role="dialog"
        :style="modal ? undefined : { transform: `translate(${offset.x}px, ${offset.y}px)` }"
        :aria-modal="modal"
        :aria-labelledby="`${uid}-t`"
        :aria-describedby="description ? `${uid}-d` : undefined"
        tabindex="-1"
        @keydown="onKey"
      >
        <header class="head" @pointerdown="onHeaderDown">
          <div class="titles">
            <h2 :id="`${uid}-t`" class="title">{{ title }}</h2>
            <p v-if="description" :id="`${uid}-d`" class="description">{{ description }}</p>
          </div>
          <DuiIconButton
            v-if="dismissable"
            class="dui-dialog-close"
            icon="x"
            :label="t('ui.close')"
            :tooltip="false"
            @click="close"
          />
        </header>
        <div class="body"><slot /></div>
        <footer v-if="$slots.footer" class="foot"><slot name="footer" /></footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dui-dialog-scrim {
  position: fixed;
  inset: 0;
  z-index: var(--dui-z-dialog);
  display: grid;
  place-items: center;
  padding: var(--dui-space-6);
  background: var(--dui-scrim);
}
.dui-dialog-scrim.free {
  background: none;
  pointer-events: none;
}
.free .dui-dialog {
  pointer-events: auto;
}
.free .head {
  cursor: move;
  touch-action: none;
}
.dui-dialog {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 32rem;
  max-height: calc(100vh - 3rem);
  background: var(--dui-surface-grad);
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-lg);
  box-shadow: var(--dui-shadow-3), var(--dui-brass-outline);
  color: var(--dui-text);
}
.s-sm {
  max-width: 24rem;
}
.s-compact {
  max-width: 26.25rem;
}
.s-lg {
  max-width: 46rem;
}
.s-xl {
  max-width: 68rem;
  height: min(48rem, calc(100vh - 3rem));
}
.s-xl .body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.head {
  display: flex;
  align-items: flex-start;
  gap: var(--dui-space-3);
  padding: var(--dui-space-4) var(--dui-space-5) var(--dui-space-3);
  border-bottom: 1px solid var(--dui-border-brass);
  background: var(--dui-header-grad);
  border-radius: var(--dui-radius-lg) var(--dui-radius-lg) 0 0;
}
.titles {
  flex: 1;
  min-width: 0;
}
.title {
  margin: 0;
  font-family: var(--dui-font-heading);
  font-size: var(--dui-text-2xl);
  line-height: var(--dui-leading-2xl);
  font-weight: var(--dui-weight-bold);
  letter-spacing: 0.015em;
}
.description {
  margin: var(--dui-space-1) 0 0;
  color: var(--dui-text-secondary);
}
.body {
  padding: var(--dui-space-4) var(--dui-space-5) var(--dui-space-5);
  overflow: auto;
}
.foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--dui-space-2);
  padding: var(--dui-space-3) var(--dui-space-5);
  border-top: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
  border-radius: 0 0 var(--dui-radius-lg) var(--dui-radius-lg);
}
</style>
