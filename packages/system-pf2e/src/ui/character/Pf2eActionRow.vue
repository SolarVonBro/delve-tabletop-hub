<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiActionGlyph,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  vTooltip,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import { frequencyOf } from '../../hud/actions.js';
import { parseActionGlyph, publicImgOf, publicNameOf, sysOf, traitsOf } from '../../hud/shared.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet, isUsableAction } from '../sheetRolls.js';

/** An action, a reaction or an activity of the character (`action.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  item: ItemDocument;
  locale: Pf2eLocale;
  /** An activity of exploration: whether the character is doing it now. */
  active?: boolean | null;
  /** An ability of a creature: tells its traits, its aura and that it acts when the creature dies. */
  creature?: boolean;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, item: ItemDocument] }>();
const { t } = useI18n();

const open = ref(false);
const name = computed(() => publicNameOf(props.item, props.locale));
const img = computed(() => {
  const src = publicImgOf(props.item);
  return props.ctx.imageUrl?.(src) ?? src;
});
const traits = computed(() => traitsOf(props.item));
const glyph = computed(() => {
  const { actions, actionType } = sysOf(props.item);
  return parseActionGlyph(actionType === 'action' ? (actions ?? 1) : actionType);
});
const frequency = computed(() => frequencyOf(props.item));
const PERIODS = ['turn', 'round', 'PT1M', 'PT10M', 'PT1H', 'PT24H', 'day', 'P1W', 'P1M', 'P1Y'];
const period = computed(() => {
  const per = frequency.value?.per ?? '';
  return PERIODS.includes(per) ? t(`pf2e.actionsTab.per.${per}`) : per;
});
const marks = computed(() =>
  props.creature
    ? [
        ...(traits.value.includes('aura') ? [{ icon: 'circle-dot', text: 'pf2e.npc.aura' }] : []),
        ...(props.item.system.deathNote === true
          ? [{ icon: 'skull', text: 'pf2e.npc.deathNote' }]
          : []),
      ]
    : [],
);
const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);

function setFrequency(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const current = frequency.value!.value;
  const typed = input.value.trim();
  const next = /^[+-]/.test(typed) ? current + Number(typed) : Number(typed);
  if (typed && Number.isFinite(next)) act(`adjust-frequency:${props.item.id}:${next - current}`);
  input.value = String(frequency.value!.value);
}
</script>

<template>
  <li
    class="action"
    draggable="true"
    data-testid="pf2e-action-row"
    :data-item-id="item.id"
    @dragstart="emit('drag', $event, item)"
  >
    <div class="line">
      <button
        type="button"
        class="icon"
        :aria-label="`${t('pf2e.common.toChat')}: ${name}`"
        :title="t('pf2e.common.toChat')"
        :disabled="ctx.isCompendiumPreview"
        data-testid="pf2e-action-chat"
        @click="act(`item-to-chat:${item.id}`)"
      >
        <img :src="img" alt="" loading="lazy" />
      </button>
      <button
        type="button"
        class="pf2e-link-btn name"
        :aria-expanded="open"
        data-testid="pf2e-action-name"
        @click="open = !open"
      >
        {{ name }}
      </button>
      <DuiActionGlyph v-if="!isUsableAction(item)" :cost="glyph" />
      <span
        v-for="mark in marks"
        :key="mark.icon"
        v-tooltip="t(mark.text)"
        class="mark"
        role="img"
        :aria-label="t(mark.text)"
        :data-testid="`pf2e-mark-${mark.icon}`"
      >
        <DuiIcon :name="mark.icon" :size="14" />
      </span>
      <span v-if="creature && traits.length > 0" class="pf2e-traits">
        <span v-for="slug in traits" :key="slug" class="pf2e-trait">
          {{ formatTraitLabel(slug, locale) }}
        </span>
      </span>
      <span class="space" />
      <button
        v-if="traits.includes('mindshift')"
        v-tooltip="t('pf2e.actionsTab.mindshift')"
        type="button"
        class="mind"
        :class="{ on: item.system.mindshift === true }"
        :aria-pressed="item.system.mindshift === true"
        :aria-label="t('pf2e.actionsTab.mindshift')"
        :disabled="!ctx.editable"
        data-testid="pf2e-mindshift"
        @click="act(`toggle-mindshift:${item.id}`)"
      >
        <DuiIcon name="brain" :size="15" />
      </button>
      <span v-if="frequency" class="frequency" data-testid="pf2e-frequency">
        <input
          class="pf2e-mini-num"
          type="text"
          inputmode="numeric"
          :value="frequency.value"
          :disabled="!ctx.editable"
          :aria-label="t('pf2e.actionsTab.usesLeft')"
          @change="setFrequency"
        />
        {{ `/ ${frequency.max} ${period}` }}
      </span>
      <button
        v-if="isUsableAction(item)"
        type="button"
        class="pf2e-roll-btn use"
        :disabled="!ctx.editable || frequency?.value === 0"
        :class="{ blocked: !ctx.editable || frequency?.value === 0 }"
        data-testid="pf2e-use-action"
        @click="act(`${creature ? 'use-on-sheet' : 'use-action'}:${item.id}`, $event)"
      >
        {{ t('pf2e.character.useItem') }}
        <DuiActionGlyph :cost="glyph" />
      </button>
      <button
        v-if="active !== undefined && active !== null"
        type="button"
        class="pf2e-roll-btn"
        :class="{ primary: active }"
        :aria-pressed="active"
        :disabled="!ctx.editable"
        data-testid="pf2e-exploration-active"
        @click="act(`toggle-exploration:${item.id}`)"
      >
        {{ t('pf2e.actionsTab.active') }}
      </button>
      <template v-if="ctx.editable">
        <DuiIconButton
          icon="pencil"
          size="sm"
          :label="t('pf2e.character.editItem')"
          data-testid="pf2e-action-edit"
          @click="ctx.openItemSheet(item)"
        />
        <!-- A feat leaves the character from its own tab -->
        <DuiIconButton
          v-if="item.type !== 'feat'"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          data-testid="pf2e-action-delete"
          @click="ctx.deleteEmbeddedItem(item.id)"
        />
      </template>
      <DuiIconButton
        v-else-if="ctx.isCompendiumPreview"
        icon="book-open"
        size="sm"
        :label="t('pf2e.common.openSheet')"
        data-testid="pf2e-action-open-sheet"
        @click="ctx.openItemSheet(item)"
      />
    </div>
    <div v-if="open" class="summary" data-testid="pf2e-action-text">
      <div v-if="!creature && traits.length > 0" class="pf2e-traits">
        <span v-for="slug in traits" :key="slug" class="pf2e-trait">
          {{ formatTraitLabel(slug, locale) }}
        </span>
      </div>
      <DuiEnrichedText
        v-if="item.system.description"
        :content="String(item.system.description)"
        :is-gm="ctx.isGm"
        :origin="{ itemId: item.id }"
      />
    </div>
  </li>
</template>

<style scoped>
.action {
  border-top: 1px solid var(--dui-divider);
}

.action:first-child {
  border-top: 0;
}

.line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
}

.icon {
  flex: none;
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
  width: 28px;
  height: 28px;
  object-fit: contain;
}

.name {
  min-width: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.space {
  flex: 1;
}

.mark {
  color: var(--dui-accent);
  line-height: 0;
}

.frequency {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  color: var(--dui-text-secondary);
  font-size: 0.78rem;
}

.use {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
}

.mind {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-secondary);
  cursor: pointer;
}

.mind.on {
  border-color: var(--dui-border-brass-strong);
  background: var(--dui-sunken);
  color: var(--dui-accent);
}

.summary {
  margin-bottom: 8px;
  padding: 6px 10px 8px;
  border-left: 2px solid var(--dui-border-brass);
  font-family: var(--dui-font-text);
  font-size: 0.86rem;
}
</style>
