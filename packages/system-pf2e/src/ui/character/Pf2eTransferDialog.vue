<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiButton, DuiCheckbox, DuiDialog, DuiNumberField, DuiSlider, useI18n } from '@delve/ui';
import { publicImgOf } from '../../hud/shared.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import type { PendingTransfer } from '../sheetDrops.js';
import { nameOf } from './inventorySheet.js';

/** How many things of a stack change hands (`ItemTransferDialog`). */
const props = defineProps<{
  transfer: PendingTransfer | null;
  receiver: string;
  locale: Pf2eLocale;
  imageUrl?: (src: string) => string;
}>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const quantity = ref(1);
const newStack = ref(false);
watch(
  () => props.transfer,
  (next) => {
    quantity.value = next?.max ?? 1;
    newStack.value = false;
  },
);
const img = computed(() => {
  const src = props.transfer ? publicImgOf(props.transfer.item) : '';
  return props.imageUrl?.(src) ?? src;
});

function submit(): void {
  props.transfer?.give(quantity.value, newStack.value);
  emit('close');
}
</script>

<template>
  <DuiDialog
    :open="transfer !== null"
    :title="t('pf2e.gear.transferTitle')"
    size="sm"
    @close="emit('close')"
  >
    <form v-if="transfer" id="pf2e-transfer-form" class="transfer" @submit.prevent="submit">
      <p>{{ t('pf2e.gear.transferText', { name: receiver }) }}</p>
      <div class="pf2e-row">
        <img :src="img" alt="" class="pf2e-entity-icon" />
        <strong>{{ nameOf(transfer.item, locale) }}</strong>
      </div>
      <div class="amount">
        <DuiSlider
          v-model="quantity"
          :min="1"
          :max="transfer.max"
          :label="t('pf2e.gear.quantity')"
        />
        <DuiNumberField
          :model-value="quantity"
          :min="1"
          :max="transfer.max"
          size="sm"
          data-testid="pf2e-transfer-quantity"
          @update:model-value="quantity = $event ?? 1"
        />
      </div>
      <DuiCheckbox v-if="transfer.stackable" v-model="newStack" :label="t('pf2e.gear.newStack')" />
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('close')">{{ t('pf2e.common.cancel') }}</DuiButton>
      <DuiButton
        variant="primary"
        type="submit"
        form="pf2e-transfer-form"
        data-testid="pf2e-transfer-apply"
      >
        {{ t('pf2e.gear.give') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.transfer {
  display: grid;
  gap: 12px;
}

.transfer p {
  margin: 0;
}

.amount {
  display: grid;
  grid-template-columns: 1fr 110px;
  align-items: end;
  gap: 12px;
}
</style>
