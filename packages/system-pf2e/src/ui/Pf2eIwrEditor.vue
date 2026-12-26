<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiCombobox,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import {
  iwrLabel,
  iwrTypeName,
  type IwrImmunity,
  type IwrProfile,
  type IwrResistance,
} from '../damage/iwr.js';
import { IWR_TYPES } from '../damage/iwrLabels.js';
import { iwrSourceLabel } from './pf2eSheetHelpers.js';

/**
 * Immunities, weaknesses and resistances of a creature (`iwr-editor.ts` of `foundryvtt/pf2e`): what
 * rules give is shown with its source, the rest can be changed together with its exceptions.
 */
type Kind = keyof IwrProfile;
interface StoredEntry {
  type: string;
  exceptions: string[];
  value: number;
  doubleVs: string[];
}
interface StoredIwr {
  immunities: Pick<StoredEntry, 'type' | 'exceptions'>[];
  weaknesses: Omit<StoredEntry, 'doubleVs'>[];
  resistances: StoredEntry[];
}

const props = defineProps<{
  /** What is written on the creature. */
  stored: StoredIwr;
  /** The same with everything its rules change. */
  prepared: IwrProfile;
  editable: boolean;
  locale: 'ru' | 'en';
  /** Edits one list of the three. */
  only?: Kind;
}>();
const emit = defineEmits<{ change: [iwr: StoredIwr] }>();
const { t } = useI18n();

const KINDS = ['immunities', 'weaknesses', 'resistances'] as const;
const SHORT: Record<Kind, string> = {
  immunities: 'pf2e.npc.immShort',
  weaknesses: 'pf2e.npc.weakShort',
  resistances: 'pf2e.npc.resShort',
};

const kind = ref<Kind>(props.only ?? 'resistances');
const type = ref<string | null>(null);
const value = ref<number | null>(5);
const exceptions = ref<string[]>([]);
const doubleVs = ref<string[]>([]);
/** Entry being changed; `null` = a new one. */
const changing = ref<{ kind: Kind; index: number } | null>(null);

const key = (entry: IwrImmunity & Partial<IwrResistance>): string =>
  JSON.stringify([entry.type, entry.exceptions ?? [], entry.doubleVs ?? []]);

const chips = computed(() =>
  KINDS.filter((of) => !props.only || of === props.only).flatMap((of) =>
    props.prepared[of].map((entry, position) => {
      const source = (entry as { source?: string }).source;
      return {
        id: `${of}-${position}`,
        kind: of,
        label: `${props.only ? '' : `${t(SHORT[of])} `}${iwrLabel(entry, props.locale)}`,
        source,
        // Rules add their entries after the written ones
        index: source ? -1 : props.stored[of].findIndex((other) => key(other) === key(entry)),
      };
    }),
  ),
);

const kindOptions = computed<SelectOption<Kind>[]>(() => [
  { value: 'immunities', label: t('pf2e.character.iwrImmunities') },
  { value: 'weaknesses', label: t('pf2e.character.iwrWeaknesses') },
  { value: 'resistances', label: t('pf2e.character.iwrResistances') },
]);
const typeOptions = computed<SelectOption<string>[]>(() =>
  IWR_TYPES[kind.value]
    .map((slug) => ({ value: slug, label: iwrTypeName(slug, props.locale) }))
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);
const lists = computed(() => [
  { name: 'exceptions' as const, label: t('pf2e.iwr.exceptions'), values: exceptions.value },
  ...(kind.value === 'resistances'
    ? [{ name: 'doubleVs' as const, label: t('pf2e.iwr.doubleVs'), values: doubleVs.value }]
    : []),
]);

function reset(): void {
  changing.value = null;
  type.value = null;
  exceptions.value = [];
  doubleVs.value = [];
}

function changeKind(next: Kind): void {
  kind.value = next;
  if (type.value && !IWR_TYPES[next].includes(type.value)) type.value = null;
}

function edit(of: Kind, index: number): void {
  const entry: Partial<StoredEntry> | undefined = props.stored[of][index];
  if (!entry) return;
  changing.value = { kind: of, index };
  kind.value = of;
  type.value = entry.type ?? null;
  value.value = entry.value ?? 5;
  exceptions.value = [...(entry.exceptions ?? [])];
  doubleVs.value = [...(entry.doubleVs ?? [])];
}

function setList(name: 'exceptions' | 'doubleVs', next: string[]): void {
  (name === 'exceptions' ? exceptions : doubleVs).value = [...new Set(next)];
}

function without(of: Kind, index: number): StoredIwr {
  return {
    ...props.stored,
    [of]: (props.stored[of] as StoredEntry[]).filter((_, i) => i !== index),
  };
}

function remove(of: Kind, index: number): void {
  emit('change', without(of, index));
  reset();
}

function save(): void {
  if (!type.value) return;
  const entry = {
    type: type.value,
    exceptions: exceptions.value,
    ...(kind.value !== 'immunities' ? { value: Math.max(1, Math.trunc(value.value ?? 5)) } : {}),
    ...(kind.value === 'resistances' ? { doubleVs: doubleVs.value } : {}),
  } as StoredEntry;
  const place = changing.value;
  if (place?.kind === kind.value) {
    const list = [...props.stored[place.kind]] as StoredEntry[];
    list[place.index] = entry;
    emit('change', { ...props.stored, [place.kind]: list });
  } else {
    const base = place ? without(place.kind, place.index) : props.stored;
    emit('change', { ...base, [kind.value]: [...base[kind.value], entry] });
  }
  reset();
}
</script>

<template>
  <div class="iwr" data-testid="iwr-editor">
    <div class="pf2e-row">
      <span
        v-for="chip in chips"
        :key="chip.id"
        class="pf2e-cond-chip"
        :class="{ changing: changing?.kind === chip.kind && changing.index === chip.index }"
        :title="iwrSourceLabel(chip.source, locale)"
      >
        <button
          v-if="editable && chip.index >= 0"
          type="button"
          class="pf2e-cond-btn name"
          :title="t('pf2e.iwr.edit')"
          @click="edit(chip.kind, chip.index)"
        >
          <strong>{{ chip.label }}</strong>
        </button>
        <strong v-else>{{ chip.label }}</strong>
        <DuiIcon v-if="editable && chip.source" name="info" :size="12" />
        <button
          v-if="editable && chip.index >= 0"
          type="button"
          class="pf2e-cond-btn"
          :aria-label="t('pf2e.iwr.remove', { name: chip.label })"
          @click="remove(chip.kind, chip.index)"
        >
          ×
        </button>
      </span>
      <span v-if="chips.length === 0" class="pf2e-muted">—</span>
    </div>
    <form v-if="editable" class="editor" @submit.prevent="save">
      <div class="pf2e-row">
        <DuiSelect
          v-if="!only"
          :model-value="kind"
          :options="kindOptions"
          size="sm"
          @update:model-value="changeKind"
        />
        <DuiCombobox
          v-model="type"
          class="grow"
          :options="typeOptions"
          :placeholder="t('pf2e.iwr.type')"
          size="sm"
        />
        <DuiNumberField
          v-if="kind !== 'immunities'"
          v-model="value"
          :min="1"
          :max="100"
          size="sm"
        />
        <DuiButton
          type="submit"
          variant="secondary"
          :icon="changing ? 'check' : 'plus'"
          size="sm"
          :disabled="!type"
        >
          {{ t(changing ? 'pf2e.iwr.save' : 'pf2e.common.add') }}
        </DuiButton>
        <DuiButton v-if="changing" variant="ghost" size="sm" @click="reset">
          {{ t('pf2e.iwr.cancel') }}
        </DuiButton>
      </div>
      <div
        v-for="list in type ? lists : []"
        :key="list.name"
        class="pf2e-row"
        :data-testid="`iwr-${list.name}`"
      >
        <span class="pf2e-muted">{{ list.label }}</span>
        <span v-for="slug in list.values" :key="slug" class="pf2e-cond-chip">
          {{ iwrTypeName(slug, locale) }}
          <button
            type="button"
            class="pf2e-cond-btn"
            :aria-label="t('pf2e.iwr.remove', { name: iwrTypeName(slug, locale) })"
            @click="
              setList(
                list.name,
                list.values.filter((other) => other !== slug),
              )
            "
          >
            ×
          </button>
        </span>
        <DuiCombobox
          :key="list.values.length"
          class="grow"
          :model-value="null"
          :options="typeOptions.filter((option) => !list.values.includes(option.value))"
          :placeholder="t('pf2e.iwr.addType')"
          size="sm"
          @update:model-value="setList(list.name, [...list.values, $event])"
        />
      </div>
    </form>
  </div>
</template>

<style scoped>
.iwr,
.editor {
  display: grid;
  gap: 6px;
}

.grow {
  flex: 1 1 130px;
  min-width: 0;
}

.name {
  color: inherit;
  font-size: inherit;
}

.changing {
  border-color: var(--dui-accent);
}
</style>
