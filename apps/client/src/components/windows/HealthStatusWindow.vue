<script setup lang="ts">
import { computed, ref } from 'vue';
import { DuiButton, DuiIcon, DuiSwitch, pushToast, useI18n, useWindows, vTooltip } from '@delve/ui';
import {
  HEALTH_STATUS_DEFAULT_LABEL,
  exportHealthStatus,
  healthStatusRows,
  importHealthStatus,
  type HealthStatusData,
} from '../../state/healthStatus';

/** GM menu for the Health Status labels (`pf2e-hud` `HealthStatusMenu`). */
const props = defineProps<{
  windowId: string;
  data: HealthStatusData;
  onSave: (next: HealthStatusData) => void;
}>();

const { t } = useI18n();
const windows = useWindows();

const draft = ref<HealthStatusData>({
  ...props.data,
  entries: props.data.entries.map((e) => ({ ...e })),
});
const transferOpen = ref<'import' | 'export' | null>(null);
const transferText = ref('');

const rows = computed(() => healthStatusRows(draft.value.entries));

function setLabel(index: number, label: string): void {
  draft.value.entries[index] = { ...draft.value.entries[index]!, label };
}

function setMarker(index: number, input: HTMLInputElement, min: number, max: number): void {
  const value = Math.round(Number(input.value));
  if (Number.isFinite(value)) {
    const marker = Math.min(max, Math.max(min, value));
    draft.value.entries[index] = { ...draft.value.entries[index]!, marker };
  }
  input.value = String(draft.value.entries[index]!.marker);
}

function addEntry(index: number, marker: number): void {
  draft.value.entries.splice(index + 1, 0, { marker, label: HEALTH_STATUS_DEFAULT_LABEL });
}

function openTransfer(mode: 'import' | 'export'): void {
  transferOpen.value = transferOpen.value === mode ? null : mode;
  transferText.value = mode === 'export' ? exportHealthStatus(draft.value) : '';
}

function applyImport(): void {
  const next = importHealthStatus(transferText.value);
  if (!next) {
    pushToast({ tone: 'danger', title: t('game.healthStatus.importError') });
    return;
  }
  draft.value = { enabled: draft.value.enabled, ...next };
  transferOpen.value = null;
}

function save(): void {
  props.onSave({ ...draft.value, entries: draft.value.entries.map((e) => ({ ...e })) });
  void windows.close(props.windowId);
}
</script>

<template>
  <div class="cfg-win" data-testid="health-status-window">
    <div class="hs-menu">
      <DuiSwitch v-model="draft.enabled" :label="t('game.healthStatus.enabled')" />
      <div class="hs-controls">
        <button
          v-tooltip="t('game.healthStatus.import')"
          type="button"
          class="hs-icon"
          :aria-label="t('game.healthStatus.import')"
          @click="openTransfer('import')"
        >
          <DuiIcon name="download" :size="16" />
        </button>
        <button
          v-tooltip="t('game.healthStatus.export')"
          type="button"
          class="hs-icon"
          :aria-label="t('game.healthStatus.export')"
          @click="openTransfer('export')"
        >
          <DuiIcon name="upload" :size="16" />
        </button>
      </div>
    </div>

    <div v-if="transferOpen" class="hs-transfer">
      <textarea
        v-model="transferText"
        rows="4"
        class="hs-text"
        :readonly="transferOpen === 'export'"
        :aria-label="t(`game.healthStatus.${transferOpen}`)"
        :placeholder="t('game.healthStatus.importHint')"
        @focus="transferOpen === 'export' && ($event.target as HTMLTextAreaElement).select()"
      />
      <DuiButton v-if="transferOpen === 'import'" size="sm" icon="check" @click="applyImport">
        {{ t('game.healthStatus.import') }}
      </DuiButton>
    </div>

    <div class="hs-scale">
      <div class="hs-line" aria-hidden="true" />
      <div class="hs-row">
        <span class="hs-pct fixed">{{ '100%' }}</span>
        <input v-model="draft.full" type="text" class="hs-text" :aria-label="t('game.healthStatus.full')" />
      </div>
      <template v-for="row in rows" :key="row.index">
        <div class="hs-row">
          <button
            v-if="row.add !== null"
            v-tooltip="t('game.healthStatus.add')"
            type="button"
            class="hs-icon hs-add"
            :aria-label="t('game.healthStatus.add')"
            @click="addEntry(row.index, row.add)"
          >
            <DuiIcon name="plus" :size="14" />
          </button>
          <span v-else />
          <input
            :value="row.label"
            type="text"
            class="hs-text"
            :aria-label="t('game.healthStatus.label', { marker: row.marker })"
            @input="setLabel(row.index, ($event.target as HTMLInputElement).value)"
          />
        </div>
        <div v-if="row.index > 0" class="hs-row marker">
          <input
            :value="row.marker"
            type="number"
            class="hs-pct"
            :min="row.min"
            :max="row.max"
            :aria-label="t('game.healthStatus.marker')"
            @change="setMarker(row.index, $event.target as HTMLInputElement, row.min, row.max)"
          />
          <button
            v-tooltip="t('game.healthStatus.delete')"
            type="button"
            class="hs-icon"
            :aria-label="t('game.healthStatus.delete')"
            @click="draft.entries.splice(row.index, 1)"
          >
            <DuiIcon name="trash-2" :size="14" />
          </button>
        </div>
      </template>
      <div class="hs-row">
        <span class="hs-pct fixed">{{ '0%' }}</span>
        <input v-model="draft.dead" type="text" class="hs-text" :aria-label="t('game.healthStatus.dead')" />
      </div>
    </div>

    <div class="cfg-footer">
      <DuiButton variant="secondary" size="sm" @click="windows.close(windowId)">
        {{ t('game.windows.close') }}
      </DuiButton>
      <DuiButton variant="primary" icon="check" size="sm" data-testid="health-status-save" @click="save">
        {{ t('game.healthStatus.save') }}
      </DuiButton>
    </div>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.hs-menu,
.hs-controls,
.hs-transfer {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
}

.hs-menu {
  justify-content: space-between;
}

.hs-transfer {
  align-items: flex-end;
}

.hs-scale {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hs-line {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 27px;
  width: 4px;
  border-radius: 2px;
  background: linear-gradient(to top, hsl(3 60% 45%), hsl(60 60% 45%), hsl(125 50% 42%));
}

.hs-row {
  position: relative;
  display: grid;
  grid-template-columns: 58px 1fr;
  align-items: center;
  gap: var(--dui-space-2);
}

.hs-row.marker {
  grid-template-columns: 58px auto 1fr;
}

.hs-pct {
  width: 58px;
  height: 24px;
  border: 1px solid var(--dui-border-brass);
  border-radius: 3px;
  background: var(--dui-panel);
  color: var(--dui-text);
  font-size: 12px;
  line-height: 22px;
  text-align: center;
}

.hs-pct.fixed {
  color: var(--dui-text-muted);
}

.hs-text {
  width: 100%;
  min-width: 0;
  padding: 4px 8px;
  border: 1px solid var(--dui-border);
  border-radius: 3px;
  background: var(--dui-sunken);
  color: var(--dui-text);
  font: inherit;
  font-size: 13px;
}

.hs-icon {
  padding: 4px;
  border: 1px solid var(--dui-border);
  border-radius: 3px;
  background: var(--dui-raised);
  color: var(--dui-text-secondary);
  line-height: 0;
  cursor: pointer;
}

.hs-icon:hover {
  color: var(--dui-accent);
}

.hs-add {
  justify-self: center;
}
</style>
