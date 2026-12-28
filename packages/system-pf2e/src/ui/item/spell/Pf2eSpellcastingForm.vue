<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiNumberField, DuiSwitch, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../../actors/index.js';
import { rec } from '../../../hud/shared.js';
import {
  entryKind,
  isFlexibleEntry,
  MAX_RANK,
  resizedSlot,
  slotOf,
} from '../../../spells/index.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eSpellEntryForm from '../../character/Pf2eSpellEntryForm.vue';
import { entrySettings } from '../../character/spellSheet.js';

/** Everything a spellcasting entry keeps: its settings, the numbers of a creature and its slots. */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  item: ItemDocument;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const editable = computed(() => props.ctx.editable);
/** An entry nobody holds yet may come to a creature. */
const owner = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.ownerSheet?.().getDocument() ?? null;
});
const classDCs = computed(() =>
  owner.value?.type === 'character'
    ? ((rec(owner.value.system).derived as CharacterDerivedData | undefined)?.classDCs ?? [])
    : null,
);

const NUMBERS = [
  ['spellDC', 'dc'],
  ['spellAttack', 'attack'],
] as const;
const numberOf = (key: string): number | null => {
  const value = props.sys[key];
  return typeof value === 'number' ? value : null;
};

const kind = computed(() => entryKind(props.item));
const hasSlots = computed(() => kind.value === 'prepared' || kind.value === 'spontaneous');
/** Spells of such an entry are spent one by one on its tab, so only the number of places is set here. */
const isMarked = computed(() => kind.value === 'prepared' && !isFlexibleEntry(props.item));
const slots = computed(() =>
  Array.from({ length: MAX_RANK + 1 }, (_, rank) => ({
    rank,
    value: slotOf(props.item, rank)?.value ?? 0,
    max: slotOf(props.item, rank)?.max ?? 0,
  })).filter(({ rank }) => rank > 0 || isMarked.value),
);
function setSlot(rank: number, change: { value?: number; max?: number }): void {
  const { key, ...slot } = resizedSlot(props.item, rank, change);
  const own = rec(props.sys.slots);
  emit('patch-system', { slots: { ...own, [key]: { ...rec(own[key]), ...slot } } });
}
</script>

<template>
  <div class="entry-sheet" data-testid="pf2e-item-form-spellcastingEntry">
    <section class="pf2e-card">
      <Pf2eSpellEntryForm
        :settings="entrySettings(item)"
        :class-d-cs="classDCs"
        :is-new="false"
        :editable="editable"
        :locale="locale"
        @change="emit('patch-system', $event)"
      >
        <DuiSwitch
          v-if="hasSlots"
          :model-value="sys.showSlotless !== false"
          :label="t('pf2e.spellbook.showSlotless')"
          :disabled="!editable"
          data-testid="pf2e-entry-slotless"
          @update:model-value="emit('patch-system', { showSlotless: $event })"
        />
      </Pf2eSpellEntryForm>
    </section>

    <section v-if="!classDCs" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.spell.ownNumbers') }}</div>
      <p class="pf2e-muted note">{{ t('pf2e.itemSheet.spell.ownNumbersHint') }}</p>
      <div class="pf2e-grid-2">
        <DuiNumberField
          v-for="[key, label] in NUMBERS"
          :key="key"
          :model-value="numberOf(key)"
          :label="t(`pf2e.spellbook.${label}`)"
          :disabled="!editable"
          nullable
          size="sm"
          :data-testid="`pf2e-entry-${label}`"
          @update:model-value="emit('patch-system', { [key]: $event })"
        />
      </div>
    </section>

    <section v-if="hasSlots" class="pf2e-card" data-testid="pf2e-entry-slots">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.spell.slots') }}</div>
      <div class="slots">
        <div v-for="slot in slots" :key="slot.rank" class="slot">
          <span>
            {{
              slot.rank ? t('pf2e.spellbook.rank', { n: slot.rank }) : t('pf2e.spellbook.cantrips')
            }}
          </span>
          <DuiNumberField
            v-if="!isMarked"
            :model-value="slot.value"
            :aria-label="t('pf2e.spellbook.slotsLeft')"
            :disabled="!editable || slot.max === 0"
            :min="0"
            :max="slot.max"
            size="sm"
            :data-testid="`pf2e-entry-slot-value-${slot.rank}`"
            @update:model-value="$event !== null && setSlot(slot.rank, { value: $event })"
          />
          <span v-if="!isMarked">/</span>
          <DuiNumberField
            :model-value="slot.max"
            :aria-label="t('pf2e.spellbook.slotsMax')"
            :disabled="!editable"
            :min="0"
            size="sm"
            :data-testid="`pf2e-entry-slot-max-${slot.rank}`"
            @update:model-value="$event !== null && setSlot(slot.rank, { max: $event })"
          />
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.entry-sheet {
  display: grid;
  gap: 10px;
}

.note {
  margin: 0;
}

.slots {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 6px 16px;
}

.slot {
  display: flex;
  align-items: center;
  gap: 6px;
}

.slot > span:first-child {
  flex: 1;
}

.slot :deep(.dui-field) {
  width: 84px;
}
</style>
