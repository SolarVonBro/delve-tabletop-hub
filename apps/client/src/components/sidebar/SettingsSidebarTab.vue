<script setup lang="ts">
import { computed } from 'vue';
import type { InstalledPluginRecord, SystemToolRegistration } from '@delve/sdk';
import { DuiBadge, DuiButton, DuiIcon, DuiSwitch, useI18n } from '@delve/ui';

const props = defineProps<{
  isGm: boolean;
  coreVersion: string;
  modules: readonly InstalledPluginRecord[];
  enabledModuleIds: readonly string[];
  hasRuleBuilder: boolean;
  systemTools?: readonly SystemToolRegistration[];
  getModuleDisplayName: (id: string, fallback: string) => string;
  getModuleDescription: (id: string, fallback: string) => string;
}>();

const emit = defineEmits<{
  'open-settings': [];
  'open-game-menu': [];
  'open-invite': [];
  'open-delve': [];
  'open-modules': [];
  'open-rule-builder': [];
  'open-system-tool': [toolId: string];
  'toggle-module': [payload: { id: string; enable: boolean }];
}>();

const { t, locale } = useI18n();

const enabledSet = computed(() => new Set(props.enabledModuleIds));
const visibleTools = computed(() =>
  (props.systemTools ?? []).filter((tool) => props.isGm || !tool.gmOnly),
);

function toolLabel(tool: SystemToolRegistration): string {
  return locale.value === 'en' && tool.labelEn ? tool.labelEn : tool.label;
}
</script>

<template>
  <section class="settings-tab">
    <div class="set-card">
      <div class="set-head">
        <DuiIcon name="settings" :size="14" />
        <span>{{ t('docs.settingsTab.worldHeading') }}</span>
      </div>
      <div class="set-btns">
        <DuiButton
          variant="primary"
          icon="settings"
          size="sm"
          data-testid="open-settings"
          @click="emit('open-settings')"
        >
          {{ t('docs.settingsTab.openSettings') }}
        </DuiButton>
        <DuiButton variant="secondary" icon="menu" size="sm" @click="emit('open-game-menu')">
          {{ t('docs.settingsTab.openGameMenu') }}
        </DuiButton>
        <DuiButton
          v-if="isGm"
          variant="secondary"
          icon="user-plus"
          size="sm"
          @click="emit('open-invite')"
        >
          {{ t('docs.settingsTab.invitePlayers') }}
        </DuiButton>
        <DuiButton
          v-if="isGm"
          variant="secondary"
          icon="globe"
          size="sm"
          @click="emit('open-delve')"
        >
          {{ t('docs.settingsTab.delveSync') }}
        </DuiButton>
        <DuiButton
          v-if="isGm"
          variant="secondary"
          icon="package"
          size="sm"
          @click="emit('open-modules')"
        >
          {{ t('docs.settingsTab.modulesAndImport') }}
        </DuiButton>
        <DuiButton
          v-if="isGm && hasRuleBuilder"
          variant="secondary"
          icon="sliders-horizontal"
          size="sm"
          @click="emit('open-rule-builder')"
        >
          {{ t('docs.settingsTab.ruleBuilder') }}
        </DuiButton>
      </div>
    </div>

    <div v-if="visibleTools.length > 0" class="set-card">
      <div class="set-head">
        <DuiIcon name="wand-sparkles" :size="14" />
        <span>{{ t('docs.settingsTab.systemToolsHeading') }}</span>
      </div>
      <div class="set-btns">
        <DuiButton
          v-for="tool in visibleTools"
          :key="tool.id"
          variant="secondary"
          :icon="tool.icon"
          size="sm"
          :data-testid="`settings-tool-${tool.id}`"
          @click="emit('open-system-tool', tool.id)"
        >
          {{ toolLabel(tool) }}
        </DuiButton>
      </div>
    </div>

    <div v-if="isGm" class="set-card">
      <div class="set-head">
        <DuiIcon name="puzzle" :size="14" />
        <span>{{ t('docs.settingsTab.builtinModulesHeading') }}</span>
      </div>
      <p class="set-hint">{{ t('docs.settingsTab.builtinModulesHint') }}</p>

      <div class="mod-list">
        <div
          v-for="mod in modules"
          :key="mod.manifest.id"
          class="mod-row"
          :data-module-id="mod.manifest.id"
        >
          <DuiSwitch
            :model-value="enabledSet.has(mod.manifest.id)"
            :label="getModuleDisplayName(mod.manifest.id, mod.manifest.name)"
            :description="getModuleDescription(mod.manifest.id, mod.manifest.description)"
            @update:model-value="emit('toggle-module', { id: mod.manifest.id, enable: $event })"
          />
        </div>
      </div>
    </div>

    <div class="set-foot">
      <span>{{ t('docs.settingsTab.versionLabel') }}</span>
      <DuiBadge>{{ `v${coreVersion}` }}</DuiBadge>
    </div>
  </section>
</template>

<style scoped>
.settings-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px;
  height: 100%;
  overflow-y: auto;
}

.set-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
}

.set-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text);
}

.set-hint {
  margin: 0;
  font-size: 11px;
  color: var(--dui-text-muted);
}

.set-btns {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mod-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mod-row {
  padding-top: 6px;
  border-top: 1px solid var(--dui-border);
}

.set-foot {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 4px;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}
</style>
