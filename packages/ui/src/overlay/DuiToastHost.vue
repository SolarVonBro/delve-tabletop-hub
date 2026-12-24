<script setup lang="ts">
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import { armToast, dismissToast, holdToast, toastState, type Toast } from './toasts';

const { t } = useI18n();
const ICONS: Record<Toast['tone'], string> = {
  info: 'info',
  success: 'circle-check',
  warning: 'triangle-alert',
  danger: 'circle-alert',
};
</script>

<template>
  <section class="dui-toasts" :aria-label="t('ui.toast.region')">
    <div
      v-for="toast in toastState.items"
      :key="toast.id"
      class="toast"
      :class="`t-${toast.tone}`"
      :role="toast.tone === 'danger' ? 'alert' : 'status'"
      @pointerenter="holdToast(toast.id)"
      @pointerleave="armToast(toast.id)"
    >
      <DuiIcon :name="ICONS[toast.tone]" :size="18" class="icon" />
      <div class="text">
        <p class="title">{{ toast.title }}</p>
        <p v-if="toast.message" class="message">{{ toast.message }}</p>
        <button
          v-if="toast.action"
          type="button"
          class="action"
          @click="
            toast.action.onSelect();
            dismissToast(toast.id);
          "
        >
          {{ toast.action.label }}
        </button>
      </div>
      <button
        type="button"
        class="close"
        :aria-label="t('ui.toast.dismiss')"
        @click="dismissToast(toast.id)"
      >
        <DuiIcon name="x" :size="16" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.dui-toasts {
  position: fixed;
  right: calc(var(--dui-space-4) + var(--dui-toast-offset));
  bottom: var(--dui-space-4);
  z-index: var(--dui-z-toast);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--dui-space-2);
  pointer-events: none;
}
.toast {
  --c: var(--dui-info);
  pointer-events: auto;
  display: flex;
  align-items: flex-start;
  gap: var(--dui-space-3);
  width: min(24rem, calc(100vw - 2rem));
  padding: var(--dui-space-3) var(--dui-space-3) var(--dui-space-3) var(--dui-space-4);
  background: var(--dui-overlay);
  border: 1px solid var(--dui-border);
  border-left: 3px solid var(--c);
  border-radius: var(--dui-radius-md);
  box-shadow: var(--dui-shadow-2);
  animation: dui-toast-in var(--dui-duration-base) var(--dui-ease);
}
.t-success {
  --c: var(--dui-success);
}
.t-warning {
  --c: var(--dui-warning);
}
.t-danger {
  --c: var(--dui-danger);
}
.icon {
  color: var(--c);
  margin-top: 1px;
}
.text {
  flex: 1;
  min-width: 0;
}
.title {
  margin: 0;
  font-weight: var(--dui-weight-semibold);
}
.message {
  margin: 2px 0 0;
  color: var(--dui-text-secondary);
}
.action {
  margin-top: var(--dui-space-2);
  padding: 0;
  border: 0;
  background: none;
  color: var(--dui-accent);
  font-weight: var(--dui-weight-semibold);
  cursor: pointer;
}
.close {
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}
.close:hover {
  background: var(--dui-hover);
  color: var(--dui-text);
}
@keyframes dui-toast-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>
