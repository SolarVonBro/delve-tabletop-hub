<script setup lang="ts">
import { computed, ref } from 'vue';
import type { RollEdits, RollMode } from '@delve/shared';
import type { DamagePreview } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiDialog,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { damageLook, type DamageKinds } from '../../state/damageKinds';
import DamageFormula from './DamageFormula.vue';
import { damagePartsOf, MODIFIER_TYPES, signed, typedNumber, useRollEdits } from './rollEdits';

/** The dialog before a damage roll (`DamageModifierDialog` of `foundryvtt/pf2e`). */
const props = defineProps<{
  preview: DamagePreview;
  kinds: DamageKinds;
  defaultRollMode: RollMode;
  showByDefault: boolean;
  /** How many dialogs lie under this one. */
  shift?: number;
  targetName?: string | null;
  rollerName?: string | null;
  modifierTypes?: readonly string[];
  traitLabel?: (slug: string) => string;
}>();

const emit = defineEmits<{
  cancel: [];
  edit: [edits: RollEdits];
  confirm: [edits: RollEdits | undefined, rollMode: RollMode];
  'show-by-default': [show: boolean];
}>();

const { t } = useI18n();
const { edits, change, toggle, result } = useRollEdits((next) => emit('edit', next));

const typeLabel = (type: string): string =>
  MODIFIER_TYPES.includes(type) ? t(`game.rollDialog.types.${type}`) : type;

const rollMode = ref<RollMode>(props.defaultRollMode);
const traits = computed(() => [...new Set([...props.preview.traits, ...props.preview.itemTraits])]);
const looked = <T extends { damageType: string | null; category: string | null; hidden?: boolean }>(
  rows: readonly T[],
) =>
  rows
    .filter((row) => !row.hidden)
    .map((row) => ({ ...row, look: damageLook(props.kinds, row.damageType, row.category) }));
const dice = computed(() => looked(props.preview.dice));
const modifiers = computed(() => looked(props.preview.modifiers));

const subtitle = computed(() =>
  [
    props.preview.name,
    props.rollerName,
    props.targetName && t('game.rollDialog.targetLine', { name: props.targetName }),
  ]
    .filter(Boolean)
    .join(' · '),
);

// --- Dice and modifiers of one's own ---------------------------------------------------------------------

const NONE = '';
const optionsOf = (kinds: DamageKinds['types']): SelectOption<string>[] =>
  kinds
    .map(({ value, label }) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
const damageTypes = computed(() => optionsOf(props.kinds.types));
const categories = computed<SelectOption<string>[]>(() => [
  { value: NONE, label: t('game.rollDialog.noCategory') },
  ...optionsOf(props.kinds.categories),
]);
const firstType = (): string => damageTypes.value[0]?.value ?? NONE;

const FACES = [4, 6, 8, 10, 12].map((faces) => ({
  value: String(faces),
  label: t('game.rollDialog.die', { faces }),
}));

const dieName = ref('');
const dieCount = ref('');
const dieFaces = ref('4');
const dieCategory = ref(NONE);
const dieType = ref(firstType());
const count = computed(() => typedNumber(dieCount.value));
/** Precision damage is of the type it is added to. */
const precise = computed(() => dieCategory.value === 'precision');

function addDice(): void {
  if (!(count.value >= 1)) return;
  change({
    dice: [
      ...(edits.value.dice ?? []),
      {
        label: dieName.value.trim() || t('game.rollDialog.extraDice'),
        number: count.value,
        faces: Number(dieFaces.value),
        damageType: precise.value ? null : dieType.value,
        category: dieCategory.value || null,
      },
    ],
  });
  dieName.value = '';
  dieCount.value = '';
}

const modName = ref('');
const modValue = ref('');
const modType = ref('untyped');
const modCategory = ref(NONE);
const modDamage = ref(firstType());
const value = computed(() => typedNumber(modValue.value));
const typeOptions = computed<SelectOption<string>[]>(() =>
  (props.modifierTypes ?? MODIFIER_TYPES).map((type) => ({ value: type, label: typeLabel(type) })),
);

function addModifier(): void {
  if (!Number.isFinite(value.value) || value.value === 0) return;
  const kind = value.value < 0 ? 'penalty' : 'bonus';
  change({
    added: [
      ...(edits.value.added ?? []),
      {
        label: modName.value.trim() || t(`game.rollDialog.${kind}`, { type: typeLabel(modType.value) }),
        value: value.value,
        type: modType.value,
        damageType: modDamage.value || null,
        category: modCategory.value || null,
      },
    ],
  });
  modName.value = '';
  modValue.value = '';
}

const modeOptions = computed<SelectOption<RollMode>[]>(() =>
  (['public', 'gmroll', 'blindroll', 'selfroll'] as const).map((mode) => ({
    value: mode,
    label: t(`docs.chat.modes.${mode}`),
  })),
);

const submit = (): void => emit('confirm', result(), rollMode.value);
</script>

<template>
  <DuiDialog
    open
    :modal="false"
    :title="t(preview.critical ? 'game.rollDialog.damageTitleCritical' : 'game.rollDialog.damageTitle')"
    :description="subtitle"
    :shift="shift"
    size="compact"
    initial-focus="[data-testid='roll-dialog-confirm']"
    @close="emit('cancel')"
  >
    <form class="roll-dialog" data-testid="damage-dialog" @submit.prevent="submit">
      <div v-if="traits.length > 0" class="tags">
        <DuiBadge v-for="trait in traits" :key="trait" tone="neutral">
          {{ traitLabel?.(trait) ?? trait }}
        </DuiBadge>
      </div>

      <section>
        <div class="row head">
          <span class="name">{{ t('game.rollDialog.dice') }}</span>
        </div>
        <div class="list">
          <div class="row" data-testid="damage-dialog-base">
            <span class="name">{{ t('game.rollDialog.baseDamage') }}</span>
            <DamageFormula :parts="damagePartsOf(preview.base)" :kinds="kinds" />
            <span class="gap" />
          </div>
          <div
            v-for="die in dice"
            :key="die.slug"
            class="row"
            :class="{ off: !die.enabled }"
            data-testid="damage-dialog-die"
          >
            <span class="name">{{ die.label }}</span>
            <span class="amount" :style="{ color: die.look.color }" :title="die.look.title || undefined">
              {{ die.value }}
              <DuiIcon v-for="icon in die.look.icons" :key="icon" :name="icon" :size="12" />
            </span>
            <DuiCheckbox
              :model-value="die.enabled"
              :label="die.label"
              hide-label
              @update:model-value="toggle(die.slug, !die.enabled)"
            />
          </div>
        </div>
      </section>

      <div class="add wide" @keydown.enter.prevent="addDice">
        <DuiTextField
          v-model="dieName"
          :placeholder="t('game.rollDialog.label')"
          :title="t('game.rollDialog.diceName')"
          data-testid="damage-dialog-dice-name"
        />
        <DuiTextField
          v-model="dieCount"
          class="count"
          placeholder="1"
          :title="t('game.rollDialog.diceCount')"
          data-testid="damage-dialog-dice-count"
        />
        <DuiSelect v-model="dieFaces" :options="FACES" :title="t('game.rollDialog.dieSize')" />
        <DuiIconButton
          icon="plus"
          variant="secondary"
          :label="t('game.rollDialog.add')"
          :disabled="!(count >= 1)"
          data-testid="damage-dialog-add-dice"
          @click="addDice"
        />
        <DuiSelect
          v-model="dieCategory"
          :options="categories"
          :title="t('game.rollDialog.damageCategory')"
          data-testid="damage-dialog-dice-category"
        />
        <DuiSelect
          v-model="dieType"
          :options="damageTypes"
          :disabled="precise"
          :title="t('game.rollDialog.damageType')"
        />
      </div>

      <section>
        <div class="row head">
          <span class="name">{{ t('game.rollDialog.modifier') }}</span>
          <span class="kind">{{ t('game.rollDialog.modType') }}</span>
        </div>
        <div class="list">
          <div
            v-for="row in modifiers"
            :key="row.slug"
            class="row"
            :class="{ off: !row.enabled }"
            data-testid="roll-dialog-modifier"
          >
            <span class="name">{{ row.label }}</span>
            <span class="kind"><DuiBadge tone="neutral">{{ typeLabel(row.type) }}</DuiBadge></span>
            <strong class="amount" :style="{ color: row.look.color }" :title="row.look.title || undefined">
              {{ signed(row.modifier) }}
              <DuiIcon v-for="icon in row.look.icons" :key="icon" :name="icon" :size="12" />
            </strong>
            <DuiCheckbox
              :model-value="row.enabled"
              :label="row.label"
              hide-label
              @update:model-value="toggle(row.slug, !row.enabled)"
            />
          </div>
          <p v-if="modifiers.length === 0" class="none">{{ t('game.rollDialog.noModifiers') }}</p>
        </div>
      </section>

      <div class="add wide" @keydown.enter.prevent="addModifier">
        <DuiTextField
          v-model="modName"
          :placeholder="t('game.rollDialog.label')"
          :title="t('game.rollDialog.modifierName')"
          data-testid="roll-dialog-add-name"
        />
        <DuiTextField
          v-model="modValue"
          class="count"
          placeholder="1"
          :title="t('game.rollDialog.modifierValue')"
          data-testid="roll-dialog-add-value"
        />
        <DuiSelect v-model="modType" :options="typeOptions" :title="t('game.rollDialog.modType')" />
        <DuiIconButton
          icon="plus"
          variant="secondary"
          :label="t('game.rollDialog.add')"
          :disabled="!Number.isFinite(value) || value === 0"
          data-testid="roll-dialog-add"
          @click="addModifier"
        />
        <DuiSelect
          v-model="modCategory"
          :options="categories"
          :title="t('game.rollDialog.damageCategory')"
        />
        <DuiSelect
          v-model="modDamage"
          :options="damageTypes"
          :title="t('game.rollDialog.damageType')"
        />
      </div>

      <div class="options">
        <DuiSelect
          v-model="rollMode"
          :options="modeOptions"
          :label="t('game.rollDialog.rollMode')"
          inline
        />
        <DuiCheckbox
          :model-value="showByDefault"
          :label="t('game.rollDialog.showByDefault')"
          :title="t('game.rollDialog.showByDefaultHint')"
          @update:model-value="emit('show-by-default', $event)"
        />
      </div>

      <DuiButton
        type="submit"
        variant="primary"
        icon="dices"
        class="submit"
        :aria-label="t('game.rollDialog.rollDamage')"
        :disabled="!preview.formula"
        data-testid="roll-dialog-confirm"
      >
        <DamageFormula class="on-accent" :parts="damagePartsOf(preview.formula)" :kinds="kinds" />
      </DuiButton>
    </form>
  </DuiDialog>
</template>

<style scoped src="./rollDialog.css"></style>
<style scoped>
.list {
  max-height: 22vh;
}

/* As wide as a checkbox: the numbers of all rows end in one line */
.gap {
  flex: none;
  width: 16px;
}

.amount {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 52px;
  font-variant-numeric: tabular-nums;
}

.row.off .amount {
  opacity: 0.5;
}

.add.wide {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 46px 40px 80px auto;
}

/* The second line: what kind of damage it is */
.add.wide > :nth-child(3) {
  grid-column: span 2;
}

.add.wide > :nth-child(5) {
  grid-column: span 2;
}

.add.wide > :nth-child(6) {
  grid-column: span 3;
}

/* The colours of the types are made for the panels, not for the button */
.on-accent :deep(*) {
  color: inherit !important;
}
</style>
