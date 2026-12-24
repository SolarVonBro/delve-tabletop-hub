<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiIcon, DuiSwitch, useI18n } from '@delve/ui';
import { CORE_NAMESPACE } from '../../state/worldSettings';
import SettingFieldList, { type SettingEntry } from './SettingFieldList.vue';
import type { GameSettingsHost } from './settingsHost';

const props = defineProps<{
  host: GameSettingsHost;
  allowGuests: boolean;
}>();

const emit = defineEmits<{
  'update:allowGuests': [value: boolean];
  /** A floating window opens below this modal dialog, so the dialog has to go. */
  close: [];
}>();

const { t } = useI18n();

function openHealthStatus(): void {
  emit('close');
  props.host.openHealthStatus();
}

function openPrototypeOverrides(): void {
  emit('close');
  props.host.openPrototypeOverrides();
}

const SECTIONS: Array<{ id: string; icon: string; keys: string[] }> = [
  { id: 'documentsHeading', icon: 'shield', keys: ['defaultOwnership'] },
  {
    id: 'tokensHeading',
    icon: 'users',
    keys: [
      'tokenAllyNameMode',
      'tokenEnemyNameMode',
      'tokenAllyHealthMode',
      'tokenEnemyHealthMode',
      'tokenAllyConditionsVisibility',
      'tokenEnemyConditionsVisibility',
      'tokenDisplayGlobalOverride',
    ],
  },
  { id: 'scenesHeading', icon: 'map', keys: ['fogExplorationDefault', 'tokenVisionDefault'] },
  { id: 'combatHeading', icon: 'swords', keys: ['combatTieBreaker', 'combatSkipDefeated'] },
  { id: 'chatHeading', icon: 'message-square', keys: ['playerRollMode', 'chatBubbles'] },
];

const coreEntries = computed<SettingEntry[]>(() => {
  void props.host.worldSettings.revision.value;
  return props.host.registry.listSettings(CORE_NAMESPACE);
});

const sections = computed(() =>
  SECTIONS.map((section) => ({
    ...section,
    entries: section.keys
      .map((key) => coreEntries.value.find((e) => e.key === key))
      .filter((e): e is SettingEntry => Boolean(e)),
  })),
);

function change(payload: { pluginId: string; key: string; value: unknown }): void {
  props.host.registry.setSetting(payload.pluginId, payload.key, payload.value);
}
</script>

<template>
  <div class="world-panel">
    <p class="scope-note">
      <DuiIcon name="globe" :size="14" />
      <span>{{ t('settings.scope.worldHint') }}</span>
    </p>

    <section class="card">
      <h3 class="card-title">
        <DuiIcon name="gamepad-2" :size="16" />
        <span>{{ t('settings.world.gameHeading') }}</span>
      </h3>
      <DuiSwitch
        :model-value="host.paused"
        :label="t('settings.world.paused')"
        :description="t('settings.world.pausedHint')"
        data-testid="world-paused"
        @update:model-value="host.setPaused($event)"
      />
      <DuiSwitch
        :model-value="allowGuests"
        :label="t('settings.world.allowGuests')"
        :description="t('settings.world.allowGuestsHint')"
        data-testid="allow-guests"
        @update:model-value="emit('update:allowGuests', $event)"
      />
    </section>

    <section v-for="section in sections" :key="section.id" class="card">
      <h3 class="card-title">
        <DuiIcon :name="section.icon" :size="16" />
        <span>{{ t(`settings.world.${section.id}`) }}</span>
      </h3>
      <SettingFieldList :entries="section.entries" @change="change" />
      <DuiButton
        v-if="section.id === 'tokensHeading'"
        variant="secondary"
        size="sm"
        icon="heart-pulse"
        data-testid="open-health-status"
        @click="openHealthStatus"
      >
        {{ t('game.healthStatus.open') }}
      </DuiButton>
      <DuiButton
        v-if="section.id === 'tokensHeading'"
        variant="secondary"
        size="sm"
        icon="user"
        data-testid="open-prototype-overrides"
        @click="openPrototypeOverrides"
      >
        {{ t('game.protoOverrides.open') }}
      </DuiButton>
    </section>
  </div>
</template>

<style scoped>
.world-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.scope-note {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-4);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-bg);
}

.card-title {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  margin: 0;
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}
</style>
