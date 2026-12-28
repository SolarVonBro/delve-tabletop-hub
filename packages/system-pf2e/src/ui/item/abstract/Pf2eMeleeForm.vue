<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiNumberField, useI18n } from '@delve/ui';
import { attackEffectOptions } from '../../../actors/index.js';
import type { MeleeSystemData } from '../../../schemas/index.js';
import Pf2eDamageParts, { type DamagePartRow } from '../Pf2eDamageParts.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import { sorted, strings, traitsIn } from '../physical/physicalForm.js';
import { isThrown } from '../settledChange.js';
import type { AbstractFormEmits, AbstractFormProps } from './abstractForm.js';
import Pf2eModularForms from './Pf2eModularForms.vue';

/** `melee-details.hbs`: an attack of a creature. */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();

const owner = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.ownerSheet?.().getDocument() ?? null;
});

// Range: an attack has an increment or a greatest range, and a thrown weapon has its own
const hasOwnRange = computed(() => !isThrown(props.sys));
const isModular = computed(() => traitsIn(props.sys).includes('modular'));
const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(value);

// Damage
const rolls = computed<MeleeSystemData['damageRolls']>(() =>
  Array.isArray(props.sys.damageRolls)
    ? (props.sys.damageRolls as MeleeSystemData['damageRolls'])
    : [],
);
const parts = computed<DamagePartRow[]>(() =>
  rolls.value.map((roll, i) => ({
    id: String(i),
    formula: roll.damage,
    type: roll.damageType,
    // Bleed damage is always persistent
    category: roll.damageType === 'bleed' ? 'persistent' : roll.category,
  })),
);
const setRolls = (damageRolls: unknown[]): void => emit('patch-system', { damageRolls });
function updatePart(id: string, patch: Partial<DamagePartRow>): void {
  // An empty formula is still being typed
  if (patch.formula !== undefined && !patch.formula.trim()) return;
  setRolls(
    rolls.value.map((roll, i) =>
      String(i) === id
        ? {
            damage: patch.formula ?? roll.damage,
            damageType: patch.type ?? roll.damageType,
            category: patch.category === undefined ? roll.category : patch.category,
          }
        : roll,
    ),
  );
}

const linkedWeapon = computed(() => {
  const id = props.sys.linkedWeapon;
  return owner.value?.items.find((it) => it.id === id && it.type === 'weapon') ?? null;
});
const effects = computed(() =>
  sorted(attackEffectOptions(owner.value, props.locale), props.locale),
);
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-melee">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.item.npcStrike') }}</div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(sys.bonus ?? 0)"
          :label="t('pf2e.item.attackBonus')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-attack-bonus"
          @update:model-value="$event !== null && emit('patch-system', { bonus: $event })"
        />
        <template v-if="hasOwnRange">
          <DuiNumberField
            :model-value="numberOrNull(sys.rangeIncrement)"
            :label="t('pf2e.itemSheet.rangeIncrement')"
            :disabled="!ctx.editable"
            :min="5"
            :max="500"
            :step="5"
            nullable
            size="sm"
            data-testid="pf2e-item-range-increment"
            @update:model-value="emit('patch-system', { rangeIncrement: $event })"
          />
          <DuiNumberField
            :model-value="numberOrNull(sys.rangeMax)"
            :label="t('pf2e.itemSheet.rangeMax')"
            :disabled="!ctx.editable"
            :min="5"
            :max="500"
            :step="5"
            nullable
            size="sm"
            data-testid="pf2e-item-range-max"
            @update:model-value="emit('patch-system', { rangeMax: $event })"
          />
        </template>
      </div>
      <div class="pf2e-row">
        <DuiCheckbox
          :model-value="sys.subjectToMAP !== false"
          :label="t('pf2e.itemSheet.subjectToMap')"
          :disabled="!ctx.editable"
          data-testid="pf2e-item-subject-to-map"
          @update:model-value="emit('patch-system', { subjectToMAP: $event })"
        />
        <Pf2eInfo :text="t('pf2e.itemSheet.subjectToMapHint')" />
      </div>
      <div v-if="ctx.parentActorId" class="pf2e-row" data-testid="pf2e-item-linked-weapon">
        <span class="pf2e-muted">{{ t('pf2e.itemSheet.linkedWeapon') }}</span>
        <button
          v-if="linkedWeapon"
          type="button"
          class="pf2e-link-btn"
          @click="ctx.ownerSheet?.().openItemSheet(linkedWeapon)"
        >
          {{ linkedWeapon.name }}
        </button>
        <span v-else>{{ t('pf2e.itemSheet.none') }}</span>
      </div>
      <Pf2eTagField
        :values="strings(sys.attackEffects)"
        :options="effects"
        :label="t('pf2e.itemSheet.attackEffects')"
        :placeholder="t('pf2e.itemSheet.addAttackEffect')"
        :editable="ctx.editable"
        :locale="locale"
        custom
        named
        test-id="pf2e-item-attack-effects"
        @change="emit('patch-system', { attackEffects: $event })"
      />
    </div>
    <Pf2eModularForms
      v-if="isModular"
      :sys="sys"
      type="melee"
      :editable="ctx.editable"
      :locale="locale"
      @change="emit('patch-system', { modular: $event })"
    />
    <div class="pf2e-card">
      <Pf2eDamageParts
        :parts="parts"
        :locale="locale"
        :editable="ctx.editable"
        @add="setRolls([...rolls, { damage: '1d4', damageType: 'bludgeoning', category: null }])"
        @update="updatePart"
        @remove="setRolls(rolls.filter((_, i) => String(i) !== $event))"
      />
    </div>
  </div>
</template>
