<script setup lang="ts">
import { computed } from 'vue';
import { DuiBadge, DuiButton, DuiDialog, DuiDivider, useI18n } from '@delve/ui';

const props = defineProps<{
  open: boolean;
  worldTitle: string;
  systemName: string;
  mode: 'host' | 'trial' | 'player';
  isDesktop: boolean;
  leaving: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  invite: [];
  settings: [];
  help: [];
  returnToMenu: [];
  exitApp: [];
}>();

const { t } = useI18n();

const roleLabel = computed(() => {
  if (props.mode === 'player') return t('app.gameMenu.rolePlayer');
  if (props.mode === 'trial') return t('app.gameMenu.roleTrial');
  return t('app.gameMenu.roleGm');
});

const roleTone = computed(() => {
  if (props.mode === 'trial') return 'warning';
  if (props.mode === 'player') return 'info';
  return 'accent';
});
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('app.gameMenu.title')"
    :description="worldTitle"
    size="sm"
    @update:open="emit('update:open', $event)"
  >
    <div class="menu-body">
      <div class="meta-row">
        <DuiBadge :tone="roleTone" size="sm">{{ roleLabel }}</DuiBadge>
        <DuiBadge tone="neutral" size="sm" icon="swords">{{ systemName }}</DuiBadge>
      </div>

      <div class="btn-stack">
        <DuiButton variant="primary" icon="play" block @click="emit('update:open', false)">
          {{ t('app.gameMenu.resume') }}
        </DuiButton>

        <DuiButton
          v-if="mode !== 'player'"
          variant="secondary"
          icon="user-plus"
          block
          @click="
            emit('update:open', false);
            emit('invite');
          "
        >
          {{ t('app.gameMenu.invite') }}
        </DuiButton>

        <DuiButton
          variant="secondary"
          icon="settings"
          block
          @click="
            emit('update:open', false);
            emit('settings');
          "
        >
          {{ t('app.gameMenu.settings') }}
        </DuiButton>

        <DuiButton
          variant="secondary"
          icon="circle-help"
          block
          @click="
            emit('update:open', false);
            emit('help');
          "
        >
          {{ t('app.gameMenu.help') }}
        </DuiButton>

        <DuiDivider />

        <DuiButton
          variant="ghost"
          icon="log-out"
          block
          :loading="leaving"
          @click="emit('returnToMenu')"
        >
          {{ leaving ? t('app.gameMenu.returnSaving') : t('app.gameMenu.returnToMenu') }}
        </DuiButton>

        <DuiButton
          v-if="isDesktop"
          variant="danger"
          icon="power"
          block
          :loading="leaving"
          @click="emit('exitApp')"
        >
          {{ t('app.gameMenu.exitApp') }}
        </DuiButton>
      </div>
    </div>
  </DuiDialog>
</template>

<style scoped>
.menu-body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}

.btn-stack {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
}
</style>
