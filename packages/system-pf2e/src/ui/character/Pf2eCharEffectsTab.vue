<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  confirmDialog,
  vTooltip,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  afflictionDc,
  afflictionKindOf,
  afflictionSaveType,
  stageLabel,
} from '../../combat/afflictions.js';
import { RECOVERY_DC } from '../../combat/persistentDamage.js';
import { sufferedPersistentDamage } from '../../combat/persistentRecovery.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { CONDITION_CATALOG, type ConditionSlug } from '../../conditions/index.js';
import { documentOf } from '../../crafting/index.js';
import {
  activeStageOf,
  currentSpanOf,
  maxStageOf,
  pf2eEffectLibrary,
  slugRef,
  statusOf,
  timedConditionOf,
} from '../../effects/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { featCategoryOf } from '../../feats/index.js';
import {
  conditionDurations,
  effectCounterOf,
  getRemainingDurationLabel,
  isLockedEffect,
  isUnidentifiedEffect,
} from '../../hud/effects.js';
import { itemCard } from '../../hud/itemCards.js';
import { persistentBadges } from '../../hud/persistent.js';
import {
  getConditionLabel,
  getConditionOptions,
  getSaveLabel,
  linkedConditionsOf,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eEffectRow from './Pf2eEffectRow.vue';
import Pf2eFeatNode from './Pf2eFeatNode.vue';

/** `character/tabs/effects.hbs` and `npc/tabs/effects.hbs` of `foundryvtt/pf2e`. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: Pick<CharacterSystemData, 'conditions'>;
  locale: Pf2eLocale;
  /** Render inside an already scrolling container (e.g. Familiar sheet). */
  inline?: boolean;
  /** Hide empty sections for non-editable viewers (`familiar/sheet.hbs`). */
  hideEmpty?: boolean;
}>();

const emit = defineEmits<{
  'patch-conditions': [patch: Record<string, number | boolean | null>];
  'post-item': [item: ItemDocument, category?: string];
}>();

const { t } = useI18n();
const PERSISTENT = 'persistent-damage';
const act = (action: string, ev?: MouseEvent): void => actOnSheet(props.ctx, action, ev);

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------
const newCondSlug = ref<ConditionSlug>('frightened');
const conditionOptions = computed<SelectOption<ConditionSlug>[]>(() =>
  getConditionOptions(props.locale),
);
const worldTime = computed(() => props.ctx.getWorldTime?.());
const timers = computed(() => conditionDurations(props.actor, props.locale, worldTime.value));

const active = computed(() =>
  Object.entries(props.rawSys.conditions ?? {}).filter(
    ([, v]) => v === true || (typeof v === 'number' && v > 0),
  ),
);
/** Something keeps these on the creature: they go away with it, not with a button. */
const linked = computed(() => {
  void props.ctx.revision.value;
  return linkedConditionsOf(props.ctx, props.actor);
});
/** The texts of the conditions are in the compendium. */
const loaded = ref(0);
watch(
  () =>
    [...active.value.map(([slug]) => slug), ...linked.value.map(({ slug }) => slug)].map((slug) =>
      slugRef('condition', slug),
    ),
  async (refs) => {
    if (refs.every((it) => pf2eEffectLibrary.lookup(it) !== undefined)) return;
    await pf2eEffectLibrary.load(refs);
    loaded.value++;
  },
  { immediate: true },
);
const conditionRow = (slug: string, value: unknown, by?: string) => {
  const spec = CONDITION_CATALOG[slug as ConditionSlug];
  return {
    slug,
    by,
    value: typeof value === 'number' ? value : null,
    valued: Boolean(spec?.valued),
    maxValue: spec?.maxValue ?? Number.POSITIVE_INFINITY,
    label: getConditionLabel(slug, props.locale),
    remaining: timers.value[slug] ?? '',
    item: documentOf(slugRef('condition', slug), props.locale) ?? null,
  };
};
const conditions = computed(() => {
  void loaded.value;
  return [
    ...active.value
      .filter(([slug]) => slug !== PERSISTENT)
      .map(([slug, value]) => conditionRow(slug, value)),
    ...linked.value.map(({ slug, value, by }) =>
      conditionRow(slug, value, by?.[props.locale] ?? ''),
    ),
  ];
});
/** Every persistent damage is a condition of its own. */
const persistent = computed(() => {
  void loaded.value;
  void props.ctx.revision.value;
  const item = documentOf(slugRef('condition', PERSISTENT), props.locale) ?? null;
  return persistentBadges(props.actor, props.locale, props.ctx.isGm).map((badge) => ({
    ...badge,
    item,
    dc: sufferedPersistentDamage(props.actor).find(({ id }) => id === badge.id)?.dc ?? RECOVERY_DC,
  }));
});
type Condition = (typeof conditions.value)[number];

function addCondition(): void {
  if (!props.ctx.editable) return;
  if (newCondSlug.value === PERSISTENT) {
    act('edit-persistent');
    return;
  }
  const spec = CONDITION_CATALOG[newCondSlug.value];
  const prev = props.rawSys.conditions[newCondSlug.value];
  if (spec?.valued) {
    const nextVal = Math.min(
      spec.maxValue ?? Number.POSITIVE_INFINITY,
      (typeof prev === 'number' ? prev : 0) + 1,
    );
    emit('patch-conditions', { [newCondSlug.value]: nextVal });
  } else {
    emit('patch-conditions', { [newCondSlug.value]: true });
  }
}

function stepCondition({ slug, value, maxValue }: Condition, delta: number): void {
  const next = Math.min(maxValue, (value ?? 0) + delta);
  emit('patch-conditions', { [slug]: next <= 0 ? null : next });
}

function postCondition({ item, label, slug }: Condition): void {
  props.ctx.postChatCard({
    ...(item ? itemCard(item, props.locale) : { content: '', img: `conditions/${slug}.webp` }),
    // The catalogue may call it by another Russian name than the sheet does
    title: label,
    speakerAlias: props.actor.name,
  });
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------
const effects = computed(() =>
  props.actor.items
    .filter((it) => it.type === 'effect' && !timedConditionOf(it))
    // What the GM has hidden is not for the eyes of the players
    .filter((it) => props.ctx.isGm || !isUnidentifiedEffect(it))
    .map((item) => ({
      item,
      counter: effectCounterOf(item),
      concealed: isUnidentifiedEffect(item),
      locked: isLockedEffect(props.actor, item),
      expired: item.system.expired === true,
      remaining: getRemainingDurationLabel(item, props.locale, worldTime.value),
    })),
);

/** Shift does it without the question. */
async function remove(ev: MouseEvent, { id, name }: ItemDocument): Promise<void> {
  const sure =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.effects.deleteTitle'),
      message: t('pf2e.effects.deleteText', { name }),
      confirmLabel: t('pf2e.common.delete'),
      danger: true,
    }));
  if (sure) act(`remove-effect:${id}`);
}

/** Feats that belong to no group of the feats tab (`divineIntercessions` of `foundryvtt/pf2e`). */
const intercessions = computed(() =>
  props.actor.items
    .filter((i) => i.type === 'feat' && ['deityboon', 'curse'].includes(featCategoryOf(i)))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)),
);

// ---------------------------------------------------------------------------
// Afflictions
// ---------------------------------------------------------------------------
const afflictions = computed(() =>
  props.actor.items
    .filter((it) => it.type === 'affliction')
    .filter((it) => props.ctx.isGm || !isUnidentifiedEffect(it))
    .map((item) => {
      const { onset, stage } = statusOf(item);
      const { damage = [], conditions: imposed = [] } = activeStageOf(item) ?? {};
      return {
        item,
        onset,
        concealed: isUnidentifiedEffect(item),
        isLast: !onset && stage >= maxStageOf(item),
        kind: formatTraitLabel(afflictionKindOf(item) ?? 'affliction', props.locale),
        stage: stageLabel(item, props.locale),
        save: `${t('pf2e.common.dc')} ${afflictionDc(item)} (${getSaveLabel(afflictionSaveType(item), props.locale)})`,
        remaining: getRemainingDurationLabel(currentSpanOf(item), props.locale, worldTime.value),
        now: [
          ...damage.map(({ formula, damageType, category }) =>
            [
              formula,
              formatTraitLabel(damageType, props.locale).toLowerCase(),
              category ? `(${t(`pf2e.item.damageCategories.${category}`).toLowerCase()})` : '',
            ]
              .filter(Boolean)
              .join(' '),
          ),
          ...imposed.map(({ slug, value }) =>
            [getConditionLabel(slug, props.locale), value ?? ''].join(' ').trim(),
          ),
        ].join(' · '),
      };
    }),
);
</script>

<template>
  <div :class="inline ? 'inline-effects' : 'pf2e-scroll'">
    <!-- The catalogue has no afflictions of their own, so there is nothing to browse for -->
    <section v-if="afflictions.length > 0" class="pf2e-card" data-testid="pf2e-afflictions">
      <header>
        <h3>{{ t('pf2e.browser.afflictions') }}</h3>
      </header>
      <ul>
        <Pf2eEffectRow
          v-for="{ item, concealed, isLast, kind, stage, save, remaining, now } in afflictions"
          :key="item.id"
          :ctx="ctx"
          :item="item"
          :name="item.name"
          :img="item.img ?? ''"
          :concealed="concealed"
          :locale="locale"
          data-testid="pf2e-affliction-row"
          @post="act(`effect-to-chat:${item.id}`)"
        >
          <template #facts>
            <DuiBadge tone="warning">{{ kind }}</DuiBadge>
            <DuiBadge tone="danger">{{ stage }}</DuiBadge>
            <span class="pf2e-muted">{{ save }}</span>
            <span class="pf2e-muted">{{ remaining }}</span>
          </template>
          <button
            type="button"
            class="pf2e-roll-btn primary"
            data-testid="pf2e-affliction-save-btn"
            @click="act(`affliction-save:${item.id}`, $event)"
          >
            {{ t('pf2e.character.rollAfflictionSave') }}
          </button>
          <DuiIconButton
            v-if="ctx.isCompendiumPreview"
            icon="book-open"
            size="sm"
            :label="t('pf2e.common.openSheet')"
            data-testid="pf2e-affliction-open"
            @click="ctx.openItemSheet(item)"
          />
          <template v-if="ctx.editable">
            <DuiIconButton
              icon="plus"
              size="sm"
              :label="t('pf2e.effects.stageUp')"
              :disabled="isLast"
              data-testid="pf2e-stage-up"
              @click="act(`increase-effect:${item.id}`)"
            />
            <DuiIconButton
              icon="minus"
              size="sm"
              :label="t('pf2e.effects.stageDown')"
              data-testid="pf2e-stage-down"
              @click="act(`decrease-effect:${item.id}`)"
            />
            <DuiIconButton
              v-if="ctx.isGm"
              :icon="concealed ? 'eye-off' : 'eye'"
              size="sm"
              :label="t(concealed ? 'pf2e.effects.reveal' : 'pf2e.effects.conceal')"
              @click="act(`toggle-unidentified:${item.id}`)"
            />
            <DuiIconButton
              icon="pencil"
              size="sm"
              :label="t('pf2e.character.editItem')"
              data-testid="pf2e-affliction-edit"
              @click="ctx.openItemSheet(item)"
            />
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              @click="remove($event, item)"
            />
          </template>
          <template v-if="now" #under>
            <p class="stage">{{ now }}</p>
          </template>
        </Pf2eEffectRow>
      </ul>
    </section>

    <section
      v-if="!hideEmpty || conditions.length + persistent.length > 0 || ctx.editable"
      class="pf2e-card"
      data-testid="pf2e-conditions"
    >
      <header>
        <h3>{{ t('pf2e.browser.conditions') }}</h3>
        <span v-if="ctx.editable" class="pf2e-row">
          <DuiSelect
            v-model="newCondSlug"
            :options="conditionOptions"
            :aria-label="t('pf2e.browser.conditions')"
            size="sm"
          />
          <DuiButton
            variant="secondary"
            icon="plus"
            size="sm"
            data-testid="pf2e-add-condition-btn"
            @click="addCondition"
          >
            {{ t('pf2e.common.add') }}
          </DuiButton>
        </span>
      </header>
      <p v-if="conditions.length + persistent.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noActiveConditions') }}
      </p>
      <ul>
        <Pf2eEffectRow
          v-for="cond in conditions"
          :key="cond.by === undefined ? cond.slug : `linked:${cond.slug}`"
          :ctx="ctx"
          :item="cond.item"
          :name="cond.label"
          :img="`conditions/${cond.slug}.webp`"
          :counter="cond.value"
          :locale="locale"
          :data-testid="`pf2e-cond-${cond.slug}`"
          @post="postCondition(cond)"
        >
          <template v-if="cond.by || (cond.by === undefined && cond.remaining)" #facts>
            <span class="pf2e-muted">
              {{ cond.by ? t('pf2e.effects.appliedBy', { name: cond.by }) : cond.remaining }}
            </span>
          </template>
          <span
            v-if="cond.by !== undefined"
            v-tooltip="t('pf2e.effects.locked')"
            class="locked"
            role="img"
            tabindex="0"
            :aria-label="t('pf2e.effects.locked')"
          >
            <DuiIcon name="info" :size="15" />
          </span>
          <template v-else-if="ctx.editable">
            <template v-if="cond.valued">
              <DuiIconButton
                icon="plus"
                size="sm"
                :label="t('pf2e.effects.increase')"
                :disabled="(cond.value ?? 0) >= cond.maxValue"
                data-testid="pf2e-effect-increase"
                @click="stepCondition(cond, 1)"
              />
              <DuiIconButton
                icon="minus"
                size="sm"
                :label="t('pf2e.effects.decrease')"
                data-testid="pf2e-effect-decrease"
                @click="stepCondition(cond, -1)"
              />
            </template>
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-effect-delete"
              @click="emit('patch-conditions', { [cond.slug]: null })"
            />
          </template>
        </Pf2eEffectRow>
        <Pf2eEffectRow
          v-for="{ id, label, img, item, dc, decreaseActionId } in persistent"
          :key="id"
          :ctx="ctx"
          :item="item"
          :name="label"
          :img="img ?? ''"
          :locale="locale"
          data-testid="pf2e-persistent-damage"
          @post="act(`persistent-to-chat:${id}`)"
        >
          <template v-if="!ctx.isLimited">
            <DuiIconButton
              icon="dice-6"
              size="sm"
              :label="t('pf2e.persistent.roll')"
              data-testid="pf2e-persistent-damage-roll"
              @click="act(`persistent-damage:${id}`, $event)"
            />
            <DuiIconButton
              icon="heart-pulse"
              size="sm"
              :label="t('pf2e.effects.recovery', { dc })"
              data-testid="pf2e-persistent-damage-recovery"
              @click="act(`persistent-recovery:${id}`, $event)"
            />
          </template>
          <template v-if="ctx.editable">
            <DuiIconButton
              icon="pencil"
              size="sm"
              :label="t('pf2e.persistent.edit')"
              data-testid="pf2e-persistent-damage-edit"
              @click="act(`edit-persistent:${id}`)"
            />
            <DuiIconButton
              v-if="decreaseActionId"
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-persistent-damage-remove"
              @click="act(decreaseActionId)"
            />
          </template>
        </Pf2eEffectRow>
      </ul>
    </section>

    <section
      v-if="!hideEmpty || effects.length > 0 || ctx.editable"
      class="pf2e-card"
      data-testid="pf2e-effects"
    >
      <header>
        <h3>{{ t('pf2e.character.effects') }}</h3>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="search"
          size="sm"
          @click="ctx.openCompendium({ tab: 'other', category: 'effect' })"
        >
          {{ t('pf2e.gear.browse') }}
        </DuiButton>
      </header>
      <p v-if="effects.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noActiveEffects') }}
      </p>
      <ul>
        <Pf2eEffectRow
          v-for="{ item, counter, concealed, locked, expired, remaining } in effects"
          :key="item.id"
          :ctx="ctx"
          :item="item"
          :name="item.name"
          :img="item.img ?? ''"
          :counter="counter"
          :concealed="concealed"
          :locale="locale"
          data-testid="pf2e-effect-row"
          :data-item-id="item.id"
          @post="act(`effect-to-chat:${item.id}`)"
        >
          <template #facts>
            <span class="pf2e-muted" :class="{ expired }">{{ remaining }}</span>
          </template>
          <DuiIconButton
            v-if="ctx.isCompendiumPreview"
            icon="book-open"
            size="sm"
            :label="t('pf2e.common.openSheet')"
            data-testid="pf2e-effect-open"
            @click="ctx.openItemSheet(item)"
          />
          <span
            v-if="locked"
            v-tooltip="t('pf2e.effects.locked')"
            class="locked"
            role="img"
            tabindex="0"
            :aria-label="t('pf2e.effects.locked')"
          >
            <DuiIcon name="info" :size="15" />
          </span>
          <template v-else-if="ctx.editable">
            <template v-if="counter !== null && !expired">
              <DuiIconButton
                icon="plus"
                size="sm"
                :label="t('pf2e.effects.increase')"
                data-testid="pf2e-effect-increase"
                @click="act(`increase-effect:${item.id}`)"
              />
              <DuiIconButton
                icon="minus"
                size="sm"
                :label="t('pf2e.effects.decrease')"
                data-testid="pf2e-effect-decrease"
                @click="act(`decrease-effect:${item.id}`)"
              />
            </template>
            <DuiIconButton
              v-if="ctx.isGm"
              :icon="concealed ? 'eye-off' : 'eye'"
              size="sm"
              :label="t(concealed ? 'pf2e.effects.reveal' : 'pf2e.effects.conceal')"
              data-testid="pf2e-effect-conceal"
              @click="act(`toggle-unidentified:${item.id}`)"
            />
            <DuiIconButton
              icon="pencil"
              size="sm"
              :label="t('pf2e.character.editItem')"
              data-testid="pf2e-effect-edit"
              @click="ctx.openItemSheet(item)"
            />
            <DuiIconButton
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              data-testid="pf2e-effect-delete"
              @click="remove($event, item)"
            />
          </template>
        </Pf2eEffectRow>
      </ul>
    </section>

    <!-- Boons and curses of deities -->
    <section
      v-if="actor.type === 'character' && (intercessions.length > 0 || ctx.editable)"
      class="pf2e-card"
      data-testid="pf2e-intercessions"
    >
      <header>
        <h3>{{ t('pf2e.character.intercessions') }}</h3>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="search"
          size="sm"
          @click="
            ctx.openCompendium({
              tab: 'feats',
              filters: { featCategories: ['deityboon', 'curse'] },
            })
          "
        >
          {{ t('pf2e.gear.browse') }}
        </DuiButton>
      </header>
      <Pf2eFeatNode
        v-for="feat in intercessions"
        :key="feat.id"
        :node="{ feat, children: [] }"
        :ctx="ctx"
        :locale="locale"
        nested
        @post="emit('post-item', $event, 'feat')"
      />
      <p v-if="intercessions.length === 0" class="pf2e-muted">
        {{ t('pf2e.effects.noIntercessions') }}
      </p>
    </section>
  </div>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 30px;
}

h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

p {
  margin: 0;
}

.stage {
  padding: 0 0 6px 36px;
  color: var(--dui-text-secondary);
  font-size: 0.82rem;
}

.expired {
  color: var(--dui-danger);
}

.locked {
  padding: 0 8px;
  color: var(--dui-text-muted);
  line-height: 0;
}

.inline-effects {
  display: grid;
  gap: 10px;
}
</style>
