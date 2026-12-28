<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type {
  ActorItemAnswer,
  ActorItemChoice,
  ActorItemField,
  ActorItemQuestion,
} from '@delve/sdk';
import {
  DuiButton,
  DuiCheckbox,
  DuiDialog,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  DuiVirtualList,
  filterOptions,
  useI18n,
} from '@delve/ui';
import { readDragPayload, type DelveDragPayload } from '../../state/dragDrop';

/**
 * The question of an item that is being added (`PickAThingPrompt` of `foundryvtt/pf2e`): up to nine
 * answers are buttons, more of them a list with a search, where an own answer may be typed in.
 */
const props = defineProps<{
  question: ActorItemQuestion;
  /** The last answer is being checked. */
  busy?: boolean;
  shift?: number;
}>();
const emit = defineEmits<{
  answer: [answer: ActorItemAnswer];
  drop: [payload: DelveDragPayload | null];
  /** Show the item behind an answer. */
  view: [ref: string];
  close: [];
}>();

const { t } = useI18n();
const MAX_BUTTONS = 9;
const ROW_HEIGHT = 36;

const isList = computed(
  () => props.question.allowCustom === true || props.question.choices.length > MAX_BUTTONS,
);

interface Row {
  readonly value: number;
  readonly label: string;
  /** Without it the row adds the typed text. */
  readonly choice?: ActorItemChoice;
}
const query = ref('');
const picked = ref(-1);
const list = ref<{ scrollToIndex: (index: number) => void } | null>(null);
const rows = computed<Row[]>(() => {
  const all = props.question.choices.map((choice, value): Row => ({
    value,
    label: choice.label,
    choice,
  }));
  const found: Row[] = filterOptions(all, query.value);
  const text = query.value.trim().replace(/\s+/g, ' ');
  const isListed = found.some((r) => r.label.toLowerCase() === text.toLowerCase());
  return props.question.allowCustom && text && !isListed
    ? [...found, { value: -2, label: text }]
    : found;
});
/** Searching does not change the size of the window. */
const listHeight = computed(
  () =>
    `calc(${(Math.min(Math.max(props.question.choices.length, 3), 8) * ROW_HEIGHT) / 16}rem + 2px)`,
);
const current = computed(() => rows.value.findIndex((r) => r.value === picked.value));

// Typing leads to the best match, so Enter saves it
watch(query, (text) => {
  if (current.value < 0 || text.trim())
    picked.value = text.trim() ? (rows.value[0]?.value ?? -1) : -1;
});
// The next question of the same item
watch(
  () => `${props.question.itemName}/${props.question.flag}`,
  () => {
    query.value = '';
    picked.value = -1;
  },
);

async function move(step: 1 | -1): Promise<void> {
  const count = rows.value.length;
  if (count === 0) return;
  const index =
    current.value < 0 ? (step > 0 ? 0 : count - 1) : (current.value + step + count) % count;
  picked.value = rows.value[index]!.value;
  await nextTick();
  list.value?.scrollToIndex(index);
}

function choose(choice: ActorItemChoice): void {
  if (!props.busy) emit('answer', { kind: 'value', value: choice.value });
}
function save(): void {
  const row = rows.value[current.value];
  if (!row || props.busy) return;
  if (row.choice) choose(row.choice);
  else emit('answer', { kind: 'custom', text: row.label });
}

const given = ref<Record<string, string | boolean>>({});
type SelectField = Extract<ActorItemField, { kind: 'select' }>;
const optionsOf = (field: SelectField): SelectField['options'] =>
  field.options.filter((option) =>
    Object.entries(option.when ?? {}).every(([name, value]) => given.value[name] === value),
  );
const chosenOf = (field: SelectField): SelectField['options'][number] | undefined => {
  const options = optionsOf(field);
  return options.find((option) => option.value === given.value[field.name]) ?? options[0];
};
/** Another kind of item may not have the chosen rank: then the first one that fits is taken. */
function settle(): void {
  for (const field of props.question.form?.fields ?? []) {
    const value =
      field.kind === 'checkbox'
        ? (given.value[field.name] ?? field.initial)
        : (chosenOf(field)?.value ?? '');
    given.value = { ...given.value, [field.name]: value };
  }
}
function give(name: string, value: string | boolean): void {
  given.value = { ...given.value, [name]: value };
  settle();
}
watch(
  () => props.question.form,
  () => {
    given.value = {};
    settle();
  },
  { immediate: true },
);
function submitForm(): void {
  if (!props.busy) emit('answer', { kind: 'value', value: { ...given.value } });
}

const dropOver = ref(false);
function onDrop(ev: DragEvent): void {
  dropOver.value = false;
  if (props.question.dropLabel && !props.busy) emit('drop', readDragPayload(ev));
}
</script>

<template>
  <DuiDialog
    open
    :modal="false"
    :title="question.itemName"
    size="sm"
    :shift="shift"
    @close="emit('close')"
  >
    <div class="icd" data-testid="item-choice-dialog" :aria-busy="busy">
      <div class="icd-head">
        <img :src="question.img" alt="" class="icd-img" />
        <span>{{ question.prompt }}</span>
      </div>
      <p v-if="question.note" class="icd-note" role="alert">
        <DuiIcon name="triangle-alert" :size="16" />
        <span>{{ question.note }}</span>
      </p>

      <form v-if="question.form" class="icd-form" @submit.prevent="submitForm">
        <template v-for="field in question.form.fields" :key="field.name">
          <DuiCheckbox
            v-if="field.kind === 'checkbox'"
            :model-value="given[field.name] === true"
            :label="field.label"
            :disabled="busy"
            :data-testid="`item-choice-${field.name}`"
            @update:model-value="give(field.name, $event)"
          />
          <div v-else class="icd-field">
            <DuiSelect
              class="icd-select"
              :model-value="String(given[field.name] ?? '')"
              :options="optionsOf(field).map(({ value, label }) => ({ value, label }))"
              :label="field.label"
              :disabled="busy"
              :data-testid="`item-choice-${field.name}`"
              @update:model-value="give(field.name, $event)"
            />
            <DuiIconButton
              v-if="chosenOf(field)?.ref"
              icon="info"
              :label="t('game.itemChoice.viewItem', { name: chosenOf(field)!.label })"
              @click="emit('view', chosenOf(field)!.ref!)"
            />
          </div>
        </template>
      </form>

      <template v-else-if="isList">
        <DuiTextField
          v-model="query"
          icon="search"
          clearable
          autocomplete="off"
          :placeholder="
            t(question.allowCustom ? 'game.itemChoice.searchCustom' : 'game.itemChoice.search')
          "
          data-testid="item-choice-search"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="save"
        />
        <div class="icd-list" :style="{ height: listHeight }">
          <DuiVirtualList
            v-if="rows.length > 0"
            ref="list"
            v-slot="{ item: row }"
            :items="rows"
            :item-height="ROW_HEIGHT"
            :item-key="(row) => row.value"
            role="listbox"
            :label="question.prompt"
          >
            <div class="icd-row" :class="{ on: row.value === picked }">
              <button
                type="button"
                role="option"
                tabindex="-1"
                class="icd-pick"
                :aria-selected="row.value === picked"
                data-testid="item-choice-row"
                @click="picked = row.value"
                @dblclick="save"
              >
                <img
                  v-if="row.choice?.img"
                  :src="row.choice.img"
                  alt=""
                  class="icd-img"
                  loading="lazy"
                />
                <span class="icd-label">{{
                  row.choice ? row.label : t('game.itemChoice.addCustom', { value: row.label })
                }}</span>
                <span v-if="row.choice?.group" class="icd-group">{{ row.choice.group }}</span>
              </button>
              <DuiIconButton
                v-if="row.choice?.ref"
                icon="info"
                size="sm"
                :label="t('game.itemChoice.viewItem', { name: row.label })"
                @click="emit('view', row.choice.ref)"
              />
            </div>
          </DuiVirtualList>
          <p v-else class="icd-empty">{{ t('game.itemChoice.nothingFound') }}</p>
        </div>
      </template>

      <div v-else-if="question.choices.length > 0" class="icd-buttons">
        <div v-for="(choice, index) in question.choices" :key="index" class="icd-choice">
          <button
            type="button"
            class="icd-pick icd-button"
            :disabled="busy"
            data-testid="item-choice-option"
            @click="choose(choice)"
          >
            <img v-if="choice.img" :src="choice.img" alt="" class="icd-img" />
            <span class="icd-label">{{ choice.label }}</span>
            <span v-if="choice.group" class="icd-group">{{ choice.group }}</span>
          </button>
          <DuiIconButton
            v-if="choice.ref"
            icon="info"
            :label="t('game.itemChoice.viewItem', { name: choice.label })"
            @click="emit('view', choice.ref)"
          />
        </div>
      </div>

      <div
        v-if="question.dropLabel"
        class="icd-drop"
        :class="{ over: dropOver }"
        data-testid="item-choice-drop"
        @dragover.prevent="dropOver = true"
        @dragleave="dropOver = false"
        @drop.prevent.stop="onDrop"
      >
        <DuiIcon name="download" :size="16" />
        <span>{{ t('game.itemChoice.drop', { label: question.dropLabel }) }}</span>
      </div>
    </div>
    <template #footer>
      <DuiButton v-tooltip="t('game.itemChoice.cancelHint')" variant="ghost" @click="emit('close')">
        {{ t('ui.cancel') }}
      </DuiButton>
      <DuiButton
        v-if="question.noneLabel"
        :disabled="busy"
        data-testid="item-choice-none"
        @click="emit('answer', { kind: 'none' })"
      >
        {{ question.noneLabel }}
      </DuiButton>
      <DuiButton
        v-if="question.form"
        variant="primary"
        :disabled="busy"
        data-testid="item-choice-submit"
        @click="submitForm"
      >
        {{ question.form.submitLabel }}
      </DuiButton>
      <DuiButton
        v-else-if="isList"
        variant="primary"
        :disabled="busy || current < 0"
        data-testid="item-choice-save"
        @click="save"
      >
        {{ t('game.itemChoice.save') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.icd {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.icd-head,
.icd-note,
.icd-drop {
  display: flex;
  align-items: center;
  gap: 8px;
}
.icd-img {
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 4px;
  object-fit: contain;
}
.icd-note {
  margin: 0;
  padding: 7px 10px;
  border: 1px solid var(--dui-warning);
  border-radius: 6px;
  color: var(--dui-warning);
  font-size: 13px;
}
.icd-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.icd-field {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}
.icd-select {
  flex: 1;
  min-width: 0;
}
.icd-list {
  overflow: hidden;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
}
.icd-row {
  display: flex;
  align-items: center;
  padding-right: 4px;
}
.icd-row:hover {
  background: var(--dui-raised);
}
.icd-row.on {
  background: var(--dui-accent-soft);
}
.icd-pick {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
  min-width: 0;
  height: 100%;
  padding: 0 10px;
  border: 0;
  background: none;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.icd-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.icd-group {
  flex: none;
  margin-left: auto;
  color: var(--dui-text-muted);
  font-size: 0.78rem;
}
.icd-empty {
  margin: 0;
  padding: 8px 10px;
  color: var(--dui-text-secondary);
}
.icd-buttons {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.icd-choice {
  display: flex;
  align-items: center;
  gap: 6px;
}
.icd-button {
  height: auto;
  padding: 7px 10px;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
  background: var(--dui-raised);
}
.icd-button .icd-label {
  white-space: normal;
}
.icd-button:hover:not(:disabled),
.icd-button:focus-visible {
  border-color: var(--dui-accent);
}
.icd-button:disabled {
  opacity: 0.6;
  cursor: default;
}
.icd-drop {
  padding: 10px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: 6px;
  color: var(--dui-text-secondary);
  font-size: 13px;
}
.icd-drop.over {
  border-color: var(--dui-accent);
  color: var(--dui-text);
}
</style>
