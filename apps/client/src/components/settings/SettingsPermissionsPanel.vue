<script setup lang="ts">
import { computed } from 'vue';
import {
  CONFIGURABLE_ROLES,
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  USER_ROLES,
  WORLD_PERMISSION_KEYS,
  type ConfigurableRole,
  type WorldPermissionKey,
  type WorldPermissionMatrix,
} from '@delve/shared';
import { DuiButton, DuiCheckbox, pushToast, useI18n } from '@delve/ui';
import type { WorldSettingsService } from '../../state/worldSettings';

const props = defineProps<{
  worldSettings: WorldSettingsService;
  readonly: boolean;
}>();

const { t } = useI18n();

const matrix = computed<WorldPermissionMatrix>(() => {
  void props.worldSettings.revision.value;
  return props.worldSettings.permissions();
});

function roleLabel(role: ConfigurableRole): string {
  return role === USER_ROLES.TRUSTED ? t('app.common.trustedRole') : t('app.common.playerRole');
}

function allowed(key: WorldPermissionKey, role: ConfigurableRole): boolean {
  return matrix.value[key].includes(role);
}

function toggle(key: WorldPermissionKey, role: ConfigurableRole, on: boolean): void {
  if (props.readonly) return;
  const next: WorldPermissionMatrix = { ...matrix.value };
  const roles = new Set(next[key]);
  if (on) roles.add(role);
  else roles.delete(role);
  next[key] = CONFIGURABLE_ROLES.filter((r) => roles.has(r));
  props.worldSettings.set(CORE_PERMISSIONS_SETTING.key, next);
}

function resetAll(): void {
  props.worldSettings.set(CORE_PERMISSIONS_SETTING.key, structuredClone(DEFAULT_WORLD_PERMISSIONS));
  pushToast({ tone: 'success', title: t('settings.permissions.resetDone') });
}
</script>

<template>
  <div class="perm-panel">
    <p class="hint">
      {{ readonly ? t('settings.permissions.gmOnly') : t('settings.permissions.hint') }}
    </p>
    <table class="matrix" data-testid="permission-matrix">
      <thead>
        <tr>
          <th scope="col" class="action-col">{{ t('settings.permissions.action') }}</th>
          <th v-for="role in CONFIGURABLE_ROLES" :key="role" scope="col">{{ roleLabel(role) }}</th>
          <th scope="col">{{ t('app.common.assistantRole') }}</th>
          <th scope="col">{{ t('app.common.gmRole') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="key in WORLD_PERMISSION_KEYS" :key="key" :data-permission="key">
          <th scope="row" class="action-col">{{ t(`settings.permissions.keys.${key}`) }}</th>
          <td v-for="role in CONFIGURABLE_ROLES" :key="role">
            <DuiCheckbox
              :model-value="allowed(key, role)"
              :disabled="readonly"
              :label="`${t(`settings.permissions.keys.${key}`)}: ${roleLabel(role)}`"
              class="cell-check"
              :data-role="role"
              @update:model-value="toggle(key, role, $event)"
            />
          </td>
          <td>
            <DuiCheckbox
              :model-value="true"
              disabled
              class="cell-check"
              :label="`${t(`settings.permissions.keys.${key}`)}: ${t('app.common.assistantRole')}`"
            />
          </td>
          <td>
            <DuiCheckbox
              :model-value="true"
              disabled
              class="cell-check"
              :label="`${t(`settings.permissions.keys.${key}`)}: ${t('app.common.gmRole')}`"
            />
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="!readonly" class="actions">
      <DuiButton variant="ghost" size="sm" icon="undo-2" @click="resetAll">
        {{ t('settings.permissions.resetAll') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped>
.perm-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.hint {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.matrix {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--dui-text-sm);
}

.matrix th,
.matrix td {
  padding: var(--dui-space-2);
  border-bottom: 1px solid var(--dui-divider);
  text-align: center;
}

.matrix thead th {
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text-secondary);
}

.matrix .action-col {
  text-align: left;
  font-weight: var(--dui-weight-medium);
}

.matrix tbody tr:hover {
  background: var(--dui-hover);
}

/* The checkbox keeps an accessible label, but the column header already names the role. */
.cell-check {
  display: inline-flex;
  justify-content: center;
}

.cell-check :deep(.label),
.cell-check :deep(.text) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.actions {
  display: flex;
  justify-content: flex-end;
}
</style>
