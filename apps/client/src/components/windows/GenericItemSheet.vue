<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiTextArea,
  DuiTextField,
  useI18n,
} from '@delve/ui';

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
}>();

const { t } = useI18n();

const item = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const quantity = computed(() => {
  const sys = item.value?.system as Record<string, unknown> | undefined;
  return typeof sys?.['quantity'] === 'number' ? sys['quantity'] : 1;
});

function updateQuantity(val: number | null): void {
  if (!props.ctx.editable || !item.value) return;
  props.ctx.updateDocument({
    system: { ...(item.value.system ?? {}), quantity: Math.max(0, val ?? 1) },
  });
}

const description = computed(() => {
  const sys = item.value?.system as Record<string, unknown> | undefined;
  return typeof sys?.['description'] === 'string' ? sys['description'] : '';
});

function updateDescription(val: string): void {
  if (!props.ctx.editable || !item.value) return;
  props.ctx.updateDocument({
    system: { ...(item.value.system ?? {}), description: val },
  });
}

function sendCard(): void {
  if (!item.value) return;
  props.ctx.postChatCard({
    title: item.value.name,
    subtitle: item.value.type,
    content: description.value || item.value.name,
  });
}
</script>

<template>
  <div v-if="item" class="generic-item">
    <header class="gi-head">
      <DuiAvatar :src="item.img" :name="item.name" size="md" />
      <div class="gi-title">
        <DuiTextField
          v-if="ctx.editable"
          :model-value="item.name"
          size="sm"
          @update:model-value="ctx.updateDocument({ name: $event })"
        />
        <strong v-else>{{ item.name }}</strong>
        <DuiBadge tone="neutral">{{ item.type }}</DuiBadge>
      </div>
      <div class="gi-actions">
        <DuiButton variant="secondary" icon="message-square" size="sm" @click="sendCard">
          {{ t('sheets.generic.sendToChat') }}
        </DuiButton>
        <DuiIconButton
          v-if="ctx.isGm && !ctx.parentActorId"
          icon="key-round"
          size="sm"
          :label="t('sheets.ownership')"
          @click="ctx.openOwnership()"
        />
      </div>
    </header>

    <div class="gi-grid">
      <DuiTextField
        :model-value="item.type"
        :label="t('sheets.generic.itemType')"
        :disabled="!ctx.editable"
        size="sm"
        @update:model-value="ctx.updateDocument({ type: $event || 'equipment' })"
      />
      <DuiNumberField
        :model-value="quantity"
        :label="t('sheets.generic.quantity')"
        :disabled="!ctx.editable"
        :min="0"
        size="sm"
        @update:model-value="updateQuantity"
      />
    </div>

    <DuiTextArea
      :model-value="description"
      :label="t('sheets.generic.description')"
      :disabled="!ctx.editable"
      :rows="8"
      @update:model-value="updateDescription"
    />
  </div>
</template>

<style scoped>
.generic-item {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  height: 100%;
  overflow-y: auto;
}

.gi-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--dui-border);
}

.gi-title {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gi-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.gi-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
</style>
