<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiSelect, DuiTextField, useI18n, type SelectOption } from '@delve/ui';

export interface PublicationInfo {
  readonly title: string;
  readonly authors: string;
  readonly license: string;
  readonly remaster: boolean;
}

/** Source publication card (`partials/publication-data.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  publication: PublicationInfo;
  editable: boolean;
  testId?: string;
}>();
const emit = defineEmits<{ change: [publication: PublicationInfo] }>();
const { t } = useI18n();

const patch = (change: Partial<PublicationInfo>): void =>
  emit('change', { ...props.publication, ...change });

const licenses = computed<SelectOption<string>[]>(() => {
  const known = ['OGL', 'ORC'];
  const own = props.publication.license;
  return [
    ...(own ? [] : [{ value: '', label: t('pf2e.npc.publication.noLicense') }]),
    ...[...known, ...(own && !known.includes(own) ? [own] : [])].map((value) => ({
      value,
      label: value,
    })),
  ];
});
</script>

<template>
  <div class="pf2e-card" :data-testid="testId ?? 'pf2e-publication'">
    <div class="pf2e-card-head">{{ t('pf2e.npc.publication.title') }}</div>
    <div class="pf2e-grid-2">
      <DuiTextField
        :model-value="publication.title"
        :label="t('pf2e.npc.publication.source')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-publication-title"
        @update:model-value="patch({ title: $event })"
      />
      <DuiTextField
        :model-value="publication.authors"
        :label="t('pf2e.npc.publication.authors')"
        :disabled="!editable"
        size="sm"
        @update:model-value="patch({ authors: $event })"
      />
      <DuiSelect
        :model-value="publication.license"
        :options="licenses"
        :label="t('pf2e.npc.publication.license')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-npc-license"
        @update:model-value="patch({ license: $event })"
      />
      <DuiCheckbox
        class="remaster"
        :model-value="publication.remaster"
        :label="t('pf2e.npc.publication.remaster')"
        :disabled="!editable"
        @update:model-value="patch({ remaster: $event })"
      />
    </div>
  </div>
</template>

<style scoped>
.remaster {
  align-self: end;
}
</style>
