<script setup lang="ts">
import { computed } from 'vue';
import { USER_ROLES, createDocument, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { portraitFor } from '../../state/portraits';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextArea,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const { t } = useI18n();

const actor = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.getDocument();
});

const hpCurrent = computed(() => {
  const sys = actor.value?.system as Record<string, unknown> | undefined;
  const hp = sys?.['hp'] as { value?: number } | undefined;
  return typeof hp?.value === 'number' ? hp.value : 10;
});

const hpMax = computed(() => {
  const sys = actor.value?.system as Record<string, unknown> | undefined;
  const hp = sys?.['hp'] as { max?: number } | undefined;
  return typeof hp?.max === 'number' ? hp.max : 10;
});

const summary = computed(() => {
  const sys = actor.value?.system as Record<string, unknown> | undefined;
  return typeof sys?.['summary'] === 'string' ? sys['summary'] : '';
});

const notes = computed(() => {
  const sys = actor.value?.system as Record<string, unknown> | undefined;
  return typeof sys?.['notes'] === 'string' ? sys['notes'] : '';
});

const assignedUserId = computed(() => {
  const id = actor.value?.id;
  if (!id) return '';
  return props.ctx.getWorldUsers().find((u) => u.characterId === id)?.id ?? '';
});

const playerOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('sheets.unassignedPlayer') },
  ...props.ctx
    .getWorldUsers()
    .filter((u) => u.role < USER_ROLES.GM)
    .map((u) => ({ value: u.id, label: u.name })),
]);

function updateHp(nextValue: number | null, nextMax: number | null): void {
  if (!props.ctx.editable || !actor.value) return;
  const sys = { ...(actor.value.system ?? {}) };
  sys['hp'] = {
    value: nextValue ?? hpCurrent.value,
    max: Math.max(1, nextMax ?? hpMax.value),
  };
  props.ctx.updateDocument({ system: sys });
}

function updateField(key: string, val: string): void {
  if (!props.ctx.editable || !actor.value) return;
  const sys = { ...(actor.value.system ?? {}), [key]: val };
  props.ctx.updateDocument({ system: sys });
}

function addQuickItem(): void {
  if (!props.ctx.editable) return;
  const item = createDocument('Item', {
    name: t('docs.directory.docDefaultName', { n: (actor.value?.items.length ?? 0) + 1 }),
    type: 'equipment',
  });
  props.ctx.addEmbeddedItem(item);
}

function rollCheck(): void {
  if (!actor.value) return;
  props.ctx.roll({
    label: t('sheets.generic.quickRoll'),
    formula: '1d20',
    kind: 'check',
    speakerAlias: actor.value.name,
  });
}
</script>

<template>
  <div v-if="actor" class="generic-sheet">
    <header class="gs-head">
      <DuiAvatar :src="portraitFor(actor.id, actor.name, actor.img)" :name="actor.name" size="lg" />
      <div class="gs-title-col">
        <DuiTextField
          v-if="ctx.editable"
          :model-value="actor.name"
          size="sm"
          @update:model-value="ctx.updateDocument({ name: $event })"
        />
        <strong v-else class="gs-name">{{ actor.name }}</strong>
        <div class="gs-meta-row">
          <DuiBadge tone="neutral">{{ actor.type }}</DuiBadge>
          <DuiBadge v-if="!ctx.editable" tone="warning">{{ t('sheets.readOnlyBadge') }}</DuiBadge>
        </div>
      </div>

      <div class="gs-actions">
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="dices"
          size="sm"
          @click="rollCheck"
        >
          {{ t('sheets.generic.quickRoll') }}
        </DuiButton>
        <DuiButton
          v-if="ctx.isGm && ctx.spawnTokenOnScene"
          variant="secondary"
          icon="user-plus"
          size="sm"
          @click="ctx.spawnTokenOnScene()"
        >
          {{ t('sheets.spawnToken') }}
        </DuiButton>
        <DuiIconButton
          v-if="ctx.editable"
          icon="user"
          size="sm"
          :label="t('sheets.prototypeToken')"
          @click="ctx.openPrototypeTokenConfig()"
        />
        <DuiIconButton
          v-if="ctx.isGm"
          icon="key-round"
          size="sm"
          :label="t('sheets.ownership')"
          @click="ctx.openOwnership()"
        />
      </div>
    </header>

    <div v-if="ctx.isLimited" class="gs-limited">
      <DuiIcon name="eye-off" :size="20" />
      <strong>{{ t('sheets.limitedTitle') }}</strong>
      <p>{{ t('sheets.limitedNotice') }}</p>
    </div>

    <template v-else>
      <div class="gs-grid">
        <DuiTextField
          :model-value="summary"
          :label="t('sheets.generic.summary')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateField('summary', $event)"
        />
        <DuiSelect
          v-if="ctx.isGm"
          :model-value="assignedUserId"
          :options="playerOptions"
          :label="t('sheets.assignPlayer')"
          size="sm"
          @update:model-value="ctx.assignCharacterToUser($event || null)"
        />
      </div>

      <div class="gs-grid">
        <DuiNumberField
          :model-value="hpCurrent"
          :label="t('sheets.generic.hp')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateHp($event, null)"
        />
        <DuiNumberField
          :model-value="hpMax"
          :label="t('sheets.generic.maxHp')"
          :disabled="!ctx.editable"
          :min="1"
          size="sm"
          @update:model-value="updateHp(null, $event)"
        />
      </div>

      <section class="gs-items">
        <div class="gs-section-head">
          <span>{{ t('sheets.generic.itemsHeading') }}</span>
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="plus"
            size="sm"
            @click="addQuickItem"
          >
            {{ t('sheets.generic.addItem') }}
          </DuiButton>
        </div>

        <p v-if="actor.items.length === 0" class="gs-empty">
          {{ t('sheets.generic.emptyItems') }}
        </p>

        <ul v-else class="gs-item-list">
          <li v-for="item in actor.items" :key="item.id" class="gs-item-row">
            <button type="button" class="gs-item-open" @click="ctx.openItemSheet(item)">
              <DuiIcon name="backpack" :size="14" />
              <span>{{ item.name }}</span>
              <DuiBadge tone="neutral">{{ item.type }}</DuiBadge>
            </button>
            <DuiIconButton
              v-if="ctx.editable"
              icon="trash-2"
              size="sm"
              :label="t('docs.directory.delete')"
              @click="ctx.deleteEmbeddedItem(item.id)"
            />
          </li>
        </ul>
      </section>

      <DuiTextArea
        :model-value="notes"
        :label="t('sheets.generic.notes')"
        :disabled="!ctx.editable"
        :rows="5"
        @update:model-value="updateField('notes', $event)"
      />
    </template>
  </div>
</template>

<style scoped>
.generic-sheet {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  height: 100%;
  overflow-y: auto;
}

.gs-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--dui-border);
}

.gs-title-col {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gs-name {
  font-size: 1rem;
  color: var(--dui-text);
}

.gs-meta-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.gs-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.gs-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.gs-limited {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 28px;
  text-align: center;
  color: var(--dui-text-muted);
}

.gs-items {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg-elevated);
}

.gs-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 0.85rem;
  font-weight: 600;
}

.gs-empty {
  margin: 0;
  font-size: 0.82rem;
  color: var(--dui-text-muted);
}

.gs-item-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.gs-item-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.gs-item-open {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-bg-surface);
  color: var(--dui-text);
  cursor: pointer;
  text-align: left;
}

.gs-item-open:hover {
  border-color: var(--dui-accent);
}
</style>
