<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import { prepareHazardData, type HazardDerivedData } from '../actors/index.js';
import { HazardSystemSchema, type HazardSystemData } from '../schemas/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { extractTemplateFromText, formatSigned } from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareHazardData(doc);
});

const rawSys = computed<HazardSystemData>(() =>
  HazardSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<HazardDerivedData | null>(
  () => (prepared.value?.system?.derived as HazardDerivedData | undefined) ?? null,
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function rollStealth(ev?: MouseEvent): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.hazard.stealthInitiative')}`,
    formula: formatCheckFormula(derived.value.stealthBonus),
    kind: 'check',
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function sendHazardToChat(): void {
  if (!prepared.value || !derived.value) return;
  const desc =
    rawSys.value.details.description || rawSys.value.details.routine || prepared.value.name;
  props.ctx.postChatCard({
    title: prepared.value.name,
    subtitle: `${t('pf2e.hazard.hazard')} ${derived.value.level}`,
    content: desc,
    img: resolvePf2eIcon(prepared.value.img, 'hazard'),
    template: extractTemplateFromText(desc),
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
            <span class="pf2e-level-pill">{{ t('pf2e.hazard.hazard') }} {{ derived.level }}</span>
            <DuiBadge :tone="derived.isComplex ? 'warning' : 'neutral'">
              {{ derived.isComplex ? t('pf2e.hazard.complex') : t('pf2e.hazard.simple') }}
            </DuiBadge>
            <DuiBadge v-if="derived.isDestroyed" tone="danger">{{
              t('pf2e.hazard.destroyed')
            }}</DuiBadge>
            <DuiBadge v-else-if="derived.isBroken" tone="warning">{{
              t('pf2e.hazard.broken')
            }}</DuiBadge>
          </div>
        </div>
        <div class="pf2e-head-actions">
          <DuiButton variant="secondary" icon="message-square" size="sm" @click="sendHazardToChat">
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            variant="secondary"
            icon="user-plus"
            size="sm"
            @click="ctx.spawnTokenOnScene()"
          >
            {{ t('pf2e.common.spawn') }}
          </DuiButton>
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
          <button type="button" class="pf2e-stat-box clickable" @click="rollStealth">
            <span class="pf2e-stat-label">{{ t('pf2e.common.stealth') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.stealthBonus) }}</span>
            <span class="pf2e-stat-sub">{{ t('pf2e.common.dc') }} {{ derived.stealthDC }}</span>
          </button>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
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
        </div>

        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.hazardConfiguration') }}</div>
          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.details.level"
              :label="t('pf2e.common.level')"
              :disabled="!ctx.editable"
              :min="-1"
              :max="30"
              size="sm"
              @update:model-value="
                $event !== null && patchSystem({ details: { ...rawSys.details, level: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.ac"
              :label="t('pf2e.common.ac')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null && patchSystem({ attributes: { ...rawSys.attributes, ac: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hardness"
              :label="t('pf2e.common.hardness')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ attributes: { ...rawSys.attributes, hardness: $event } })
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
          <div class="pf2e-grid-3">
            <DuiNumberField
              :model-value="rawSys.attributes.stealth.dc"
              :label="t('pf2e.hazard.stealthDc')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({
                  attributes: {
                    ...rawSys.attributes,
                    stealth: { ...rawSys.attributes.stealth, dc: $event },
                  },
                })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.stealth.value"
              :label="t('pf2e.hazard.stealthBonus')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({
                  attributes: {
                    ...rawSys.attributes,
                    stealth: { ...rawSys.attributes.stealth, value: $event },
                  },
                })
              "
            />
            <DuiSwitch
              :model-value="rawSys.details.isComplex"
              :label="t('pf2e.hazard.complexHazard')"
              :disabled="!ctx.editable"
              @update:model-value="
                patchSystem({ details: { ...rawSys.details, isComplex: $event } })
              "
            />
          </div>
          <DuiTextField
            :model-value="rawSys.details.disable"
            :label="t('pf2e.hazard.disable')"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="patchSystem({ details: { ...rawSys.details, disable: $event } })"
          />
          <DuiTextArea
            v-if="rawSys.details.isComplex"
            :model-value="rawSys.details.routine"
            :label="t('pf2e.hazard.routine')"
            :disabled="!ctx.editable"
            :rows="3"
            @update:model-value="patchSystem({ details: { ...rawSys.details, routine: $event } })"
          />
          <div v-if="rawSys.details.description.trim()" class="pf2e-card">
            <DuiEnrichedText :content="rawSys.details.description" :is-gm="ctx.isGm" />
          </div>
          <DuiTextArea
            :model-value="rawSys.details.description"
            :label="t('pf2e.hazard.descriptionReset')"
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
