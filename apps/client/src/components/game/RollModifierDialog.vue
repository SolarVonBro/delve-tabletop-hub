<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { RollMode } from '@delve/shared';
import type { SheetModifierEntry, SheetRollRequest } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiDialog,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';

export type RollTwiceChoice = 'normal' | 'fortune' | 'misfortune';

export interface RollDialogResult {
  formula: string;
  modifiers: SheetModifierEntry[];
  rollMode: RollMode;
  rollTwice: RollTwiceChoice;
  dc?: number;
}

const props = defineProps<{
  open: boolean;
  request: SheetRollRequest | null;
  defaultRollMode: RollMode;
  targetName?: string | null;
  targetFlanking?: boolean;
  traitLabel?: (slug: string) => string;
  isGm?: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [result: RollDialogResult];
}>();

const { t } = useI18n();

const TYPE_KEYS: Readonly<Record<string, string>> = {
  ability: 'typeAbility',
  attribute: 'typeAbility',
  proficiency: 'typeProficiency',
  circumstance: 'typeCircumstance',
  status: 'typeStatus',
  item: 'typeItem',
  untyped: 'typeUntyped',
};
const typeLabel = (type: string): string =>
  TYPE_KEYS[type] ? t(`game.rollDialog.${TYPE_KEYS[type]}`) : type;

const enabledFlags = ref<boolean[]>([]);
const customDelta = ref<number | null>(0);
const customType = ref<'circumstance' | 'status' | 'untyped'>('circumstance');
const customLabel = ref('');
const rollTwice = ref<RollTwiceChoice>('normal');
const rollMode = ref<RollMode>('public');
const dcValue = ref<number | null>(null);

watch(
  () => [props.open, props.request] as const,
  ([isOpen, req]) => {
    if (!isOpen || !req) return;
    const mods = req.modifiers ?? [];
    enabledFlags.value = mods.map((m) => m.enabled !== false && !m.suppressed);
    customDelta.value = 0;
    customType.value = 'circumstance';
    customLabel.value = '';
    rollTwice.value = 'normal';
    rollMode.value = req.rollMode ?? props.defaultRollMode;
    dcValue.value = typeof req.dc === 'number' ? req.dc : null;
  },
  { immediate: true },
);

/** A DC from a text of the GM: the player rolls against it without knowing it. */
const hiddenDc = computed(() => props.request?.dcHidden === true && !props.isGm);

const isD20Check = computed(() => {
  const f = (props.request?.formula ?? '').toLowerCase();
  return f.includes('d20') && props.request?.kind !== 'damage';
});

const rollTwiceOptions = computed<SelectOption<RollTwiceChoice>[]>(() => [
  { value: 'normal', label: t('game.rollDialog.normal') },
  { value: 'fortune', label: t('game.rollDialog.fortune') },
  { value: 'misfortune', label: t('game.rollDialog.misfortune') },
]);

const modeOptions = computed<SelectOption<RollMode>[]>(() => [
  { value: 'public', label: t('docs.chat.modes.public') },
  { value: 'gmroll', label: t('docs.chat.modes.gmroll') },
  { value: 'blindroll', label: t('docs.chat.modes.blindroll') },
  { value: 'selfroll', label: t('docs.chat.modes.selfroll') },
]);

const customTypeOptions = computed<SelectOption<'circumstance' | 'status' | 'untyped'>[]>(() => [
  { value: 'circumstance', label: t('game.rollDialog.typeCircumstance') },
  { value: 'status', label: t('game.rollDialog.typeStatus') },
  { value: 'untyped', label: t('game.rollDialog.typeUntyped') },
]);

const effectiveModifiers = computed<SheetModifierEntry[]>(() => {
  const base = props.request?.modifiers ?? [];
  const out: SheetModifierEntry[] = base.map((m, i) => ({
    ...m,
    enabled: enabledFlags.value[i] ?? true,
    suppressed: !(enabledFlags.value[i] ?? true),
  }));
  const delta = customDelta.value ?? 0;
  if (delta !== 0) {
    out.push({
      slug: 'custom-modifier',
      label: customLabel.value.trim() || t('game.rollDialog.customModDefault'),
      type: customType.value,
      modifier: delta,
      enabled: true,
      suppressed: false,
    });
  }
  return out;
});

/** Net delta relative to the original formula's enabled modifiers + custom modifier. */
const netModifierDelta = computed(() => {
  const orig = props.request?.modifiers ?? [];
  let delta = customDelta.value ?? 0;
  for (let i = 0; i < orig.length; i++) {
    const m = orig[i]!;
    const wasOn = m.enabled !== false && !m.suppressed;
    const isOn = enabledFlags.value[i] ?? wasOn;
    if (isOn && !wasOn) delta += m.modifier;
    else if (!isOn && wasOn) delta -= m.modifier;
  }
  return delta;
});

const computedFormula = computed(() => {
  let base = (props.request?.formula ?? '1d20').trim();
  if (isD20Check.value && rollTwice.value !== 'normal') {
    const replacement = rollTwice.value === 'fortune' ? '2d20kh1' : '2d20kl1';
    base = base.replace(/\b1?d20\b/i, replacement);
  }
  const delta = netModifierDelta.value;
  if (delta > 0) return `${base} + ${delta}`;
  if (delta < 0) return `${base} - ${Math.abs(delta)}`;
  return base;
});

function submit(): void {
  if (!props.request) return;
  emit('confirm', {
    formula: computedFormula.value,
    modifiers: effectiveModifiers.value,
    rollMode: rollMode.value,
    rollTwice: isD20Check.value ? rollTwice.value : 'normal',
    dc: dcValue.value !== null && Number.isFinite(dcValue.value) ? dcValue.value : undefined,
  });
}
</script>

<template>
  <DuiDialog
    :modal="false"
    :open="open"
    :title="request?.label || t('game.rollDialog.title')"
    :description="
      targetName
        ? t('game.rollDialog.targetLine', { name: targetName })
        : t('game.rollDialog.shiftHint')
    "
    size="md"
    @close="emit('cancel')"
  >
    <div class="roll-dialog" data-testid="roll-modifier-dialog" @keydown.enter.prevent="submit">
      <div v-if="targetFlanking || (request?.traits && request.traits.length > 0)" class="rd-tags">
        <DuiBadge v-if="targetFlanking" tone="warning">
          {{ t('game.rollDialog.flankingActive') }}
        </DuiBadge>
        <DuiBadge v-for="tr in request?.traits ?? []" :key="tr" tone="neutral">
          {{ traitLabel?.(tr) ?? tr }}
        </DuiBadge>
      </div>

      <!-- Modifier checklist -->
      <div v-if="(request?.modifiers ?? []).length > 0" class="rd-section">
        <h3 class="rd-heading">{{ t('game.rollDialog.modifiersHeading') }}</h3>
        <div class="rd-mod-list">
          <div
            v-for="(mod, idx) in request?.modifiers ?? []"
            :key="mod.slug || idx"
            class="rd-mod-row"
            :class="{ disabled: !enabledFlags[idx] }"
          >
            <DuiCheckbox v-model="enabledFlags[idx]" :label="mod.label" />
            <div class="rd-mod-meta">
              <span v-if="mod.type" class="rd-mod-type">{{ typeLabel(mod.type) }}</span>
              <strong class="rd-mod-val">
                {{ `${mod.modifier >= 0 ? '+' : ''}${mod.modifier}` }}
              </strong>
            </div>
          </div>
        </div>
      </div>

      <!-- Quick custom situational modifier -->
      <div class="rd-section">
        <h3 class="rd-heading">{{ t('game.rollDialog.customHeading') }}</h3>
        <div class="rd-custom-grid">
          <DuiNumberField
            v-model="customDelta"
            :label="t('game.rollDialog.bonusPenalty')"
            :min="-20"
            :max="20"
            size="sm"
            data-testid="roll-dialog-custom-delta"
          />
          <DuiSelect
            v-model="customType"
            :label="t('game.rollDialog.modType')"
            :options="customTypeOptions"
            size="sm"
          />
          <DuiTextField
            v-model="customLabel"
            :label="t('game.rollDialog.modReason')"
            :placeholder="t('game.rollDialog.customModDefault')"
            size="sm"
          />
        </div>
      </div>

      <!-- Fortune / Misfortune, Roll Mode & Target DC -->
      <div class="rd-controls">
        <div v-if="isD20Check" class="rd-ctrl-block">
          <span class="rd-label">{{ t('game.rollDialog.fortuneLabel') }}</span>
          <DuiSegmented
            v-model="rollTwice"
            :options="rollTwiceOptions"
            :label="t('game.rollDialog.fortuneLabel')"
            size="sm"
          />
        </div>

        <div class="rd-mode-dc">
          <DuiSelect
            v-model="rollMode"
            :label="t('game.rollDialog.rollMode')"
            :options="modeOptions"
            size="sm"
          />
          <DuiNumberField
            v-if="isD20Check && !hiddenDc"
            v-model="dcValue"
            :label="t('game.rollDialog.targetDc')"
            :min="0"
            :max="100"
            size="sm"
            data-testid="roll-dialog-dc"
          />
        </div>
      </div>

      <!-- Live final formula preview -->
      <div class="rd-preview">
        <span class="rd-label">{{ t('game.rollDialog.finalFormula') }}</span>
        <code class="rd-formula" data-testid="roll-dialog-formula">{{ computedFormula }}</code>
      </div>
    </div>

    <template #footer>
      <DuiButton variant="secondary" @click="emit('cancel')">
        {{ t('ui.cancel') }}
      </DuiButton>
      <DuiButton variant="primary" icon="dices" data-testid="roll-dialog-confirm" @click="submit">
        {{ t('game.rollDialog.rollNow') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.roll-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rd-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rd-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rd-heading {
  margin: 0;
  font-size: var(--dui-text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dui-text-muted);
}

.rd-mod-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 170px;
  overflow-y: auto;
  padding: 6px 8px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
}

.rd-mod-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px;
}

.rd-mod-row.disabled {
  opacity: 0.55;
}

.rd-mod-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.rd-mod-type {
  font-size: 11px;
  color: var(--dui-text-muted);
}

.rd-mod-val {
  min-width: 28px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dui-accent);
}

.rd-custom-grid {
  display: grid;
  grid-template-columns: 0.75fr 1fr 1.3fr;
  gap: 8px;
}

.rd-controls {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rd-ctrl-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rd-label {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-secondary);
}

.rd-mode-dc {
  display: grid;
  grid-template-columns: 1.3fr 0.7fr;
  gap: 8px;
}

.rd-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-raised);
}

.rd-formula {
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-md);
  font-weight: 700;
  color: var(--dui-accent);
}
</style>
