<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIconButton, DuiSelect, DuiTextField, type SelectOption, useI18n } from '@delve/ui';
import {
  getMystifiedDisplay,
  readIdentification,
  setIdentificationPatch,
  type IdentificationStatus,
  type UnidentifiedData,
} from '../../inventory/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eRichField from '../Pf2eRichField.vue';
import { itemImageUrl } from './itemSheet.js';

/** What players see instead of an unidentified item (`templates/items/mystify-panel.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ patch: [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const state = computed(() => readIdentification(props.item));
const shown = computed(() => getMystifiedDisplay(props.item, props.locale));
const statuses = computed<SelectOption<IdentificationStatus>[]>(() => [
  { value: 'identified', label: t('pf2e.itemSheet.identified') },
  { value: 'unidentified', label: t('pf2e.itemSheet.unidentified') },
]);

const setStatus = (status: IdentificationStatus): void =>
  emit('patch', setIdentificationPatch(props.item, status));
const change = (own: Partial<UnidentifiedData>): void =>
  emit('patch', setIdentificationPatch(props.item, state.value.status, own));

const pickImage = (): void =>
  props.ctx.openFilePicker?.({ accept: 'image', onPick: (img) => change({ img }) });
</script>

<template>
  <div class="pf2e-scroll" data-testid="pf2e-item-mystification">
    <div class="pf2e-card">
      <DuiSelect
        :model-value="state.status"
        :options="statuses"
        :label="t('pf2e.itemSheet.mystificationStatus')"
        :disabled="!ctx.editable"
        size="sm"
        data-testid="pf2e-item-mystify-status"
        @update:model-value="setStatus"
      />
    </div>
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.displayDetails') }}</div>
      <div class="shown">
        <button
          type="button"
          class="image"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.itemSheet.unidentifiedImage')"
          @click="pickImage"
        >
          <img
            :src="itemImageUrl(ctx, shown.img, item.type)"
            :alt="t('pf2e.itemSheet.unidentifiedImage')"
          />
        </button>
        <DuiTextField
          class="name"
          :model-value="state.unidentified.name"
          :placeholder="shown.name"
          :label="t('pf2e.itemSheet.unidentifiedName')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-mystify-name"
          @update:model-value="change({ name: $event })"
        />
        <DuiIconButton
          v-if="ctx.editable && state.unidentified.img"
          icon="undo-2"
          size="sm"
          :label="t('pf2e.itemSheet.resetImage')"
          @click="change({ img: '' })"
        />
      </div>
      <Pf2eRichField
        :ctx="ctx"
        :text="shown.description"
        :label="t('pf2e.itemSheet.unidentifiedDescription')"
        name="mystified"
        @save="change({ description: $event })"
      />
      <p class="pf2e-muted hint">{{ t('pf2e.itemSheet.unidentifiedHint') }}</p>
    </div>
  </div>
</template>

<style scoped>
.shown {
  display: flex;
  align-items: end;
  gap: 8px;
}

.image {
  flex: none;
  padding: 0;
  line-height: 0;
  overflow: hidden;
  cursor: pointer;
  border: 1px solid var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.image:disabled {
  cursor: default;
}

.image img {
  width: 44px;
  height: 44px;
  object-fit: cover;
}

.name {
  flex: 1;
  min-width: 0;
}

.hint {
  margin: 0;
}
</style>
