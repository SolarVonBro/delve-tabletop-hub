<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { readPersistentDamage } from '../../combat/persistence.js';
import {
  RECOVERY_DC,
  isPersistentFormula,
  newPersistentDamage,
  worstOfEachType,
  type PersistentDamageEntry,
} from '../../combat/persistentDamage.js';
import { DAMAGE_TYPES, DAMAGE_TYPE_LABELS, type DamageType } from '../../constants/index.js';
import { sorted } from '../item/physical/physicalForm.js';
import { actOnSheet } from '../sheetRolls.js';

/** Window with the persistent damage of a creature (`persistent-damage-editor.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  /** Damage that the window was opened for. */
  arg: string;
}>();
const { t } = useI18n();

const entries = computed(() => {
  void props.ctx.revision.value;
  return readPersistentDamage(props.ctx.getRawDocument());
});
const working = computed(() => new Set(worstOfEachType(entries.value).map(({ id }) => id)));
const types = computed<SelectOption<DamageType>[]>(() => {
  const locale = props.ctx.locale.value;
  return sorted(
    DAMAGE_TYPES.map((value) => ({ value, label: DAMAGE_TYPE_LABELS[value][locale] })),
    locale,
  ) as SelectOption<DamageType>[];
});

function store(persistentDamage: readonly PersistentDamageEntry[]): void {
  if (!props.ctx.editable) return;
  props.ctx.updateDocument({
    system: { ...props.ctx.getRawDocument()?.system, persistentDamage },
  });
}
const change = (id: string, patch: Partial<PersistentDamageEntry>): void =>
  store(entries.value.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));

// A formula is stored once it is whole; until then the field keeps what has been typed
const drafts = reactive(new Map<string, string>());
const wrong = reactive(new Set<string>());
function type(id: string, formula: string): void {
  drafts.set(id, formula);
  wrong.delete(id);
}
function finish({ id, formula }: PersistentDamageEntry): void {
  const typed = drafts.get(id)?.trim();
  if (typed === undefined) return;
  if (!isPersistentFormula(typed)) {
    wrong.add(id);
    return;
  }
  drafts.delete(id);
  if (typed !== formula) change(id, { formula: typed });
}

const NEW = 'new';
const added = reactive<{ damageType: DamageType; dc: number | null }>({
  damageType: types.value[0]?.value ?? 'acid',
  dc: null,
});
function add(): void {
  const formula = drafts.get(NEW)?.trim() || '1d6';
  if (!isPersistentFormula(formula)) {
    wrong.add(NEW);
    return;
  }
  const { damageType, dc } = added;
  store([...entries.value, newPersistentDamage({ formula, damageType, dc: dc ?? RECOVERY_DC })]);
  drafts.delete(NEW);
}

const roll = (ev: MouseEvent): void => {
  for (const id of working.value) actOnSheet(props.ctx, `persistent-damage:${id}`, ev);
};

const root = ref<HTMLElement | null>(null);
watch(
  () => props.arg,
  async (id) => {
    await nextTick();
    const row = [...(root.value?.querySelectorAll<HTMLElement>('[data-id]') ?? [])].find(
      (it) => it.dataset.id === (id || NEW),
    );
    row?.querySelector<HTMLInputElement>('input')?.focus();
  },
  { immediate: true },
);
</script>

<template>
  <div ref="root" class="editor" data-testid="pf2e-persistent-editor">
    <fieldset v-if="ctx.editable">
      <legend>{{ t('pf2e.persistent.add') }}</legend>
      <div class="row" :data-id="NEW" data-testid="pf2e-persistent-new">
        <DuiTextField
          class="formula"
          :model-value="drafts.get(NEW) ?? ''"
          :placeholder="t('pf2e.persistent.formulaExample')"
          :aria-label="t('pf2e.persistent.formula')"
          size="sm"
          @update:model-value="type(NEW, $event)"
          @enter="add"
        />
        <DuiSelect
          v-model="added.damageType"
          class="type"
          :options="types"
          :aria-label="t('pf2e.item.damageType')"
          size="sm"
        />
        <DuiNumberField
          v-model="added.dc"
          class="dc"
          :label="t('pf2e.common.dc')"
          :placeholder="String(RECOVERY_DC)"
          :min="1"
          :steppers="false"
          inline
          nullable
          size="sm"
        />
        <DuiIconButton
          icon="plus"
          size="sm"
          :label="t('pf2e.persistent.add')"
          data-testid="pf2e-persistent-add"
          @click="add"
        />
      </div>
      <p v-if="wrong.has(NEW)" class="wrong" role="alert">{{ t('pf2e.persistent.invalid') }}</p>
    </fieldset>

    <fieldset v-if="entries.length > 0" data-testid="pf2e-persistent-list">
      <legend class="roll">
        <DuiButton
          variant="secondary"
          icon="dice-6"
          size="sm"
          data-testid="pf2e-persistent-roll"
          @click="roll"
        >
          {{ t('pf2e.persistent.roll') }}
        </DuiButton>
      </legend>
      <div v-for="entry in entries" :key="entry.id">
        <div
          class="row"
          :class="{ covered: !working.has(entry.id) }"
          :data-id="entry.id"
          :title="working.has(entry.id) ? undefined : t('pf2e.persistent.covered')"
          data-testid="pf2e-persistent-row"
        >
          <DuiTextField
            class="formula"
            :model-value="drafts.get(entry.id) ?? entry.formula"
            :aria-label="t('pf2e.persistent.formula')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="type(entry.id, $event)"
            @change="finish(entry)"
          />
          <DuiSelect
            class="type"
            :model-value="entry.damageType"
            :options="types"
            :aria-label="t('pf2e.item.damageType')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="change(entry.id, { damageType: $event })"
          />
          <DuiNumberField
            class="dc"
            :model-value="entry.dc ?? RECOVERY_DC"
            :label="t('pf2e.common.dc')"
            :placeholder="String(RECOVERY_DC)"
            :disabled="!ctx.editable"
            :min="1"
            :steppers="false"
            inline
            nullable
            size="sm"
            @update:model-value="change(entry.id, { dc: $event ?? RECOVERY_DC })"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="x"
            size="sm"
            :label="t('pf2e.persistent.remove')"
            data-testid="pf2e-persistent-remove"
            @click="store(entries.filter(({ id }) => id !== entry.id))"
          />
        </div>
        <p v-if="wrong.has(entry.id)" class="wrong" role="alert">
          {{ t('pf2e.persistent.invalid') }}
        </p>
      </div>
    </fieldset>
    <p v-else-if="!ctx.editable" class="pf2e-muted">{{ t('pf2e.persistent.none') }}</p>
  </div>
</template>

<style scoped>
.editor {
  display: grid;
  gap: 10px;
  padding: 10px;
}

fieldset {
  display: grid;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
}

legend {
  padding: 0 4px;
  color: var(--dui-accent);
  font-size: var(--dui-text-sm);
}

.roll {
  margin-left: auto;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.covered {
  opacity: 0.55;
}

.formula {
  flex: 0 0 84px;
}

.type {
  flex: 1;
  min-width: 0;
}

.dc {
  flex: 0 0 84px;
}

.wrong {
  margin: 4px 0 0;
  color: var(--dui-danger);
  font-size: var(--dui-text-sm);
}
</style>
