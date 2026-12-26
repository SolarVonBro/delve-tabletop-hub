<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiSegmented, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { RollOptionToggleEntry } from '../../rules/elements/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { looseSpellsOf, RITUALS_ID, spellCollectionsOf, spellItemsOf } from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eRollToggles from './Pf2eRollToggles.vue';
import Pf2eSpellEntry from './Pf2eSpellEntry.vue';
import Pf2eSpellEntryDialog from './Pf2eSpellEntryDialog.vue';
import Pf2eRituals from './Pf2eRituals.vue';
import Pf2eSpellItem from './Pf2eSpellItem.vue';
import Pf2eSpellRow from './Pf2eSpellRow.vue';
import { ritualsOf } from './spellSheet.js';

/** Known spells, rituals and activations (`tabs/spellcasting.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'roll-report': [report: RollInspectionReport, label: string, kind: 'check', ev?: MouseEvent];
  'drag-item': [
    ev: DragEvent,
    item: ItemDocument,
    actionKind: 'spell' | 'item',
    extra?: Record<string, unknown>,
  ];
  'drag-card': [ev: DragEvent, card: { id: string; name: string; img?: string }];
}>();
const { t } = useI18n();

type Part = 'known' | 'rituals' | 'activations';
const part = ref<Part>('known');
const parts = computed(() =>
  (['known', 'rituals', 'activations'] as const).map((value) => ({
    value,
    label: t(`pf2e.spellbook.parts.${value}`),
  })),
);

const collections = computed(() => spellCollectionsOf(props.actor, props.locale));
const entries = computed(() => collections.value.filter((it) => it.id !== RITUALS_ID));
const rituals = computed(() =>
  ritualsOf(collections.value, props.derived.level, t('pf2e.spellbook.parts.rituals')),
);
const items = computed(() => spellItemsOf(props.actor, props.locale));
const loose = computed(() => looseSpellsOf(props.actor));

/** `undefined` = the dialog is closed, `null` = a new entry. */
const edited = ref<ItemDocument | null | undefined>(undefined);
const dragToggle = (ev: DragEvent, toggle: RollOptionToggleEntry): void =>
  emit('drag-card', ev, {
    id: `roll-option-${toggle.option}`,
    name: toggle.text[props.locale],
    img: props.actor.items.find((it) => it.id === toggle.itemId)?.img ?? undefined,
  });
</script>

<template>
  <div class="pf2e-scroll">
    <DuiSegmented
      v-model="part"
      class="parts"
      :options="parts"
      :label="t('pf2e.character.spells')"
      size="sm"
      data-testid="pf2e-spell-parts"
    />
    <Pf2eRollToggles
      :ctx="ctx"
      :actor="actor"
      :locale="locale"
      placement="spellcasting"
      @drag="dragToggle"
    />

    <template v-if="part === 'known'">
      <Pf2eSpellEntry
        v-for="entry in entries"
        :key="entry.id"
        :ctx="ctx"
        :actor="actor"
        :derived="derived"
        :entry="entry"
        :locale="locale"
        @drag="(ev, item, extra) => emit('drag-item', ev, item, 'spell', extra)"
        @edit="edited = $event"
        @attack="(report, label, ev) => emit('roll-report', report, label, 'check', ev)"
      />
      <p v-if="entries.length === 0" class="pf2e-muted none">{{ t('pf2e.spellbook.noEntries') }}</p>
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

      <section v-if="loose.length > 0" class="pf2e-card" data-testid="pf2e-loose-spells">
        <div class="pf2e-card-head">{{ t('pf2e.spellbook.loose') }}</div>
        <p class="pf2e-muted none">{{ t('pf2e.spellbook.looseHint') }}</p>
        <ul class="list">
          <Pf2eSpellRow
            v-for="spell in loose"
            :key="spell.id"
            :ctx="ctx"
            :active="{
              spell,
              castRank: Number(spell.system.rank ?? 1),
              expended: false,
              uses: null,
              signature: false,
              virtual: false,
            }"
            kind="free"
            :locale="locale"
            :cast-action="null"
            @drag="(ev, it) => emit('drag-item', ev, it, 'spell')"
          />
        </ul>
      </section>
    </template>

    <Pf2eRituals
      v-else-if="part === 'rituals'"
      :ctx="ctx"
      :actor="actor"
      :rituals="rituals"
      :locale="locale"
      @drag="(ev, spell) => emit('drag-item', ev, spell, 'spell')"
    />

    <template v-else>
      <Pf2eSpellItem
        v-for="view in items"
        :key="view.item.id"
        :ctx="ctx"
        :view="view"
        :locale="locale"
        @drag="(ev, item) => emit('drag-item', ev, item, 'item')"
      />
      <p v-if="items.length === 0" class="pf2e-muted none" data-testid="pf2e-no-activations">
        {{ t('pf2e.spellbook.noActivations') }}
      </p>
    </template>

    <Pf2eSpellEntryDialog
      v-if="edited !== undefined"
      :ctx="ctx"
      :derived="derived"
      :entry="edited"
      :locale="locale"
      @close="edited = undefined"
    />
  </div>
</template>

<style scoped>
.parts,
.add {
  align-self: flex-start;
}

.none {
  margin: 0;
  padding: 4px 8px;
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.pf2e-card {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 66px 146px;
}
</style>
