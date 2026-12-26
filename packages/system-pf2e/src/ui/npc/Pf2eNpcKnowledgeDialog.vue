<script setup lang="ts">
import { computed } from 'vue';
import { DuiDialog, useI18n } from '@delve/ui';
import {
  KNOWLEDGE_ATTEMPTS,
  dcAdjustmentLabel,
  type CreatureKnowledge,
} from '../../actors/index.js';
import { SKILL_DEFINITIONS } from '../../constants/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** DCs of every attempt to Recall Knowledge (`RecallKnowledgePopup` of `foundryvtt/pf2e`). */
const props = defineProps<{
  open: boolean;
  name: string;
  knowledge: CreatureKnowledge;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const rows = computed(() => {
  const { skills, standard, lore } = props.knowledge;
  return [
    ...skills.map((slug) => ({ label: SKILL_DEFINITIONS[slug][props.locale], ...standard })),
    ...lore.map((dc) => ({
      label: t('pf2e.npc.knowledge.loreStep', { step: dcAdjustmentLabel(dc.start, props.locale) }),
      ...dc,
    })),
  ];
});
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.npc.knowledge.title', { name })"
    size="lg"
    @update:open="emit('close')"
  >
    <table class="attempts" data-testid="pf2e-npc-knowledge-dialog">
      <thead>
        <tr>
          <th>{{ t('pf2e.npc.skills.skill') }}</th>
          <th v-for="n in KNOWLEDGE_ATTEMPTS" :key="n">
            {{ t('pf2e.npc.knowledge.attempt', { n }) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in rows" :key="index">
          <th scope="row">{{ row.label }}</th>
          <td v-for="(dc, step) in row.attempts" :key="step">{{ dc ?? '—' }}</td>
        </tr>
      </tbody>
    </table>
    <p class="pf2e-muted">{{ t('pf2e.npc.knowledge.help') }}</p>
  </DuiDialog>
</template>

<style scoped>
.attempts {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--dui-divider);
  text-align: center;
}

thead th {
  color: var(--dui-text-muted);
  font-size: 0.78rem;
}

th:first-child {
  text-align: left;
}

p {
  margin: 10px 0 0;
  font-size: 0.82rem;
}
</style>
