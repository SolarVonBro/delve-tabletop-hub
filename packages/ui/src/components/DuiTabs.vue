<script setup lang="ts">
import { useId } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';

export interface TabItem {
  id: string;
  label: string;
  icon?: string;
  /** Counter after the label (unread messages, combatants). */
  badge?: string | number;
  disabled?: boolean;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    tabs: TabItem[];
    /** Accessible name of the tab list. */
    label: string;
    orientation?: 'horizontal' | 'vertical';
    /** Tabs that fill the width equally (sidebar). */
    stretch?: boolean;
  }>(),
  { orientation: 'horizontal', stretch: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const base = useId();

function onKey(ev: KeyboardEvent): void {
  const enabled = props.tabs.filter((t) => !t.disabled);
  const idx = enabled.findIndex((t) => t.id === props.modelValue);
  const prev = props.orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  const next = props.orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';
  let target = -1;
  if (ev.key === next) target = (idx + 1) % enabled.length;
  else if (ev.key === prev) target = (idx - 1 + enabled.length) % enabled.length;
  else if (ev.key === 'Home') target = 0;
  else if (ev.key === 'End') target = enabled.length - 1;
  if (target < 0) return;
  ev.preventDefault();
  const tab = enabled[target]!;
  emit('update:modelValue', tab.id);
  (ev.currentTarget as HTMLElement)
    .querySelector<HTMLElement>(`#${CSS.escape(`${base}-${tab.id}`)}`)
    ?.focus();
}
</script>

<template>
  <div class="dui-tabs" :class="orientation">
    <div
      class="list"
      :class="{ stretch }"
      role="tablist"
      :aria-label="label"
      :aria-orientation="orientation"
      @keydown="onKey"
    >
      <button
        v-for="tab in tabs"
        :id="`${base}-${tab.id}`"
        :key="tab.id"
        type="button"
        role="tab"
        class="tab"
        :class="{ on: tab.id === modelValue }"
        :aria-selected="tab.id === modelValue"
        :aria-controls="`${base}-panel`"
        :tabindex="tab.id === modelValue ? 0 : -1"
        :disabled="tab.disabled"
        @click="emit('update:modelValue', tab.id)"
      >
        <DuiIcon v-if="tab.icon" :name="tab.icon" :size="orientation === 'vertical' ? 18 : 16" />
        <span class="label">{{ tab.label }}</span>
        <span v-if="tab.badge !== undefined && tab.badge !== ''" class="badge">{{
          tab.badge
        }}</span>
      </button>
    </div>
    <div
      v-if="$slots.default"
      :id="`${base}-panel`"
      class="panel"
      role="tabpanel"
      :aria-labelledby="`${base}-${modelValue}`"
      tabindex="0"
    >
      <slot :active="modelValue" />
    </div>
  </div>
</template>

<style scoped>
.dui-tabs {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}
.dui-tabs.vertical {
  flex-direction: row;
}
.list {
  display: flex;
  gap: var(--dui-space-1);
  border-bottom: 1px solid var(--dui-border-brass);
  overflow-x: auto;
  scrollbar-width: none;
  flex: none;
}
.vertical > .list {
  flex-direction: column;
  gap: 2px;
  border-bottom: 0;
  border-right: 1px solid var(--dui-divider);
  padding-right: var(--dui-space-2);
  min-width: 12rem;
  overflow: visible;
}
.list.stretch > .tab {
  flex: 1;
  justify-content: center;
}
.tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-2);
  height: var(--dui-control-lg);
  padding: 0 var(--dui-space-3);
  border: 0;
  background: transparent;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-medium);
  white-space: nowrap;
  cursor: pointer;
  border-radius: var(--dui-radius-md) var(--dui-radius-md) 0 0;
  transition: color var(--dui-duration-fast) var(--dui-ease);
}
.tab:hover:not(:disabled) {
  color: var(--dui-text);
}
.tab.on {
  color: var(--dui-accent);
  background: var(--dui-accent-soft);
}
.tab.on::after {
  content: '';
  position: absolute;
  left: var(--dui-space-2);
  right: var(--dui-space-2);
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(
    90deg,
    var(--dui-accent-active),
    var(--dui-accent-hover),
    var(--dui-accent-active)
  );
}
.vertical > .list > .tab {
  height: var(--dui-control-md);
  padding: 0 var(--dui-space-3);
  border-radius: var(--dui-radius-md);
  justify-content: flex-start;
}
.vertical > .list > .tab:hover:not(:disabled):not(.on) {
  background: var(--dui-hover);
}
.vertical > .list > .tab.on {
  background: var(--dui-accent-soft);
  color: var(--dui-text);
}
.vertical > .list > .tab.on::after {
  left: auto;
  right: auto;
  top: 6px;
  bottom: 6px;
  left: -2px;
  width: 3px;
  height: auto;
}
.tab:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.label {
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge {
  min-width: 1.25rem;
  padding: 0 0.375rem;
  border-radius: var(--dui-radius-full);
  background: var(--dui-accent-soft-strong);
  color: var(--dui-accent);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  line-height: 1.125rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.vertical > .list > .tab > .badge {
  margin-left: auto;
}
.panel {
  /* Visually hidden inputs of switches are absolute: without this they stretch the scroller outside */
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
}
.panel:focus-visible {
  box-shadow: none;
}
.vertical > .panel {
  padding-left: var(--dui-space-5);
}
</style>
