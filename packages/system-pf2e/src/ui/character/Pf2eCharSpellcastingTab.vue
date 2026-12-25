<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIconButton, DuiSegmented, vTooltip, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import { publicImgOf } from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { RollOptionToggleEntry } from '../../rules/elements/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import {
  looseSpellsOf,
  RITUALS_ID,
  spellCollectionsOf,
  spellItemsOf,
  type SpellCollection,
  type SpellItemView,
} from '../../spells/index.js';
import { formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eRollToggles from './Pf2eRollToggles.vue';
import Pf2eSpellEntry from './Pf2eSpellEntry.vue';
import Pf2eSpellEntryDialog from './Pf2eSpellEntryDialog.vue';
import Pf2eSpellGroup from './Pf2eSpellGroup.vue';
import Pf2eSpellRow from './Pf2eSpellRow.vue';
import { browseSpells, createSpell, dropOnEntry } from './spellSheet.js';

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
const rituals = computed<SpellCollection>(
  () =>
    collections.value.find((it) => it.id === RITUALS_ID) ?? {
      item: null,
      id: RITUALS_ID,
      name: t('pf2e.spellbook.parts.rituals'),
      kind: 'ritual',
      flexible: false,
      dc: null,
      attack: null,
      spells: [],
      showSlotless: false,
      highestRank: Math.max(1, Math.ceil(props.derived.level / 2)),
      groups: [],
      flexibleAvailable: null,
    },
);
const items = computed(() => spellItemsOf(props.actor, props.locale));
const loose = computed(() => looseSpellsOf(props.actor));

/** `undefined` = the dialog is closed, `null` = a new entry. */
const edited = ref<ItemDocument | null | undefined>(undefined);
const act = (action: string): void => actOnSheet(props.ctx, action);

const groupName = (id: string | number): string =>
  id === 'cantrips' ? t('pf2e.spellbook.cantrips') : t('pf2e.spellbook.rank', { n: id });
const castAction = ({ item, kind }: SpellItemView, spell: ItemDocument): string =>
  kind === 'staff' ? `cast-staff:${item.id}:${spell.id}` : `cast-item:${item.id}`;
const iconOf = (item: ItemDocument): string => {
  const src = resolvePf2eIcon(publicImgOf(item), item.type);
  return props.ctx.imageUrl?.(src) ?? src;
};

const dragToggle = (ev: DragEvent, toggle: RollOptionToggleEntry): void =>
  emit('drag-card', ev, {
    id: `roll-option-${toggle.option}`,
    name: toggle.text[props.locale],
    img: props.actor.items.find((it) => it.id === toggle.itemId)?.img ?? undefined,
  });

const dropOnRituals = (ev: DragEvent): void =>
  dropOnEntry(props.ctx, props.actor, ev, { entry: rituals.value, rank: null });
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

    <section
      v-else-if="part === 'rituals'"
      class="pf2e-card"
      data-testid="pf2e-rituals"
      @dragover.prevent
      @drop.prevent.stop="dropOnRituals"
    >
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.spellbook.parts.rituals') }}</span>
        <span v-if="ctx.editable" class="buttons">
          <DuiIconButton
            icon="plus"
            size="sm"
            :label="t('pf2e.spellbook.createRitual')"
            data-testid="pf2e-create-ritual"
            @click="createSpell(ctx, rituals, 1, t('pf2e.spellbook.newRitual'))"
          />
          <DuiIconButton
            icon="search"
            size="sm"
            :label="t('pf2e.spellbook.browseRituals')"
            data-testid="pf2e-browse-rituals"
            @click="browseSpells(ctx, rituals, rituals.highestRank)"
          />
        </span>
      </div>
      <div class="groups">
        <Pf2eSpellGroup
          v-for="group in rituals.groups"
          :key="group.id"
          :ctx="ctx"
          :actor="actor"
          :entry="rituals"
          :group="group"
          :locale="locale"
          @drag="(ev, spell) => emit('drag-item', ev, spell, 'spell')"
        />
      </div>
      <p v-if="rituals.groups.length === 0" class="pf2e-muted none">
        {{ t('pf2e.spellbook.noRituals') }}
      </p>
    </section>

    <template v-else>
      <section
        v-for="view in items"
        :key="view.item.id"
        class="pf2e-card"
        data-testid="pf2e-spell-item"
        :data-item-id="view.item.id"
      >
        <div class="pf2e-card-head">
          <span
            class="item"
            draggable="true"
            @dragstart.stop="emit('drag-item', $event, view.item, 'item')"
          >
            <img :src="iconOf(view.item)" alt="" class="pf2e-entity-icon" />
            {{ view.item.name }}
          </span>
          <span class="buttons numbers">
            <span v-if="view.entry && view.entry.dc !== null">
              {{ `${t('pf2e.spellbook.dc')} ${view.entry.dc}` }}
            </span>
            <span v-if="view.entry && view.entry.attack !== null">
              {{ `${t('pf2e.spellbook.attack')} ${formatSigned(view.entry.attack)}` }}
            </span>
          </span>
        </div>
        <div v-if="view.charges" class="charges" data-testid="pf2e-item-charges">
          <span>{{
            t(view.kind === 'staff' ? 'pf2e.spellbook.charges' : 'pf2e.spellbook.wandUses')
          }}</span>
          <template v-if="view.kind === 'staff' && ctx.editable">
            <DuiIconButton
              icon="minus"
              size="sm"
              :label="t('pf2e.spellbook.spendCharge')"
              :disabled="view.charges.value === 0"
              @click="act(`adjust-staff:${view.item.id}:-1`)"
            />
            <strong>{{ `${view.charges.value} / ${view.charges.max}` }}</strong>
            <DuiIconButton
              icon="plus"
              size="sm"
              :label="t('pf2e.spellbook.addCharge')"
              @click="act(`adjust-staff:${view.item.id}:1`)"
            />
            <button
              v-tooltip="t('pf2e.spellbook.prepareStaffHint')"
              type="button"
              class="pf2e-roll-btn"
              data-testid="pf2e-prepare-staff"
              @click="act(`prepare-staff:${view.item.id}`)"
            >
              {{ t('pf2e.spellbook.prepareStaff') }}
            </button>
          </template>
          <strong v-else>{{ `${view.charges.value} / ${view.charges.max}` }}</strong>
        </div>
        <div class="groups">
          <div v-for="group in view.groups" :key="group.id">
            <div class="group-head">{{ groupName(group.id) }}</div>
            <ul class="list">
              <template v-for="it in group.active" :key="it?.spell.id">
                <Pf2eSpellRow
                  v-if="it"
                  :ctx="ctx"
                  :active="it"
                  kind="free"
                  :locale="locale"
                  :cast-action="castAction(view, it.spell)"
                  :draw-action="view.mustDraw ? `set-carry:${view.item.id}:held` : null"
                  @drag="(ev) => emit('drag-item', ev, view.item, 'item')"
                />
              </template>
            </ul>
          </div>
        </div>
      </section>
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

.buttons {
  display: flex;
  gap: 2px;
}

.numbers {
  gap: 10px;
  color: var(--dui-text-secondary);
  font-family: var(--dui-font-ui);
  font-size: 0.8rem;
}

.item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.charges {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.82rem;
}

.group-head {
  padding: 4px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  font-size: 0.82rem;
  font-weight: 600;
}

.pf2e-card {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 66px 146px;
  --pf2e-spell-head-columns: minmax(0, 1fr) 76px 66px 146px;
}
</style>
