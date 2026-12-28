<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiActionGlyph, DuiEnrichedText, DuiIconButton, useI18n } from '@delve/ui';
import { CHANNEL_ELEMENTS, type BlastView } from '../../hud/blasts.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eAttackButtons from './Pf2eAttackButtons.vue';
import Pf2eDamageTypes from './Pf2eDamageTypes.vue';

/** An elemental blast of a kineticist: `elemental-blast.hbs` of `foundryvtt/pf2e`. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  blast: BlastView;
  locale: Pf2eLocale;
  /** The title of the window already says what it is. */
  nameless?: boolean;
  /** The action of the blasts can be edited from here. */
  editable?: boolean;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, blast: BlastView] }>();
const { t } = useI18n();

const open = ref(false);
const item = computed<ItemDocument | undefined>(() =>
  props.actor.items.find((it) => it.id === props.blast.itemId),
);
const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);
const mode = (isMelee: boolean): string => (isMelee ? 'melee' : 'ranged');
</script>

<template>
  <li
    class="blast"
    :class="{ idle: !blast.ready }"
    data-testid="pf2e-blast-row"
    :data-element="blast.element"
  >
    <button
      type="button"
      class="icon"
      :draggable="true"
      :disabled="!item || ctx.isCompendiumPreview"
      :aria-label="`${t('pf2e.common.toChat')}: ${blast.label}`"
      :title="t('pf2e.common.toChat')"
      @dragstart="emit('drag', $event, blast)"
      @click="item && act(`item-to-chat:${item.id}`)"
    >
      <img :src="blast.img" alt="" loading="lazy" />
    </button>
    <div class="content">
      <div v-if="!nameless" class="head">
        <button
          type="button"
          class="pf2e-link-btn name"
          :aria-expanded="open"
          @click="open = !open"
        >
          {{ blast.label }}
        </button>
        <DuiIconButton
          v-if="(editable && item && ctx.editable) || (ctx.isCompendiumPreview && item)"
          :icon="ctx.isCompendiumPreview ? 'book-open' : 'pencil'"
          size="sm"
          :label="t(ctx.isCompendiumPreview ? 'pf2e.common.openSheet' : 'pf2e.character.editItem')"
          data-testid="pf2e-blast-open-sheet"
          @click="ctx.openItemSheet(item)"
        />
      </div>
      <template v-if="blast.ready">
        <div v-for="usage in blast.usages" :key="mode(usage.isMelee)" class="usage">
          <span class="usage-label">{{
            [usage.rangeLabel, usage.infused].filter(Boolean).join(', ')
          }}</span>
          <Pf2eAttackButtons
            :attacks="usage.attacks"
            :damage="usage.damage"
            :critical="usage.critical"
            :readonly="ctx.isCompendiumPreview"
            :test-id="`pf2e-blast-${mode(usage.isMelee)}`"
            @attack="
              (step, ev) => act(`blast-attack:${blast.element}:${mode(usage.isMelee)}:${step}`, ev)
            "
            @damage="
              (critical, ev) =>
                act(
                  `blast-damage:${blast.element}:${mode(usage.isMelee)}:${critical ? 'crit' : 'normal'}`,
                  ev,
                )
            "
          >
            <Pf2eDamageTypes
              v-if="usage.isMelee && blast.types.length > 1"
              :types="blast.types"
              :selected="blast.damageType"
              :locale="locale"
              :disabled="!ctx.editable"
              @choose="act(`set-blast-type:${blast.element}:${$event}`)"
            />
          </Pf2eAttackButtons>
        </div>
      </template>
      <div v-else class="auxiliary">
        <button
          type="button"
          class="aux"
          :disabled="!ctx.editable"
          data-testid="pf2e-channel-elements"
          @click="act(CHANNEL_ELEMENTS)"
        >
          {{ t('pf2e.actionsTab.channelElements') }}
          <DuiActionGlyph cost="1" />
        </button>
      </div>
      <div v-if="open && item" class="summary">
        <DuiEnrichedText
          :content="String(item.system.description ?? '')"
          :is-gm="ctx.isGm"
          :origin="{ itemId: item.id }"
        />
      </div>
    </div>
  </li>
</template>

<style scoped src="./attackRows.css"></style>
