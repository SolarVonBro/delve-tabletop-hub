<script setup lang="ts">
import { computed } from 'vue';
import { DuiNumberField, DuiSelect, DuiTextField, type SelectOption, useI18n } from '@delve/ui';
import {
  ARMOR_CATEGORIES,
  SAVE_TYPES,
  WEAPON_CATEGORIES,
  type ProficiencyRank,
} from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import type { GivenItem } from '../../../schemas/index.js';
import { getProficiencyOptions, getSaveLabel } from '../../pf2eSheetHelpers.js';
import Pf2eGivenItems from '../Pf2eGivenItems.vue';
import Pf2eTagField from '../Pf2eTagField.vue';
import { strings } from '../physical/physicalForm.js';
import {
  attributeOptions,
  skillOptions,
  type AbstractFormEmits,
  type AbstractFormProps,
} from './abstractForm.js';
import { useGivenDrop } from './useGivenDrop.js';

/** `class-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();
const { over, dropping } = useGivenDrop(props, 'classfeature', (items) =>
  emit('patch-system', { items }),
);

const ranks = computed(() => getProficiencyOptions(props.locale));
const attributes = computed(() => attributeOptions(props.locale));
const skills = computed(() => skillOptions(props.locale));

interface RankRow {
  readonly slug: string;
  readonly label: string;
}
const groups = computed<readonly { key: string; title: string; rows: readonly RankRow[] }[]>(() => [
  {
    key: 'savingThrows',
    title: t('pf2e.itemSheet.subfeatures.saves'),
    rows: SAVE_TYPES.map((slug) => ({ slug, label: getSaveLabel(slug, props.locale) })),
  },
  {
    key: 'attacks',
    title: t('pf2e.itemSheet.subfeatures.attacks'),
    rows: WEAPON_CATEGORIES.map((slug) => ({
      slug,
      label: t(`pf2e.character.weaponCats.${slug}`),
    })),
  },
  {
    key: 'defenses',
    title: t('pf2e.itemSheet.subfeatures.defenses'),
    rows: ARMOR_CATEGORIES.map((slug) => ({ slug, label: t(`pf2e.character.armorCats.${slug}`) })),
  },
]);
const rankOf = (group: string, slug: string): ProficiencyRank =>
  (Number(rec(props.sys[group])[slug]) || 0) as ProficiencyRank;

const otherWeapons = computed(() => {
  const own = rec(rec(props.sys.attacks).other);
  return { name: text(own.name), rank: (Number(own.rank) || 0) as ProficiencyRank };
});
const setOther = (change: Partial<{ name: string; rank: ProficiencyRank }>): void =>
  emit('patch-nested', 'attacks', { other: { ...otherWeapons.value, ...change } });

const LEVELS: SelectOption<string>[] = Array.from({ length: 20 }, (_, i) => ({
  value: String(i + 1),
  label: String(i + 1),
}));
const FEAT_LEVELS = [
  'ancestryFeatLevels',
  'classFeatLevels',
  'generalFeatLevels',
  'skillFeatLevels',
] as const;
const setLevels = (key: string, levels: readonly string[]): void =>
  emit('patch-system', { [key]: levels.map(Number).sort((a, b) => a - b) });
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-class" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
      <div class="pf2e-grid-3">
        <DuiNumberField
          :model-value="Number(sys.hp ?? 8)"
          :label="t('pf2e.itemSheet.hitPoints')"
          :disabled="!ctx.editable"
          :min="4"
          :max="16"
          size="sm"
          data-testid="pf2e-item-class-hp"
          @update:model-value="$event !== null && emit('patch-system', { hp: $event })"
        />
        <DuiSelect
          v-for="key in ['perception', 'spellcasting'] as const"
          :key="key"
          :model-value="(Number(sys[key]) || 0) as ProficiencyRank"
          :options="ranks"
          :label="
            t(key === 'perception' ? 'pf2e.common.perception' : 'pf2e.itemSheet.spellNumbers')
          "
          :disabled="!ctx.editable"
          size="sm"
          :data-testid="`pf2e-item-class-${key}`"
          @update:model-value="emit('patch-system', { [key]: $event })"
        />
      </div>
      <Pf2eTagField
        :values="strings(sys.keyAbilityOptions)"
        :options="attributes"
        :label="t('pf2e.builder.keyAttribute')"
        :placeholder="t('pf2e.itemSheet.addAttribute')"
        :editable="ctx.editable"
        :locale="locale"
        named
        test-id="pf2e-item-key-attributes"
        @change="emit('patch-system', { keyAbilityOptions: $event })"
      />
    </div>

    <div v-for="group in groups" :key="group.key" class="pf2e-card" :data-group="group.key">
      <div class="pf2e-card-head">{{ group.title }}</div>
      <div class="ranks">
        <DuiSelect
          v-for="row in group.rows"
          :key="row.slug"
          :model-value="rankOf(group.key, row.slug)"
          :options="ranks"
          :label="row.label"
          :disabled="!ctx.editable"
          size="sm"
          :data-rank-of="row.slug"
          @update:model-value="emit('patch-nested', group.key, { [row.slug]: $event })"
        />
      </div>
      <div v-if="group.key === 'attacks'" class="pf2e-grid-2" data-testid="pf2e-item-other-weapons">
        <DuiTextField
          :model-value="otherWeapons.name"
          :label="t('pf2e.itemSheet.otherWeapons')"
          :disabled="!ctx.editable"
          size="sm"
          @change="setOther({ name: ($event.target as HTMLInputElement).value.trim() })"
        />
        <DuiSelect
          :model-value="otherWeapons.rank"
          :options="ranks"
          :label="t('pf2e.itemSheet.proficiency')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="setOther({ rank: $event })"
        />
      </div>
    </div>

    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.skills') }}</div>
      <Pf2eTagField
        :values="strings(sys.trainedSkills)"
        :options="skills"
        :label="t('pf2e.builder.trainedSkills')"
        :placeholder="t('pf2e.itemSheet.addSkill')"
        :editable="ctx.editable"
        :locale="locale"
        named
        test-id="pf2e-item-trained-skills"
        @change="emit('patch-system', { trainedSkills: $event })"
      />
      <Pf2eTagField
        :values="strings(sys.skillIncreaseLevels)"
        :options="LEVELS"
        :label="t('pf2e.item.skillIncreaseLevels')"
        :placeholder="t('pf2e.itemSheet.addLevel')"
        :editable="ctx.editable"
        :locale="locale"
        named
        test-id="pf2e-item-skillIncreaseLevels"
        @change="setLevels('skillIncreaseLevels', $event)"
      />
      <div class="pf2e-row">
        <DuiNumberField
          :model-value="Number(sys.trainedSkillsAdditional ?? 0)"
          :label="t('pf2e.itemSheet.moreSkills')"
          :disabled="!ctx.editable"
          :min="0"
          :max="99"
          size="sm"
          @update:model-value="
            $event !== null && emit('patch-system', { trainedSkillsAdditional: $event })
          "
        />
        <span class="pf2e-muted">{{ t('pf2e.itemSheet.plusIntelligence') }}</span>
      </div>
    </div>

    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.feats') }}</div>
      <Pf2eTagField
        v-for="key in FEAT_LEVELS"
        :key="key"
        :values="strings(sys[key])"
        :options="LEVELS"
        :label="t(`pf2e.item.${key}`)"
        :placeholder="t('pf2e.itemSheet.addLevel')"
        :editable="ctx.editable"
        :locale="locale"
        named
        :test-id="`pf2e-item-${key}`"
        @change="setLevels(key, $event)"
      />
    </div>

    <div class="pf2e-card">
      <Pf2eGivenItems
        :ctx="ctx"
        :items="(sys.items as GivenItem[] | undefined) ?? []"
        :locale="locale"
        :over="over"
        @change="emit('patch-system', { items: $event })"
      />
    </div>
  </div>
</template>

<style scoped>
.ranks {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}
</style>
