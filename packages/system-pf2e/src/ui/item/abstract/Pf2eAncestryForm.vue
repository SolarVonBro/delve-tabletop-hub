<script setup lang="ts">
import { computed } from 'vue';
import { DuiNumberField, useI18n } from '@delve/ui';
import type { AttributeSlot, GivenItem } from '../../../schemas/index.js';
import Pf2eAttributeSlots from '../Pf2eAttributeSlots.vue';
import Pf2eGivenItems from '../Pf2eGivenItems.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import { strings } from '../physical/physicalForm.js';
import { languageOptions, type AbstractFormEmits, type AbstractFormProps } from './abstractForm.js';
import { useGivenDrop } from './useGivenDrop.js';

/** `ancestry-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();
const { over, dropping } = useGivenDrop(props, 'ancestryfeature', (items) =>
  emit('patch-system', { items }),
);

const slotsOf = (key: 'boosts' | 'flaws'): AttributeSlot[] =>
  (props.sys[key] as AttributeSlot[] | undefined) ?? [];
const languages = computed(() => languageOptions(props.locale));
const LANGUAGE_FIELDS = ['languages', 'additionalLanguages'] as const;
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-ancestry" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
      <Pf2eAttributeSlots
        v-for="key in ['boosts', 'flaws'] as const"
        :key="key"
        :slots="slotsOf(key)"
        :label="t(`pf2e.character.boosts.${key}Title`)"
        :editable="ctx.editable"
        :locale="locale"
        :data-testid="`pf2e-item-${key}`"
        @change="emit('patch-system', { [key]: $event })"
      />
      <Pf2eTagField
        v-for="key in LANGUAGE_FIELDS"
        :key="key"
        :values="strings(sys[key])"
        :options="languages"
        :label="
          t(key === 'languages' ? 'pf2e.character.languages' : 'pf2e.itemSheet.moreLanguages')
        "
        :placeholder="t('pf2e.itemSheet.addLanguage')"
        :editable="ctx.editable"
        :locale="locale"
        named
        :test-id="`pf2e-item-${key}`"
        @change="emit('patch-system', { [key]: $event })"
      />
      <div class="pf2e-row">
        <DuiNumberField
          :model-value="Number(sys.additionalLanguagesCount ?? 0)"
          :label="t('pf2e.itemSheet.moreLanguagesCount')"
          :disabled="!ctx.editable"
          :min="0"
          :max="99"
          size="sm"
          data-testid="pf2e-item-more-languages-count"
          @update:model-value="
            $event !== null && emit('patch-system', { additionalLanguagesCount: $event })
          "
        />
        <span class="pf2e-muted">{{ t('pf2e.itemSheet.plusIntelligence') }}</span>
      </div>
    </div>
    <div class="pf2e-card">
      <Pf2eGivenItems
        :ctx="ctx"
        :items="(sys.items as GivenItem[] | undefined) ?? []"
        :locale="locale"
        :over="over"
        @change="emit('patch-system', { items: $event })"
      />
    </div>
  </div>
</template>
