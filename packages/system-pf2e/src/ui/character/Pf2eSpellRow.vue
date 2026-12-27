<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiActionGlyph, DuiIcon, DuiIconButton, vTooltip, useI18n } from '@delve/ui';
import { resolvePf2eIcon } from '../../icons/index.js';
import { isCantripSpell, loadSpell } from '../../magic/index.js';
import type { ActiveSpell, SpellEntryKind } from '../../spells/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eSpellSummary from './Pf2eSpellSummary.vue';
import { spellDefense, spellRange, typedNumber } from './spellSheet.js';

/** A spell on the spellcasting tab (`spell-collection.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  active: ActiveSpell;
  kind: SpellEntryKind;
  locale: Pf2eLocale;
  /** What the button does; `null` = the spell cannot be cast from here. */
  castAction: string | null;
  /** Takes the scroll or the staff in hand: in place of the button while it is not. */
  drawAction?: string | null;
  /** `<entry>:<rank>:<slot>` of a prepared spell. */
  slotAction?: string | null;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, spell: ItemDocument] }>();
const { t } = useI18n();

const open = ref(false);
const spell = computed(() => props.active.spell);
const loaded = computed(() => loadSpell(spell.value, { rank: props.active.castRank }));
const img = computed(() => {
  const src = resolvePf2eIcon(spell.value.img, 'spell');
  return props.ctx.imageUrl?.(src) ?? src;
});
const cantrip = computed(() => isCantripSpell(spell.value));
const inItem = computed(() => /^cast-(?:item|staff):/.test(props.castAction ?? ''));
const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);

function setUses(field: 'value' | 'max', ev: Event): void {
  const next = typedNumber(ev, props.active.uses![field]);
  if (next !== null) act(`set-innate:${spell.value.id}:${field}:${next}`);
}
</script>

<template>
  <li
    class="spell"
    :class="{ expended: active.expended }"
    :draggable="!active.virtual"
    data-testid="pf2e-spell-row"
    :data-item-id="spell.id"
    @dragstart.stop="emit('drag', $event, spell)"
  >
    <div class="line">
      <button
        type="button"
        class="icon"
        :aria-label="`${t('pf2e.common.toChat')}: ${spell.name}`"
        :title="t('pf2e.common.toChat')"
        data-testid="pf2e-spell-chat"
        @click="act(`item-to-chat:${spell.id}:${active.castRank}`)"
      >
        <img :src="img" alt="" loading="lazy" />
      </button>
      <span class="title">
        <button
          type="button"
          class="pf2e-link-btn name"
          :aria-expanded="open"
          data-testid="pf2e-spell-name"
          @click="open = !open"
        >
          {{ spell.name }}
        </button>
        <DuiActionGlyph :cost="loaded.time" />
      </span>
      <span class="cell defense" data-testid="pf2e-spell-defense">
        {{ spellDefense(loaded, locale) }}
      </span>
      <span v-if="kind === 'innate'" class="cell uses" data-testid="pf2e-innate-uses">
        <template v-if="active.uses">
          <input
            class="pf2e-mini-num"
            type="text"
            inputmode="numeric"
            :value="active.uses.value"
            :disabled="!ctx.editable"
            :aria-label="t('pf2e.spellbook.usesLeft')"
            @change="setUses('value', $event)"
          />
          <span>/</span>
          <input
            class="pf2e-mini-num"
            type="text"
            inputmode="numeric"
            :value="active.uses.max"
            :disabled="!ctx.editable"
            :aria-label="t('pf2e.spellbook.usesMax')"
            @change="setUses('max', $event)"
          />
          <button
            v-if="ctx.editable"
            v-tooltip="t('pf2e.spellbook.resetUses')"
            type="button"
            class="mark"
            :aria-label="t('pf2e.spellbook.resetUses')"
            @click="act(`reset-innate:${spell.id}`)"
          >
            <DuiIcon name="rotate-cw" :size="13" />
          </button>
        </template>
        <template v-else>∞</template>
      </span>
      <span v-else class="cell" data-testid="pf2e-spell-range">
        {{ spellRange(loaded.range, locale) }}
      </span>
      <span class="controls">
        <button
          v-if="drawAction"
          type="button"
          class="pf2e-roll-btn"
          :disabled="!ctx.editable"
          data-testid="pf2e-draw-item"
          @click="act(drawAction, $event)"
        >
          {{ t('pf2e.spellbook.draw') }}
        </button>
        <button
          v-else-if="castAction"
          type="button"
          class="pf2e-roll-btn"
          :class="{ primary: !active.expended, blocked: !ctx.editable || active.expended }"
          :disabled="!ctx.editable"
          data-testid="pf2e-cast-spell-btn"
          @click="act(castAction, $event)"
        >
          {{ t('pf2e.character.cast') }}
        </button>
        <button
          v-if="kind === 'spontaneous' && !cantrip"
          v-tooltip="t('pf2e.spellbook.signature')"
          type="button"
          class="mark"
          :class="{ on: active.signature }"
          :aria-pressed="active.signature"
          :aria-label="t('pf2e.spellbook.signature')"
          :disabled="!ctx.editable"
          data-testid="pf2e-signature-toggle"
          @click="act(`toggle-signature:${spell.id}`)"
        >
          <DuiIcon name="sparkles" :size="15" :class="{ full: active.signature }" />
        </button>
        <template v-if="ctx.editable">
          <template v-if="slotAction">
            <DuiIconButton
              v-if="!cantrip"
              :icon="active.expended ? 'plus' : 'minus'"
              size="sm"
              :label="
                t(active.expended ? 'pf2e.spellbook.restoreSlot' : 'pf2e.spellbook.expendSlot')
              "
              data-testid="pf2e-expend-slot"
              @click="act(`toggle-slot:${slotAction}`)"
            />
            <DuiIconButton
              icon="x"
              size="sm"
              :label="t('pf2e.spellbook.unprepare')"
              data-testid="pf2e-unprepare"
              @click="act(`unprepare-spell:${slotAction}`)"
            />
          </template>
          <template v-else-if="!inItem && !active.virtual">
            <DuiIconButton
              icon="pencil"
              size="sm"
              :label="t('pf2e.character.editItem')"
              data-testid="pf2e-spell-edit"
              @click="ctx.openItemSheet(spell)"
            />
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-spell-delete"
              @click="ctx.deleteEmbeddedItem(spell.id)"
            />
          </template>
        </template>
        <DuiIconButton
          v-else-if="ctx.isCompendiumPreview && !inItem && !active.virtual"
          icon="book-open"
          size="sm"
          :label="t('pf2e.common.openSheet')"
          data-testid="pf2e-spell-open-sheet"
          @click="ctx.openItemSheet(spell)"
        />
      </span>
    </div>
    <Pf2eSpellSummary v-if="open" :ctx="ctx" :spell="spell" :loaded="loaded" :locale="locale" />
  </li>
</template>

<style scoped>
.spell {
  border-top: 1px solid var(--dui-divider);
}

.line {
  display: grid;
  grid-template-columns: var(--pf2e-spell-columns);
  align-items: center;
  gap: 8px;
  min-height: 36px;
}

.icon {
  padding: 0;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  line-height: 0;
  cursor: pointer;
}

.icon:hover {
  border-color: var(--dui-accent);
}

.icon img {
  width: 26px;
  height: 26px;
  object-fit: contain;
}

.title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.name {
  min-width: 0;
  text-align: left;
  hyphens: auto;
  overflow-wrap: anywhere;
}

.expended .name,
.expended .icon img {
  opacity: 0.55;
}

.expended .name {
  text-decoration: line-through;
}

.cell {
  min-width: 0;
  color: var(--dui-text-secondary);
  font-size: 0.76rem;
  overflow-wrap: anywhere;
}

.uses {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.uses .pf2e-mini-num {
  width: 26px;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

.mark {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.mark:hover:not(:disabled) {
  background: var(--dui-hover);
}

.mark.on {
  color: var(--dui-accent);
}

.full {
  fill: currentColor;
  fill-opacity: 0.45;
}
</style>
