<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiDialog, DuiIcon, useI18n } from '@delve/ui';
import type { RegionQuestion } from '@delve/networking';

/** A region asks where a token goes: to another region, or to another floor. */
const props = defineProps<{ question: RegionQuestion | null; tokenName: string }>();
const emit = defineEmits<{ answer: [optionId: string | null] }>();
const { t } = useI18n();

const options = computed(() => props.question?.options ?? []);
const only = computed(() => (options.value.length === 1 ? options.value[0]! : null));
const key = computed(() => `game.regions.question.${props.question?.kind ?? 'teleport'}`);
const message = computed(() => {
  const name = props.tokenName;
  if (!only.value) return t(`${key.value}.which`, { name });
  const { label } = only.value;
  return label ? t(`${key.value}.to`, { name, place: label }) : t(`${key.value}.go`, { name });
});
</script>

<template>
  <DuiDialog
    :open="question !== null"
    :title="t(`${key}.title`)"
    size="sm"
    @close="emit('answer', null)"
  >
    <div class="region-question" data-testid="region-question">
      <p>{{ message }}</p>
      <ul v-if="!only" class="region-question__options">
        <li v-for="(option, i) in options" :key="option.id">
          <button type="button" @click="emit('answer', option.id)">
            <DuiIcon :name="question?.kind === 'changeLevel' ? 'layers' : 'door-open'" :size="16" />
            <span>{{ option.label || t('game.regions.question.place', { n: i + 1 }) }}</span>
          </button>
        </li>
      </ul>
    </div>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('answer', null)">
        {{ t('game.regions.question.stay') }}
      </DuiButton>
      <DuiButton v-if="only" variant="primary" @click="emit('answer', only.id)">
        {{ t(`${key}.confirm`) }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.region-question p {
  margin: 0;
  color: var(--dui-text);
  line-height: 1.5;
}
.region-question__options {
  display: grid;
  gap: 6px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
.region-question__options button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--dui-border);
  border-radius: 6px;
  background: var(--dui-raised);
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.region-question__options button:hover,
.region-question__options button:focus-visible {
  border-color: var(--dui-accent);
}
</style>
