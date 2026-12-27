<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiDialog, DuiIcon, DuiIconButton, DuiSelect, useI18n, vTooltip } from '@delve/ui';
import type { VehicleDerivedData } from '../../actors/index.js';
import { iwrLabel, type IwrProfile } from '../../damage/iwr.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { Pf2eCustomModifierData, VehicleSystemData } from '../../schemas/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import Pf2eIwrEditor from '../Pf2eIwrEditor.vue';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import Pf2eNoteField from '../npc/Pf2eNoteField.vue';
import Pf2eStatField from '../npc/Pf2eStatField.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  iwrSourceLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

/** Vehicle V1 persistent left sidebar (`actors/vehicle/sidebar.hbs`): HP/BT, AC/Hardness, Fortitude, IWR, Emits Sound. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: VehicleSystemData;
  derived: VehicleDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'roll-fortitude': [ev?: MouseEvent];
}>();

const { t } = useI18n();

const attrs = computed(() => props.rawSys.attributes);
const hintOf = (report: RollInspectionReport): string | undefined =>
  formatBreakdownTooltip(report, props.locale);

const setHp = (patch: Record<string, unknown>): void =>
  emit('patch-attributes', { hp: { ...attrs.value.hp, ...patch } });

const setModifiers = (customModifiers: Pf2eCustomModifierData[]): void =>
  emit('patch-system', { customModifiers });

const soundOptions = computed(() => [
  { value: 'always' as const, label: t('pf2e.hazard.emitsSoundOptions.always') },
  { value: 'never' as const, label: t('pf2e.hazard.emitsSoundOptions.never') },
  { value: 'encounter' as const, label: t('pf2e.hazard.emitsSoundOptions.encounter') },
]);

const IWR_KINDS = ['immunities', 'weaknesses', 'resistances'] as const;
const editedIwr = ref<keyof IwrProfile | null>(null);

const iwr = computed(() =>
  IWR_KINDS.map((kind) => ({
    kind,
    entries: props.derived.iwr[kind].map((entry) => ({
      label: iwrLabel(entry, props.locale),
      source: iwrSourceLabel((entry as { source?: string }).source, props.locale),
    })),
  })),
);
</script>

<template>
  <aside class="side" :aria-label="t('pf2e.sidebar.label')" data-testid="pf2e-vehicle-sidebar">
    <!-- Hit Points -->
    <section data-testid="pf2e-vehicle-hp-section">
      <header>
        <h3>{{ t('pf2e.common.hp') }}</h3>
        <Pf2eModifierList
          :report="derived.hitPoints"
          :title="t('pf2e.common.hp')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="more"
              data-testid="pf2e-vehicle-hp-modifiers"
              @click="toggle"
            >
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>

      <div class="hp-strip">
        <div class="cell" :title="t('pf2e.vehicle.brokenThreshold')">
          <span>{{ t('pf2e.common.bt') }}</span>
          <strong class="bt-val" data-testid="pf2e-vehicle-bt">{{ derived.brokenThreshold }}</strong>
        </div>
        <label class="cell">
          <span>{{ t('pf2e.vehicle.currentShort') }}</span>
          <Pf2eDeltaInput
            class="hp-input"
            :value="derived.hp"
            :min="0"
            :max="derived.maxHp > 0 ? derived.maxHp : undefined"
            :disabled="!ctx.editable"
            :label="t('pf2e.common.currentHp')"
            data-testid="pf2e-vehicle-hp-value"
            @change="setHp({ value: $event })"
          />
        </label>
        <label class="cell">
          <span>{{ t('pf2e.vehicle.maxShort') }}</span>
          <Pf2eStatField
            v-if="ctx.editable"
            class="hp-input"
            :value="derived.maxHp"
            :base="attrs.hp.max"
            :label="t('pf2e.vehicle.maxHp')"
            :hint="hintOf(derived.hitPoints)"
            :min="0"
            data-testid="pf2e-vehicle-hp-max"
            @change="$event !== null && setHp({ max: $event, brokenThreshold: null })"
          />
          <strong v-else class="stat-val" data-testid="pf2e-vehicle-hp-max">
            {{ derived.maxHp }}
          </strong>
        </label>
      </div>

      <div class="temp-row">
        <label class="temp-cell">
          <span>{{ t('pf2e.vehicle.tempHp') }}</span>
          <Pf2eDeltaInput
            class="temp-input"
            :value="derived.tempHp"
            :min="0"
            :disabled="!ctx.editable"
            :label="t('pf2e.vehicle.tempHp')"
            data-testid="pf2e-vehicle-hp-temp"
            @change="setHp({ temp: $event })"
          />
        </label>
      </div>

      <Pf2eNoteField
        v-if="ctx.editable || attrs.hp.details.trim()"
        :value="attrs.hp.details"
        :placeholder="t('pf2e.npc.details.hp')"
        :disabled="!ctx.editable"
        data-testid="pf2e-vehicle-hp-details"
        @change="setHp({ details: $event })"
      />
    </section>

    <!-- Armor Class & Hardness -->
    <section data-testid="pf2e-vehicle-ac-section">
      <header>
        <h3>{{ t('pf2e.common.ac') }}</h3>
        <Pf2eModifierList
          :report="derived.acReport"
          :title="t('pf2e.common.ac')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="more"
              data-testid="pf2e-vehicle-ac-modifiers"
              @click="toggle"
            >
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>

      <div class="cells-2">
        <label class="shield-box">
          <Pf2eStatField
            v-if="ctx.editable"
            class="big accent"
            :value="derived.ac"
            :base="attrs.ac"
            :label="t('pf2e.common.ac')"
            :hint="hintOf(derived.acReport)"
            data-testid="pf2e-vehicle-ac"
            @change="$event !== null && emit('patch-attributes', { ac: $event })"
          />
          <strong
            v-else
            v-tooltip="hintOf(derived.acReport)"
            class="big accent"
            :class="{ lowered: derived.ac < attrs.ac, raised: derived.ac > attrs.ac }"
            data-testid="pf2e-vehicle-ac"
          >
            {{ derived.ac }}
          </strong>
          <span>{{ t('pf2e.common.ac') }}</span>
        </label>

        <label class="shield-box">
          <Pf2eStatField
            v-if="ctx.editable"
            class="big"
            :value="derived.hardness"
            :base="attrs.hardness"
            :label="t('pf2e.common.hardness')"
            :min="0"
            data-testid="pf2e-vehicle-hardness"
            @change="$event !== null && emit('patch-attributes', { hardness: $event })"
          />
          <strong v-else class="big" data-testid="pf2e-vehicle-hardness">
            {{ derived.hardness }}
          </strong>
          <span>{{ t('pf2e.common.hardness') }}</span>
        </label>
      </div>
    </section>

    <!-- Fortitude Save -->
    <section data-testid="pf2e-vehicle-saves-section">
      <header>
        <h3>{{ t('pf2e.sidebar.saves') }}</h3>
        <Pf2eModifierList
          :report="derived.fortitudeReport"
          :title="t('pf2e.vehicle.fortitude')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="more"
              data-testid="pf2e-vehicle-fort-modifiers"
              @click="toggle"
            >
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>

      <div class="save-row">
        <button
          v-tooltip="hintOf(derived.fortitudeReport)"
          type="button"
          class="pf2e-link-btn save-roll"
          :disabled="ctx.isCompendiumPreview"
          data-testid="pf2e-vehicle-fortitude-roll"
          @click="emit('roll-fortitude', $event)"
        >
          <DuiIcon name="dice-d20" :size="14" />
          <span>{{ t('pf2e.vehicle.fortitude') }}</span>
        </button>

        <Pf2eStatField
          v-if="ctx.editable"
          class="save-input"
          :value="derived.fortitude"
          :base="attrs.fortitude"
          :label="t('pf2e.vehicle.fortitude')"
          :hint="hintOf(derived.fortitudeReport)"
          signed
          data-testid="pf2e-vehicle-fortitude"
          @change="$event !== null && emit('patch-attributes', { fortitude: $event })"
        />
        <strong
          v-else
          v-tooltip="hintOf(derived.fortitudeReport)"
          class="save-val"
          :class="{ lowered: derived.fortitude < attrs.fortitude }"
          data-testid="pf2e-vehicle-fortitude"
        >
          {{ formatSigned(derived.fortitude) }}
        </strong>
      </div>
    </section>

    <!-- Immunities, Weaknesses, Resistances -->
    <section
      v-for="group in iwr"
      :key="group.kind"
      :data-testid="`pf2e-vehicle-iwr-${group.kind}`"
    >
      <header>
        <h3>{{ t(`pf2e.sidebar.${group.kind}`) }}</h3>
        <DuiIconButton
          v-if="ctx.editable"
          icon="pencil"
          size="sm"
          :label="t('pf2e.iwr.edit')"
          :data-testid="`pf2e-vehicle-edit-${group.kind}`"
          @click="editedIwr = group.kind"
        />
      </header>
      <ul v-if="group.entries.length > 0" class="tags">
        <li
          v-for="entry in group.entries"
          :key="entry.label"
          v-tooltip="entry.source"
          :data-testid="`pf2e-vehicle-iwr-chip-${group.kind}`"
        >
          {{ entry.label }}
        </li>
      </ul>
      <span v-else class="pf2e-muted none">—</span>
    </section>

    <!-- Emits Sound -->
    <section data-testid="pf2e-vehicle-sound">
      <header>
        <h3>{{ t('pf2e.hazard.emitsSound') }}</h3>
        <span v-tooltip="t('pf2e.vehicle.emitsSoundHint')" class="hint-icon" tabindex="0">
          <DuiIcon name="info" :size="13" />
        </span>
      </header>
      <DuiSelect
        size="sm"
        :model-value="attrs.emitsSound"
        :options="soundOptions"
        :disabled="!ctx.editable"
        :aria-label="t('pf2e.hazard.emitsSound')"
        data-testid="pf2e-vehicle-sound-select"
        @update:model-value="emit('patch-attributes', { emitsSound: $event })"
      />
    </section>

    <DuiDialog
      :open="editedIwr !== null"
      size="md"
      :title="editedIwr ? t(`pf2e.sidebar.${editedIwr}`) : ''"
      @update:open="if (!$event) editedIwr = null;"
    >
      <Pf2eIwrEditor
        v-if="editedIwr"
        :stored="attrs.iwr"
        :prepared="derived.iwr"
        :editable="ctx.editable"
        :locale="locale"
        :only="editedIwr"
        @change="emit('patch-attributes', { iwr: $event })"
      />
    </DuiDialog>
  </aside>
</template>

<style scoped src="../character/sidebar.css"></style>
<style scoped>
.hp-strip {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 5px;
}

.cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px 5px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  min-width: 0;
}

.cell > span {
  color: var(--dui-text-muted);
  font-size: 0.64rem;
  font-weight: 700;
  text-transform: uppercase;
}

.bt-val,
.stat-val {
  color: var(--dui-text);
  font-size: 0.92rem;
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}

.hp-input {
  width: 100%;
  text-align: center;
}

.temp-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.temp-cell {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.temp-cell > span {
  color: var(--dui-text-muted);
  font-size: 0.72rem;
}

.temp-input {
  width: 56px;
  text-align: center;
}

.cells-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.shield-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.shield-box > span {
  color: var(--dui-text-muted);
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}

.big {
  width: 100%;
  font-size: 1.15rem;
  font-weight: 700;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.big.accent {
  color: var(--dui-accent);
}

.lowered {
  color: var(--dui-danger) !important;
}

.raised {
  color: var(--dui-success) !important;
}

.save-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.save-roll {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.84rem;
  font-weight: 600;
}

.save-input {
  width: 56px;
  text-align: center;
  font-weight: 700;
}

.save-val {
  color: var(--dui-text);
  font-size: 0.92rem;
  font-variant-numeric: tabular-nums;
}

.hint-icon {
  display: inline-flex;
  color: var(--dui-text-muted);
  cursor: help;
}

.none {
  font-size: 0.78rem;
}
</style>
