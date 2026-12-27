<script setup lang="ts" generic="V extends string | number">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import { useFloating } from '../overlay/useFloating';
import DuiField from './DuiField.vue';
import type { ControlSize } from './DuiButton.vue';
import { filterOptions, moveActive, type SelectOption } from './options';

const props = withDefaults(
  defineProps<{
    modelValue: V | null;
    options: SelectOption<V>[];
    label?: string;
    hint?: string;
    placeholder?: string;
    size?: ControlSize;
    disabled?: boolean;
    /** Rendered matches; the rest are reached by typing more. */
    limit?: number;
    /** Enter also takes what is not in the list. */
    custom?: boolean;
    /** Empties itself after a choice: it adds to a list instead of holding a value. */
    adding?: boolean;
  }>(),
  {
    label: undefined,
    hint: undefined,
    placeholder: undefined,
    size: 'md',
    disabled: false,
    limit: 100,
    custom: false,
    adding: false,
  },
);
const emit = defineEmits<{ 'update:modelValue': [value: V]; custom: [text: string] }>();
const { t, tp } = useI18n();
const id = useId();
const listId = `${id}-list`;

const open = ref(false);
const query = ref('');
const active = ref(-1);
const wrap = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const { x, y, minWidth } = useFloating(wrap, list, open, { matchWidth: true });

const selected = computed(() => props.options.find((o) => o.value === props.modelValue) ?? null);
const matches = computed(() => filterOptions(props.options, open.value ? query.value : ''));
const shown = computed(() => matches.value.slice(0, props.limit));
const hidden = computed(() => matches.value.length - shown.value.length);

watch(
  selected,
  (s) => {
    if (!open.value) query.value = s?.label ?? '';
  },
  { immediate: true },
);

function show(): void {
  if (props.disabled || open.value) return;
  open.value = true;
  query.value = '';
  active.value = moveActive(shown.value, -1, 1);
}

function hide(): void {
  open.value = false;
  query.value = selected.value?.label ?? '';
}

function choose(i: number): void {
  const opt = shown.value[i];
  if (!opt || opt.disabled) return;
  emit('update:modelValue', opt.value);
  open.value = false;
  query.value = props.adding ? '' : opt.label;
}

watch(query, () => {
  if (open.value) active.value = moveActive(shown.value, -1, 1);
});
watch(active, () =>
  nextTick(() => list.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })),
);

function onKey(ev: KeyboardEvent): void {
  const k = ev.key;
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    ev.preventDefault();
    if (!open.value) return show();
    if (shown.value.length)
      active.value = moveActive(shown.value, active.value, k === 'ArrowDown' ? 1 : -1);
  } else if (k === 'Enter') {
    const text = query.value.trim();
    if (open.value && active.value >= 0) {
      ev.preventDefault();
      choose(active.value);
    } else if (props.custom && open.value && text) {
      ev.preventDefault();
      emit('custom', text);
      hide();
    }
  } else if (k === 'Escape' && open.value) {
    ev.preventDefault();
    ev.stopPropagation();
    hide();
  } else if (k === 'Tab') {
    if (open.value) hide();
  }
}

function onOutside(ev: PointerEvent): void {
  const target = ev.target as Node;
  if (!list.value?.contains(target) && !wrap.value?.contains(target)) hide();
}
watch(open, (isOpen) => {
  if (isOpen) document.addEventListener('pointerdown', onOutside, true);
  else document.removeEventListener('pointerdown', onOutside, true);
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onOutside, true));
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint">
    <div ref="wrap" class="dui-input" :class="[`s-${size}`, { disabled }]">
      <DuiIcon :name="selected?.icon ?? 'search'" :size="16" class="lead" />
      <input
        :id="id"
        v-model="query"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="listId"
        :aria-activedescendant="open && active >= 0 ? `${listId}-${active}` : undefined"
        :placeholder="placeholder ?? t('ui.search')"
        :disabled="disabled"
        autocomplete="off"
        spellcheck="false"
        @focus="show"
        @click="show"
        @keydown="onKey"
      />
      <DuiIcon name="chevron-down" :size="16" class="lead" />
    </div>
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
          v-for="(opt, i) in shown"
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
          @pointerenter="!opt.disabled && (active = i)"
          @pointerdown.prevent
          @click="choose(i)"
        >
          <DuiIcon v-if="opt.icon" :name="opt.icon" :size="16" />
          <span class="text">
            <span class="label">{{ opt.label }}</span>
            <span v-if="opt.description" class="description">{{ opt.description }}</span>
          </span>
          <DuiIcon v-if="opt.value === modelValue" name="check" :size="16" class="check" />
        </li>
        <li v-if="!shown.length" class="dui-listbox-note" role="presentation">
          {{ t('ui.noResults') }}
        </li>
        <li v-else-if="hidden > 0" class="dui-listbox-note" role="presentation">
          {{ tp('ui.list.more', hidden) }}
        </li>
      </ul>
    </Teleport>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped src="./listbox.css"></style>
<style scoped>
.lead {
  color: var(--dui-text-muted);
}
</style>
