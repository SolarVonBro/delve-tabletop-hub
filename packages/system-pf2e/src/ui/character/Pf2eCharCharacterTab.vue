<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  CREATURE_SIZES,
  DAMAGE_TYPES,
  SENSE_ACUITIES,
  type AttributeSlug,
  type CreatureSize,
} from '../../constants/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { CREATURE_SIZE_LABELS } from '../compendiumBrowserConfig.js';
import {
  formatSigned,
  getAttributeOptions,
  getAttributeShort,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const SENSE_TYPES = [
  'low-light-vision',
  'darkvision',
  'greater-darkvision',
  'tremorsense',
  'scent',
  'echolocation',
  'lifesense',
  'thoughtsense',
] as const;

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'open-abc': [];
  'patch-system': [patch: Record<string, unknown>];
  'patch-details': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
}>();

const { t } = useI18n();

const newTrait = ref('');
const newLanguage = ref('');
const newSenseType = ref<string>('darkvision');
const newSenseAcuity = ref<'precise' | 'imprecise' | 'vague'>('precise');
const newSenseRange = ref<number | null>(null);

const iwrKind = ref<'immunities' | 'weaknesses' | 'resistances'>('resistances');
const iwrType = ref<string>('fire');
const iwrValue = ref<number | null>(5);

const keyAttrOptions = computed<SelectOption<AttributeSlug>[]>(() =>
  getAttributeOptions(props.locale),
);

const sizeOptions = computed<SelectOption<CreatureSize>[]>(() =>
  CREATURE_SIZES.map((sz) => ({
    value: sz,
    label:
      props.locale === 'ru' ? CREATURE_SIZE_LABELS[sz].ru : CREATURE_SIZE_LABELS[sz].en,
  })),
);

const senseTypeOptions = computed<SelectOption<string>[]>(() =>
  SENSE_TYPES.map((s) => ({ value: s, label: formatTraitLabel(s, props.locale) })),
);

const acuityOptions = computed<SelectOption<'precise' | 'imprecise' | 'vague'>[]>(() =>
  SENSE_ACUITIES.map((a) => ({ value: a, label: t(`pf2e.character.acuity.${a}`) })),
);

const iwrKindOptions = computed<SelectOption<'immunities' | 'weaknesses' | 'resistances'>[]>(() => [
  { value: 'immunities', label: t('pf2e.character.iwrImmunities') },
  { value: 'weaknesses', label: t('pf2e.character.iwrWeaknesses') },
  { value: 'resistances', label: t('pf2e.character.iwrResistances') },
]);

const iwrTypeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: formatTraitLabel(d, props.locale) })),
);

function addTrait(): void {
  const clean = newTrait.value.trim().toLowerCase();
  if (!clean || !props.ctx.editable) return;
  const next = [...new Set([...props.rawSys.traits.value, clean])];
  emit('patch-system', { traits: { ...props.rawSys.traits, value: next } });
  newTrait.value = '';
}

function removeTrait(tr: string): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    traits: { ...props.rawSys.traits, value: props.rawSys.traits.value.filter((x) => x !== tr) },
  });
}

function addLanguage(): void {
  const clean = newLanguage.value.trim();
  if (!clean || !props.ctx.editable) return;
  const next = [...new Set([...props.rawSys.details.languages, clean])];
  emit('patch-details', { languages: next });
  newLanguage.value = '';
}

function removeLanguage(lang: string): void {
  if (!props.ctx.editable) return;
  emit('patch-details', {
    languages: props.rawSys.details.languages.filter((x) => x !== lang),
  });
}

function addSense(): void {
  if (!props.ctx.editable || !newSenseType.value) return;
  const filtered = props.rawSys.senses.filter((s) => s.type !== newSenseType.value);
  emit('patch-system', {
    senses: [
      ...filtered,
      {
        type: newSenseType.value,
        acuity: newSenseAcuity.value,
        range: newSenseRange.value && newSenseRange.value > 0 ? newSenseRange.value : null,
      },
    ],
  });
  newSenseRange.value = null;
}

function removeSense(type: string): void {
  if (!props.ctx.editable) return;
  emit('patch-system', { senses: props.rawSys.senses.filter((s) => s.type !== type) });
}

function addIwr(): void {
  if (!props.ctx.editable || !iwrType.value) return;
  const cur = props.rawSys.attributes.iwr;
  if (iwrKind.value === 'immunities') {
    emit('patch-attributes', {
      iwr: {
        ...cur,
        immunities: [
          ...cur.immunities.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, exceptions: [] },
        ],
      },
    });
  } else if (iwrKind.value === 'weaknesses') {
    emit('patch-attributes', {
      iwr: {
        ...cur,
        weaknesses: [
          ...cur.weaknesses.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, value: Math.max(1, iwrValue.value ?? 1), exceptions: [] },
        ],
      },
    });
  } else {
    emit('patch-attributes', {
      iwr: {
        ...cur,
        resistances: [
          ...cur.resistances.filter((x) => x.type !== iwrType.value),
          {
            type: iwrType.value,
            value: Math.max(1, iwrValue.value ?? 1),
            exceptions: [],
            doubleVs: [],
          },
        ],
      },
    });
  }
}

function removeIwr(kind: 'immunities' | 'weaknesses' | 'resistances', type: string): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.attributes.iwr;
  emit('patch-attributes', {
    iwr: {
      ...cur,
      [kind]: cur[kind].filter((x) => x.type !== type),
    },
  });
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Attributes & ABC Builder -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.character.attributes') }}</span>
        <div class="pf2e-row">
          <DuiSelect
            v-if="ctx.editable"
            :model-value="rawSys.details.keyAttribute"
            :options="keyAttrOptions"
            :label="t('pf2e.builder.keyAttribute')"
            size="sm"
            @update:model-value="emit('patch-details', { keyAttribute: $event })"
          />
          <DuiButton
            v-if="ctx.editable"
            variant="primary"
            icon="sliders-horizontal"
            size="sm"
            data-testid="pf2e-open-abc-btn"
            @click="emit('open-abc')"
          >
            {{ t('pf2e.character.abcBuilder.openBtn') }}
          </DuiButton>
        </div>
      </div>

      <div class="pf2e-grid-6">
        <div v-for="attr in ATTRIBUTE_ABBREVIATIONS" :key="attr" class="pf2e-stat-box pcc-attr-box">
          <span class="pf2e-stat-label">{{ getAttributeShort(attr, locale) }}</span>
          <span class="pf2e-stat-val accent">{{ formatSigned(derived.abilities[attr]) }}</span>
          <DuiBadge v-if="rawSys.details.keyAttribute === attr" tone="accent">
            {{ t('pf2e.character.keyShort') }}
          </DuiBadge>
          <DuiBadge v-if="derived.apexApplied === attr" tone="success">
            {{ t('pf2e.character.abcBuilder.apex') }}
          </DuiBadge>
        </div>
      </div>
    </div>

    <!-- Size & Traits -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.character.sizeAndTraits') }}</span>
        <DuiSelect
          v-if="ctx.editable"
          :model-value="rawSys.traits.size"
          :options="sizeOptions"
          size="sm"
          @update:model-value="
            emit('patch-system', { traits: { ...rawSys.traits, size: $event } })
          "
        />
        <DuiBadge v-else tone="neutral">
          {{
            locale === 'ru'
              ? CREATURE_SIZE_LABELS[derived.effectiveSize].ru
              : CREATURE_SIZE_LABELS[derived.effectiveSize].en
          }}
        </DuiBadge>
      </div>
      <div class="pf2e-traits">
        <span v-for="tr in rawSys.traits.value" :key="tr" class="pf2e-trait">
          {{ formatTraitLabel(tr, locale) }}
          <button
            v-if="ctx.editable"
            type="button"
            class="pf2e-cond-btn"
            @click="removeTrait(tr)"
          >
            ×
          </button>
        </span>
      </div>
      <div v-if="ctx.editable" class="pf2e-row">
        <DuiTextField
          v-model="newTrait"
          :placeholder="t('pf2e.character.addTraitPlaceholder')"
          size="sm"
          @keyup.enter="addTrait"
        />
        <DuiButton variant="secondary" icon="plus" size="sm" @click="addTrait">
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
    </div>

    <!-- Senses & Languages -->
    <div class="pf2e-grid-2">
      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.senses') }}</div>
        <div class="pf2e-row">
          <span v-for="s in derived.senses" :key="s.type" class="pf2e-cond-chip">
            <strong>{{ formatTraitLabel(s.type, locale) }}</strong>
            <span v-if="s.range" class="pf2e-muted">{{ t('pf2e.common.feet', { n: s.range }) }}</span>
            <button
              v-if="ctx.editable"
              type="button"
              class="pf2e-cond-btn"
              @click="removeSense(s.type)"
            >
              ×
            </button>
          </span>
          <span v-if="derived.senses.length === 0" class="pf2e-muted">—</span>
        </div>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiSelect v-model="newSenseType" :options="senseTypeOptions" size="sm" />
          <DuiSelect v-model="newSenseAcuity" :options="acuityOptions" size="sm" />
          <DuiNumberField
            v-model="newSenseRange"
            :placeholder="t('pf2e.character.rangeFt')"
            :min="0"
            size="sm"
          />
          <DuiButton variant="secondary" icon="plus" size="sm" @click="addSense">
            {{ t('pf2e.common.add') }}
          </DuiButton>
        </div>
      </div>

      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.languages') }}</div>
        <div class="pf2e-row">
          <span v-for="lang in rawSys.details.languages" :key="lang" class="pf2e-cond-chip">
            <span>{{ lang }}</span>
            <button
              v-if="ctx.editable"
              type="button"
              class="pf2e-cond-btn"
              @click="removeLanguage(lang)"
            >
              ×
            </button>
          </span>
        </div>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiTextField
            v-model="newLanguage"
            :placeholder="t('pf2e.character.addLanguagePlaceholder')"
            size="sm"
            @keyup.enter="addLanguage"
          />
          <DuiButton variant="secondary" icon="plus" size="sm" @click="addLanguage">
            {{ t('pf2e.common.add') }}
          </DuiButton>
        </div>
      </div>
    </div>

    <!-- IWR (Immunities / Weaknesses / Resistances) -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.npc.iwr') }}</div>
      <div class="pf2e-row">
        <span
          v-for="imm in derived.iwr.immunities"
          :key="`imm-${imm.type}`"
          class="pf2e-cond-chip"
        >
          <strong>{{ `${t('pf2e.npc.immShort')} ${formatTraitLabel(imm.type, locale)}` }}</strong>
          <button
            v-if="ctx.editable"
            type="button"
            class="pf2e-cond-btn"
            @click="removeIwr('immunities', imm.type)"
          >
            ×
          </button>
        </span>
        <span
          v-for="wk in derived.iwr.weaknesses"
          :key="`wk-${wk.type}`"
          class="pf2e-cond-chip"
        >
          <strong>{{
            `${t('pf2e.npc.weakShort')} ${formatTraitLabel(wk.type, locale)} ${wk.value}`
          }}</strong>
          <button
            v-if="ctx.editable"
            type="button"
            class="pf2e-cond-btn"
            @click="removeIwr('weaknesses', wk.type)"
          >
            ×
          </button>
        </span>
        <span
          v-for="rs in derived.iwr.resistances"
          :key="`rs-${rs.type}`"
          class="pf2e-cond-chip"
        >
          <strong>{{
            `${t('pf2e.npc.resShort')} ${formatTraitLabel(rs.type, locale)} ${rs.value}`
          }}</strong>
          <button
            v-if="ctx.editable"
            type="button"
            class="pf2e-cond-btn"
            @click="removeIwr('resistances', rs.type)"
          >
            ×
          </button>
        </span>
        <span
          v-if="
            derived.iwr.immunities.length === 0 &&
            derived.iwr.weaknesses.length === 0 &&
            derived.iwr.resistances.length === 0
          "
          class="pf2e-muted"
        >
          —
        </span>
      </div>
      <div v-if="ctx.editable" class="pf2e-row">
        <DuiSelect v-model="iwrKind" :options="iwrKindOptions" size="sm" />
        <DuiSelect v-model="iwrType" :options="iwrTypeOptions" size="sm" />
        <DuiNumberField
          v-if="iwrKind !== 'immunities'"
          v-model="iwrValue"
          :min="1"
          :max="100"
          size="sm"
        />
        <DuiButton variant="secondary" icon="plus" size="sm" @click="addIwr">
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pcc-attr-box {
  align-items: center;
  text-align: center;
}
</style>
