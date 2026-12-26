<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { TokenHudDialog, TokenHudDialogField } from '@delve/sdk';
import { DuiButton, DuiDialog, useI18n } from '@delve/ui';
import { hudDragPayload, writeDragPayload } from '../../state/dragDrop';

/** Asks what a HUD action needs before it goes on: ammunition, an amount, the difficulty of a check. */
const props = defineProps<{
  dialog: TokenHudDialog | null;
  /** Whose HUD asked, for dragging the filled in form to a slot. */
  actorId?: string;
  tokenId?: string;
}>();
const emit = defineEmits<{ run: [actionId: string]; close: [] }>();

const { t } = useI18n();
const values = ref<Record<string, string | number | boolean>>({});

watch(
  () => props.dialog?.form,
  (form) => {
    values.value = Object.fromEntries((form?.fields ?? []).map((f) => [f.id, f.value]));
  },
  { immediate: true },
);

function clamp(field: TokenHudDialogField): void {
  const raw = values.value[field.id];
  // An empty number is left to the action: it may mean "no DC"
  if (field.type !== 'number' || raw === '') return;
  const typed = Math.trunc(Number(raw));
  const value = Number.isFinite(typed) ? typed : Number(field.value);
  values.value[field.id] = Math.max(field.min ?? -Infinity, Math.min(field.max ?? Infinity, value));
}

type Form = NonNullable<TokenHudDialog['form']>;

function actionOf(form: Form, skip?: string): string {
  form.fields.forEach(clamp);
  const query = new URLSearchParams(
    form.fields
      .filter((f) => f.id !== skip)
      .map((f): [string, string] => [f.id, String(values.value[f.id])]),
  );
  return `${form.actionPrefix}${query}`;
}

/** `extra` = the button that was pressed instead of the main one. */
function confirm(extra?: string): void {
  const form = props.dialog?.form;
  if (form) emit('run', `${actionOf(form)}${extra ? `&${extra}=true` : ''}`);
}

const confirmText = computed(() => {
  const form = props.dialog?.form;
  const note = form?.confirmNote?.(values.value);
  return `${form?.confirmLabel ?? ''}${note ? ` (${note})` : ''}`;
});

/** Statistic and DC under the name of the slot. */
function noteOf(form: Form): string {
  return form.fields
    .flatMap((f) => {
      const value = values.value[f.id];
      if (f.type === 'select' && f.id !== 'map') {
        return f.options?.find((o) => o.value === value)?.label ?? [];
      }
      return f.type === 'number' && value !== '' ? `${f.label}: ${value}` : [];
    })
    .join(' · ');
}

function onDrag(ev: DragEvent): void {
  const form = props.dialog?.form;
  if (!form?.drag) return;
  const { ref: card, name, img, attack } = form.drag;
  const step = values.value.agile === true ? 4 : 5;
  writeDragPayload(
    ev,
    hudDragPayload(
      {
        type: 'item',
        ref: card,
        name,
        img: img ?? null,
        override: {
          actionId: actionOf(form, 'map'),
          note: noteOf(form) || undefined,
          ...(attack ? { map: [0, -step, -2 * step] } : {}),
        },
      },
      props,
      null,
    ),
  );
}
</script>

<template>
  <DuiDialog
    :modal="false"
    :open="dialog !== null"
    :title="dialog?.title ?? ''"
    size="sm"
    @close="emit('close')"
  >
    <div v-if="dialog" class="had" data-testid="hud-action-dialog">
      <div v-if="dialog.hint || dialog.img" class="had-head">
        <img v-if="dialog.img" :src="dialog.img" alt="" class="had-img" />
        <span v-if="dialog.hint">{{ dialog.hint }}</span>
      </div>
      <dl v-if="dialog.rows?.length" class="had-rows">
        <div v-for="row in dialog.rows" :key="row.label" v-tooltip="row.hint" class="had-row">
          <dt>{{ row.label }}</dt>
          <dd>{{ row.value }}</dd>
        </div>
      </dl>
      <label v-if="dialog.select" class="had-field">
        <span>{{ dialog.select.label }}</span>
        <select
          class="had-input"
          :value="dialog.select.selected"
          @change="
            emit('run', dialog.select.actionPrefix + ($event.target as HTMLSelectElement).value)
          "
        >
          <option v-for="opt in dialog.select.options" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </label>
      <form v-if="dialog.form" class="had-form" @submit.prevent="confirm()">
        <template v-for="field in dialog.form.fields" :key="field.id">
          <label class="had-field">
            <span>{{ field.label }}</span>
            <select
              v-if="field.type === 'select'"
              v-model="values[field.id]"
              class="had-input"
              :data-field="field.id"
            >
              <option v-for="opt in field.options" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <input
              v-else-if="field.type === 'checkbox'"
              v-model="values[field.id]"
              type="checkbox"
              class="had-check"
              :data-field="field.id"
            />
            <input
              v-else
              v-model="values[field.id]"
              type="number"
              class="had-input"
              :min="field.min"
              :max="field.max"
              :data-field="field.id"
              @change="clamp(field)"
            />
          </label>
          <input
            v-if="field.slider"
            v-model.number="values[field.id]"
            type="range"
            class="had-range"
            :min="field.min"
            :max="field.max"
            :aria-label="field.label"
          />
        </template>
        <div class="had-submit">
          <DuiButton type="submit" variant="primary">{{ confirmText }}</DuiButton>
          <DuiButton
            v-if="dialog.form.alternative"
            data-testid="hud-dialog-alternative"
            @click="confirm(dialog.form.alternative.id)"
          >
            {{ dialog.form.alternative.label }}
          </DuiButton>
          <img
            v-if="dialog.form.drag?.img"
            v-tooltip="t('game.hud.sidebar.dragVariant')"
            :src="dialog.form.drag.img"
            :alt="t('game.hud.sidebar.dragVariant')"
            class="had-img had-drag"
            draggable="true"
            data-testid="alternates-drag"
            @dragstart="onDrag"
          />
        </div>
      </form>
      <div v-if="dialog.options?.length" class="had-options">
        <button
          v-for="opt in dialog.options"
          :key="opt.actionId"
          type="button"
          class="had-option"
          data-testid="hud-dialog-option"
          @click="emit('run', opt.actionId)"
        >
          <img v-if="opt.img" :src="opt.img" alt="" class="had-img" />
          <span class="had-option-label">{{ opt.label }}</span>
          <span v-if="opt.hint" class="had-option-hint">{{ opt.hint }}</span>
        </button>
      </div>
    </div>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('close')">{{ t('ui.cancel') }}</DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.had {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.had-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--dui-text-secondary);
  font-size: 13px;
}
.had-img {
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 4px;
  object-fit: contain;
}
.had-rows {
  margin: 0;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
  overflow: hidden;
}
.had-row {
  display: flex;
  justify-content: space-between;
  padding: 6px 10px;
}
.had-row:nth-child(odd) {
  background: var(--dui-raised);
}
.had-row dd {
  margin: 0;
  font-weight: 600;
  color: var(--dui-accent);
}
.had-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.had-input {
  min-width: 88px;
  padding: 6px 8px;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
  background: var(--dui-raised);
  color: var(--dui-text);
  font: inherit;
}
.had-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.had-check {
  width: 16px;
  height: 16px;
  accent-color: var(--dui-accent);
}
.had-range {
  accent-color: var(--dui-accent);
}
.had-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.had-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
  background: var(--dui-raised);
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.had-option:hover,
.had-option:focus-visible {
  border-color: var(--dui-accent);
}
.had-option-label {
  flex: 1;
}
.had-option-hint {
  color: var(--dui-text-secondary);
  font-size: 12px;
}
.had-submit {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

.had-submit > :first-child {
  flex: 1;
}

.had-drag {
  cursor: grab;
}
</style>
