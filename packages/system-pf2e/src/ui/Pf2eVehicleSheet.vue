<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiIconButton,
  DuiNumberField,
  DuiTextArea,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import { prepareVehicleData, type VehicleDerivedData } from '../actors/index.js';
import { VehicleSystemSchema, type VehicleSystemData } from '../schemas/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { formatSigned } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareVehicleData(doc);
});

const rawSys = computed<VehicleSystemData>(() =>
  VehicleSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<VehicleDerivedData | null>(
  () => (prepared.value?.system?.derived as VehicleDerivedData | undefined) ?? null,
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function rollFortitude(): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.vehicle.fortitude')}`,
    formula: formatCheckFormula(derived.value.fortitude),
    kind: 'save',
    speakerAlias: prepared.value.name,
  });
}

function rollCollision(): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.vehicle.collisionDamage')} (${t('pf2e.common.dc')} ${derived.value.collisionDC})`,
    formula: derived.value.collisionDamage || '2d6',
    kind: 'damage',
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
            <span class="pf2e-level-pill">{{ t('pf2e.vehicle.vehicle') }} {{ derived.level }}</span>
            <DuiBadge v-if="derived.isDestroyed" tone="danger">{{
              t('pf2e.vehicle.destroyed')
            }}</DuiBadge>
            <DuiBadge v-else-if="derived.isBroken" tone="warning">{{
              t('pf2e.vehicle.broken')
            }}</DuiBadge>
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
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
          <button type="button" class="pf2e-stat-box clickable" @click="rollFortitude">
            <span class="pf2e-stat-label">{{ t('pf2e.vehicle.fortitude') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.fortitude) }}</span>
          </button>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hardness') }}</span>
            <span class="pf2e-stat-val">{{ derived.hardness }}</span>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hpBt') }}</span>
            <span class="pf2e-stat-val">{{ derived.hp }} / {{ derived.maxHp }}</span>
            <span class="pf2e-stat-sub"
              >{{ t('pf2e.common.bt') }} {{ derived.brokenThreshold }}</span
            >
          </div>
          <button type="button" class="pf2e-stat-box clickable" @click="rollCollision">
            <span class="pf2e-stat-label">{{ t('pf2e.vehicle.collision') }}</span>
            <span class="pf2e-stat-val">{{ derived.collisionDamage }}</span>
            <span class="pf2e-stat-sub">{{ t('pf2e.common.dc') }} {{ derived.collisionDC }}</span>
          </button>
        </div>

        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.vehicle.crewPilotingSpeed') }}</div>
          <div class="pf2e-grid-3">
            <DuiTextField
              :model-value="rawSys.details.pilotingCheck"
              :label="t('pf2e.vehicle.pilotingCheck')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchSystem({ details: { ...rawSys.details, pilotingCheck: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.details.pilotingDC"
              :label="t('pf2e.vehicle.pilotingDc')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ details: { ...rawSys.details, pilotingDC: $event } })
              "
            />
            <DuiTextField
              :model-value="rawSys.details.speed"
              :label="t('pf2e.vehicle.speed')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchSystem({ details: { ...rawSys.details, speed: $event } })"
            />
          </div>
          <div class="pf2e-grid-3">
            <DuiNumberField
              :model-value="rawSys.details.crewCount"
              :label="t('pf2e.vehicle.crew')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ details: { ...rawSys.details, crewCount: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.details.passengers"
              :label="t('pf2e.vehicle.passengers')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ details: { ...rawSys.details, passengers: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hp.value"
              :label="t('pf2e.common.currentHp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({
                  attributes: {
                    ...rawSys.attributes,
                    hp: { ...rawSys.attributes.hp, value: $event },
                  },
                })
              "
            />
          </div>
          <DuiTextArea
            :model-value="rawSys.details.description"
            :label="t('pf2e.vehicle.descriptionCargo')"
            :disabled="!ctx.editable"
            :rows="4"
            @update:model-value="
              patchSystem({ details: { ...rawSys.details, description: $event } })
            "
          />
        </div>
      </div>
    </div>
  </div>
</template>
