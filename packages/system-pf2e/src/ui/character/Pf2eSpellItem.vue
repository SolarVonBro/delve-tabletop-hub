<script setup lang="ts">
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIconButton, vTooltip, useI18n } from '@delve/ui';
import { publicImgOf } from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import type { SpellItemView } from '../../spells/index.js';
import { formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eSpellRow from './Pf2eSpellRow.vue';

/** A scroll, a wand or a staff with its spells. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  view: SpellItemView;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, item: ItemDocument] }>();
const { t } = useI18n();

const act = (action: string): void => actOnSheet(props.ctx, action);
const groupName = (id: string | number): string =>
  id === 'cantrips' ? t('pf2e.spellbook.cantrips') : t('pf2e.spellbook.rank', { n: id });
const castAction = ({ item, kind }: SpellItemView, spell: ItemDocument): string =>
  kind === 'staff' ? `cast-staff:${item.id}:${spell.id}` : `cast-item:${item.id}`;
const iconOf = (item: ItemDocument): string => {
  const src = resolvePf2eIcon(publicImgOf(item), item.type);
  return props.ctx.imageUrl?.(src) ?? src;
};
</script>

<template>
  <section class="pf2e-card" data-testid="pf2e-spell-item" :data-item-id="view.item.id">
    <div class="pf2e-card-head">
      <span class="item" draggable="true" @dragstart.stop="emit('drag', $event, view.item)">
        <img :src="iconOf(view.item)" alt="" class="pf2e-entity-icon" />
        {{ view.item.name }}
      </span>
      <span class="buttons">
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
              @drag="(ev) => emit('drag', ev, view.item)"
            />
          </template>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.buttons {
  display: flex;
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

.list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.pf2e-card {
  --pf2e-spell-columns: 28px minmax(0, 1fr) 76px 66px 146px;
}
</style>
