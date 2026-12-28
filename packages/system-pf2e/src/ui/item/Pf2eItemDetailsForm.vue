<script setup lang="ts">
import { computed, type Component } from 'vue';
import type { ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiNumberField, DuiSwitch, useI18n } from '@delve/ui';
import { PHYSICAL_ITEM_TYPES } from '../../constants/index.js';
import type { KitSystemData } from '../../schemas/index.js';
import Pf2ePublicationCard from '../Pf2ePublicationCard.vue';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eActionForm from './abstract/Pf2eActionForm.vue';
import Pf2eAncestryForm from './abstract/Pf2eAncestryForm.vue';
import Pf2eBackgroundForm from './abstract/Pf2eBackgroundForm.vue';
import Pf2eCampaignForm from './abstract/Pf2eCampaignForm.vue';
import Pf2eClassForm from './abstract/Pf2eClassForm.vue';
import Pf2eDeityForm from './abstract/Pf2eDeityForm.vue';
import Pf2eFeatForm from './abstract/Pf2eFeatForm.vue';
import Pf2eLoreForm from './abstract/Pf2eLoreForm.vue';
import Pf2eMeleeForm from './abstract/Pf2eMeleeForm.vue';
import Pf2eAfflictionForm from './Pf2eAfflictionForm.vue';
import Pf2eKitItems from './Pf2eKitItems.vue';
import Pf2ePriceField from './Pf2ePriceField.vue';
import Pf2eTagField from './Pf2eTagField.vue';
import Pf2ePhysicalForm from './physical/Pf2ePhysicalForm.vue';
import { strings } from './physical/physicalForm.js';
import Pf2eSpellcastingForm from './spell/Pf2eSpellcastingForm.vue';
import Pf2eSpellForm from './spell/Pf2eSpellForm.vue';

const HAS_OTHER_TAGS = new Set(['action', 'deity', 'feat']);
/** Things that nobody carries. */
const ABSTRACT_FORMS: Readonly<Record<string, Component>> = {
  action: Pf2eActionForm,
  ancestry: Pf2eAncestryForm,
  background: Pf2eBackgroundForm,
  campaignFeature: Pf2eCampaignForm,
  class: Pf2eClassForm,
  deity: Pf2eDeityForm,
  feat: Pf2eFeatForm,
  lore: Pf2eLoreForm,
  melee: Pf2eMeleeForm,
};

const props = defineProps<{
  ctx: SheetContext<ItemDocument>;
  /** As it is stored, with the defaults of its type. */
  item: ItemDocument;
  /** With everything its runes, its material and its owner add. */
  prepared: ItemDocument;
  sys: Record<string, unknown>;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-nested': [key: string, patch: Record<string, unknown>];
}>();

const { t } = useI18n();

const isPhysical = computed(() => PHYSICAL_ITEM_TYPES.has(props.item.type));
const abstractForm = computed(() => ABSTRACT_FORMS[props.item.type]);

function obj(key: string): Record<string, unknown> {
  return (props.sys[key] as Record<string, unknown> | undefined) ?? {};
}

const otherTags = computed(() => [
  ...new Set([...strings(props.sys['otherTags']), ...strings(obj('traits')['otherTags'])]),
]);
function setOtherTags(tags: string[]): void {
  const { otherTags: _moved, ...traits } = obj('traits');
  emit('patch-system', { otherTags: tags, traits });
}
const publication = computed(() => {
  const own = obj('publication');
  return {
    title: String(own['title'] || props.sys['source'] || ''),
    authors: String(own['authors'] ?? ''),
    license: String(own['license'] ?? ''),
    remaster: own['remaster'] !== false,
  };
});

const kitItems = computed(() => (props.sys['items'] as KitSystemData['items'] | undefined) ?? []);
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Things: weapon, armor, shield, equipment, consumable, ammo, book, backpack, treasure -->
    <Pf2ePhysicalForm
      v-if="isPhysical"
      :ctx="ctx"
      :item="item"
      :prepared="prepared"
      :sys="sys"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
      @patch-nested="(key, patch) => emit('patch-nested', key, patch)"
    />

    <!-- KIT -->
    <div v-else-if="item.type === 'kit'" class="pf2e-card" data-testid="pf2e-item-form-kit">
      <Pf2ePriceField
        :value="(obj('price')['value'] as object | undefined) ?? {}"
        :editable="ctx.editable"
        :locale="locale"
        @change="emit('patch-nested', 'price', { value: $event })"
      />
      <Pf2eKitItems
        :ctx="ctx"
        :items="kitItems"
        :locale="locale"
        @change="emit('patch-system', { items: $event })"
      />
    </div>

    <Pf2eSpellForm
      v-else-if="item.type === 'spell'"
      :ctx="ctx"
      :item="item"
      :prepared="prepared"
      :sys="sys"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
      @patch-nested="(key, patch) => emit('patch-nested', key, patch)"
    />

    <Pf2eSpellcastingForm
      v-else-if="item.type === 'spellcastingEntry'"
      :ctx="ctx"
      :item="item"
      :sys="sys"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
    />

    <component
      :is="abstractForm"
      v-else-if="abstractForm"
      :ctx="ctx"
      :item="item"
      :prepared="prepared"
      :sys="sys"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
      @patch-nested="
        (key: string, patch: Record<string, unknown>) => emit('patch-nested', key, patch)
      "
    />

    <!-- HERITAGE: all of it is in the sidebar -->
    <div v-else-if="item.type === 'heritage'" data-testid="pf2e-item-form-heritage" />

    <!-- EFFECT: all of it is in the sidebar -->
    <div v-else-if="item.type === 'effect'" data-testid="pf2e-item-form-effect" />

    <Pf2eAfflictionForm
      v-else-if="item.type === 'affliction'"
      :ctx="ctx"
      :item="item"
      :locale="locale"
      @patch-system="emit('patch-system', $event)"
    />

    <!-- CONDITION -->
    <div
      v-else-if="item.type === 'condition'"
      class="pf2e-card"
      data-testid="pf2e-item-form-condition"
    >
      <div class="pf2e-card-head">{{ t('pf2e.character.condition') }}</div>
      <div class="pf2e-row">
        <DuiSwitch
          :model-value="sys['active'] !== false"
          :label="t('pf2e.item.active')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-system', { active: $event })"
        />
        <DuiSwitch
          :model-value="Boolean(obj('value')['isValued'])"
          :label="t('pf2e.item.valued')"
          :disabled="!ctx.editable"
          @update:model-value="emit('patch-nested', 'value', { isValued: $event })"
        />
        <DuiNumberField
          v-if="obj('value')['isValued']"
          :model-value="Number(obj('value')['value'] ?? 1)"
          :min="1"
          :max="10"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="$event !== null && emit('patch-nested', 'value', { value: $event })"
        />
      </div>
    </div>

    <div v-if="HAS_OTHER_TAGS.has(item.type)" class="pf2e-card">
      <div class="pf2e-card-head" :title="t('pf2e.itemSheet.otherTagsHint')">
        {{ t('pf2e.itemSheet.otherTags') }}
      </div>
      <Pf2eTagField
        :values="otherTags"
        :placeholder="t('pf2e.itemSheet.addTag')"
        :editable="ctx.editable"
        :locale="locale"
        custom
        test-id="pf2e-item-tags"
        @change="setOtherTags"
      />
    </div>

    <Pf2ePublicationCard
      :publication="publication"
      :editable="ctx.editable"
      test-id="pf2e-item-publication"
      @change="emit('patch-system', { publication: $event })"
    />
  </div>
</template>
