<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiActionGlyph,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  vTooltip,
  useI18n,
} from '@delve/ui';
import type { CharacterAttack, PreparedWeaponStrike } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { describeDamage } from '../../damage/index.js';
import { USAGE_LABELS, criticalText, strikeName } from '../../hud/actions.js';
import { auxiliaryActions } from '../../hud/auxiliary.js';
import {
  critRuleOf,
  num,
  publicImgOf,
  publicNameOf,
  sysOf,
  text,
  traitsOf,
} from '../../hud/shared.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import { weaponAmmoState } from '../../inventory/index.js';
import { formatBreakdownTooltip, formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eAttackButtons from './Pf2eAttackButtons.vue';
import Pf2eDamageTypes from './Pf2eDamageTypes.vue';

/** An attack of the character: `strike.hbs` of `foundryvtt/pf2e`, on the sheet and in its window. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  attack: CharacterAttack;
  locale: Pf2eLocale;
  /** The title of the window already says what it is. */
  nameless?: boolean;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, attack: CharacterAttack] }>();
const { t } = useI18n();

const open = ref(false);
const strike = computed(() => props.attack.strike);
const item = computed(() => props.actor.items.find((it) => it.id === props.attack.itemId));
const name = computed(() => strikeName(props.attack, item.value, props.locale));
const img = computed(() => {
  const src = item.value ? publicImgOf(item.value) : resolvePf2eIcon(strike.value?.img, 'weapon');
  return props.ctx.imageUrl?.(src) ?? src;
});
const isTemporary = computed(() => item.value?.system.temporary === true);

const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);

/** The ordinary attack and the other ways to attack with the same weapon. */
const usages = computed(() => {
  const main = strike.value;
  if (!main) return [];
  const critRule = critRuleOf({ getSetting: (key) => props.ctx.getSystemSetting?.(key) });
  return [main, ...(main.altUsages ?? [])].map((usage) => ({
    key: usage.usage ?? 'main',
    label: usage.usage && usageLabel(usage),
    attacks: usage.map.map((penalty) => formatSigned(usage.attackModifier + penalty)),
    hint: formatBreakdownTooltip(usage.inspector, props.locale),
    damage: describeDamage(usage.damage.typed, props.locale),
    critical: criticalText(props.actor, usage, props.locale, critRule),
    versatile: usage.versatileTypes ?? [],
    damageType: usage.activeDamageType,
    suffix: usage.usage ? `:${usage.usage}` : '',
    // Only the melee usage of a combination weapon has a choice of its own
    mode: usage.usage === 'melee' ? ':melee' : '',
  }));
});
function usageLabel({ usage, isRanged, range }: PreparedWeaponStrike): string {
  const label = USAGE_LABELS[usage!][props.locale];
  return isRanged && range ? `${label}, ${t('pf2e.actionsTab.feet', { n: range })}` : label;
}
const isSpent = computed(() => Boolean(item.value) && num(item.value!.system.quantity, 1) === 0);

const ammo = computed(() => {
  if (!props.attack.ready || item.value?.type !== 'weapon') return null;
  const state = weaponAmmoState(item.value, props.actor.items);
  return state && !state.builtIn ? state : null;
});
const ammoOptions = computed(() => [
  { value: '', label: t('pf2e.character.noAmmo') },
  ...(ammo.value?.compatible ?? []).map((it) => ({
    value: it.id,
    label: `${publicNameOf(it, props.locale)} (${num(it.system.quantity, 1)})`,
  })),
]);

/** `5` sets the amount, `+2` and `-1` change it. */
function changeLoaded(ammoId: string, current: number, ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const typed = input.value.trim();
  const value = Number(typed);
  const next = /^[+-]/.test(typed) ? current + value : value;
  if (typed && Number.isFinite(next)) act(`load-amount:${props.attack.itemId}:${ammoId}:${next}`);
  input.value = String(current);
}

const auxiliary = computed(() =>
  props.ctx.editable && props.attack.handsAvailable
    ? auxiliaryActions(props.actor, props.attack.itemId, strike.value, props.locale)
    : [],
);

const facts = computed(() => {
  const system = item.value ? sysOf(item.value) : {};
  const range = strike.value?.range ?? num(system.range);
  const expend = system.expend;
  return [
    ...(text(system.reload) && text(system.reload) !== '-'
      ? [t('pf2e.actionsTab.reloadTag', { n: text(system.reload) })]
      : []),
    ...(range > 0 ? [t('pf2e.actionsTab.rangeIncrement', { n: range })] : []),
    ...(typeof expend === 'number' && expend !== 1
      ? [t('pf2e.actionsTab.expend', { n: expend })]
      : []),
  ];
});
const weaponTraits = computed(
  () => strike.value?.traits ?? (item.value ? traitsOf(item.value) : []),
);
</script>

<template>
  <li
    class="strike"
    :class="{ idle: !attack.ready }"
    data-testid="pf2e-strike-row"
    :data-item-id="attack.itemId"
  >
    <button
      type="button"
      class="icon"
      :draggable="true"
      :disabled="!attack.ready || isSpent"
      :aria-label="`${t('pf2e.common.strike')}: ${name}`"
      :title="attack.ready ? t('pf2e.common.strike') : undefined"
      @dragstart="emit('drag', $event, attack)"
      @click="act(`strike-attack:${attack.itemId}:0`, $event)"
    >
      <img :src="img" alt="" loading="lazy" />
    </button>
    <div class="content">
      <div v-if="!nameless" class="head">
        <button
          type="button"
          class="pf2e-link-btn name"
          :aria-expanded="open"
          data-testid="pf2e-strike-name"
          @click="open = !open"
        >
          {{ name }}
        </button>
        <DuiIcon
          v-if="isTemporary"
          v-tooltip="t('pf2e.actionsTab.temporary')"
          name="clock"
          :size="14"
          data-testid="pf2e-strike-temporary"
        />
      </div>

      <template v-if="attack.ready">
        <div v-for="usage in usages" :key="usage.key" class="usage">
          <span v-if="usage.label" class="usage-label">{{ usage.label }}</span>
          <Pf2eAttackButtons
            :attacks="usage.attacks"
            :hint="usage.hint"
            :damage="usage.damage"
            :critical="usage.critical"
            :disabled="isSpent"
            :readonly="ctx.isCompendiumPreview"
            :test-id="usage.label ? 'pf2e-strike-alt' : 'pf2e-strike'"
            @attack="(step, ev) => act(`strike-attack:${attack.itemId}:${step}${usage.suffix}`, ev)"
            @damage="
              (critical, ev) =>
                act(
                  `strike-damage:${attack.itemId}:${critical ? 'crit' : 'normal'}${usage.suffix}`,
                  ev,
                )
            "
          >
            <button
              v-if="!usage.label && strike?.hasDoubleBarrel"
              type="button"
              class="pf2e-roll-btn"
              :class="{ primary: strike.usingDoubleBarrel }"
              :aria-pressed="strike.usingDoubleBarrel === true"
              :disabled="!ctx.editable"
              data-testid="pf2e-double-barrel"
              @click="
                act(
                  `set-weapon-mode:${attack.itemId}:doubleBarrel:${String(!strike.usingDoubleBarrel)}`,
                )
              "
            >
              {{ t('pf2e.character.doubleBarrel') }}
            </button>
            <Pf2eDamageTypes
              v-if="usage.versatile.length > 0"
              :types="usage.versatile"
              :selected="usage.damageType"
              :locale="locale"
              :disabled="!ctx.editable"
              @choose="act(`set-weapon-mode:${attack.itemId}:versatile:${$event}${usage.mode}`)"
            />
          </Pf2eAttackButtons>
        </div>
      </template>
      <span v-else-if="!attack.handsAvailable" class="pf2e-muted" data-testid="pf2e-hands-occupied">
        {{ t('pf2e.actionsTab.handsOccupied') }}
      </span>

      <div v-if="ammo?.requiresReload" class="ammo">
        <div
          v-for="loaded in ammo.loaded"
          :key="loaded.item.id"
          class="loaded"
          :class="{ on: ammo.selected?.id === loaded.item.id }"
          data-testid="pf2e-loaded-ammo"
        >
          <button
            type="button"
            class="ammo-name"
            :disabled="!ctx.editable || ammo.selected?.id === loaded.item.id"
            :title="t('pf2e.actionsTab.selectAmmo')"
            @click="act(`select-ammo:${attack.itemId}:${loaded.item.id}`)"
          >
            <img :src="publicImgOf(loaded.item)" alt="" />
            {{ publicNameOf(loaded.item, locale) }}
          </button>
          <DuiIcon
            v-if="loaded.item.system.temporary === true"
            v-tooltip="t('pf2e.actionsTab.temporary')"
            name="clock"
            :size="13"
          />
          <input
            class="pf2e-mini-num"
            type="text"
            inputmode="numeric"
            :value="loaded.quantity"
            :disabled="!ctx.editable"
            :aria-label="t('pf2e.actionsTab.loadedAmount', { max: loaded.max })"
            :title="t('pf2e.actionsTab.loadedAmount', { max: loaded.max })"
            @change="changeLoaded(loaded.item.id, loaded.quantity, $event)"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="upload"
            size="sm"
            :label="t('pf2e.character.unload')"
            data-testid="pf2e-unload"
            @click="act(`unload-ammo:${attack.itemId}:${loaded.item.id}`)"
          />
        </div>
        <div v-if="ammo.remaining > 0" class="loaded empty">
          <button
            type="button"
            class="pf2e-link-btn"
            :disabled="!ctx.editable"
            data-testid="pf2e-reload"
            @click="act(`reload-weapon:${attack.itemId}`)"
          >
            {{ t('pf2e.character.reload') }}
            <DuiActionGlyph :cost="ammo.reloadActions" />
          </button>
          <span class="pf2e-muted">
            {{
              (ammo.capacity ?? 1) > 1
                ? t('pf2e.actionsTab.emptyPlaces', { n: ammo.remaining })
                : t('pf2e.actionsTab.emptyPlace')
            }}
          </span>
        </div>
      </div>
      <DuiSelect
        v-else-if="ammo"
        class="link-ammo"
        size="sm"
        :model-value="ammo.selected?.id ?? ''"
        :options="ammoOptions"
        :disabled="!ctx.editable"
        data-testid="pf2e-link-ammo"
        @update:model-value="act(`link-ammo:${attack.itemId}:${$event}`)"
      />

      <div v-if="auxiliary.length > 0" class="auxiliary">
        <template v-for="aux in auxiliary" :key="aux.id">
          <span v-if="aux.options" class="modular">
            {{ aux.label }} <DuiActionGlyph :cost="aux.glyph" />
            <DuiSelect
              size="sm"
              inline
              :model-value="aux.options.find((form) => form.selected)?.value ?? null"
              :options="aux.options.map(({ value, label }) => ({ value, label }))"
              data-testid="pf2e-aux-modular"
              @update:model-value="act(`auxiliary:${attack.itemId}:${aux.id}:${$event}`)"
            />
          </span>
          <button
            v-else
            type="button"
            class="aux"
            :data-testid="`pf2e-aux-${aux.id}`"
            @click="act(`auxiliary:${attack.itemId}:${aux.id}`)"
          >
            {{ aux.label }} <DuiActionGlyph :cost="aux.glyph" />
          </button>
        </template>
      </div>

      <div v-if="open" class="summary" data-testid="pf2e-strike-summary">
        <DuiEnrichedText
          v-if="item?.system.description"
          :content="String(item.system.description)"
          :is-gm="ctx.isGm"
          :origin="{ itemId: item.id }"
        />
        <div class="pf2e-traits">
          <span class="pf2e-trait">{{ formatTraitLabel('attack', locale) }}</span>
          <span v-for="slug in strike?.actionTraits ?? []" :key="slug" class="pf2e-trait">
            {{ formatTraitLabel(slug, locale) }}
          </span>
          <span v-for="slug in weaponTraits" :key="slug" class="pf2e-trait">
            {{ formatTraitLabel(slug, locale) }}
          </span>
          <span v-for="fact in facts" :key="fact" class="pf2e-trait fact">{{ fact }}</span>
        </div>
      </div>
    </div>
  </li>
</template>

<style scoped src="./attackRows.css"></style>
