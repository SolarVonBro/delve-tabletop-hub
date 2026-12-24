<script setup lang="ts">
import { computed, ref } from 'vue';
import type { RollEdits, RollMode } from '@delve/shared';
import type { CheckPreview, CheckSubstitutionRow } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiDialog,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { MODIFIER_TYPES, signed, typedNumber, useRollEdits } from './rollEdits';

/**
 * The dialog before a check (`CheckModifiersDialog` of `foundryvtt/pf2e`). Every change goes to the
 * parent, which has the check counted again: a switched modifier may let another one of its type count,
 * and a substitution may switch off the rest.
 */
const props = defineProps<{
  title: string;
  preview: CheckPreview;
  defaultRollMode: RollMode;
  showByDefault: boolean;
  /** How many dialogs lie under this one. */
  shift?: number;
  targetName?: string | null;
  /** Tells apart the dialogs of several creatures that save at once. */
  rollerName?: string | null;
  /** Not a damage roll: it can be rolled twice. */
  isCheck?: boolean;
  modifierTypes?: readonly string[];
  traitLabel?: (slug: string) => string;
}>();

const emit = defineEmits<{
  cancel: [];
  edit: [edits: RollEdits];
  confirm: [edits: RollEdits | undefined, rollMode: RollMode];
  'show-by-default': [show: boolean];
}>();

const { t } = useI18n();
const typeLabel = (type: string): string =>
  MODIFIER_TYPES.includes(type) ? t(`game.rollDialog.types.${type}`) : type;

const { edits, change, toggle, result } = useRollEdits((next) => emit('edit', next));
const rollMode = ref<RollMode>(props.defaultRollMode);
const rows = computed(() => props.preview.modifiers.filter((row) => !row.hidden));
const traits = computed(() => [...new Set([...props.preview.traits, ...props.preview.itemTraits])]);

const forced = computed(() => props.preview.substitutions.some((sub) => sub.required));
const substitute = (sub: CheckSubstitutionRow, on: boolean): void =>
  change({ substitution: on ? sub.slug : null });

// --- A modifier of one's own ---------------------------------------------------------------------------

const newName = ref('');
const newValue = ref('');
const newType = ref('circumstance');
const typeOptions = computed<SelectOption<string>[]>(() =>
  (props.modifierTypes ?? MODIFIER_TYPES).map((type) => ({ value: type, label: typeLabel(type) })),
);
const value = computed(() => typedNumber(newValue.value));

function add(): void {
  if (!Number.isFinite(value.value) || value.value === 0) return;
  const kind = value.value < 0 ? 'penalty' : 'bonus';
  const label = newName.value.trim() || t(`game.rollDialog.${kind}`, { type: typeLabel(newType.value) });
  change({ added: [...(edits.value.added ?? []), { label, value: value.value, type: newType.value }] });
  newName.value = '';
  newValue.value = '';
}

const subtitle = computed(() =>
  [props.rollerName, props.targetName && t('game.rollDialog.targetLine', { name: props.targetName })]
    .filter(Boolean)
    .join(' · '),
);

const FORTUNE = ['fortune', 'normal', 'misfortune'] as const;

const modeOptions = computed<SelectOption<RollMode>[]>(() =>
  (['public', 'gmroll', 'blindroll', 'selfroll'] as const).map((mode) => ({
    value: mode,
    label: t(`docs.chat.modes.${mode}`),
  })),
);

const submit = (): void => emit('confirm', result(), rollMode.value);
</script>

<template>
  <DuiDialog
    open
    :modal="false"
    :title="title"
    :description="subtitle"
    :shift="shift"
    size="compact"
    initial-focus="[data-testid='roll-dialog-confirm']"
    @close="emit('cancel')"
  >
    <form class="roll-dialog" data-testid="check-dialog" @submit.prevent="submit">
      <div v-if="traits.length > 0 || preview.flanking" class="tags">
        <DuiBadge v-if="preview.flanking" tone="warning">
          {{ t('game.rollDialog.flankingActive') }}
        </DuiBadge>
        <DuiBadge v-for="trait in traits" :key="trait" tone="neutral">
          {{ traitLabel?.(trait) ?? trait }}
        </DuiBadge>
      </div>

      <section v-if="preview.substitutions.length > 0" data-testid="roll-dialog-substitutions">
        <div class="row head">
          <span class="name">{{ t('game.rollDialog.substitution') }}</span>
          <span class="kind">{{ t('game.rollDialog.dieValue') }}</span>
          <span>{{ t('game.rollDialog.use') }}</span>
        </div>
        <div
          v-for="sub in preview.substitutions"
          :key="sub.slug"
          class="row"
          :class="{ off: !sub.selected }"
        >
          <span class="name">{{ sub.label }}</span>
          <span class="kind">{{ sub.value }}</span>
          <DuiCheckbox
            :model-value="sub.selected"
            :disabled="forced"
            :label="sub.label"
            hide-label
            @update:model-value="substitute(sub, $event)"
          />
        </div>
      </section>

      <section>
        <div class="row head">
          <span class="name">{{ t('game.rollDialog.modifier') }}</span>
          <span class="kind">{{ t('game.rollDialog.modType') }}</span>
        </div>
        <div class="list">
          <div
            v-for="row in rows"
            :key="row.slug"
            class="row"
            :class="{ off: !row.enabled }"
            data-testid="roll-dialog-modifier"
          >
            <span class="name">{{ row.label }}</span>
            <span class="kind"><DuiBadge tone="neutral">{{ typeLabel(row.type) }}</DuiBadge></span>
            <strong class="value">{{ signed(row.modifier) }}</strong>
            <DuiCheckbox
              :model-value="row.enabled"
              :label="row.label"
              hide-label
              @update:model-value="toggle(row.slug, !row.enabled)"
            />
          </div>
          <p v-if="rows.length === 0" class="none">{{ t('game.rollDialog.noModifiers') }}</p>
        </div>
      </section>

      <div class="add" @keydown.enter.prevent="add">
        <DuiTextField
          v-model="newName"
          class="add-name"
          :placeholder="t('game.rollDialog.modifier')"
          :title="t('game.rollDialog.modifierName')"
          data-testid="roll-dialog-add-name"
        />
        <DuiTextField
          v-model="newValue"
          class="add-value"
          placeholder="1"
          :title="t('game.rollDialog.modifierValue')"
          data-testid="roll-dialog-add-value"
        />
        <DuiSelect
          v-model="newType"
          class="add-type"
          :options="typeOptions"
          :title="t('game.rollDialog.modType')"
        />
        <DuiButton
          type="button"
          variant="secondary"
          size="sm"
          icon="plus"
          :disabled="!Number.isFinite(value) || value === 0"
          data-testid="roll-dialog-add"
          @click="add"
        >
          {{ t('game.rollDialog.add') }}
        </DuiButton>
      </div>

      <fieldset v-if="isCheck" class="fortune">
        <legend class="dui-visually-hidden">{{ t('game.rollDialog.fortuneLabel') }}</legend>
        <label v-for="option in FORTUNE" :key="option">
          <input
            type="radio"
            name="roll-twice"
            :value="option"
            :checked="preview.rollTwice === option"
            @change="change({ rollTwice: option })"
          />
          {{ t(`game.rollDialog.${option}`) }}
        </label>
      </fieldset>

      <div class="options">
        <DuiSelect
          v-model="rollMode"
          :options="modeOptions"
          :label="t('game.rollDialog.rollMode')"
          inline
        />
        <DuiCheckbox
          :model-value="showByDefault"
          :label="t('game.rollDialog.showByDefault')"
          :title="t('game.rollDialog.showByDefaultHint')"
          @update:model-value="emit('show-by-default', $event)"
        />
      </div>

      <DuiButton type="submit" variant="primary" icon="dices" class="submit" data-testid="roll-dialog-confirm">
        {{ t('game.rollDialog.rollNow', { total: signed(preview.total) }) }}
      </DuiButton>
    </form>
  </DuiDialog>
</template>

<style scoped src="./rollDialog.css"></style>
<style scoped>
.add-name {
  flex: 1;
  min-width: 0;
}

.add-value {
  flex: none;
  width: 52px;
}

.add-type {
  flex: none;
  width: 126px;
}

.fortune {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  padding: 0 0 10px;
  border: solid var(--dui-border);
  border-width: 0 0 1px;
}

.fortune label {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}

.fortune input {
  accent-color: var(--dui-accent);
}
</style>
