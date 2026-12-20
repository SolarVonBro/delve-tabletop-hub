<script setup lang="ts" generic="V extends string | number">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import { useFloating } from '../overlay/useFloating';
import DuiField from './DuiField.vue';
import type { ControlSize } from './DuiButton.vue';
import { moveActive, typeahead, type SelectOption } from './options';

const props = withDefaults(
  defineProps<{
    modelValue: V | null;
    options: SelectOption<V>[];
    label?: string;
    hint?: string;
    error?: string;
    placeholder?: string;
    size?: ControlSize;
    disabled?: boolean;
    inline?: boolean;
  }>(),
  {
    label: undefined,
    hint: undefined,
    error: undefined,
    placeholder: undefined,
    size: 'md',
    disabled: false,
    inline: false,
  },
);
const emit = defineEmits<{ 'update:modelValue': [value: V] }>();
const { t } = useI18n();
const id = useId();
const listId = `${id}-list`;

const open = ref(false);
const active = ref(-1);
const trigger = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const { x, y, minWidth } = useFloating(trigger, list, open, { matchWidth: true });

const selectedIndex = computed(() => props.options.findIndex((o) => o.value === props.modelValue));
const selected = computed(() => props.options[selectedIndex.value] ?? null);

let typed = '';
let typedAt = 0;

function show(): void {
  if (props.disabled || open.value) return;
  open.value = true;
  active.value = selectedIndex.value >= 0 ? selectedIndex.value : moveActive(props.options, -1, 1);
}

function hide(): void {
  open.value = false;
}

function choose(i: number): void {
  const opt = props.options[i];
  if (!opt || opt.disabled) return;
  emit('update:modelValue', opt.value);
  hide();
  trigger.value?.focus();
}

function onKey(ev: KeyboardEvent): void {
  const k = ev.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    ev.preventDefault();
    if (!open.value) return show();
    active.value = moveActive(props.options, active.value, k === 'ArrowDown' ? 1 : -1);
  } else if (k === 'Home' || k === 'End') {
    if (!open.value) return;
    ev.preventDefault();
    active.value =
      k === 'Home' ? moveActive(props.options, -1, 1) : moveActive(props.options, 0, -1);
  } else if (k === 'Enter' || k === ' ') {
    ev.preventDefault();
    if (open.value && active.value >= 0) choose(active.value);
    else show();
  } else if (k === 'Escape' && open.value) {
    ev.preventDefault();
    ev.stopPropagation();
    hide();
  } else if (k === 'Tab') {
    hide();
  } else if (k.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    const now = Date.now();
    typed = now - typedAt > 700 ? k : typed + k;
    typedAt = now;
    const from = open.value ? active.value : selectedIndex.value;
    const hit = typeahead(props.options, typed, typed.length > 1 ? from - 1 : from);
    if (hit < 0) return;
    if (open.value) active.value = hit;
    else emit('update:modelValue', props.options[hit]!.value);
  }
}

function onOutside(ev: PointerEvent): void {
  const target = ev.target as Node;
  if (!list.value?.contains(target) && !trigger.value?.contains(target)) hide();
}

watch(open, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', onOutside, true);
    nextTick(() => list.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' }));
  } else document.removeEventListener('pointerdown', onOutside, true);
});
watch(active, () =>
  nextTick(() => list.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })),
);
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside, true));
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint" :error="error" :inline="inline">
    <button
      :id="id"
      ref="trigger"
      type="button"
      class="dui-input dui-select"
      :class="[`s-${size}`, { invalid: !!error, disabled, open }]"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="listId"
      :aria-activedescendant="open && active >= 0 ? `${listId}-${active}` : undefined"
      :disabled="disabled"
      @click="open ? hide() : show()"
      @keydown="onKey"
    >
      <DuiIcon v-if="selected?.icon" :name="selected.icon" :size="16" class="lead" />
      <span class="value" :class="{ placeholder: !selected }">
        {{ selected?.label ?? placeholder ?? t('ui.select.placeholder') }}
      </span>
      <DuiIcon name="chevron-down" :size="16" class="chevron" />
    </button>
    <Teleport to="body">
      <ul
        v-if="open"
        :id="listId"
        ref="list"
        class="dui-listbox"
        role="listbox"
        :aria-label="label"
        :style="{
          transform: `translate(${x}px, ${y}px)`,
          minWidth: minWidth ? `${minWidth}px` : undefined,
        }"
      >
        <li
          v-for="(opt, i) in options"
          :id="`${listId}-${i}`"
          :key="String(opt.value)"
          class="dui-option"
          :class="{
            active: i === active,
            selected: opt.value === modelValue,
            disabled: opt.disabled,
          }"
          role="option"
          :aria-selected="opt.value === modelValue"
          :aria-disabled="opt.disabled || undefined"
          @pointerenter="!opt.disabled && (active = i)"
          @click="choose(i)"
        >
          <DuiIcon v-if="opt.icon" :name="opt.icon" :size="16" />
          <span class="text">
            <span class="label">{{ opt.label }}</span>
            <span v-if="opt.description" class="description">{{ opt.description }}</span>
          </span>
          <DuiIcon v-if="opt.value === modelValue" name="check" :size="16" class="check" />
        </li>
      </ul>
    </Teleport>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped src="./listbox.css"></style>
<style scoped>
.dui-select {
  width: 100%;
  cursor: pointer;
  text-align: left;
}
.dui-select.open {
  border-color: var(--dui-accent);
}
.value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.placeholder {
  color: var(--dui-text-muted);
}
.lead,
.chevron {
  color: var(--dui-text-muted);
}
</style>
