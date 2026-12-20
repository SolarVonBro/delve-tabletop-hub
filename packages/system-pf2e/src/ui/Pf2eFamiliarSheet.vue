<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { SAVE_TYPES, type AttributeSlug } from '../constants/index.js';
import { prepareFamiliarData, type FamiliarDerivedData } from '../actors/index.js';
import { FamiliarSystemSchema, type FamiliarSystemData } from '../schemas/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { formatSigned, getAttributeOptions, getSaveLabel } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const newAbility = ref('');
const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return prepareFamiliarData(doc, { worldActors: props.ctx.getWorldActors() });
});

const rawSys = computed<FamiliarSystemData>(() =>
  FamiliarSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<FamiliarDerivedData | null>(
  () => (prepared.value?.system?.derived as FamiliarDerivedData | undefined) ?? null,
);

const masterOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.familiar.noMaster') },
  ...props.ctx
    .getWorldActors()
    .filter((a) => a.type === 'character')
    .map((a) => ({ value: a.id, label: a.name })),
]);

const abilityAttrOptions = computed(() => getAttributeOptions(loc.value));

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function addFamiliarAbility(): void {
  if (!props.ctx.editable || !newAbility.value.trim()) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      abilities: [...rawSys.value.details.abilities, newAbility.value.trim()],
    },
  });
  newAbility.value = '';
}

function removeFamiliarAbility(idx: number): void {
  if (!props.ctx.editable) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      abilities: rawSys.value.details.abilities.filter((_, i) => i !== idx),
    },
  });
}

function rollCheck(label: string, mod: number): void {
  if (!prepared.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${label}`,
    formula: formatCheckFormula(mod),
    kind: 'check',
    speakerAlias: prepared.value.name,
  });
}
</script>

<template>
  <div v-if="prepared && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar :src="prepared.img" :name="prepared.name" size="lg" />
        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="prepared.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ prepared.name }}</h2>
            <span class="pf2e-level-pill"
              >{{ t('pf2e.familiar.familiarLv') }} {{ derived.level }}</span
            >
            <DuiBadge v-if="derived.masterName" tone="accent">
              {{ t('pf2e.familiar.master') }} {{ derived.masterName }}
            </DuiBadge>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiIconButton
            v-if="ctx.isGm"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>
    </header>

    <div class="pf2e-body">
      <div class="pf2e-scroll">
        <div class="pf2e-vitals-bar">
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hp') }}</span>
            <span class="pf2e-stat-val">{{ derived.currentHp }} / {{ derived.maxHp }}</span>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
          <button
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollCheck(t('pf2e.common.perception'), derived.perception)"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.perception) }}</span>
          </button>
          <button
            v-for="save in SAVE_TYPES"
            :key="save"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollCheck(getSaveLabel(save, loc), derived.saves[save])"
          >
            <span class="pf2e-stat-label">{{ getSaveLabel(save, loc) }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.saves[save]) }}</span>
          </button>
          <button
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollCheck(t('pf2e.familiar.acrobaticsStealth'), derived.stealth)"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.stealth') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.stealth) }}</span>
          </button>
        </div>

        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.familiar.masterBinding') }}</div>
          <div class="pf2e-grid-3">
            <DuiSelect
              :model-value="rawSys.master.id ?? ''"
              :options="masterOptions"
              :label="t('pf2e.familiar.masterLabel')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchSystem({ master: { ...rawSys.master, id: $event || null } })
              "
            />
            <DuiSelect
              :model-value="rawSys.master.ability"
              :options="abilityAttrOptions"
              :label="t('pf2e.familiar.spellcastingAttribute')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchSystem({ master: { ...rawSys.master, ability: $event as AttributeSlug } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.details.abilityCount"
              :label="t('pf2e.familiar.abilitySlots')"
              :disabled="!ctx.editable"
              :min="0"
              :max="12"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ details: { ...rawSys.details, abilityCount: $event } })
              "
            />
          </div>
        </div>

        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>
              {{ t('pf2e.familiar.familiarMasterAbilities') }}
              ({{ derived.usedAbilities }} / {{ derived.abilityLimit }})
            </span>
          </div>
          <div class="pf2e-row">
            <span v-for="(ab, idx) in rawSys.details.abilities" :key="idx" class="pf2e-cond-chip">
              <span>{{ ab }}</span>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeFamiliarAbility(idx)"
              >
                ×
              </button>
            </span>
          </div>
          <div v-if="ctx.editable" class="pf2e-row">
            <DuiTextField
              v-model="newAbility"
              :placeholder="t('pf2e.familiar.abilitiesPlaceholder')"
              size="sm"
            />
            <DuiButton variant="secondary" icon="plus" size="sm" @click="addFamiliarAbility">
              {{ t('pf2e.common.add') }}
            </DuiButton>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
