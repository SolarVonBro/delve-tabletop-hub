<script setup lang="ts">
import { computed, reactive } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiDialog, DuiSelect, DuiSwitch, useI18n, type SelectOption } from '@delve/ui';
import { preparePf2eActor, type CharacterDerivedData } from '../../actors/index.js';
import {
  MAGIC_TRADITION_LABELS,
  type AttributeSlug,
  type MagicTradition,
  type SpellcastingType,
} from '../../constants/index.js';
import { num, sysOf, text, withItemSystem } from '../../hud/shared.js';
import { createPf2eItem } from '../../schemas/index.js';
import { entryKind, isFlexibleEntry, MAX_RANK } from '../../spells/index.js';
import {
  formatSigned,
  getAttributeOptions,
  getTraditionOptions,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

/** Settings of a new or an existing spellcasting entry (`SpellcastingEntryDialog` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  derived: CharacterDerivedData;
  /** `null` = a new entry. */
  entry: ItemDocument | null;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const stored = props.entry ? sysOf(props.entry) : {};
const draft = reactive({
  type: (props.entry ? entryKind(props.entry) : 'innate') as SpellcastingType,
  flexible: props.entry !== null && isFlexibleEntry(props.entry),
  statistic: text(stored.proficiencySlug),
  tradition: (text(stored.tradition) || 'arcane') as MagicTradition,
  attribute: (text(stored.attribute) || 'cha') as AttributeSlug,
  autoRank: String(num(stored.autoHeightenRank) || ''),
});

// Rituals have a tab of their own, and scrolls and wands need no entry
const TYPES = ['prepared', 'spontaneous', 'innate', 'focus'] as const;
const typeOptions = computed<SelectOption<SpellcastingType>[]>(() =>
  TYPES.map((value) => ({ value, label: t(`pf2e.character.castingTypes.${value}`) })),
);
const classDCs = computed(() => props.derived.classDCs.filter(({ rank }) => rank > 0));
const className = (dc: { labelRu: string; labelEn: string }): string =>
  props.locale === 'ru' ? dc.labelRu : dc.labelEn;
const statisticOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.proficiency.spellcasting') },
  ...classDCs.value.map((dc) => ({
    value: dc.slug,
    label: t('pf2e.spellbook.classDc', { name: className(dc) }),
  })),
]);
const rankOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.spellbook.byLevel') },
  ...Array.from({ length: MAX_RANK }, (_, i) => ({
    value: String(i + 1),
    label: t('pf2e.spellbook.rank', { n: i + 1 }),
  })),
]);
const source = computed(() => classDCs.value.find((dc) => dc.slug === draft.statistic) ?? null);

function setType(type: SpellcastingType): void {
  if (type === 'innate' && draft.type !== 'innate') draft.attribute = 'cha';
  draft.type = type;
}

const system = computed(() => ({
  preparedType: draft.type,
  flexible: draft.type === 'prepared' && draft.flexible,
  tradition: draft.tradition,
  attribute: source.value?.attribute ?? draft.attribute,
  proficiencySlug: source.value?.slug ?? '',
  autoHeightenRank: draft.autoRank ? Number(draft.autoRank) : null,
}));

/** The entry as it would be with these settings. */
function build(): ItemDocument {
  if (props.entry) return withItemSystem(props.entry, system.value);
  const type = t(`pf2e.character.castingTypes.${draft.type}`);
  const tradition = MAGIC_TRADITION_LABELS[draft.tradition][props.locale];
  const name = t('pf2e.spellbook.entryNameOf', { tradition, type: type.toLocaleLowerCase() });
  return createPf2eItem('spellcastingEntry', name, system.value as never);
}

const preview = computed(() => {
  const raw = props.ctx.getRawDocument();
  if (!raw) return '';
  const item = build();
  const items = [...raw.items.filter((it) => it.id !== item.id), item];
  const { derived } = preparePf2eActor({ ...raw, items }).system;
  const found = (derived as CharacterDerivedData).spellcasting.find((it) => it.entryId === item.id);
  if (!found) return '';
  return t('pf2e.spellbook.previewValue', {
    attack: formatSigned(found.spellAttack.totalModifier),
    dc: found.spellDC.totalModifier,
  });
});

function save(): void {
  const raw = props.ctx.getRawDocument();
  if (props.ctx.editable && raw) {
    const item = build();
    if (props.entry) {
      props.ctx.updateDocument({ items: raw.items.map((it) => (it.id === item.id ? item : it)) });
    } else {
      props.ctx.addEmbeddedItem(item);
    }
  }
  emit('close');
}
</script>

<template>
  <DuiDialog open size="compact" :title="t('pf2e.spellbook.settingsTitle')" @close="emit('close')">
    <form class="form" data-testid="pf2e-entry-dialog" @submit.prevent="save">
      <h4>{{ t('pf2e.spellbook.preparation') }}</h4>
      <DuiSelect
        :model-value="draft.type"
        :options="typeOptions"
        :label="t('pf2e.spellbook.type')"
        :disabled="entry !== null"
        inline
        data-testid="pf2e-entry-type"
        @update:model-value="setType($event)"
      />
      <DuiSwitch
        v-if="draft.type === 'prepared'"
        v-model="draft.flexible"
        :label="t('pf2e.spellbook.flexible')"
        data-testid="pf2e-entry-flexible"
      />
      <h4>{{ t('pf2e.spellbook.casting') }}</h4>
      <DuiSelect
        v-model="draft.statistic"
        :options="statisticOptions"
        :label="t('pf2e.spellbook.proficiency')"
        :hint="t('pf2e.spellbook.proficiencyHint')"
        inline
        data-testid="pf2e-entry-statistic"
      />
      <DuiSelect
        v-model="draft.tradition"
        :options="getTraditionOptions(locale)"
        :label="t('pf2e.item.tradition')"
        inline
        data-testid="pf2e-entry-tradition"
      />
      <DuiSelect
        :model-value="source?.attribute ?? draft.attribute"
        :options="getAttributeOptions(locale)"
        :label="t('pf2e.spellbook.attribute')"
        :hint="source ? t('pf2e.spellbook.attributeSetBy', { name: className(source) }) : undefined"
        :disabled="source !== null"
        inline
        data-testid="pf2e-entry-attribute"
        @update:model-value="draft.attribute = $event"
      />
      <DuiSelect
        v-model="draft.autoRank"
        :options="rankOptions"
        :label="t('pf2e.spellbook.autoRank')"
        inline
        data-testid="pf2e-entry-auto-rank"
      />
      <p class="preview" data-testid="pf2e-entry-preview">
        <span>{{ t('pf2e.spellbook.preview') }}</span>
        <strong>{{ preview }}</strong>
      </p>
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('close')">{{ t('pf2e.common.cancel') }}</DuiButton>
      <DuiButton variant="primary" data-testid="pf2e-entry-save" @click="save">
        {{ t(entry ? 'pf2e.spellbook.save' : 'pf2e.spellbook.create') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

h4 {
  margin: 4px 0 0;
  padding-bottom: 2px;
  border-bottom: 1px solid var(--dui-divider);
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 0.95rem;
}

.preview {
  display: flex;
  justify-content: space-between;
  margin: 4px 0 0;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}
</style>
