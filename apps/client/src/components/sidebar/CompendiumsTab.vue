<script setup lang="ts">
import type { CompendiumPackDocument } from '@delve/shared';
import { DuiBadge, DuiButton, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';

defineProps<{
  packs: readonly CompendiumPackDocument[];
  isGm: boolean;
}>();

const emit = defineEmits<{
  'open-pack': [pack: CompendiumPackDocument];
  'open-browser': [];
  'open-quick-search': [];
  'toggle-lock': [packId: string];
}>();

const { t, has } = useI18n();

function documentTypeLabel(type: string): string {
  return has(`sheets.documentTypes.${type}`) ? t(`sheets.documentTypes.${type}`) : type;
}
</script>

<template>
  <section class="comp-tab">
    <div class="comp-head">
      <DuiButton variant="primary" icon="library" size="sm" @click="emit('open-browser')">
        {{ t('docs.compendium.browseAll') }}
      </DuiButton>
      <DuiButton variant="secondary" icon="search" size="sm" @click="emit('open-quick-search')">
        {{ t('docs.compendium.quickSearch') }}
      </DuiButton>
    </div>

    <div class="pack-list">
      <div v-if="packs.length === 0" class="pack-empty">
        <DuiIcon name="library" :size="20" />
        <span>{{ t('docs.compendium.empty') }}</span>
      </div>

      <div
        v-for="pack in packs"
        :key="pack.id"
        class="pack-row"
        :data-pack-id="pack.id"
        @click="emit('open-pack', pack)"
      >
        <div class="pack-meta">
          <strong class="pack-label">{{ pack.label }}</strong>
          <div class="pack-sub">
            <DuiBadge tone="accent">{{ documentTypeLabel(pack.documentType) }}</DuiBadge>
            <span>{{ t('docs.compendium.entriesCount', { count: pack.entryCount }) }}</span>
          </div>
        </div>

        <DuiIconButton
          v-if="isGm"
          :icon="pack.locked ? 'lock' : 'lock-open'"
          size="sm"
          :label="pack.locked ? t('docs.compendium.locked') : t('docs.compendium.unlocked')"
          @click.stop="emit('toggle-lock', pack.id)"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.comp-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.comp-head {
  display: flex;
  gap: 6px;
  padding: 8px 8px 0;
  flex-wrap: wrap;
}

.pack-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 0 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pack-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
  cursor: pointer;
}

.pack-row:hover {
  border-color: var(--dui-accent);
  background: var(--dui-bg-elevated);
}

.pack-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.pack-label {
  font-size: var(--dui-text-sm);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pack-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--dui-text-muted);
}

.pack-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}
</style>
