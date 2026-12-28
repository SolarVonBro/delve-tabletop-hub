<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, useI18n } from '@delve/ui';
import type { NpcDerivedData, NpcSpellcasting } from '../../actors/index.js';
import { withItemSystem } from '../../hud/shared.js';
import type { RollOptionToggleEntry } from '../../rules/elements/index.js';
import type { NpcSystemData } from '../../schemas/index.js';
import {
  RITUALS_ID,
  spellCollectionsOf,
  spellItemsOf,
  type SpellCollection,
} from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eRituals from '../character/Pf2eRituals.vue';
import Pf2eRollToggles from '../character/Pf2eRollToggles.vue';
import Pf2eSpellEntry from '../character/Pf2eSpellEntry.vue';
import Pf2eSpellEntryDialog from '../character/Pf2eSpellEntryDialog.vue';
import Pf2eSpellItem from '../character/Pf2eSpellItem.vue';
import { ritualsOf } from '../character/spellSheet.js';
import Pf2eStatField from './Pf2eStatField.vue';

/** Spells, scrolls and wands, and rituals in one list (`npc/tabs/spells.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  derived: NpcDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-attributes': [patch: Record<string, unknown>];
  /** Attack of an entry. */
  attack: [entryId: string, ev: MouseEvent];
  'drag-item': [
    ev: DragEvent,
    item: ItemDocument,
    actionKind: 'spell' | 'item',
    extra?: Record<string, unknown>,
  ];
  'drag-card': [ev: DragEvent, card: { id: string; name: string; img?: string }];
}>();
const { t } = useI18n();

const collections = computed(() => spellCollectionsOf(props.actor, props.locale));
const entries = computed(() => collections.value.filter((it) => it.id !== RITUALS_ID));
const rituals = computed(() =>
  ritualsOf(collections.value, props.derived.effectiveLevel, t('pf2e.spellbook.parts.rituals')),
);
const items = computed(() => spellItemsOf(props.actor, props.locale));
const ritualDC = computed(() => props.rawSys.attributes.ritualDC);

/** `undefined` = the dialog is closed, `null` = a new entry. */
const edited = ref<ItemDocument | null | undefined>(undefined);

type Field = 'spellDC' | 'spellAttack';
const statsOf = (entry: SpellCollection): NpcSpellcasting | undefined =>
  props.derived.spellcasting.find((it) => it.entryId === entry.id);
/** An entry without numbers of its own uses those of the creature. */
const baseOf = ({ item }: SpellCollection, field: Field): number | null =>
  (item?.system[field] as number | null | undefined) ?? props.rawSys.attributes[field];

function change({ id }: SpellCollection, field: Field, value: number | null): void {
  const item = props.ctx.getRawDocument()?.items.find((it) => it.id === id);
  if (!item) emit('patch-attributes', { [field]: value });
  else
    props.ctx.updateEmbeddedItem(id, { system: withItemSystem(item, { [field]: value }).system });
}

const dragToggle = (ev: DragEvent, toggle: RollOptionToggleEntry): void =>
  emit('drag-card', ev, {
    id: `roll-option-${toggle.option}`,
    name: toggle.text[props.locale],
    img: props.actor.items.find((it) => it.id === toggle.itemId)?.img ?? undefined,
  });
</script>

<template>
  <div class="pf2e-scroll">
    <Pf2eRollToggles
      :ctx="ctx"
      :actor="actor"
      :locale="locale"
      placement="spellcasting"
      @drag="dragToggle"
    />

    <Pf2eSpellEntry
      v-for="entry in entries"
      :key="entry.id"
      :ctx="ctx"
      :actor="actor"
      :entry="entry"
      :locale="locale"
      @drag="(ev, item, extra) => emit('drag-item', ev, item, 'spell', extra)"
      @edit="edited = $event"
    >
      <template #stats>
        <div v-if="statsOf(entry) || ctx.editable" class="stats">
          <label class="number">
            {{ t('pf2e.character.spellDc') }}
            <Pf2eStatField
              :value="statsOf(entry)?.spellDC.totalModifier ?? null"
              :base="baseOf(entry, 'spellDC')"
              :label="t('pf2e.character.spellDc')"
              :nullable="entry.item === null"
              :disabled="!ctx.editable"
              data-testid="pf2e-npc-entry-spellDC"
              @change="change(entry, 'spellDC', $event)"
            />
          </label>
          <span class="number">
            <button
              type="button"
              class="pf2e-link-btn"
              :disabled="!statsOf(entry) || ctx.isCompendiumPreview"
              data-testid="pf2e-npc-spell-attack"
              @click="emit('attack', entry.id, $event)"
            >
              {{ t('pf2e.character.spellAttack') }}
            </button>
            <Pf2eStatField
              :value="statsOf(entry)?.spellAttack.totalModifier ?? null"
              :base="baseOf(entry, 'spellAttack')"
              :label="t('pf2e.character.spellAttack')"
              signed
              :nullable="entry.item === null"
              :disabled="!ctx.editable"
              data-testid="pf2e-npc-entry-spellAttack"
              @change="change(entry, 'spellAttack', $event)"
            />
          </span>
        </div>
      </template>
    </Pf2eSpellEntry>

    <Pf2eSpellItem
      v-for="view in items"
      :key="view.item.id"
      :ctx="ctx"
      :view="view"
      :locale="locale"
      @drag="(ev, item) => emit('drag-item', ev, item, 'item')"
    />

    <Pf2eRituals
      v-if="rituals.spells.length > 0 || ritualDC !== null"
      :ctx="ctx"
      :actor="actor"
      :rituals="rituals"
      :locale="locale"
      @drag="(ev, spell) => emit('drag-item', ev, spell, 'spell')"
    >
      <template #stats>
        <label v-if="ctx.editable || ritualDC !== null" class="number">
          {{ t('pf2e.npc.ritualDc') }}
          <Pf2eStatField
            :value="ritualDC"
            :base="ritualDC"
            :label="t('pf2e.npc.ritualDc')"
            nullable
            :min="0"
            :disabled="!ctx.editable"
            data-testid="pf2e-npc-ritual-dc"
            @change="emit('patch-attributes', { ritualDC: $event })"
          />
        </label>
      </template>
    </Pf2eRituals>

    <p
      v-if="collections.length === 0 && items.length === 0"
      class="pf2e-muted none"
      data-testid="pf2e-npc-no-spells"
    >
      {{ t('pf2e.spellbook.noEntries') }}
    </p>
    <DuiButton
      v-if="ctx.editable"
      class="add"
      variant="ghost"
      icon="plus"
      size="sm"
      data-testid="pf2e-add-entry"
      @click="edited = null"
    >
      {{ t('pf2e.spellbook.addEntry') }}
    </DuiButton>

    <Pf2eSpellEntryDialog
      v-if="edited !== undefined"
      :ctx="ctx"
      :entry="edited"
      :locale="locale"
      @close="edited = undefined"
    />
  </div>
</template>

<style scoped>
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
}

.number {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dui-text-secondary);
  font-family: var(--dui-font-ui);
  font-size: 0.82rem;
  font-weight: 400;
}

.none {
  margin: 0;
  padding: 4px 8px;
}

.add {
  align-self: flex-start;
}
</style>
