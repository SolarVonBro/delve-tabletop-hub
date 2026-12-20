<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiSwitch, useI18n } from '@delve/ui';
import SettingFieldList, { type SettingEntry } from './SettingFieldList.vue';
import type { GameSettingsHost } from './settingsHost';

const props = defineProps<{ host: GameSettingsHost }>();

const { t } = useI18n();

/** World settings of each enabled module (its per-device settings are on the Client tab). */
const settingsByModule = computed(() => {
  void props.host.worldSettings.revision.value;
  const map = new Map<string, SettingEntry[]>();
  for (const entry of props.host.registry.listSettings()) {
    if (entry.scope === 'client') continue;
    map.set(entry.pluginId, [...(map.get(entry.pluginId) ?? []), entry]);
  }
  return map;
});

function change(payload: { pluginId: string; key: string; value: unknown }): void {
  props.host.registry.setSetting(payload.pluginId, payload.key, payload.value);
}
</script>

<template>
  <div class="modules-panel">
    <div class="head">
      <p class="hint">{{ t('settings.modules.hint') }}</p>
      <DuiButton variant="secondary" size="sm" icon="package" @click="host.openModuleManager()">
        {{ t('settings.modules.manage') }}
      </DuiButton>
    </div>

    <section v-for="mod in host.modules" :key="mod.id" class="card" :data-module-id="mod.id">
      <DuiSwitch
        :model-value="mod.enabled"
        :label="mod.name"
        :description="mod.description"
        @update:model-value="host.setModuleEnabled(mod.id, $event)"
      />
      <div
        v-if="mod.enabled && (settingsByModule.get(mod.id)?.length ?? 0) > 0"
        class="module-settings"
      >
        <h4 class="sub-title">{{ t('settings.modules.settingsOf') }}</h4>
        <SettingFieldList :entries="settingsByModule.get(mod.id)!" @change="change" />
      </div>
    </section>
    <p v-if="host.modules.length === 0" class="hint">{{ t('settings.modules.empty') }}</p>
  </div>
</template>

<style scoped>
.modules-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--dui-space-4);
}

.hint {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-3) var(--dui-space-4);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-bg);
}

.module-settings {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  padding-top: var(--dui-space-3);
  border-top: 1px solid var(--dui-divider);
}

.sub-title {
  margin: 0;
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text-secondary);
}
</style>
