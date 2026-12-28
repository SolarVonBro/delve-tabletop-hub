<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiSelect, useI18n, vTooltip, type SelectOption } from '@delve/ui';
import {
  SPEED_TYPES,
  condenseSenses,
  senseLabel,
  type AttributeSlug,
  type SpeedType,
} from '../constants/index.js';
import { livePreparation, prepareFamiliarData, type FamiliarDerivedData } from '../actors/index.js';
import type { RollInspectionReport } from '../rules/modifiers/index.js';
import { FamiliarSystemSchema, type FamiliarSystemData } from '../schemas/index.js';
import { togglesOf } from '../hud/shared.js';
import Pf2eActionRow from './character/Pf2eActionRow.vue';
import Pf2eCharEffectsTab from './character/Pf2eCharEffectsTab.vue';
import Pf2eRollToggles from './character/Pf2eRollToggles.vue';
import Pf2eFamiliarHeader from './familiar/Pf2eFamiliarHeader.vue';
import Pf2eFamiliarSkills from './familiar/Pf2eFamiliarSkills.vue';
import {
  type ConditionPatch,
  formatBreakdownTooltip,
  getAttributeOptions,
  linkedConditionsOf,
  reportToSheetModifiers,
  withConditions,
} from './pf2eSheetHelpers.js';
import { useSheetDrag } from './sheetDrag.js';
import { actOnSheet, checkOfReport } from './sheetRolls.js';

/** Familiar sheet matching `actors/familiar/sheet.hbs` of `foundryvtt/pf2e`. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return prepareFamiliarData(doc, {
    ...livePreparation(),
    worldActors: props.ctx.getWorldActors(),
  });
});

const rawSys = computed<FamiliarSystemData>(() =>
  FamiliarSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<FamiliarDerivedData | null>(
  () => (prepared.value?.system?.derived as FamiliarDerivedData | undefined) ?? null,
);

const masterOptions = computed<SelectOption<string>[]>(() => {
  void props.ctx.revision.value;
  return [
    { value: '', label: t('pf2e.familiar.selectMaster') },
    ...props.ctx
      .getWorldActors()
      .filter((a) => a.type === 'character')
      .map((a) => ({ value: a.id, label: a.name })),
  ];
});

const abilityAttrOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.familiar.noAttribute') },
  ...getAttributeOptions(loc.value),
]);

const speedEntries = computed(() => {
  const d = derived.value;
  if (!d) return [];
  return SPEED_TYPES.flatMap((type: SpeedType) => {
    const value = d.speeds[type];
    if (!value) return [];
    const report = d.speedReports[type];
    return [
      {
        type,
        value,
        label: t(`pf2e.common.speedTypes.${type}`),
        tooltip: report ? formatBreakdownTooltip(report, loc.value) : undefined,
      },
    ];
  });
});

const senseEntries = computed(() => {
  const d = derived.value;
  if (!d) return [];
  return condenseSenses(d.senses).map((sense) => ({
    slug: sense.type,
    label: senseLabel(sense, loc.value),
  }));
});

/** Embedded action items sorted by name, then sort (`FamiliarSheetPF2e#getData`). */
const familiarAbilities = computed<ItemDocument[]>(() =>
  [...(prepared.value?.items ?? [])]
    .filter((it) => it.type === 'action')
    .sort((a, b) => a.name.localeCompare(b.name, loc.value) || a.sort - b.sort),
);

const hasToggles = computed(() =>
  prepared.value ? togglesOf(prepared.value).some((e) => e.placement === 'actions') : false,
);

const hasLimitedVisibleEffects = computed(() => {
  const actor = prepared.value;
  if (!actor) return false;
  const hasConds = Object.values(rawSys.value.conditions).some(
    (v) => v === true || (typeof v === 'number' && v > 0),
  );
  const hasEffects = actor.items.some(
    (it) => ['effect', 'affliction'].includes(it.type) && it.system.unidentified !== true,
  );
  return hasConds || hasEffects || linkedConditionsOf(props.ctx, actor).length > 0;
});

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function patchAttributes(patch: Record<string, unknown>): void {
  patchSystem({ attributes: { ...rawSys.value.attributes, ...patch } });
}

function patchConditions(patch: ConditionPatch): void {
  patchSystem({ conditions: withConditions(rawSys.value.conditions, patch) });
}

function setCreature(ev: Event): void {
  const value = (ev.target as HTMLInputElement).value.trim();
  if (value !== rawSys.value.details.creature) {
    patchSystem({ details: { ...rawSys.value.details, creature: value } });
  }
}

function setMasterAbility(val: string): void {
  patchSystem({
    master: { ...rawSys.value.master, ability: (val || null) as AttributeSlug | null },
  });
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill',
  ev?: MouseEvent,
): void {
  if (!prepared.value || props.ctx.isCompendiumPreview) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    check: checkOfReport(prepared.value, report),
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function browseAbilities(): void {
  props.ctx.openCompendium({
    tab: 'actions',
    filters: { actionCategory: 'familiar' },
  });
}

const { dragCard, dragItem, dropSheet } = useSheetDrag(() => props.ctx, prepared);
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet familiar-sheet"
    data-testid="pf2e-familiar-sheet"
    @dragover.prevent
    @drop.prevent.stop="dropSheet"
  >
    <Pf2eFamiliarHeader
      :ctx="ctx"
      :actor="prepared"
      :raw-sys="rawSys"
      :derived="derived"
      :master-options="masterOptions"
      :locale="loc"
      @patch-system="patchSystem"
      @patch-attributes="patchAttributes"
      @patch-conditions="patchConditions"
      @roll-report="rollReport"
      @roll-recovery="actOnSheet(ctx, 'dying-recovery')"
    />

    <div class="main-section">
      <Pf2eFamiliarSkills
        v-if="!ctx.isLimited"
        :ctx="ctx"
        :raw-sys="rawSys"
        :derived="derived"
        :locale="loc"
        @patch-system="patchSystem"
        @roll-report="rollReport"
      />

      <div class="main-container">
        <template v-if="!ctx.isLimited">
          <!-- Familiar Details -->
          <section class="pf2e-card familiar-details" data-testid="pf2e-familiar-details">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.familiar.title') }}</span>
            </div>

            <div class="detail-grid">
              <label class="detail-field">
                <span class="detail-lbl">{{ t('pf2e.familiar.creatureType') }}</span>
                <input
                  v-if="ctx.editable"
                  type="text"
                  class="detail-input"
                  :value="rawSys.details.creature"
                  :placeholder="t('pf2e.familiar.creaturePlaceholder')"
                  data-testid="pf2e-familiar-creature"
                  @change="setCreature"
                />
                <span v-else class="detail-val" data-testid="pf2e-familiar-creature">
                  {{ rawSys.details.creature || '—' }}
                </span>
              </label>

              <div v-if="derived.masterId" class="detail-field">
                <span class="detail-lbl">{{ t('pf2e.familiar.spellcastingAttribute') }}</span>
                <DuiSelect
                  size="sm"
                  :model-value="rawSys.master.ability ?? ''"
                  :options="abilityAttrOptions"
                  :disabled="!ctx.editable"
                  :aria-label="t('pf2e.familiar.spellcastingAttribute')"
                  data-testid="pf2e-familiar-ability-attr"
                  @update:model-value="setMasterAbility($event)"
                />
              </div>
            </div>

            <template v-if="derived.masterId">
              <div class="detail-field">
                <span class="detail-lbl">{{ t('pf2e.familiar.totalAbilities') }}</span>
                <div
                  class="ability-total"
                  :class="{ over: derived.usedAbilities > derived.abilityLimit }"
                  data-testid="pf2e-familiar-ability-total"
                >
                  <strong>{{ derived.abilityLimit }}</strong>
                  <span class="used">
                    {{
                      t('pf2e.familiar.abilitiesUsed', {
                        used: derived.usedAbilities,
                        max: derived.abilityLimit,
                      })
                    }}
                  </span>
                </div>
              </div>

              <div class="detail-grid">
                <div class="detail-field">
                  <span class="detail-lbl">{{ t('pf2e.character.speeds') }}</span>
                  <ol class="tag-list" data-testid="pf2e-familiar-speeds">
                    <li
                      v-for="sp in speedEntries"
                      :key="sp.type"
                      v-tooltip="sp.tooltip"
                      class="tag-pill"
                      :data-testid="`pf2e-familiar-speed-${sp.type}`"
                    >
                      {{ `${sp.label} (${t('pf2e.common.feet', { n: sp.value })})` }}
                    </li>
                  </ol>
                </div>

                <div class="detail-field">
                  <span class="detail-lbl">{{ t('pf2e.character.senses') }}</span>
                  <ol class="tag-list" data-testid="pf2e-familiar-senses">
                    <li
                      v-for="sense in senseEntries"
                      :key="sense.slug"
                      class="tag-pill"
                      :data-testid="`pf2e-familiar-sense-${sense.slug}`"
                    >
                      {{ sense.label }}
                    </li>
                  </ol>
                </div>
              </div>
            </template>
          </section>

          <!-- Roll Option Toggles (e.g. Luminous) -->
          <section v-if="hasToggles" class="pf2e-card" data-testid="pf2e-familiar-toggles">
            <Pf2eRollToggles
              :ctx="ctx"
              :actor="prepared"
              :locale="loc"
              placement="actions"
              @drag="
                (ev, toggle) =>
                  dragCard(ev, {
                    id: `pf2e-toggle-${toggle.option}`,
                    name: toggle.text[loc],
                    actionId: `toggle-roll-option:${toggle.option}`,
                    actionKind: 'toggle',
                  })
              "
            />
          </section>

          <!-- Familiar & Master Abilities (embedded action items) -->
          <section class="pf2e-card" data-testid="pf2e-familiar-abilities">
            <div class="pf2e-card-head">
              <span>{{ t('pf2e.familiar.familiarMasterAbilities') }}</span>
              <DuiButton
                v-if="ctx.editable"
                variant="secondary"
                icon="search"
                size="sm"
                data-testid="pf2e-familiar-browse-btn"
                @click="browseAbilities"
              >
                {{ t('pf2e.gear.browse') }}
              </DuiButton>
            </div>
            <ol v-if="familiarAbilities.length > 0" class="ability-list">
              <Pf2eActionRow
                v-for="item in familiarAbilities"
                :key="item.id"
                :ctx="ctx"
                :item="item"
                :locale="loc"
                :active="null"
                creature
                @drag="(ev, it) => dragItem(ev, it, 'action')"
              />
            </ol>
            <p v-else class="pf2e-muted empty-hint">{{ t('pf2e.familiar.noAbilities') }}</p>
          </section>
        </template>

        <!-- Conditions & Effects (visible in both full and limited views, matching familiar/sheet.hbs) -->
        <Pf2eCharEffectsTab
          inline
          hide-empty
          :ctx="ctx"
          :actor="prepared"
          :raw-sys="rawSys"
          :locale="loc"
          @patch-conditions="patchConditions"
        />
        <p
          v-if="ctx.isLimited && !hasLimitedVisibleEffects"
          class="pf2e-muted empty-hint"
          data-testid="pf2e-familiar-limited-empty"
        >
          {{ t('pf2e.character.noActiveEffects') }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.familiar-sheet {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.main-section {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  border-top: 1px solid var(--dui-border-brass);
}

.main-container {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 10px 12px;
  overflow-y: auto;
}

.familiar-details {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
}

.detail-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.detail-lbl {
  color: var(--dui-accent);
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.detail-input {
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font: inherit;
  font-size: 0.86rem;
}

.detail-input:focus {
  outline: none;
  border-color: var(--dui-accent);
}

.detail-val {
  padding: 4px 6px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 0.86rem;
  font-weight: 600;
}

.ability-total {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  font-size: 0.92rem;
}

.ability-total strong {
  color: var(--dui-accent);
}

.ability-total.over strong,
.ability-total.over .used {
  color: var(--dui-warning);
}

.used {
  color: var(--dui-text-muted);
  font-size: 0.78rem;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tag-pill {
  padding: 2px 7px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font-size: 0.78rem;
}

.ability-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.empty-hint {
  margin: 4px 0 0;
  font-size: 0.84rem;
}
</style>
