<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiIcon, DuiIconButton, DuiNumberField, DuiSelect, useI18n } from '@delve/ui';
import { BASE_WEAPONS, DEITY_DOMAINS } from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';
import { isCantripSpell, isFocusSpell, isRitual, spellBaseRank } from '../../../magic/index.js';
import Pf2eTagField from '../Pf2eTagField.vue';
import { itemImageUrl } from '../itemSheet.js';
import Pf2eInfo from '../physical/Pf2eInfo.vue';
import { strings } from '../physical/physicalForm.js';
import { isOfWorld, useReferences } from '../references.js';
import {
  attributeOptions,
  listedOptions,
  refuseDrop,
  skillOptions,
  type AbstractFormEmits,
  type AbstractFormProps,
} from './abstractForm.js';
import { useFormDrop } from './useFormDrop.js';

/** `deity-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();

const CATEGORIES = ['deity', 'pantheon', 'covenant', 'philosophy'];
const categories = computed(() =>
  CATEGORIES.map((value) => ({ value, label: t(`pf2e.itemSheet.deityCategories.${value}`) })),
);

/** `DEITY_SANCTIFICATIONS`: whether the followers may be sanctified, or have to be, and how. */
const SANCTIFICATIONS = ['can:holy', 'can:unholy', 'can:either', 'must:holy', 'must:unholy'];
const sanctifications = computed(() =>
  ['none', ...SANCTIFICATIONS].map((value) => ({
    value,
    label: t(`pf2e.itemSheet.sanctifications.${value.replace(':', '-')}`),
  })),
);
const sanctification = computed(() => {
  const what = text(props.sys.sanctification) || 'none';
  return what === 'none' ? what : `${text(props.sys.sanctificationModal) || 'can'}:${what}`;
});
function setSanctification(value: string): void {
  const [modal, what] = value.split(':');
  emit(
    'patch-system',
    what
      ? { sanctification: what, sanctificationModal: modal }
      : { sanctification: 'none', sanctificationModal: 'can' },
  );
}

const attributes = computed(() => attributeOptions(props.locale));
const skills = computed(() => skillOptions(props.locale));
const weapons = computed(() => listedOptions(BASE_WEAPONS, props.locale));
/** Apocryphal domains come with an option of the character and never with the deity. */
const domains = computed(() =>
  listedOptions(
    DEITY_DOMAINS.filter((it) => !it.value.endsWith('-apocryphal')),
    props.locale,
  ),
);
/** Domains the deity has already keep their names, whatever they are. */
const domainNames = computed(() => {
  const own = [...strings(props.sys.domains), ...strings(props.sys.alternateDomains)];
  const known = new Set(domains.value.map((it) => it.value));
  return [
    ...domains.value,
    ...listedOptions(
      DEITY_DOMAINS.filter((it) => own.includes(it.value) && !known.has(it.value)),
      props.locale,
    ),
  ];
});

const fonts = computed(() => strings(props.sys.font));
const FONTS = ['harm', 'heal'];
const setFont = (font: string, on: boolean): void =>
  emit('patch-system', {
    font: FONTS.filter((it) => (it === font ? on : fonts.value.includes(it))),
  });

// Cleric spells: one of each rank
const spellRefs = computed(() =>
  Object.entries(rec(props.sys.spells)).map(([rank, uuid]) => ({
    rank: Number(rank),
    uuid: String(uuid),
  })),
);
const { find } = useReferences(
  props.ctx,
  () => spellRefs.value.map((it) => it.uuid),
  () => props.locale,
);
const spells = computed(() =>
  spellRefs.value
    .map(({ rank, uuid }) => {
      const known = find.value(uuid);
      return {
        rank,
        uuid,
        name: known?.name ?? uuid.split('.').pop() ?? uuid,
        img: itemImageUrl(props.ctx, known?.img, 'spell'),
      };
    })
    .sort((a, b) => a.rank - b.rank),
);
const setSpells = (list: readonly { rank: number; uuid: string }[]): void =>
  emit('patch-system', {
    spells: Object.fromEntries(list.map(({ rank, uuid }) => [String(rank), uuid])),
  });
/** Another spell of that rank gives way, as it does when one is dropped. */
const putSpell = (rank: number, uuid: string, from = rank): void =>
  setSpells([
    ...spellRefs.value.filter((it) => it.rank !== rank && it.rank !== from),
    { rank, uuid },
  ]);

const { over, dropping } = useFormDrop(props.ctx, (item, uuid) => {
  if (item.type !== 'spell') return false;
  if (isCantripSpell(item) || isFocusSpell(item) || isRitual(item)) {
    refuseDrop(t('pf2e.itemSheet.deity.spellRefused'));
  } else {
    putSpell(spellBaseRank(item), uuid);
  }
  return true;
});
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-deity" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
      <div class="pf2e-grid-2">
        <DuiSelect
          :model-value="text(sys.category) || 'deity'"
          :options="categories"
          :label="t('pf2e.item.category')"
          :title="t('pf2e.itemSheet.deity.categoryHint')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-deity-category"
          @update:model-value="emit('patch-system', { category: $event })"
        />
        <DuiSelect
          :model-value="sanctification"
          :options="sanctifications"
          :label="t('pf2e.itemSheet.deity.sanctification')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-item-sanctification"
          @update:model-value="setSanctification"
        />
      </div>
      <Pf2eTagField
        :values="strings(sys.attribute)"
        :options="attributes"
        :label="t('pf2e.itemSheet.deity.attribute')"
        :hint="t('pf2e.itemSheet.deity.attributeHint')"
        :placeholder="t('pf2e.itemSheet.addAttribute')"
        :editable="ctx.editable"
        :locale="locale"
        :max="2"
        named
        test-id="pf2e-item-divine-attribute"
        @change="emit('patch-system', { attribute: $event })"
      />
      <Pf2eTagField
        :values="strings(sys.skills)"
        :options="skills"
        :label="t('pf2e.itemSheet.deity.skill')"
        :hint="t('pf2e.itemSheet.deity.skillHint')"
        :placeholder="t('pf2e.itemSheet.addSkill')"
        :editable="ctx.editable"
        :locale="locale"
        :max="2"
        named
        test-id="pf2e-item-divine-skill"
        @change="emit('patch-system', { skills: $event })"
      />
      <Pf2eTagField
        :values="strings(sys.favoredWeapons)"
        :options="weapons"
        :label="t('pf2e.itemSheet.deity.weapons')"
        :hint="t('pf2e.itemSheet.deity.weaponsHint')"
        :placeholder="t('pf2e.itemSheet.addWeapon')"
        :editable="ctx.editable"
        :locale="locale"
        :max="2"
        named
        test-id="pf2e-item-favored-weapons"
        @change="emit('patch-system', { favoredWeapons: $event })"
      />
    </div>

    <div class="pf2e-card" :class="{ over }">
      <div class="pf2e-card-head">{{ t('pf2e.itemSheet.deity.spellcasting') }}</div>
      <Pf2eTagField
        :values="strings(sys.domains)"
        :options="domainNames"
        :label="t('pf2e.itemSheet.deity.domains')"
        :placeholder="t('pf2e.itemSheet.addDomain')"
        :editable="ctx.editable"
        :locale="locale"
        :max="6"
        named
        test-id="pf2e-item-domains"
        @change="emit('patch-system', { domains: $event })"
      />
      <Pf2eTagField
        :values="strings(sys.alternateDomains)"
        :options="domainNames"
        :label="t('pf2e.itemSheet.deity.alternateDomains')"
        :hint="t('pf2e.itemSheet.deity.alternateDomainsHint')"
        :placeholder="t('pf2e.itemSheet.addDomain')"
        :editable="ctx.editable"
        :locale="locale"
        :max="6"
        named
        test-id="pf2e-item-alternate-domains"
        @change="emit('patch-system', { alternateDomains: $event })"
      />
      <div class="pf2e-row" data-testid="pf2e-item-font">
        <span class="pf2e-muted">{{ t('pf2e.itemSheet.deity.font') }}</span>
        <DuiCheckbox
          v-for="font in FONTS"
          :key="font"
          :model-value="fonts.includes(font)"
          :label="t(`pf2e.itemSheet.deity.fonts.${font}`)"
          :disabled="!ctx.editable"
          :data-font="font"
          @update:model-value="setFont(font, $event)"
        />
      </div>
      <section data-testid="pf2e-item-cleric-spells">
        <span class="pf2e-row pf2e-muted">
          {{ t('pf2e.itemSheet.deity.spells') }}
          <Pf2eInfo :text="t('pf2e.itemSheet.deity.spellsHint')" />
        </span>
        <div v-for="spell in spells" :key="spell.rank" class="line" :data-rank="spell.rank">
          <img :src="spell.img" alt="" class="pf2e-entity-icon" loading="lazy" />
          <button
            type="button"
            class="pf2e-link-btn name"
            :disabled="!ctx.viewItem"
            :title="t('pf2e.itemSheet.openItem', { name: spell.name })"
            @click="ctx.viewItem?.(spell.uuid)"
          >
            {{ spell.name }}
          </button>
          <span v-if="isOfWorld(spell.uuid)" :title="t('pf2e.itemSheet.kitWorldItem')">
            <DuiIcon name="globe" :size="14" />
          </span>
          <DuiNumberField
            :model-value="spell.rank"
            :label="t('pf2e.itemSheet.spell.rank')"
            :disabled="!ctx.editable"
            :min="1"
            :max="10"
            inline
            size="sm"
            @update:model-value="
              $event !== null && $event !== spell.rank && putSpell($event, spell.uuid, spell.rank)
            "
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.itemSheet.removeTag', { name: spell.name })"
            @click="setSpells(spellRefs.filter((it) => it.rank !== spell.rank))"
          />
        </div>
        <span v-if="spells.length === 0" class="pf2e-muted">
          {{ t(ctx.editable ? 'pf2e.itemSheet.deity.dropSpell' : 'pf2e.itemSheet.none') }}
        </span>
      </section>
    </div>
  </div>
</template>

<style scoped>
.over {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}

section {
  display: grid;
  gap: 4px;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name {
  flex: 1;
  min-width: 0;
  padding: 0;
  overflow-wrap: anywhere;
  text-align: left;
  color: inherit;
  font: inherit;
  background: none;
  border: 0;
}
</style>
