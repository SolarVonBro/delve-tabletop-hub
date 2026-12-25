<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCombobox,
  DuiIcon,
  DuiNumberField,
  DuiSelect,
  DuiTextField,
  type SelectOption,
  useI18n,
  vTooltip,
} from '@delve/ui';
import {
  ATTRIBUTE_ABBREVIATIONS,
  ATTRIBUTE_LABELS,
  CREATURE_SIZES,
  LANGUAGE_LABELS,
  SENSE_ACUITIES,
  SENSE_LABELS,
  SENSE_TYPES,
  SPEED_TYPES,
  languageLabel,
  languageSlug,
  senseLabel,
  type AttributeSlug,
  type CreatureSize,
  type SpeedType,
} from '../../constants/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import Pf2eCharIdentity from './Pf2eCharIdentity.vue';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { CREATURE_SIZE_LABELS } from '../compendiumBrowserConfig.js';
import { formatSigned, getAttributeShort, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'open-abc': [];
  'patch-system': [patch: Record<string, unknown>];
  'patch-details': [patch: Record<string, unknown>];
}>();

const { t } = useI18n();

const newTrait = ref('');
const newSenseType = ref<string>('darkvision');
const newSenseAcuity = ref<'precise' | 'imprecise' | 'vague'>('precise');
const newSenseRange = ref<number | null>(null);

const DETAILS = ['gender', 'age', 'ethnicity', 'nationality'] as const;

/** What a Speed is made of. */
function speedHint(type: SpeedType): string {
  const report = props.derived.speedReports[type];
  return (report?.appliedModifiers ?? [])
    .map((mod) => {
      const label = (props.locale === 'ru' ? mod.labelRu : mod.labelEn) || mod.label;
      const value = mod.slug === 'base' ? String(mod.modifier) : formatSigned(mod.modifier);
      return `${label} ${value}`;
    })
    .join('\n');
}

/** Without a Speed of that kind the character swims and climbs with Athletics. */
const ROLLED_SPEEDS: readonly SpeedType[] = ['swim', 'climb'];
const rollSpeed = (type: SpeedType, ev: MouseEvent): void =>
  actOnSheet(props.ctx, `use-alternate:athletics:${type}`, ev);

const apexItems = computed(
  () => new Map(props.derived.attributes.apexOptions.map((it) => [it.attribute, it.itemId])),
);
/** One apex item works at a time: the player says which of the invested ones. */
function chooseApex(attribute: AttributeSlug): void {
  const itemId = apexItems.value.get(attribute);
  const raw = props.ctx.getRawDocument();
  if (!itemId || !raw || !props.ctx.editable) return;
  props.ctx.updateDocument({
    items: raw.items.map((item) => {
      const apex = item.system.apex as { selected?: boolean } | null | undefined;
      if (!apex || Boolean(apex.selected) === (item.id === itemId)) return item;
      return {
        ...item,
        system: { ...item.system, apex: { ...apex, selected: item.id === itemId } },
      };
    }),
  });
}

const sizeOptions = computed<SelectOption<CreatureSize>[]>(() =>
  CREATURE_SIZES.map((sz) => ({
    value: sz,
    label: props.locale === 'ru' ? CREATURE_SIZE_LABELS[sz].ru : CREATURE_SIZE_LABELS[sz].en,
  })),
);

const senseTypeOptions = computed<SelectOption<string>[]>(() =>
  SENSE_TYPES.map((s) => ({ value: s, label: SENSE_LABELS[s][props.locale] })),
);

const acuityOptions = computed<SelectOption<'precise' | 'imprecise' | 'vague'>[]>(() =>
  SENSE_ACUITIES.map((a) => ({ value: a, label: t(`pf2e.character.acuity.${a}`) })),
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

/** The size comes from the ancestry and is not chosen while there is one. */
const hasAncestry = computed(() => props.actor.items.some((it) => it.type === 'ancestry'));

/** The language called common in the campaign: whoever knows Common knows it. */
const commonLanguage = computed(() => {
  const slug = String(props.ctx.getSystemSetting?.('commonLanguage') ?? '');
  return slug in LANGUAGE_LABELS && props.derived.languages.known.includes('common') ? slug : null;
});

/** Languages of the ancestry and of features are known anyway; the others take a place each. */
const languages = computed(() => {
  const { granted, max } = props.derived.languages;
  const common = commonLanguage.value;
  const known = props.derived.languages.known.filter((slug) => slug !== common);
  const own = known.filter((slug) => !granted.some((it) => it.slug === slug));
  // The number is that of the ancestry
  const limited = hasAncestry.value;
  const rows = known
    .map((slug) => {
      const source = granted.find((it) => it.slug === slug)?.source;
      const over = limited && own.indexOf(slug) >= max;
      return {
        slug,
        label:
          slug === 'common' && common
            ? `${languageLabel(slug, props.locale)} (${languageLabel(common, props.locale)})`
            : languageLabel(slug, props.locale),
        own: source === undefined,
        over,
        hint: over ? t('pf2e.character.languageOverLimit') : (source ?? ''),
      };
    })
    .sort(
      (a, b) =>
        Number(b.slug === 'common') - Number(a.slug === 'common') ||
        a.label.localeCompare(b.label, props.locale),
    );
  return { rows, free: limited ? Math.max(0, max - own.length) : 0 };
});

const languageOptions = computed<SelectOption<string>[]>(() =>
  Object.entries(LANGUAGE_LABELS)
    .filter(
      ([slug]) => slug !== commonLanguage.value && !props.derived.languages.known.includes(slug),
    )
    .map(([slug, label]) => ({ value: slug, label: label[props.locale] }))
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);

function addLanguage(slug: string): void {
  if (!props.ctx.editable) return;
  emit('patch-details', { languages: [...props.rawSys.details.languages, slug] });
}

function removeLanguage(lang: string): void {
  if (!props.ctx.editable) return;
  emit('patch-details', {
    languages: props.rawSys.details.languages.filter((x) => languageSlug(x) !== lang),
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
</script>

<template>
  <div class="pf2e-scroll">
    <Pf2eCharIdentity :ctx="ctx" :actor="actor" :raw-sys="rawSys" :locale="locale">
      <template #traits>
        <div class="pf2e-traits" data-testid="pf2e-character-traits">
          <DuiSelect
            v-if="ctx.editable && !hasAncestry"
            :model-value="rawSys.traits.size"
            :options="sizeOptions"
            size="sm"
            @update:model-value="
              emit('patch-system', { traits: { ...rawSys.traits, size: $event } })
            "
          />
          <DuiBadge v-else tone="success">
            {{ CREATURE_SIZE_LABELS[derived.effectiveSize][locale] }}
          </DuiBadge>
          <span v-for="tr in derived.traits" :key="tr" class="pf2e-trait">
            {{ formatTraitLabel(tr, locale) }}
            <button
              v-if="ctx.editable && rawSys.traits.value.includes(tr)"
              type="button"
              class="pf2e-cond-btn"
              :aria-label="t('pf2e.common.delete')"
              @click="removeTrait(tr)"
            >
              <DuiIcon name="x" :size="11" />
            </button>
          </span>
          <DuiTextField
            v-if="ctx.editable"
            v-model="newTrait"
            class="new-trait"
            :placeholder="t('pf2e.character.addTraitPlaceholder')"
            size="sm"
            @keyup.enter="addTrait"
          />
        </div>
      </template>
    </Pf2eCharIdentity>

    <div class="pf2e-card details">
      <DuiTextField
        v-for="key in DETAILS"
        :key="key"
        :model-value="rawSys.details[key]"
        :label="t(`pf2e.character.${key}`)"
        :disabled="!ctx.editable"
        size="sm"
        :data-testid="`pf2e-detail-${key}`"
        @change="emit('patch-details', { [key]: ($event.target as HTMLInputElement).value })"
      />
    </div>

    <!-- Attributes -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.character.attributes') }}</span>
        <DuiButton
          v-if="ctx.editable"
          v-tooltip="
            derived.attributes.unallocated > 0
              ? t('pf2e.character.boosts.unallocated', { n: derived.attributes.unallocated })
              : null
          "
          :variant="derived.attributes.unallocated > 0 ? 'primary' : 'secondary'"
          :class="{ unallocated: derived.attributes.unallocated > 0 }"
          icon="sliders-horizontal"
          size="sm"
          data-testid="pf2e-open-abc-btn"
          @click="emit('open-abc')"
        >
          {{ t('pf2e.character.boosts.open') }}
        </DuiButton>
      </div>

      <div class="pf2e-grid-6">
        <div
          v-for="attr in ATTRIBUTE_ABBREVIATIONS"
          :key="attr"
          class="pf2e-stat-box attribute"
          :class="{ key: derived.keyAttribute === attr }"
          :data-testid="`pf2e-attribute-${attr}`"
        >
          <span class="short">
            <span
              v-if="derived.keyAttribute === attr"
              v-tooltip="t('pf2e.character.keyAttributeHint')"
              class="mark"
              data-testid="pf2e-key-mark"
            >
              <DuiIcon name="key-round" :size="13" />
            </span>
            {{ getAttributeShort(attr, locale) }}
            <span
              v-if="derived.attributes.apex === attr"
              v-tooltip="t('pf2e.character.apexHint')"
              class="mark"
              data-testid="pf2e-apex-mark"
            >
              <DuiIcon name="gem" :size="13" />
            </span>
            <button
              v-else-if="ctx.editable && apexItems.has(attr)"
              v-tooltip="t('pf2e.character.chooseApex')"
              type="button"
              class="mark option"
              :aria-label="t('pf2e.character.chooseApex')"
              :data-testid="`pf2e-choose-apex-${attr}`"
              @click="chooseApex(attr)"
            >
              <DuiIcon name="gem" :size="13" />
            </button>
          </span>
          <span class="mod">{{ formatSigned(derived.abilities[attr]) }}</span>
          <span class="pf2e-stat-sub">{{ ATTRIBUTE_LABELS[attr][locale] }}</span>
        </div>
      </div>
    </div>

    <!-- Speeds -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.speeds') }}</div>
      <div class="speeds">
        <div
          v-for="type in SPEED_TYPES"
          :key="type"
          class="pf2e-stat-box speed"
          :data-testid="`pf2e-speed-${type}`"
        >
          <span class="pf2e-stat-label">{{ t(`pf2e.common.speedTypes.${type}`) }}</span>
          <span v-if="derived.speeds[type] > 0" v-tooltip="speedHint(type)" class="pf2e-stat-val">
            {{ t('pf2e.common.feet', { n: derived.speeds[type] }) }}
          </span>
          <button
            v-else-if="ROLLED_SPEEDS.includes(type)"
            v-tooltip="t(`pf2e.character.speedRoll.${type}`)"
            type="button"
            class="roll"
            :aria-label="t(`pf2e.character.speedRoll.${type}`)"
            :disabled="!ctx.editable"
            :data-testid="`pf2e-speed-roll-${type}`"
            @click="rollSpeed(type, $event)"
          >
            <DuiIcon name="dices" :size="18" />
          </button>
          <span v-else class="pf2e-stat-val pf2e-muted">—</span>
        </div>
      </div>
    </div>

    <!-- Languages & Senses -->
    <div class="pf2e-grid-2">
      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.languages') }}</div>
        <div class="pf2e-row">
          <span
            v-for="lang in languages.rows"
            :key="lang.slug"
            v-tooltip="lang.hint"
            class="pf2e-cond-chip"
            :class="{ over: lang.over }"
            :data-testid="`pf2e-language-${lang.slug}`"
          >
            <span>{{ lang.label }}</span>
            <button
              v-if="ctx.editable && lang.own"
              type="button"
              class="pf2e-cond-btn"
              :aria-label="t('pf2e.common.delete')"
              @click="removeLanguage(lang.slug)"
            >
              <DuiIcon name="x" :size="11" />
            </button>
          </span>
          <span
            v-for="n in languages.free"
            :key="n"
            v-tooltip="t('pf2e.character.languageFreeHint')"
            class="pf2e-cond-chip free"
            data-testid="pf2e-language-free"
          >
            {{ t('pf2e.character.languageFree') }}
          </span>
        </div>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiCombobox
            :key="rawSys.details.languages.length"
            class="grow"
            :model-value="null"
            :options="languageOptions"
            :placeholder="t('pf2e.character.addLanguagePlaceholder')"
            size="sm"
            data-testid="pf2e-add-language"
            @update:model-value="addLanguage"
          />
        </div>
      </div>

      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.senses') }}</div>
        <div class="pf2e-row">
          <span v-for="s in derived.senses" :key="s.type" class="pf2e-cond-chip">
            <span>{{ senseLabel(s, locale) }}</span>
            <button
              v-if="ctx.editable && rawSys.senses.some((own) => own.type === s.type)"
              type="button"
              class="pf2e-cond-btn"
              :aria-label="t('pf2e.common.delete')"
              @click="removeSense(s.type)"
            >
              <DuiIcon name="x" :size="11" />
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
    </div>
  </div>
</template>

<style scoped>
.pf2e-cond-chip.over {
  border-color: var(--dui-danger);
}

.pf2e-cond-chip.free {
  border-style: dashed;
  color: var(--dui-text-muted);
}

.grow {
  flex: 1 1 160px;
  min-width: 0;
}

.new-trait {
  flex: 0 1 180px;
}

.details {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.attribute {
  align-items: center;
  text-align: center;
}

.attribute.key {
  border-color: var(--dui-border-brass-strong);
}

.short {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 18px;
  color: var(--dui-text-muted);
  font-size: 0.74rem;
  font-weight: 700;
}

.mark {
  display: inline-flex;
  color: var(--dui-accent);
}

.mark.option {
  padding: 2px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: 50%;
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.mark.option:hover {
  color: var(--dui-accent);
}

.mod {
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 1.1;
}

.unallocated {
  box-shadow: 0 0 8px var(--dui-accent);
}

.speeds {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.speed {
  align-items: center;
  text-align: center;
}

.roll {
  display: inline-flex;
  padding: 1px 6px;
  border: none;
  background: transparent;
  color: var(--dui-accent);
  cursor: pointer;
}

.roll:hover:not(:disabled) {
  color: var(--dui-accent-hover);
}

.roll:disabled {
  color: var(--dui-text-disabled);
  cursor: default;
}
</style>
