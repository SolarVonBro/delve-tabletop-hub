<script setup lang="ts">
import { computed } from 'vue';
import { DuiIconButton, DuiSelect, useI18n } from '@delve/ui';
import { rec, text } from '../../../hud/shared.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import { traitOptions } from '../itemSheet.js';
import { damageTypeOptions, strings } from '../physical/physicalForm.js';

/** Configurations of a modular weapon or attack (`partials/modular.hbs`). */
const props = defineProps<{
  sys: Record<string, unknown>;
  /** Whose traits a configuration can have. */
  type: 'weapon' | 'melee';
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ change: [forms: Record<string, unknown>[]] }>();
const { t } = useI18n();

const forms = computed(() =>
  (Array.isArray(props.sys.modular) ? props.sys.modular : []).map((raw) => {
    const form = rec(raw);
    return { damageType: text(form.damageType), traits: strings(form.traits) };
  }),
);
const damageTypes = computed(() => damageTypeOptions(props.locale));
const traits = computed(() => traitOptions(props.type, props.locale));
const setForm = (index: number, change: Record<string, unknown>): void =>
  emit(
    'change',
    forms.value.map((form, i) => (i === index ? { ...form, ...change } : form)),
  );
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-modular">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.modularForms') }}
      <DuiIconButton
        v-if="editable"
        icon="plus"
        size="sm"
        :label="t('pf2e.itemSheet.addForm')"
        @click="emit('change', [...forms, { damageType: 'bludgeoning', traits: [] }])"
      />
    </div>
    <span v-if="forms.length === 0" class="pf2e-muted">{{
      t('pf2e.itemSheet.modularDefault')
    }}</span>
    <div v-for="(form, i) in forms" :key="i" class="form">
      <DuiSelect
        :model-value="form.damageType"
        :options="damageTypes"
        :aria-label="t('pf2e.item.damageType')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setForm(i, { damageType: $event })"
      />
      <Pf2eTagField
        :values="form.traits"
        :options="traits"
        :placeholder="t('pf2e.itemSheet.addTrait')"
        :editable="editable"
        :locale="locale"
        test-id="pf2e-item-form-traits"
        @change="setForm(i, { traits: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.common.delete')"
        @click="
          emit(
            'change',
            forms.filter((_, at) => at !== i),
          )
        "
      />
    </div>
  </div>
</template>

<style scoped>
.form {
  display: grid;
  grid-template-columns: 160px 1fr auto;
  gap: 8px;
  align-items: center;
}
</style>
