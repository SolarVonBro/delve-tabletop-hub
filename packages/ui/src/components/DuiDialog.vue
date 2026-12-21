<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIconButton from './DuiIconButton.vue';
import { focusableIn, trapTab } from './focusTrap';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    description?: string;
    /** `xl`: wide windows with their own navigation (Settings). */
    size?: 'sm' | 'md' | 'lg' | 'xl';
    /** Esc, the close button and a click on the backdrop close it. */
    dismissable?: boolean;
    /** Selector of the element focused on open (defaults to the first field or button). */
    initialFocus?: string;
  }>(),
  { description: undefined, size: 'md', dismissable: true, initialFocus: undefined },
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
  if (panel.value) trapTab(ev, panel.value);
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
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
    <div v-if="open" class="dui-dialog-scrim" @pointerdown.self="dismissable && close()">
      <div
        ref="panel"
        class="dui-dialog"
        :class="`s-${size}`"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="`${uid}-t`"
        :aria-describedby="description ? `${uid}-d` : undefined"
        tabindex="-1"
        @keydown="onKey"
      >
        <header class="head">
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
