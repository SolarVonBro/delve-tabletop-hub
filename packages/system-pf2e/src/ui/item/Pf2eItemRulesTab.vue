<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  pushToast,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  PF2E_RULE_KEY_DESCRIPTORS,
  PF2E_RULE_PRESET_TEMPLATES,
  validateRuleElementJson,
} from '../../rules/elements/index.js';
import {
  buildDefaultVisualRuleForm,
  ruleJsonToVisualForm,
  visualFormToRuleJson,
} from '../sheets/sheetDomainHelpers.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

const RULE_JSON_PLACEHOLDER =
  '{"key": "FlatModifier", "selector": "attack-roll", "value": 1, "type": "status"}';

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  rules: readonly Record<string, unknown>[];
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'update-rules': [nextRules: Record<string, unknown>[]];
}>();

const { t } = useI18n();

const editorMode = ref<'visual' | 'json'>('visual');
const selectedPresetId = ref('');
const selectedKey = ref<string>('FlatModifier');
const editingIndex = ref<number | null>(null);
const visualForm = ref<Record<string, unknown>>({});
const ruleDraftJson = ref('');

const modeOptions = computed(() => [
  { value: 'visual', label: t('pf2e.item.visualBuilder') },
  { value: 'json', label: t('pf2e.item.jsonEditor') },
]);

const presetOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.item.selectRuleElementPreset') },
  ...PF2E_RULE_PRESET_TEMPLATES.map((tpl) => ({
    value: tpl.id,
    label: props.locale === 'ru' ? tpl.labelRu : tpl.labelEn,
  })),
]);

const keyOptions = computed<SelectOption<string>[]>(() =>
  PF2E_RULE_KEY_DESCRIPTORS.map((d) => ({
    value: d.key,
    label: `${d.key} — ${props.locale === 'ru' ? d.labelRu : d.labelEn}`,
  })),
);

const activeDescriptor = computed(
  () =>
    PF2E_RULE_KEY_DESCRIPTORS.find((d) => d.key === selectedKey.value) ??
    PF2E_RULE_KEY_DESCRIPTORS[0]!,
);

watch(
  selectedKey,
  () => {
    if (editingIndex.value === null) {
      visualForm.value = buildDefaultVisualRuleForm(activeDescriptor.value);
    }
  },
  { immediate: true },
);

function cloneRule(rule: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(rule)) as Record<string, unknown>;
}

function addPresetRule(): void {
  if (!selectedPresetId.value || !props.ctx.editable) return;
  const tpl = PF2E_RULE_PRESET_TEMPLATES.find((x) => x.id === selectedPresetId.value);
  if (!tpl) return;
  emit('update-rules', [...props.rules.map(cloneRule), cloneRule(tpl.rule)]);
  selectedPresetId.value = '';
}

function submitVisualRule(): void {
  if (!props.ctx.editable) return;
  const built = visualFormToRuleJson(activeDescriptor.value, visualForm.value);
  if (!built.ok) {
    pushToast({ tone: 'danger', title: built.error });
    return;
  }
  const check = validateRuleElementJson(built.rule);
  if (!check.ok) {
    pushToast({ tone: 'danger', title: check.error ?? t('pf2e.item.invalidRule') });
    return;
  }
  const next = props.rules.map(cloneRule);
  if (editingIndex.value !== null && editingIndex.value < next.length) {
    next[editingIndex.value] = built.rule;
    editingIndex.value = null;
  } else {
    next.push(built.rule);
  }
  emit('update-rules', next);
  visualForm.value = buildDefaultVisualRuleForm(activeDescriptor.value);
}

function editExistingRule(idx: number): void {
  const rule = props.rules[idx];
  if (!rule) return;
  const desc = PF2E_RULE_KEY_DESCRIPTORS.find((d) => d.key === String(rule['key'] ?? ''));
  if (desc) {
    editingIndex.value = idx;
    selectedKey.value = desc.key;
    visualForm.value = ruleJsonToVisualForm(desc, rule);
    editorMode.value = 'visual';
  } else {
    editingIndex.value = idx;
    ruleDraftJson.value = JSON.stringify(rule, null, 2);
    editorMode.value = 'json';
  }
}

function cancelEdit(): void {
  editingIndex.value = null;
  visualForm.value = buildDefaultVisualRuleForm(activeDescriptor.value);
  ruleDraftJson.value = '';
}

function addJsonRule(): void {
  const trimmed = ruleDraftJson.value.trim();
  if (!trimmed || !props.ctx.editable) return;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const check = validateRuleElementJson(parsed);
    if (!check.ok) {
      pushToast({ tone: 'danger', title: check.error ?? t('pf2e.item.invalidRule') });
      return;
    }
    const next = props.rules.map(cloneRule);
    if (editingIndex.value !== null && editingIndex.value < next.length) {
      next[editingIndex.value] = parsed as Record<string, unknown>;
      editingIndex.value = null;
    } else {
      next.push(parsed as Record<string, unknown>);
    }
    emit('update-rules', next);
    ruleDraftJson.value = '';
  } catch {
    pushToast({ tone: 'danger', title: t('pf2e.item.invalidJson') });
  }
}

function removeRule(idx: number): void {
  if (!props.ctx.editable) return;
  if (editingIndex.value === idx) editingIndex.value = null;
  emit(
    'update-rules',
    props.rules.filter((_, i) => i !== idx).map(cloneRule),
  );
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Active Rule Elements List -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.item.activeRuleElements')} (${rules.length})` }}</span>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiSelect v-model="selectedPresetId" :options="presetOptions" size="sm" />
          <DuiButton
            variant="secondary"
            icon="plus"
            size="sm"
            :disabled="!selectedPresetId"
            data-testid="pf2e-rule-preset-add"
            @click="addPresetRule"
          >
            {{ t('pf2e.item.addPreset') }}
          </DuiButton>
        </div>
      </div>

      <p v-if="rules.length === 0" class="pf2e-muted">
        {{ t('pf2e.item.noRuleElementsYet') }}
      </p>

      <div
        v-for="(rule, idx) in rules"
        :key="idx"
        class="pf2e-list-item"
        data-testid="pf2e-rule-row"
      >
        <div class="pf2e-list-main">
          <DuiBadge tone="accent">{{ String(rule['key'] ?? 'Rule') }}</DuiBadge>
          <code class="pir-rule-code">{{ JSON.stringify(rule) }}</code>
        </div>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiIconButton
            icon="pencil"
            size="sm"
            :label="t('pf2e.npc.edit')"
            @click="editExistingRule(idx)"
          />
          <DuiIconButton
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="removeRule(idx)"
          />
        </div>
      </div>
    </div>

    <!-- Visual Builder / JSON Mode Switch -->
    <div v-if="ctx.editable" class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.item.ruleBuilderTitle') }}</span>
        <DuiSegmented
          v-model="editorMode"
          :options="modeOptions"
          :label="t('pf2e.item.rules')"
          size="sm"
          data-testid="pf2e-rule-mode-toggle"
        />
      </div>

      <!-- Visual Rule Builder Form -->
      <template v-if="editorMode === 'visual'">
        <DuiSelect
          v-model="selectedKey"
          :options="keyOptions"
          :label="t('pf2e.item.ruleKey')"
          size="sm"
          data-testid="pf2e-rule-key-select"
        />
        <p class="pf2e-muted">{{ activeDescriptor.descriptionRu }}</p>

        <div class="pf2e-grid-2">
          <template v-for="field in activeDescriptor.fields" :key="field.name">
            <DuiSelect
              v-if="field.type === 'select' && field.options"
              :model-value="String(visualForm[field.name] ?? '')"
              :options="
                field.options.map((o) => ({
                  value: o.value,
                  label: locale === 'ru' ? o.labelRu : o.labelEn,
                }))
              "
              :label="locale === 'ru' ? field.labelRu : field.labelEn"
              size="sm"
              @update:model-value="visualForm[field.name] = $event"
            />
            <DuiNumberField
              v-else-if="field.type === 'number'"
              :model-value="Number(visualForm[field.name] ?? 0)"
              :label="locale === 'ru' ? field.labelRu : field.labelEn"
              size="sm"
              @update:model-value="visualForm[field.name] = $event ?? 0"
            />
            <DuiSwitch
              v-else-if="field.type === 'boolean'"
              :model-value="Boolean(visualForm[field.name])"
              :label="locale === 'ru' ? field.labelRu : field.labelEn"
              @update:model-value="visualForm[field.name] = $event"
            />
            <DuiTextArea
              v-else-if="field.type === 'json'"
              :model-value="String(visualForm[field.name] ?? '')"
              :label="locale === 'ru' ? field.labelRu : field.labelEn"
              :rows="2"
              @update:model-value="visualForm[field.name] = $event"
            />
            <DuiTextField
              v-else
              :model-value="String(visualForm[field.name] ?? '')"
              :label="locale === 'ru' ? field.labelRu : field.labelEn"
              size="sm"
              @update:model-value="visualForm[field.name] = $event"
            />
          </template>
        </div>

        <div class="pf2e-row">
          <DuiButton
            variant="primary"
            icon="check"
            size="sm"
            data-testid="pf2e-rule-visual-save"
            @click="submitVisualRule"
          >
            {{
              editingIndex !== null
                ? t('pf2e.item.updateRule')
                : t('pf2e.item.validateAdd')
            }}
          </DuiButton>
          <DuiButton v-if="editingIndex !== null" variant="secondary" size="sm" @click="cancelEdit">
            {{ t('pf2e.character.abcBuilder.cancel') }}
          </DuiButton>
        </div>
      </template>

      <!-- Raw JSON Editor -->
      <template v-else>
        <DuiTextArea
          v-model="ruleDraftJson"
          :rows="5"
          :placeholder="RULE_JSON_PLACEHOLDER"
          data-testid="pf2e-rule-json-input"
        />
        <div class="pf2e-row">
          <DuiButton
            variant="primary"
            icon="check"
            size="sm"
            data-testid="pf2e-rule-json-save"
            @click="addJsonRule"
          >
            {{
              editingIndex !== null
                ? t('pf2e.item.updateRule')
                : t('pf2e.item.validateAdd')
            }}
          </DuiButton>
          <DuiButton v-if="editingIndex !== null" variant="secondary" size="sm" @click="cancelEdit">
            {{ t('pf2e.character.abcBuilder.cancel') }}
          </DuiButton>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.pir-rule-code {
  font-size: 0.72rem;
  color: var(--dui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
