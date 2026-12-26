<script setup lang="ts">
import { DuiDialog, useI18n } from '@delve/ui';
import { SPEED_LABELS, SPEED_TYPES, type SpeedType } from '../../constants/index.js';
import type { Pf2eSpeeds } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eStatField from './Pf2eStatField.vue';

/** Speeds of a creature (`speeds.hbs` of `foundryvtt/pf2e`); one without a number is absent. */
const props = defineProps<{ open: boolean; speed: Pf2eSpeeds; locale: Pf2eLocale }>();
const emit = defineEmits<{ close: []; change: [speed: Pf2eSpeeds] }>();
const { t } = useI18n();

const numberOf = (type: SpeedType): number | null => props.speed[type] || null;
</script>

<template>
  <DuiDialog :open="open" :title="t('pf2e.npc.speeds')" size="sm" @update:open="emit('close')">
    <ul class="speeds" data-testid="pf2e-npc-speeds-dialog">
      <li v-for="type in SPEED_TYPES" :key="type">
        <span>{{ SPEED_LABELS[type][locale] }}</span>
        <Pf2eStatField
          :value="numberOf(type)"
          :base="numberOf(type)"
          :label="SPEED_LABELS[type][locale]"
          placeholder="—"
          nullable
          :min="0"
          :data-testid="`pf2e-npc-edit-speed-${type}`"
          @change="emit('change', { ...speed, [type]: $event ?? 0 })"
        />
      </li>
    </ul>
  </DuiDialog>
</template>

<style scoped>
.speeds {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.speeds li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
</style>
