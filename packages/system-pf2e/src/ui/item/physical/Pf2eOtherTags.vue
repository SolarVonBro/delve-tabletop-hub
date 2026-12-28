<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import { useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../../compendium/index.js';
import { rec } from '../../../hud/shared.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eInfo from './Pf2eInfo.vue';
import { OTHER_TAGS, otherTagsOf } from './physicalForm.js';

/** Classes of things the rules name without a trait. */
const props = defineProps<{ item: ItemDocument; editable: boolean; locale: Pf2eLocale }>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const tags = computed(() => otherTagsOf(props.item));
const options = computed(() =>
  (OTHER_TAGS[props.item.type] ?? []).map((value) => ({
    value,
    label: formatTraitLabel(value, props.locale),
  })),
);
function set(otherTags: string[]): void {
  const { otherTags: _moved, ...traits } = rec(rec(props.item.system).traits);
  emit('patch-system', { otherTags, traits });
}
</script>

<template>
  <div class="pf2e-card">
    <div class="pf2e-card-head">
      {{ t('pf2e.itemSheet.otherTags') }}
      <Pf2eInfo :text="t('pf2e.itemSheet.otherTagsHint')" />
    </div>
    <Pf2eTagField
      :values="tags"
      :options="options"
      :placeholder="t('pf2e.itemSheet.addTag')"
      :editable="editable"
      :locale="locale"
      test-id="pf2e-item-tags"
      @change="set"
    />
  </div>
</template>
