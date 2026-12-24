<script setup lang="ts">
import { ref } from 'vue';
import { DuiButton, DuiDialog, DuiNumberField, useI18n } from '@delve/ui';

/** A bonus or a penalty to damage before it is applied (`adjustment-dialog.hbs` of `foundryvtt/pf2e`). */
defineProps<{ healing: boolean }>();
const emit = defineEmits<{ confirm: [amount: number]; cancel: [] }>();
const { t } = useI18n();
const amount = ref<number | null>(null);
</script>

<template>
  <DuiDialog
    open
    size="sm"
    :title="t(healing ? 'game.combatAuto.adjustHealing' : 'game.combatAuto.adjustDamage')"
    initial-focus="input"
    @close="emit('cancel')"
  >
    <form id="damage-adjustment" data-testid="damage-adjustment" @submit.prevent="emit('confirm', amount ?? 0)">
      <DuiNumberField
        v-model="amount"
        :label="t('game.combatAuto.adjustAmount')"
        :min="-999"
        :max="999"
        nullable
      />
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('cancel')">{{ t('game.combatAuto.adjustCancel') }}</DuiButton>
      <DuiButton type="submit" form="damage-adjustment" data-testid="damage-adjustment-ok">
        {{ t('game.combatAuto.adjustConfirm') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>
