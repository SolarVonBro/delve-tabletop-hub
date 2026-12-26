<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIcon, DuiIconButton, confirmDialog, vTooltip, useI18n } from '@delve/ui';
import type { CharacterDerivedData } from '../../actors/index.js';
import { focusPoolOf, isItemsEntry, type SpellCollection } from '../../spells/index.js';
import {
  formatBreakdownTooltip,
  formatSigned,
  getProficiencyLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2ePips from './Pf2ePips.vue';
import Pf2eSpellGroup from './Pf2eSpellGroup.vue';
import { browseSpells, dropOnEntry, openPreparation } from './spellSheet.js';

/** A spellcasting entry of a creature (`spellcasting.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  /** Statistics of a character; a creature shows its numbers in the `stats` slot. */
  derived?: Pick<CharacterDerivedData, 'spellcasting'>;
  entry: SpellCollection;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  drag: [ev: DragEvent, item: ItemDocument, extra?: Record<string, unknown>];
  edit: [entry: ItemDocument];
  attack: [report: RollInspectionReport, label: string, ev: MouseEvent];
}>();
const { t } = useI18n();

const item = computed(() => props.entry.item);
const isFocus = computed(() => props.entry.kind === 'focus');
const statistic = computed(() =>
  props.derived?.spellcasting.find((it) => it.entryId === props.entry.id),
);
const tradition = computed(() =>
  props.locale === 'ru' ? statistic.value?.traditionLabelRu : statistic.value?.traditionLabelEn,
);
const pool = computed(() => focusPoolOf(props.actor));

function rename(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const name = input.value.trim();
  const raw = props.ctx.getRawDocument();
  if (!props.ctx.editable || !name || name === item.value?.name || !raw) {
    input.value = props.entry.name;
    return;
  }
  props.ctx.updateDocument({
    items: raw.items.map((it) => (it.id === props.entry.id ? { ...it, name } : it)),
  });
}

async function remove(): Promise<void> {
  const agreed = await confirmDialog({
    title: t('pf2e.spellbook.deleteEntryTitle'),
    message: t('pf2e.spellbook.deleteEntryText', { name: props.entry.name }),
    confirmLabel: t('pf2e.common.delete'),
    danger: true,
  });
  if (agreed && props.ctx.editable) props.ctx.deleteEmbeddedItem(props.entry.id);
}

const drop = (ev: DragEvent): void =>
  dropOnEntry(props.ctx, props.actor, ev, { entry: props.entry, rank: null });
</script>

<template>
  <section
    class="pf2e-card"
    data-testid="pf2e-spell-entry"
    :data-item-id="entry.id"
    @dragover.prevent
    @drop.prevent.stop="drop"
  >
    <header v-if="item" class="top">
      <span
        v-if="ctx.editable"
        v-tooltip="t('pf2e.spellbook.dragEntry')"
        class="grip"
        draggable="true"
        data-testid="pf2e-entry-grip"
        @dragstart.stop="emit('drag', $event, item)"
      >
        <DuiIcon name="grip-vertical" :size="15" />
      </span>
      <input
        class="name"
        type="text"
        :value="entry.name"
        :readonly="!ctx.editable"
        :aria-label="t('pf2e.spellbook.entryName')"
        data-testid="pf2e-entry-name"
        @change="rename"
      />
      <span v-if="ctx.editable" class="controls">
        <DuiIconButton
          v-if="isFocus"
          icon="search"
          size="sm"
          :label="t('pf2e.spellbook.browseSpells')"
          data-testid="pf2e-browse-spells"
          @click="browseSpells(ctx, entry, entry.highestRank)"
        />
        <DuiIconButton
          v-else-if="!isItemsEntry(item)"
          :icon="entry.showSlotless ? 'eye' : 'eye-off'"
          size="sm"
          :label="
            t(entry.showSlotless ? 'pf2e.spellbook.hideSlotless' : 'pf2e.spellbook.showSlotless')
          "
          data-testid="pf2e-toggle-slotless"
          @click="actOnSheet(ctx, `toggle-slotless:${entry.id}`)"
        />
        <DuiIconButton
          icon="pencil"
          size="sm"
          :label="t('pf2e.spellbook.editEntry')"
          data-testid="pf2e-edit-entry"
          @click="emit('edit', item)"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          data-testid="pf2e-delete-entry"
          @click="remove"
        />
      </span>
    </header>
    <header v-else class="top name">{{ entry.name }}</header>
    <slot name="stats" />
    <div v-if="item && statistic" class="stats">
      <span
        v-tooltip="formatBreakdownTooltip(statistic.spellDC, locale)"
        class="stat"
        data-testid="pf2e-entry-dc"
      >
        {{ t('pf2e.spellbook.dc') }}
        <strong>{{ statistic.spellDC.totalModifier }}</strong>
      </span>
      <button
        v-tooltip="formatBreakdownTooltip(statistic.spellAttack, locale)"
        type="button"
        class="pf2e-roll-btn attack"
        data-testid="pf2e-entry-attack"
        @click="
          emit(
            'attack',
            statistic.spellAttack,
            `${entry.name}: ${t('pf2e.character.spellAttack')}`,
            $event,
          )
        "
      >
        <DuiIcon name="dices" :size="14" />
        {{ t('pf2e.character.spellAttack') }}
        <strong>{{ formatSigned(statistic.spellAttack.totalModifier) }}</strong>
      </button>
      <Pf2ePips
        v-if="isFocus"
        :label="t('pf2e.spellbook.focusPoints')"
        :value="pool.value"
        :max="pool.max"
        icon="zap"
        :hint="pool.max === 0 ? t('pf2e.spellbook.noFocus') : undefined"
        :disabled="!ctx.editable || pool.max === 0"
        data-testid="pf2e-focus-pool"
        @step="actOnSheet(ctx, $event > 0 ? 'inc-focus' : 'dec-focus')"
      />
      <span class="tradition">
        {{ tradition }}
        <span class="rank" :data-rank="statistic.proficiencyRank">
          {{ getProficiencyLabel(statistic.proficiencyRank, locale) }}
        </span>
      </span>
    </div>
    <DuiButton
      v-if="item && entry.kind === 'prepared' && ctx.toggleActorPanel"
      class="prepare"
      size="sm"
      icon="book-open"
      data-testid="pf2e-open-preparation"
      @click="openPreparation(ctx, entry.id)"
    >
      {{ t('pf2e.spellbook.prepare') }}
      <template v-if="entry.flexibleAvailable">
        {{ `(${entry.flexibleAvailable.value} / ${entry.flexibleAvailable.max})` }}
      </template>
    </DuiButton>
    <div class="groups" :class="{ innate: entry.kind === 'innate' }">
      <Pf2eSpellGroup
        v-for="group in entry.groups"
        :key="group.id"
        :ctx="ctx"
        :actor="actor"
        :entry="entry"
        :group="group"
        :locale="locale"
        @drag="(ev, spell, extra) => emit('drag', ev, spell, extra)"
      />
      <p v-if="entry.groups.length === 0" class="pf2e-muted none">
        {{ t(item && isItemsEntry(item) ? 'pf2e.spellbook.forItems' : 'pf2e.spellbook.dropHere') }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.top,
.stats,
.controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.grip {
  display: inline-flex;
  color: var(--dui-text-muted);
  cursor: grab;
}

.name {
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.02rem;
  font-weight: 700;
}

.name:hover:not(:read-only) {
  border-color: var(--dui-border);
}

.name:focus:not(:read-only) {
  border-color: var(--dui-accent);
  background: var(--dui-sunken);
  outline: none;
}

.stats {
  flex-wrap: wrap;
  gap: 6px 12px;
}

.stat {
  color: var(--dui-text-secondary);
  font-size: 0.82rem;
}

.stat strong {
  color: var(--dui-text);
  font-size: 1rem;
}

.attack {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.tradition {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  font-size: 0.8rem;
}

.rank {
  padding: 1px 7px;
  border: 1px solid var(--dui-border);
  border-radius: 999px;
  color: var(--dui-text-secondary);
  font-size: 0.72rem;
}

.rank[data-rank='2'],
.rank[data-rank='3'],
.rank[data-rank='4'] {
  border-color: var(--dui-border-brass-strong);
  color: var(--dui-accent);
}

.prepare {
  align-self: center;
}

.groups {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 66px 146px;
  --pf2e-spell-head-columns: minmax(0, 1fr) 76px 66px 146px;
}

.groups.innate {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 88px 134px;
  --pf2e-spell-head-columns: minmax(0, 1fr) 76px 88px 134px;
}

.none {
  margin: 0;
  padding: 4px 8px;
}
</style>
