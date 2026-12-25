<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiCheckbox,
  DuiIcon,
  DuiIconButton,
  DuiPopover,
  useI18n,
  vTooltip,
  type TabItem,
} from '@delve/ui';

/**
 * Tabs of the character sheet drawn as icons after the name of the open one, with the list of the
 * tabs to show under the last button (`sheet.hbs` and `manage-tabs.hbs` of `foundryvtt/pf2e`).
 */
const props = defineProps<{
  modelValue: string;
  tabs: readonly TabItem[];
  /** Ids of the tabs that are shown. */
  shown: ReadonlySet<string>;
  editable: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [id: string]; show: [id: string, on: boolean] }>();
const { t } = useI18n();

const menu = ref(false);
const visible = computed(() => props.tabs.filter((tab) => props.shown.has(tab.id)));
const current = computed(() => props.tabs.find((tab) => tab.id === props.modelValue));

function onArrow(ev: KeyboardEvent, step: number): void {
  const list = visible.value;
  const at = list.findIndex((tab) => tab.id === props.modelValue);
  const next = list[(at + step + list.length) % list.length];
  if (!next) return;
  emit('update:modelValue', next.id);
  const nav = (ev.currentTarget as HTMLElement).parentElement;
  nav?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
}
</script>

<template>
  <nav class="nav">
    <h2 data-testid="pf2e-panel-title">{{ current?.label }}</h2>
    <div class="tabs" role="tablist">
      <button
        v-for="tab in visible"
        :key="tab.id"
        v-tooltip="tab.label"
        type="button"
        role="tab"
        :data-tab="tab.id"
        :aria-label="tab.label"
        :aria-selected="tab.id === modelValue"
        :tabindex="tab.id === modelValue ? 0 : -1"
        @click="emit('update:modelValue', tab.id)"
        @keydown.right.prevent="onArrow($event, 1)"
        @keydown.left.prevent="onArrow($event, -1)"
      >
        <DuiIcon :name="tab.icon ?? 'puzzle'" :size="18" />
      </button>
    </div>
    <DuiPopover
      v-if="editable"
      v-model:open="menu"
      placement="bottom-end"
      :label="t('pf2e.head.tabs')"
    >
      <template #trigger>
        <DuiIconButton
          icon="ellipsis-vertical"
          size="sm"
          :label="t('pf2e.head.tabs')"
          data-testid="pf2e-manage-tabs"
          @click="menu = !menu"
        />
      </template>
      <div class="menu">
        <DuiCheckbox
          v-for="tab in tabs"
          :key="tab.id"
          :model-value="shown.has(tab.id)"
          :label="tab.label"
          :data-testid="`pf2e-show-tab-${tab.id}`"
          @update:model-value="emit('show', tab.id, $event)"
        />
      </div>
    </DuiPopover>
  </nav>
</template>

<style scoped>
.nav {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 3px 12px;
  border-block: 1px solid var(--dui-border-brass-strong);
  background: var(--dui-panel);
}

h2 {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.15rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tabs {
  display: flex;
  gap: 1px;
}

.tabs button {
  display: grid;
  place-items: center;
  width: 32px;
  height: 30px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: var(--dui-radius-sm) var(--dui-radius-sm) 0 0;
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.tabs button:hover {
  background: var(--dui-hover);
  color: var(--dui-text);
}

.tabs button[aria-selected='true'] {
  border-bottom-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.menu {
  display: grid;
  gap: 7px;
  padding: 8px 10px;
}
</style>
