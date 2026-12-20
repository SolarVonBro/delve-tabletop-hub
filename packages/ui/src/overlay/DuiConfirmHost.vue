<script setup lang="ts">
import { computed } from 'vue';
import DuiButton from '../components/DuiButton.vue';
import DuiDialog from '../components/DuiDialog.vue';
import { useI18n } from '../i18n/i18n';
import { confirmState, settleConfirm } from './confirm';

const { t } = useI18n();
const o = computed(() => confirmState.options);
</script>

<template>
  <DuiDialog
    :open="confirmState.open"
    :title="o.title"
    size="sm"
    :initial-focus="o.danger ? '.cancel' : '.confirm'"
    @close="settleConfirm(false)"
  >
    <p v-if="o.message" class="message">{{ o.message }}</p>
    <template #footer>
      <DuiButton class="cancel" variant="ghost" @click="settleConfirm(false)">
        {{ o.cancelLabel ?? t('ui.cancel') }}
      </DuiButton>
      <DuiButton
        class="confirm"
        :variant="o.danger ? 'danger' : 'primary'"
        @click="settleConfirm(true)"
      >
        {{ o.confirmLabel ?? t('ui.confirm') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.message {
  margin: 0;
  color: var(--dui-text-secondary);
}
</style>
