<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  type OwnershipConfig,
  type UserDocument,
} from '@delve/shared';
import { DuiButton, DuiSelect, pushToast, useI18n, useWindows, type SelectOption } from '@delve/ui';

const props = defineProps<{
  documentName: string;
  ownership: OwnershipConfig;
  users: readonly UserDocument[];
  onSave: (next: OwnershipConfig) => void;
  windowId: string;
}>();

const { t } = useI18n();
const windows = useWindows();

type DocOwnershipLevel = OwnershipConfig['default'];

const defaultLevel = ref<DocOwnershipLevel>(props.ownership.default);
const userLevels = ref<Record<string, number>>({ ...props.ownership.users });

const playerUsers = computed(() => props.users.filter((u) => u.role < USER_ROLES.GM));

const defaultOptions = computed<SelectOption<DocOwnershipLevel>[]>(() => [
  { value: OWNERSHIP_LEVELS.NONE, label: t('docs.ownership.levels.none') },
  { value: OWNERSHIP_LEVELS.LIMITED, label: t('docs.ownership.levels.limited') },
  { value: OWNERSHIP_LEVELS.OBSERVER, label: t('docs.ownership.levels.observer') },
  { value: OWNERSHIP_LEVELS.OWNER, label: t('docs.ownership.levels.owner') },
]);

const userOptions = computed<SelectOption<number>[]>(() => [
  { value: -1, label: t('docs.ownership.levels.inherit') },
  { value: OWNERSHIP_LEVELS.NONE, label: t('docs.ownership.levels.none') },
  { value: OWNERSHIP_LEVELS.LIMITED, label: t('docs.ownership.levels.limited') },
  { value: OWNERSHIP_LEVELS.OBSERVER, label: t('docs.ownership.levels.observer') },
  { value: OWNERSHIP_LEVELS.OWNER, label: t('docs.ownership.levels.owner') },
]);

const activeHint = computed(() => {
  switch (defaultLevel.value) {
    case OWNERSHIP_LEVELS.NONE:
      return t('docs.ownership.hints.none');
    case OWNERSHIP_LEVELS.LIMITED:
      return t('docs.ownership.hints.limited');
    case OWNERSHIP_LEVELS.OBSERVER:
      return t('docs.ownership.hints.observer');
    default:
      return t('docs.ownership.hints.owner');
  }
});

function getUserVal(userId: string): number {
  const v = userLevels.value[userId];
  return v === undefined ? -1 : v;
}

function setUserVal(userId: string, val: number): void {
  const next = { ...userLevels.value };
  if (val < 0) delete next[userId];
  else next[userId] = val;
  userLevels.value = next;
}

function apply(): void {
  const cleanUsers: Record<string, DocOwnershipLevel> = {};
  for (const [uid, lvl] of Object.entries(userLevels.value)) {
    if (lvl >= 0 && lvl <= 3) cleanUsers[uid] = lvl as DocOwnershipLevel;
  }
  props.onSave({
    default: defaultLevel.value,
    users: cleanUsers,
  });
  pushToast({ tone: 'success', title: t('docs.ownership.savedToast') });
  void windows.close(props.windowId);
}
</script>

<template>
  <div class="cfg-win">
    <DuiSelect
      v-model="defaultLevel"
      :options="defaultOptions"
      :label="t('docs.ownership.defaultLabel')"
      :hint="activeHint"
      size="sm"
    />

    <div class="cfg-card">
      <div class="cfg-section-head">
        <span>{{ t('docs.ownership.usersHeading') }}</span>
      </div>
      <div v-if="playerUsers.length === 0" class="cfg-hint">
        {{ t('docs.ownership.noUsers') }}
      </div>
      <div v-for="u in playerUsers" :key="u.id" class="cfg-list-item">
        <span>{{ u.name }}</span>
        <DuiSelect
          :model-value="getUserVal(u.id)"
          :options="userOptions"
          size="sm"
          @update:model-value="setUserVal(u.id, $event)"
        />
      </div>
    </div>

    <div class="cfg-footer">
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
      <DuiButton variant="primary" icon="check" size="sm" @click="apply">
        {{ t('docs.ownership.save') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
