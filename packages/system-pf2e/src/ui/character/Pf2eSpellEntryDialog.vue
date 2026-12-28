<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiDialog, useI18n } from '@delve/ui';
import { preparePf2eActor, type CharacterDerivedData } from '../../actors/index.js';
import { MAGIC_TRADITION_LABELS } from '../../constants/index.js';
import { withItemSystem } from '../../hud/shared.js';
import { createPf2eItem } from '../../schemas/index.js';
import { formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eSpellEntryForm from './Pf2eSpellEntryForm.vue';
import { entrySettings, type EntrySettings } from './spellSheet.js';

/** Settings of a new or an existing spellcasting entry (`SpellcastingEntryDialog` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  /** Class DCs of a character; a creature has numbers of its own instead of a proficiency. */
  derived?: Pick<CharacterDerivedData, 'classDCs'>;
  /** `null` = a new entry. */
  entry: ItemDocument | null;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const isCreature = props.derived === undefined;
const draft = ref<EntrySettings>(entrySettings(props.entry));

const system = computed(() => {
  const { validItems, ...rest } = draft.value;
  const isItems = rest.preparedType === 'items';
  return {
    ...rest,
    flexible: rest.preparedType === 'prepared' && rest.flexible,
    ...(isItems ? { validItems } : {}),
  };
});

/** The entry as it would be with these settings. */
function build(): ItemDocument {
  if (props.entry) return withItemSystem(props.entry, system.value);
  const type = t(`pf2e.character.castingTypes.${draft.value.preparedType}`);
  const own = draft.value.tradition;
  const tradition = own && MAGIC_TRADITION_LABELS[own][props.locale];
  const name = tradition
    ? t('pf2e.spellbook.entryNameOf', { tradition, type: type.toLocaleLowerCase() })
    : type;
  const numbers = isCreature ? { spellDC: 0, spellAttack: 0 } : {};
  return createPf2eItem('spellcastingEntry', name, { ...system.value, ...numbers } as never);
}

const preview = computed(() => {
  const raw = isCreature ? null : props.ctx.getRawDocument();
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
      <Pf2eSpellEntryForm
        :settings="draft"
        :class-d-cs="derived?.classDCs ?? null"
        :is-new="entry === null"
        editable
        :locale="locale"
        @change="draft = { ...draft, ...$event }"
      />
      <p v-if="!isCreature" class="preview" data-testid="pf2e-entry-preview">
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

.preview {
  display: flex;
  justify-content: space-between;
  margin: 4px 0 0;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}
</style>
