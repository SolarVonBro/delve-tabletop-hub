<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiIconButton, DuiTextField, useI18n } from '@delve/ui';
import type { AttributeSlot, GivenItem } from '../../../schemas/index.js';
import Pf2eAttributeSlots from '../Pf2eAttributeSlots.vue';
import Pf2eGivenItems from '../Pf2eGivenItems.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import { strings } from '../physical/physicalForm.js';
import { skillOptions, type AbstractFormEmits, type AbstractFormProps } from './abstractForm.js';
import { useGivenDrop } from './useGivenDrop.js';

/** `background-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();
const { over, dropping } = useGivenDrop(props, 'skill', (items) => emit('patch-system', { items }));

const skills = computed(() => skillOptions(props.locale));

/** The slug of a lore is made of its English name; the Russian one is only shown. */
const lores = computed(() => {
  const ru = strings(props.sys.trainedLoreRu);
  return strings(props.sys.trainedLore).map((en, i) => ({ en, ru: ru[i] ?? '' }));
});
const shown = (lore: { en: string; ru: string }): string =>
  (props.locale === 'ru' && lore.ru) || lore.en;
const setLores = (next: readonly { en: string; ru: string }[]): void =>
  emit('patch-system', {
    trainedLore: next.map((it) => it.en),
    trainedLoreRu: next.map((it) => it.ru),
  });
function rename(index: number, ev: Event): void {
  const name = (ev.target as HTMLInputElement).value.trim();
  const own = lores.value[index];
  if (!own || name === shown(own)) return;
  setLores(lores.value.map((it, i) => (i === index ? { en: name, ru: '' } : it)));
}
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-background" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
      <Pf2eAttributeSlots
        :slots="(sys.boosts as AttributeSlot[] | undefined) ?? []"
        :label="t('pf2e.character.boosts.boostsTitle')"
        :editable="ctx.editable"
        :locale="locale"
        data-testid="pf2e-item-boosts"
        @change="emit('patch-system', { boosts: $event })"
      />
      <Pf2eTagField
        :values="strings(sys.trainedSkills)"
        :options="skills"
        :label="t('pf2e.builder.trainedSkills')"
        :placeholder="t('pf2e.itemSheet.addSkill')"
        :editable="ctx.editable"
        :locale="locale"
        named
        test-id="pf2e-item-trained-skills"
        @change="emit('patch-system', { trainedSkills: $event })"
      />
      <div class="lores" data-testid="pf2e-item-lores">
        <div class="pf2e-row">
          <span class="pf2e-muted">{{ t('pf2e.proficiency.lores') }}</span>
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="plus"
            size="sm"
            data-testid="pf2e-item-add-lore"
            @click="setLores([...lores, { en: '', ru: '' }])"
          >
            {{ t('pf2e.itemSheet.add') }}
          </DuiButton>
        </div>
        <span v-if="lores.length === 0" class="pf2e-muted">{{ t('pf2e.itemSheet.none') }}</span>
        <div v-for="(lore, i) in lores" :key="i" class="lore">
          <DuiTextField
            :model-value="shown(lore)"
            :aria-label="t('pf2e.itemSheet.loreName')"
            :placeholder="t('pf2e.itemSheet.loreName')"
            :disabled="!ctx.editable"
            size="sm"
            @change="rename(i, $event)"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.removeTag', { name: shown(lore) })"
            @click="setLores(lores.filter((_, at) => at !== i))"
          />
        </div>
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

<style scoped>
.lores {
  display: grid;
  gap: 6px;
}

.lore {
  display: grid;
  grid-template-columns: minmax(0, 320px) auto;
  gap: 8px;
  align-items: center;
  justify-content: start;
}
</style>
