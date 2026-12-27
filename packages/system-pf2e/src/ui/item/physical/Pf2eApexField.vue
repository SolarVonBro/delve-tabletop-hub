<script setup lang="ts">
import { computed } from 'vue';
import { DuiSelect, useI18n } from '@delve/ui';
import type { ApexData } from '../../../schemas/index.js';
import { getAttributeOptions, type Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { traitsIn } from './physicalForm.js';

/** The attribute an apex item raises; other things have no such field (`partials/apex.hbs`). */
const props = defineProps<{
  sys: Record<string, unknown>;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const attribute = computed(() => (props.sys.apex as ApexData | undefined)?.attribute ?? '');
const isShown = computed(() => attribute.value !== '' || traitsIn(props.sys).includes('apex'));
const options = computed(() => [{ value: '', label: '—' }, ...getAttributeOptions(props.locale)]);
const set = (slug: string): void =>
  emit('patch-system', { apex: slug ? { attribute: slug, selected: false } : null });
</script>

<template>
  <DuiSelect
    v-if="isShown"
    :model-value="attribute"
    :options="options"
    :label="t('pf2e.item.apexAttribute')"
    :disabled="!editable"
    size="sm"
    data-testid="pf2e-item-apex"
    @update:model-value="set"
  />
</template>
