<script setup lang="ts">
import { useI18n } from '@delve/ui';
import Pf2eTagField from '../Pf2eTagField.vue';
import { strings } from '../physical/physicalForm.js';
import type { AbstractFormEmits, AbstractFormProps } from './abstractForm.js';
import Pf2eActivation from './Pf2eActivation.vue';

/** `campaignFeature-details.hbs` */
defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-campaignFeature">
    <div class="pf2e-card-head">{{ t('pf2e.browser.campaignFeatures') }}</div>
    <Pf2eActivation
      :sys="sys"
      :editable="ctx.editable"
      @patch-system="emit('patch-system', $event)"
    />
    <Pf2eTagField
      :values="strings(sys.prerequisites)"
      :label="t('pf2e.item.prerequisites')"
      :placeholder="t('pf2e.itemSheet.addPrerequisite')"
      :editable="ctx.editable"
      :locale="locale"
      :max="6"
      sentences
      test-id="pf2e-item-prerequisites"
      @change="emit('patch-system', { prerequisites: $event })"
    />
  </div>
</template>
