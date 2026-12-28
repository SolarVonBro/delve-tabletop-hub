<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiTextField, useI18n } from '@delve/ui';
import { formatCoins, parseCoinsString, type Coins } from '../../inventory/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** A price in words, "15 gp 5 sp": read once it has been typed (`Coins.fromString`). */
const props = defineProps<{ value: Partial<Coins>; editable: boolean; locale: Pf2eLocale }>();
const emit = defineEmits<{ change: [value: Coins] }>();
const { t } = useI18n();

const shown = computed(() => formatCoins(props.value, props.locale));
const draft = ref(shown.value);
watch(shown, (text) => (draft.value = text));

function commit(): void {
  if (draft.value !== shown.value) emit('change', parseCoinsString(draft.value));
  draft.value = shown.value;
}
</script>

<template>
  <DuiTextField
    v-model="draft"
    :label="t('pf2e.itemSheet.price')"
    :placeholder="t('pf2e.itemSheet.priceHint')"
    :disabled="!editable"
    size="sm"
    data-testid="pf2e-item-price"
    @enter="commit"
    @focusout="commit"
  />
</template>
