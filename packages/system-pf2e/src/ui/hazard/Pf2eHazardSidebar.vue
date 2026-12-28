<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiDialog, DuiIcon, DuiIconButton, DuiSelect, useI18n, vTooltip } from '@delve/ui';
import { SAVE_TYPES, type SaveType } from '../../constants/index.js';
import type { HazardDerivedData } from '../../actors/index.js';
import { iwrLabel, type IwrProfile } from '../../damage/iwr.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { HazardSystemData, Pf2eCustomModifierData } from '../../schemas/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import Pf2eIwrEditor from '../Pf2eIwrEditor.vue';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import Pf2eNoteField from '../npc/Pf2eNoteField.vue';
import Pf2eStatField from '../npc/Pf2eStatField.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  getSaveLabel,
  iwrSourceLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';

/** Defenses, initiative, saves, sound emission and IWR (`hazard/partials/sidebar.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: HazardSystemData;
  derived: HazardDerivedData;
  editing: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'roll-report': [report: RollInspectionReport, label: string, kind: 'save' | 'skill', ev?: MouseEvent];
}>();
const { t } = useI18n();

const attrs = computed(() => props.rawSys.attributes);
const hintOf = (report: RollInspectionReport | null | undefined): string | undefined =>
  report ? formatBreakdownTooltip(report, props.locale) : undefined;

const setHp = (patch: Record<string, unknown>): void =>
  emit('patch-attributes', { hp: { ...attrs.value.hp, ...patch } });

const setModifiers = (customModifiers: Pf2eCustomModifierData[]): void =>
  emit('patch-system', { customModifiers });

// Initiative (complex hazards)
const initiativeBlock = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.initiativeBlock?.() ?? null;
});

const setStealthMod = (value: number | null): void =>
  emit('patch-attributes', { stealth: { ...attrs.value.stealth, value } });

// Saves (`null` = not set, `0` = +0)
const saveRows = computed(() =>
  SAVE_TYPES.flatMap((type) => {
    const report = props.derived.saves[type] ?? null;
    if (!props.editing && !report) return [];
    return [{ type, label: getSaveLabel(type, props.locale), report }];
  }),
);
const hasSaves = computed(() => Object.keys(props.derived.saves).length > 0);

const setSave = (type: SaveType, value: number | null): void =>
  emit('patch-attributes', { saves: { ...attrs.value.saves, [type]: value } });

// Emits Sound
const soundOptions = computed(() => [
  { value: 'always' as const, label: t('pf2e.hazard.emitsSoundOptions.always') },
  { value: 'never' as const, label: t('pf2e.hazard.emitsSoundOptions.never') },
  { value: 'encounter' as const, label: t('pf2e.hazard.emitsSoundOptions.encounter') },
]);

// IWR
const IWR_KINDS = ['immunities', 'weaknesses', 'resistances'] as const;
const editedIwr = ref<keyof IwrProfile | null>(null);
const hasIwr = computed(
  () =>
    props.derived.hasDefenses ||
    props.derived.iwr.immunities.length > 0 ||
    props.derived.iwr.weaknesses.length > 0 ||
    props.derived.iwr.resistances.length > 0,
);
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
  <aside class="side" :aria-label="t('pf2e.sidebar.label')" data-testid="pf2e-hazard-sidebar">
    <!-- Defenses -->
    <section data-testid="pf2e-hazard-defenses">
      <header>
        <h3>{{ t('pf2e.hazard.defenses') }}</h3>
        <Pf2eModifierList
          v-if="derived.ac"
          :report="derived.ac"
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
              data-testid="pf2e-hazard-ac-modifiers"
              @click="toggle"
            >
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>
      <template v-if="editing || derived.hasDefenses">
        <div class="cells">
          <label>
            <span>{{ t('pf2e.common.ac') }}</span>
            <Pf2eStatField
              v-if="editing"
              class="big accent"
              :value="derived.ac?.totalModifier ?? attrs.ac"
              :base="attrs.ac"
              :label="t('pf2e.common.ac')"
              :hint="hintOf(derived.ac)"
              :min="0"
              data-testid="pf2e-hazard-ac"
              @change="emit('patch-attributes', { ac: $event })"
            />
            <span
              v-else
              v-tooltip="hintOf(derived.ac)"
              class="big accent"
              data-testid="pf2e-hazard-ac"
            >
              {{ derived.ac?.totalModifier ?? 0 }}
            </span>
          </label>
          <label>
            <span>{{ t('pf2e.common.hardness') }}</span>
            <Pf2eStatField
              v-if="editing"
              class="big"
              :value="derived.hardness"
              :base="attrs.hardness"
              :label="t('pf2e.common.hardness')"
              :min="0"
              data-testid="pf2e-hazard-hardness"
              @change="emit('patch-attributes', { hardness: $event })"
            />
            <span v-else class="big" data-testid="pf2e-hazard-hardness">{{ derived.hardness }}</span>
          </label>
        </div>

        <div class="cells hp-line">
          <label>
            <span>{{ t('pf2e.sidebar.currentHp') }}</span>
            <Pf2eDeltaInput
              class="big"
              :value="derived.hp"
              :max="derived.maxHp"
              :label="t('pf2e.common.currentHp')"
              :title="t('pf2e.character.hpDeltaHint')"
              :disabled="!ctx.editable"
              data-testid="pf2e-hazard-hp"
              @change="setHp({ value: $event })"
            />
          </label>
          <label>
            <span>{{ t('pf2e.sidebar.maxHp') }}</span>
            <Pf2eStatField
              v-if="editing"
              class="big"
              :value="derived.maxHp"
              :base="attrs.hp.max"
              :label="t('pf2e.sidebar.maxHp')"
              :min="0"
              data-testid="pf2e-hazard-max-hp"
              @change="setHp({ max: $event })"
            />
            <span v-else class="big" data-testid="pf2e-hazard-max-hp">{{ derived.maxHp }}</span>
          </label>
          <div v-if="derived.hasHealth" class="cell">
            <span>{{ t('pf2e.common.bt') }}</span>
            <span class="bt" data-testid="pf2e-hazard-bt">{{ derived.brokenThreshold }}</span>
          </div>
        </div>

        <Pf2eNoteField
          v-if="editing || attrs.hp.details.trim()"
          :value="attrs.hp.details"
          :placeholder="t('pf2e.npc.details.hp')"
          :disabled="!editing"
          data-testid="pf2e-hazard-hp-details"
          @change="setHp({ details: $event })"
        />
      </template>
      <p v-else class="pf2e-muted none">{{ t('pf2e.hazard.none') }}</p>
    </section>

    <!-- Initiative (complex hazards only) -->
    <section v-if="rawSys.details.isComplex" data-testid="pf2e-hazard-initiative">
      <header>
        <h3>{{ t('pf2e.character.initiative') }}</h3>
        <Pf2eModifierList
          v-if="derived.stealth"
          :report="derived.stealth"
          :title="t('pf2e.common.stealth')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="more"
              data-testid="pf2e-hazard-init-modifiers"
              @click="toggle"
            >
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>
      <div class="init-row">
        <Pf2eStatField
          v-if="editing"
          class="mod-input"
          :value="derived.stealth?.totalModifier ?? null"
          :base="attrs.stealth.value"
          :label="t('pf2e.hazard.stealthBonus')"
          :hint="hintOf(derived.stealth)"
          signed
          nullable
          placeholder="—"
          data-testid="pf2e-hazard-init-input"
          @change="setStealthMod"
        />
        <span
          v-else
          v-tooltip="hintOf(derived.stealth)"
          class="init-val"
          data-testid="pf2e-hazard-init-val"
        >
          {{ derived.stealth ? formatSigned(derived.stealth.totalModifier) : '—' }}
        </span>
        <button
          type="button"
          class="pf2e-roll-btn init-btn"
          :class="{ blocked: !derived.stealth || !ctx.editable || ctx.isCompendiumPreview || initiativeBlock }"
          :disabled="!derived.stealth || !ctx.editable || ctx.isCompendiumPreview"
          :title="
            initiativeBlock
              ? t(`pf2e.character.initiativeBlock.${initiativeBlock}`, { actor: actor.name })
              : t('pf2e.sidebar.rollInitiative')
          "
          data-testid="pf2e-hazard-roll-init"
          @click="initiativeBlock || actOnSheet(ctx, 'roll-initiative', $event)"
        >
          <DuiIcon name="dice-d20" :size="14" />
          {{ t('pf2e.common.stealth') }}
        </button>
      </div>
    </section>

    <!-- Saving Throws -->
    <section v-if="editing || hasSaves" data-testid="pf2e-hazard-saves">
      <header>
        <h3>{{ t('pf2e.sidebar.saves') }}</h3>
      </header>
      <ul class="saves">
        <li v-for="sv in saveRows" :key="sv.type" :data-testid="`pf2e-hazard-save-${sv.type}`">
          <button
            v-if="sv.report"
            v-tooltip="hintOf(sv.report)"
            type="button"
            class="pf2e-link-btn save-name"
            :disabled="ctx.isCompendiumPreview"
            @click="emit('roll-report', sv.report, `${actor.name} — ${sv.label}`, 'save', $event)"
          >
            <DuiIcon name="dice-d20" :size="13" />
            {{ sv.label }}
          </button>
          <span v-else class="save-name pf2e-muted">{{ sv.label }}</span>

          <Pf2eStatField
            v-if="editing"
            class="mod-input"
            :value="sv.report?.totalModifier ?? null"
            :base="attrs.saves[sv.type]"
            :label="sv.label"
            :hint="hintOf(sv.report)"
            signed
            nullable
            placeholder="—"
            :data-testid="`pf2e-hazard-save-input-${sv.type}`"
            @change="setSave(sv.type, $event)"
          />

          <Pf2eModifierList
            v-if="sv.report"
            :report="sv.report"
            :title="sv.label"
            :stored="rawSys.customModifiers"
            :editable="ctx.editable"
            :locale="locale"
            @change="setModifiers"
          >
            <template #default="{ toggle }">
              <DuiIconButton
                v-if="editing"
                icon="sliders-horizontal"
                size="sm"
                :label="t('pf2e.modifiers.title')"
                :data-testid="`pf2e-hazard-save-modifiers-${sv.type}`"
                @click="toggle"
              />
              <button
                v-else
                v-tooltip="hintOf(sv.report)"
                type="button"
                class="mod"
                :data-testid="`pf2e-hazard-save-val-${sv.type}`"
                @click="toggle"
              >
                {{ formatSigned(sv.report.totalModifier) }}
              </button>
            </template>
          </Pf2eModifierList>
        </li>
      </ul>
    </section>

    <!-- Emits Sound -->
    <section data-testid="pf2e-hazard-sound">
      <header>
        <h3>{{ t('pf2e.hazard.emitsSound') }}</h3>
        <span v-tooltip="t('pf2e.hazard.emitsSoundHint')" class="hint-icon" tabindex="0">
          <DuiIcon name="info" :size="13" />
        </span>
      </header>
      <DuiSelect
        size="sm"
        :model-value="attrs.emitsSound"
        :options="soundOptions"
        :disabled="!editing"
        :aria-label="t('pf2e.hazard.emitsSound')"
        data-testid="pf2e-hazard-sound-select"
        @update:model-value="emit('patch-attributes', { emitsSound: $event })"
      />
    </section>

    <!-- Immunities, Weaknesses, Resistances -->
    <template v-if="editing || hasIwr">
      <section
        v-for="group in iwr"
        :key="group.kind"
        :data-testid="`pf2e-hazard-iwr-${group.kind}`"
      >
        <header>
          <h3>{{ t(`pf2e.sidebar.${group.kind}`) }}</h3>
          <DuiIconButton
            v-if="editing"
            icon="pencil"
            size="sm"
            :label="t('pf2e.iwr.edit')"
            :data-testid="`pf2e-hazard-edit-${group.kind}`"
            @click="editedIwr = group.kind"
          />
        </header>
        <ul v-if="group.entries.length > 0" class="tags">
          <li
            v-for="entry in group.entries"
            :key="entry.label"
            v-tooltip="entry.source"
            :data-testid="`pf2e-hazard-iwr-chip-${group.kind}`"
          >
            {{ entry.label }}
          </li>
        </ul>
        <span v-else class="pf2e-muted none">—</span>
      </section>
    </template>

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
        :editable="editing"
        :locale="locale"
        :only="editedIwr"
        @change="emit('patch-attributes', { iwr: $event })"
      />
    </DuiDialog>
  </aside>
</template>

<style scoped src="../character/sidebar.css"></style>
<style scoped>
.none {
  margin: 0;
  font-size: 0.8rem;
}

.hp-line {
  margin-top: 2px;
}

.bt {
  font-size: 0.92rem;
  font-weight: 600;
  line-height: 28px;
}

.init-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.init-val {
  min-width: 34px;
  font-size: 0.98rem;
  font-weight: 700;
  text-align: center;
}

.init-btn {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

.save-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.84rem;
}

.mod-input {
  width: 44px;
  font-size: 0.86rem;
  font-weight: 600;
}

.hint-icon {
  color: var(--dui-text-muted);
  line-height: 0;
}
</style>
