<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import { isAttached } from '../itemSheet.js';
import Pf2eAmmoForm from './Pf2eAmmoForm.vue';
import Pf2eApexField from './Pf2eApexField.vue';
import Pf2eArmorForm from './Pf2eArmorForm.vue';
import Pf2eBackpackForm from './Pf2eBackpackForm.vue';
import Pf2eConsumableForm from './Pf2eConsumableForm.vue';
import Pf2eWeaponForm from './Pf2eWeaponForm.vue';

/** Details of a thing; what every thing has is in the column beside them. */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();

const editable = computed(() => props.ctx.editable);
const attached = computed(() => {
  void props.ctx.revision.value;
  return isAttached(props.ctx, props.item.id);
});
const system = (patch: Record<string, unknown>): void => emit('patch-system', patch);
const nested = (key: string, patch: Record<string, unknown>): void =>
  emit('patch-nested', key, patch);
</script>

<template>
  <Pf2eWeaponForm
    v-if="item.type === 'weapon'"
    :item="item"
    :prepared="prepared"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="system"
    @patch-nested="nested"
  />
  <Pf2eArmorForm
    v-else-if="item.type === 'armor' || item.type === 'shield'"
    :item="item"
    :prepared="prepared"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="system"
    @patch-nested="nested"
  />
  <Pf2eConsumableForm
    v-else-if="item.type === 'consumable'"
    :ctx="ctx"
    :item="item"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="system"
    @patch-nested="nested"
  />
  <Pf2eAmmoForm
    v-else-if="item.type === 'ammo'"
    :item="item"
    :sys="sys"
    :attached="attached"
    :editable="editable"
    :locale="locale"
    @patch-system="system"
    @patch-nested="nested"
  />
  <Pf2eBackpackForm
    v-else-if="item.type === 'backpack'"
    :sys="sys"
    :editable="editable"
    :locale="locale"
    @patch-system="system"
  />
  <!-- Equipment, books and treasure have nothing else to set -->
  <div v-else class="pf2e-grid-2" :data-testid="`pf2e-item-form-${item.type}`">
    <Pf2eApexField :sys="sys" :editable="editable" :locale="locale" @patch-system="system" />
  </div>
</template>
