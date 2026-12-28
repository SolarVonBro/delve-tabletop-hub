<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiEnrichedText, DuiIconButton, useI18n } from '@delve/ui';
import {
  attackEffectAction,
  attackEffectName,
  type PreparedNpcStrike,
} from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { describeDamage } from '../../damage/index.js';
import { criticalText } from '../../hud/actions.js';
import { critRuleOf, descriptionOf, publicImgOf } from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import Pf2eAttackButtons from '../character/Pf2eAttackButtons.vue';
import { formatBreakdownTooltip, formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet, rollStrikeDamageOnSheet, rollStrikeOnSheet } from '../sheetRolls.js';

/** An attack of a creature (`npc/partials/attack.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  strike: PreparedNpcStrike;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, strike: PreparedNpcStrike] }>();
const { t } = useI18n();

const open = ref(false);
/** An attack that a rule gives has no item. */
const item = computed(() => props.actor.items.find((it) => it.id === props.strike.itemId));
const img = computed(() => {
  const src = item.value
    ? publicImgOf(item.value)
    : resolvePf2eIcon(props.strike.img ?? null, 'melee');
  return props.ctx.imageUrl?.(src) ?? src;
});
const description = computed(() => (item.value ? descriptionOf(item.value) : '').trim());
const facts = computed(() => {
  const { rangeIncrement, rangeMax } = props.strike;
  if (rangeIncrement) return [t('pf2e.actionsTab.rangeIncrement', { n: rangeIncrement })];
  return rangeMax ? [t('pf2e.npc.range', { n: rangeMax })] : [];
});
const damage = computed(() => describeDamage(props.strike.damage.typed, props.locale));
const critical = computed(() =>
  criticalText(
    props.actor,
    props.strike,
    props.locale,
    critRuleOf({ getSetting: (key) => props.ctx.getSystemSetting?.(key) }),
  ),
);

const attack = (step: number, ev: MouseEvent): void =>
  rollStrikeOnSheet(props.ctx, props.strike.itemId, step as 0 | 1 | 2, props.locale, ev);
const harm = (crit: boolean, ev: MouseEvent): void =>
  rollStrikeDamageOnSheet(props.ctx, props.strike.itemId, crit, props.locale, ev);
/** "plus Grab": the check it allows against the creature that was hit, or its text. */
const useEffect = (effect: string, ev: MouseEvent): void =>
  actOnSheet(props.ctx, attackEffectAction(props.actor, effect), ev);
</script>

<template>
  <li
    class="strike"
    draggable="true"
    data-testid="pf2e-npc-strike"
    :data-item-id="strike.itemId"
    @dragstart="emit('drag', $event, strike)"
  >
    <button
      type="button"
      class="icon"
      :aria-label="`${t('pf2e.common.toChat')}: ${strike.name}`"
      :title="t('pf2e.common.toChat')"
      :disabled="ctx.isCompendiumPreview"
      @click="actOnSheet(ctx, `strike-to-chat:${strike.itemId}`)"
    >
      <img :src="img" alt="" loading="lazy" />
    </button>
    <div class="content">
      <div class="head">
        <div class="title">
          <span class="kind">
            {{ t(strike.weaponType === 'ranged' ? 'pf2e.npc.rangedBadge' : 'pf2e.npc.meleeBadge') }}
          </span>
          <button
            v-if="description"
            type="button"
            class="pf2e-link-btn name"
            :aria-expanded="open"
            data-testid="pf2e-npc-strike-name"
            @click="open = !open"
          >
            {{ strike.name }}
          </button>
          <span v-else class="name">{{ strike.name }}</span>
          <span class="pf2e-traits">
            <span v-for="slug in strike.traits" :key="slug" class="pf2e-trait">
              {{ formatTraitLabel(slug, locale) }}
            </span>
            <span v-for="fact in facts" :key="fact" class="pf2e-trait fact">{{ fact }}</span>
          </span>
        </div>
        <div v-if="(ctx.editable || ctx.isCompendiumPreview) && item" class="controls">
          <DuiIconButton
            v-if="ctx.isCompendiumPreview"
            icon="book-open"
            size="sm"
            :label="t('pf2e.common.openSheet')"
            data-testid="pf2e-npc-strike-open"
            @click="ctx.openItemSheet(item)"
          />
          <template v-if="ctx.editable">
            <DuiIconButton
              icon="pencil"
              size="sm"
              :label="t('pf2e.character.editItem')"
              data-testid="pf2e-npc-strike-edit"
              @click="ctx.openItemSheet(item)"
            />
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-npc-strike-delete"
              @click="ctx.deleteEmbeddedItem(item.id)"
            />
          </template>
        </div>
      </div>
      <Pf2eAttackButtons
        :attacks="strike.map.map((penalty) => formatSigned(strike.attackModifier + penalty))"
        :hint="formatBreakdownTooltip(strike.inspector, locale)"
        :damage="damage"
        formula
        :critical="critical"
        :readonly="ctx.isCompendiumPreview"
        test-id="pf2e-npc-strike"
        @attack="attack"
        @damage="harm"
      />
      <div v-if="strike.attackEffects.length > 0" class="usage">
        <span class="pf2e-muted">{{ t('pf2e.npc.plusEffects') }}</span>
        <button
          v-for="effect in strike.attackEffects"
          :key="effect"
          type="button"
          class="aux"
          data-testid="pf2e-npc-attack-effect"
          @click="useEffect(effect, $event)"
        >
          {{ attackEffectName(actor, effect, locale) }}
        </button>
      </div>
      <DuiEnrichedText
        v-if="open && description"
        class="summary"
        :content="description"
        :is-gm="ctx.isGm"
        :origin="{ itemId: strike.itemId }"
        data-testid="pf2e-npc-strike-text"
      />
    </div>
  </li>
</template>

<style scoped src="../character/attackRows.css"></style>
<style scoped>
.head {
  align-items: flex-start;
}

.title {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  min-width: 0;
  min-height: 28px;
}

.controls {
  display: flex;
  flex: none;
}

.kind {
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
}
</style>
