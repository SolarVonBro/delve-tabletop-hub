<script setup lang="ts">
import { computed } from 'vue';
import type { SettingDefinition } from '@delve/sdk';
import {
  DuiCheckbox,
  DuiField,
  DuiFilePicker,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';

export type SettingEntry = SettingDefinition<unknown> & { pluginId: string; value: unknown };

const props = withDefaults(
  defineProps<{
    entries: readonly SettingEntry[];
    readonly?: boolean;
    /** Opens the file browser; without it a path is typed. */
    pickFile?: (accept: 'image' | 'audio', onPick: (src: string) => void) => void;
  }>(),
  { readonly: false, pickFile: undefined },
);

const emit = defineEmits<{
  change: [payload: { pluginId: string; key: string; value: unknown }];
}>();

const { t, has } = useI18n();

/** Setting names, hints and choices are i18n keys when such a key exists, plain text otherwise. */
function text(keyOrText: string | undefined): string {
  if (!keyOrText) return '';
  return has(keyOrText) ? t(keyOrText) : keyOrText;
}

const visible = computed(() => props.entries.filter((e) => !e.hidden && e.type !== 'object'));

function choices(entry: SettingEntry): SelectOption<string>[] {
  return Object.entries(entry.choices ?? {}).map(([value, label]) => ({
    value,
    label: text(label),
  }));
}

/** Values of a `set`, in the order of its choices. */
const chosen = (entry: SettingEntry): string[] =>
  Array.isArray(entry.value) ? (entry.value as string[]) : [];

function choose(entry: SettingEntry, value: string, on: boolean): void {
  const next = Object.keys(entry.choices ?? {}).filter((key) =>
    key === value ? on : chosen(entry).includes(key),
  );
  set(entry, next);
}

function isDefault(entry: SettingEntry): boolean {
  if (entry.type === 'set') return chosen(entry).join() === (entry.default as string[]).join();
  return Object.is(entry.value, entry.default);
}

function set(entry: SettingEntry, value: unknown): void {
  if (props.readonly) return;
  emit('change', { pluginId: entry.pluginId, key: entry.key, value });
}
</script>

<template>
  <div class="setting-list">
    <div
      v-for="entry in visible"
      :key="`${entry.pluginId}.${entry.key}`"
      class="setting-row"
      :data-setting="`${entry.pluginId}.${entry.key}`"
    >
      <div class="setting-main">
        <DuiSwitch
          v-if="entry.type === 'boolean'"
          :model-value="Boolean(entry.value)"
          :label="text(entry.name)"
          :description="text(entry.hint)"
          :disabled="readonly"
          @update:model-value="set(entry, $event)"
        />
        <DuiField v-else :label="text(entry.name)" :hint="text(entry.hint)">
          <DuiSelect
            v-if="entry.type === 'select'"
            :model-value="String(entry.value)"
            :options="choices(entry)"
            :disabled="readonly"
            @update:model-value="set(entry, $event)"
          />
          <div v-else-if="entry.type === 'set'" class="set-wrap">
            <DuiCheckbox
              v-for="option in choices(entry)"
              :key="option.value"
              :model-value="chosen(entry).includes(option.value)"
              :label="option.label"
              :disabled="readonly"
              @update:model-value="choose(entry, option.value, $event === true)"
            />
          </div>
          <div v-else-if="entry.type === 'number'" class="number-wrap">
            <DuiNumberField
              :model-value="Number(entry.value)"
              :min="entry.range?.min"
              :max="entry.range?.max"
              :step="entry.range?.step ?? 1"
              :disabled="readonly"
              @update:model-value="set(entry, $event ?? entry.default)"
            />
          </div>
          <DuiFilePicker
            v-else-if="entry.file && pickFile"
            :model-value="String(entry.value ?? '')"
            :disabled="readonly"
            @update:model-value="set(entry, $event)"
            @browse="pickFile(entry.file, (src) => set(entry, src))"
          />
          <DuiTextField
            v-else
            :model-value="String(entry.value ?? '')"
            :disabled="readonly"
            @update:model-value="set(entry, $event)"
          />
        </DuiField>
      </div>
      <DuiIconButton
        v-if="!readonly && !isDefault(entry)"
        class="reset"
        icon="undo-2"
        size="sm"
        variant="ghost"
        :label="t('settings.common.reset')"
        tooltip
        @click="set(entry, entry.default)"
      />
    </div>
    <p v-if="visible.length === 0" class="empty">{{ t('settings.common.empty') }}</p>
  </div>
</template>

<style scoped>
.setting-list {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.setting-row {
  display: flex;
  align-items: flex-start;
  gap: var(--dui-space-2);
}

.set-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2) var(--dui-space-4);
}

.setting-main {
  flex: 1;
  min-width: 0;
}

.number-wrap {
  max-width: 10rem;
}

.reset {
  flex: none;
  margin-top: 2px;
}

.empty {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}
</style>
