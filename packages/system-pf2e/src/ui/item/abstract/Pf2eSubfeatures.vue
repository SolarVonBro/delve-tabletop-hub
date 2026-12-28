<script setup lang="ts">
import { computed } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiCombobox,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  type SelectOption,
  useI18n,
  vTooltip,
} from '@delve/ui';
import {
  SENSE_ACUITIES,
  hasFixedAcuity,
  hasRange,
  senseName,
  type AttributeSlug,
  type ProficiencyRank,
  type SenseAcuity,
} from '../../../constants/index.js';
import type { Subfeatures } from '../../../schemas/index.js';
import { getProficiencyOptions, type Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import { itemImageUrl } from '../itemSheet.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import { isOfWorld, useReferences } from '../references.js';
import { attributeOptions, languageOptions } from './abstractForm.js';
import {
  SPECIAL_CLAUSES,
  isAttributeSlug,
  isClassDc,
  isKnownProficiency,
  newProficiency,
  newSense,
  proficiencyOptions,
  readSubfeatures,
  senseOptions,
  toggledSpecial,
  type FeatProficiency,
  type FeatSense,
} from './subfeatures.js';

/** What a feat gives by itself, without rules (`feat-details.hbs`, `.subfeatures`). */
const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
  /** Only subclasses have key attributes and features they put out of use. */
  subclass: boolean;
  /** Something is being dragged over the form. */
  over: boolean;
}>();
const emit = defineEmits<{ change: [subfeatures: Subfeatures] }>();
const { t } = useI18n();

const own = computed(() => readSubfeatures(props.sys));
const patch = (change: Partial<Subfeatures>): void => emit('change', { ...own.value, ...change });
const without = <T,>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([slug]) => slug !== key));

// Key attributes and suppressed features
const attributes = computed(() => attributeOptions(props.locale));
const { find } = useReferences(
  props.ctx,
  () => own.value.suppressedFeatures,
  () => props.locale,
);
const suppressed = computed(() =>
  own.value.suppressedFeatures.map((uuid) => {
    const known = find.value(uuid);
    return {
      uuid,
      name: known?.name ?? uuid.split('.').pop() ?? uuid,
      img: itemImageUrl(props.ctx, known?.img, 'feat'),
    };
  }),
);

// Languages
const SLOTS = 'slots';
const languages = computed(() => languageOptions(props.locale));
const languageName = (slug: string): string =>
  languages.value.find((it) => it.value === slug)?.label ?? slug;
const freeLanguages = computed<SelectOption<string>[]>(() => [
  ...(own.value.languages.slots > 0
    ? []
    : [{ value: SLOTS, label: t('pf2e.itemSheet.subfeatures.openSlots') }]),
  ...languages.value.filter((it) => !own.value.languages.granted.includes(it.value)),
]);
const setLanguages = (change: Partial<Subfeatures['languages']>): void =>
  patch({ languages: { ...own.value.languages, ...change } });
function addLanguage(slug: string): void {
  if (slug === SLOTS) setLanguages({ slots: 1 });
  else setLanguages({ granted: [...own.value.languages.granted, slug].sort() });
}

// Proficiencies
const statistics = computed(() =>
  proficiencyOptions(props.locale, {
    perception: t('pf2e.common.perception'),
    spellcasting: t('pf2e.item.spellcastingRank'),
    saves: t('pf2e.itemSheet.subfeatures.saves'),
    attacks: t('pf2e.itemSheet.subfeatures.attacks'),
    defenses: t('pf2e.itemSheet.subfeatures.defenses'),
    classes: t('pf2e.character.classDc'),
  }),
);
const proficiencies = computed(() => {
  const order = statistics.value.map((it) => it.value);
  return Object.entries(own.value.proficiencies)
    .map(([slug, increase]) => ({
      slug,
      label: statistics.value.find((it) => it.value === slug)?.label ?? slug,
      isKnown: isKnownProficiency(slug),
      isClass: isClassDc(slug),
      rank: Number(increase.rank) as ProficiencyRank,
      attribute: increase.attribute ?? '',
    }))
    .sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));
});
const freeStatistics = computed(() =>
  statistics.value.filter((it) => !own.value.proficiencies[it.value]),
);
const ranks = computed(() => getProficiencyOptions(props.locale).filter((it) => it.value > 0));
const classAttributes = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...attributes.value,
]);
const setProficiency = (slug: string, change: Partial<FeatProficiency>): void =>
  patch({
    proficiencies: {
      ...own.value.proficiencies,
      [slug]: { ...newProficiency(), ...own.value.proficiencies[slug], ...change },
    },
  });

// Senses
const senses = computed(() =>
  Object.entries(own.value.senses)
    .map(([slug, sense]) => ({ slug, label: senseName(slug, props.locale), ...sense }))
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);
const freeSenses = computed(() =>
  senseOptions(props.locale).filter((it) => !own.value.senses[it.value]),
);
const acuities = computed(() =>
  SENSE_ACUITIES.map((value) => ({ value, label: t(`pf2e.itemSheet.acuities.${value}`) })),
);
const setSense = (slug: string, sense: FeatSense): void =>
  patch({ senses: { ...own.value.senses, [slug]: sense } });
const changeSense = (slug: string, change: Partial<FeatSense>): void => {
  const sense = own.value.senses[slug];
  if (sense) setSense(slug, { ...sense, ...change });
};
const CLAUSE_MARKS = { ancestry: 'A', llv: 'L', second: '2' } as const;
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-subfeatures">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.subfeatures.title') }}</div>

    <template v-if="subclass">
      <Pf2eTagField
        :values="own.keyOptions"
        :options="attributes"
        :label="t('pf2e.itemSheet.subfeatures.keyOptions')"
        :hint="t('pf2e.itemSheet.subfeatures.keyOptionsHint')"
        :placeholder="t('pf2e.itemSheet.addAttribute')"
        :editable="ctx.editable"
        :locale="locale"
        :max="3"
        named
        test-id="pf2e-item-key-options"
        @change="patch({ keyOptions: $event as AttributeSlug[] })"
      />
      <section class="drop" :class="{ over }" data-testid="pf2e-item-suppressed">
        <span class="pf2e-muted label">
          {{ t('pf2e.itemSheet.subfeatures.suppressed') }}
          <Pf2eInfo :text="t('pf2e.itemSheet.subfeatures.suppressedHint')" />
        </span>
        <div v-for="feature in suppressed" :key="feature.uuid" class="line">
          <img :src="feature.img" alt="" class="pf2e-entity-icon" loading="lazy" />
          <button
            type="button"
            class="pf2e-link-btn name"
            :disabled="!ctx.viewItem"
            :title="t('pf2e.itemSheet.openItem', { name: feature.name })"
            @click="ctx.viewItem?.(feature.uuid)"
          >
            {{ feature.name }}
          </button>
          <span v-if="isOfWorld(feature.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
            <DuiIcon name="globe" :size="14" />
          </span>
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.removeTag', { name: feature.name })"
            @click="
              patch({
                suppressedFeatures: own.suppressedFeatures.filter((it) => it !== feature.uuid),
              })
            "
          />
        </div>
        <span v-if="suppressed.length === 0" class="pf2e-muted">
          {{
            t(ctx.editable ? 'pf2e.itemSheet.subfeatures.dropSuppressed' : 'pf2e.itemSheet.none')
          }}
        </span>
      </section>
    </template>

    <section data-testid="pf2e-item-languages">
      <span class="pf2e-muted">{{ t('pf2e.character.languages') }}</span>
      <div v-if="own.languages.slots > 0" class="line" data-slug="slots">
        <span class="name">{{ t('pf2e.itemSheet.subfeatures.openSlots') }}</span>
        <DuiNumberField
          :model-value="own.languages.slots"
          :aria-label="t('pf2e.itemSheet.subfeatures.openSlots')"
          :disabled="!ctx.editable"
          :min="0"
          :max="99"
          size="sm"
          class="number"
          @update:model-value="$event !== null && setLanguages({ slots: $event })"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="
            t('pf2e.itemSheet.removeTag', { name: t('pf2e.itemSheet.subfeatures.openSlots') })
          "
          @click="setLanguages({ slots: 0 })"
        />
      </div>
      <div v-for="slug in own.languages.granted" :key="slug" class="line" :data-slug="slug">
        <span class="name">{{ languageName(slug) }}</span>
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.itemSheet.removeTag', { name: languageName(slug) })"
          @click="setLanguages({ granted: own.languages.granted.filter((it) => it !== slug) })"
        />
      </div>
      <DuiCombobox
        v-if="ctx.editable"
        class="add"
        :model-value="null"
        :options="freeLanguages"
        :placeholder="t('pf2e.itemSheet.addLanguage')"
        adding
        size="sm"
        data-testid="pf2e-item-add-language"
        @update:model-value="addLanguage"
      />
    </section>

    <section data-testid="pf2e-item-proficiencies">
      <span class="pf2e-muted">{{ t('pf2e.itemSheet.subfeatures.proficiencies') }}</span>
      <div
        v-for="row in proficiencies"
        :key="row.slug"
        class="line"
        :class="{ unknown: !row.isKnown }"
        :data-slug="row.slug"
      >
        <span class="name">{{ row.label }}</span>
        <template v-if="row.isKnown">
          <DuiSelect
            :model-value="row.rank"
            :options="ranks"
            :aria-label="t('pf2e.itemSheet.proficiency')"
            :disabled="!ctx.editable"
            size="sm"
            class="select"
            @update:model-value="setProficiency(row.slug, { rank: $event })"
          />
          <DuiSelect
            v-if="row.isClass"
            :model-value="row.attribute"
            :options="classAttributes"
            :aria-label="t('pf2e.builder.keyAttribute')"
            :disabled="!ctx.editable"
            size="sm"
            class="select"
            @update:model-value="
              setProficiency(row.slug, { attribute: isAttributeSlug($event) ? $event : null })
            "
          />
        </template>
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.itemSheet.removeTag', { name: row.label })"
          @click="patch({ proficiencies: without(own.proficiencies, row.slug) })"
        />
      </div>
      <DuiCombobox
        v-if="ctx.editable"
        class="add"
        :model-value="null"
        :options="freeStatistics"
        :placeholder="t('pf2e.itemSheet.subfeatures.addProficiency')"
        adding
        size="sm"
        data-testid="pf2e-item-add-proficiency"
        @update:model-value="setProficiency($event, {})"
      />
    </section>

    <section data-testid="pf2e-item-senses">
      <span class="pf2e-muted">{{ t('pf2e.itemSheet.subfeatures.senses') }}</span>
      <div v-for="sense in senses" :key="sense.slug" class="line" :data-slug="sense.slug">
        <span class="name">
          {{ sense.label }}
          <template v-if="sense.slug === 'darkvision'">
            <button
              v-for="clause in SPECIAL_CLAUSES"
              :key="clause"
              v-tooltip="t(`pf2e.itemSheet.subfeatures.darkvision.${clause}`)"
              type="button"
              class="clause"
              :aria-pressed="sense.special?.[clause] === true"
              :aria-label="t(`pf2e.itemSheet.subfeatures.darkvision.${clause}`)"
              :disabled="!ctx.editable"
              :data-clause="clause"
              @click="
                setSense(
                  sense.slug,
                  toggledSpecial(own.senses[sense.slug]!, clause, !sense.special?.[clause]),
                )
              "
            >
              {{ CLAUSE_MARKS[clause] }}
            </button>
          </template>
        </span>
        <DuiSelect
          :model-value="hasFixedAcuity(sense.slug) ? 'precise' : sense.acuity"
          :options="acuities"
          :aria-label="t('pf2e.itemSheet.acuity')"
          :disabled="!ctx.editable || hasFixedAcuity(sense.slug)"
          size="sm"
          class="select"
          @update:model-value="changeSense(sense.slug, { acuity: $event as SenseAcuity })"
        />
        <DuiNumberField
          :model-value="hasRange(sense.slug) ? (sense.range ?? null) : null"
          :aria-label="t('pf2e.itemSheet.senseRange')"
          :placeholder="t('pf2e.itemSheet.noLimit')"
          :disabled="!ctx.editable || !hasRange(sense.slug)"
          :min="0"
          :step="5"
          nullable
          size="sm"
          class="number"
          @update:model-value="changeSense(sense.slug, { range: $event || null })"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.itemSheet.removeTag', { name: sense.label })"
          @click="patch({ senses: without(own.senses, sense.slug) })"
        />
      </div>
      <DuiCombobox
        v-if="ctx.editable"
        class="add"
        :model-value="null"
        :options="freeSenses"
        :placeholder="t('pf2e.itemSheet.subfeatures.addSense')"
        adding
        size="sm"
        data-testid="pf2e-item-add-sense"
        @update:model-value="setSense($event, newSense($event))"
      />
    </section>
  </div>
</template>

<style scoped>
section {
  display: grid;
  gap: 4px;
}

.drop {
  padding: 4px;
  border: 1px dashed transparent;
  border-radius: var(--dui-radius-sm);
}

.drop.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

.label,
.line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.line {
  min-height: 28px;
}

.name {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow-wrap: anywhere;
}

button.name {
  padding: 0;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
}

.unknown .name {
  color: var(--dui-danger);
}

.select {
  flex: 0 0 150px;
}

.number {
  flex: 0 0 110px;
}

.add {
  max-width: 260px;
}

.clause {
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--dui-text-muted);
  font: inherit;
  font-size: var(--dui-text-sm);
  line-height: 1;
  background: none;
  border: 1px solid var(--dui-border);
  border-radius: 50%;
  cursor: pointer;
}

.clause[aria-pressed='true'] {
  color: var(--dui-on-accent);
  background: var(--dui-accent);
  border-color: var(--dui-accent);
}
</style>
