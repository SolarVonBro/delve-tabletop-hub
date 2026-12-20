<script setup lang="ts">
import type { RollTableDocument } from '@delve/shared';
import { DuiBadge, DuiButton, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';
import { writeDragPayload } from '../../state/dragDrop';

defineProps<{
  tables: readonly RollTableDocument[];
  isGm: boolean;
}>();

const emit = defineEmits<{
  'create-table': [];
  'roll-table': [id: string];
  'reset-table': [id: string];
}>();

const { t } = useI18n();

function onDragStart(ev: DragEvent, table: RollTableDocument): void {
  writeDragPayload(ev, {
    kind: 'RollTable',
    id: table.id,
    name: table.name,
    documentType: 'RollTable',
  });
}
</script>

<template>
  <section class="tables-tab">
    <div v-if="isGm" class="tab-head">
      <DuiButton variant="primary" icon="plus" size="sm" @click="emit('create-table')">
        {{ t('docs.tables.create') }}
      </DuiButton>
    </div>

    <div class="tab-list">
      <div v-if="tables.length === 0" class="tab-empty">
        <DuiIcon name="dices" :size="20" />
        <span>{{ t('docs.tables.empty') }}</span>
      </div>

      <div
        v-for="tbl in tables"
        :key="tbl.id"
        class="table-card"
        draggable="true"
        @dragstart="onDragStart($event, tbl)"
      >
        <div class="table-meta">
          <strong>{{ tbl.name }}</strong>
          <DuiBadge>{{ tbl.formula }}</DuiBadge>
        </div>
        <div class="table-actions">
          <DuiButton variant="primary" icon="dices" size="sm" @click="emit('roll-table', tbl.id)">
            {{ t('docs.tables.roll') }}
          </DuiButton>
          <DuiIconButton
            v-if="isGm && !tbl.replacement"
            icon="refresh-cw"
            size="sm"
            :label="t('docs.tables.reset')"
            @click="emit('reset-table', tbl.id)"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.tables-tab {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 8px;
}

.tab-head {
  padding: 8px 8px 0;
}

.tab-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 0 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.table-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg);
}

.table-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  font-size: var(--dui-text-sm);
}

.table-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.tab-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 12px;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}
</style>
