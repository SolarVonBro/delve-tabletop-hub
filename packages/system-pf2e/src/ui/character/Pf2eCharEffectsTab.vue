<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import type { SaveType } from '../../constants/index.js';
import { CONDITION_CATALOG, type ConditionSlug } from '../../conditions/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import {
  getConditionLabel,
  getConditionOptions,
  getSaveLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-conditions': [patch: Record<string, number | boolean | null>];
  'post-item': [item: ItemDocument, category?: string];
  'roll-affliction-save': [item: ItemDocument];
}>();

const { t } = useI18n();

const newCondSlug = ref<ConditionSlug>('frightened');
const newToggleKey = ref('');

const conditionOptions = computed<SelectOption<ConditionSlug>[]>(() =>
  getConditionOptions(props.locale),
);

const activeConditions = computed(() =>
  Object.entries(props.rawSys.conditions ?? {})
    .filter(([, v]) => v === true || (typeof v === 'number' && v > 0))
    .map(([slug, val]) => ({
      slug,
      value: typeof val === 'number' ? val : null,
      valued: Boolean(CONDITION_CATALOG[slug as ConditionSlug]?.valued),
      maxValue: CONDITION_CATALOG[slug as ConditionSlug]?.maxValue ?? 4,
      label: getConditionLabel(slug, props.locale),
      icon: resolvePf2eIcon(`conditions/${slug}.webp`, 'condition'),
    })),
);

const effectItems = computed(() =>
  props.actor.items.filter((i) => i.type === 'effect' || i.type === 'condition'),
);

const afflictionItems = computed(() => props.actor.items.filter((i) => i.type === 'affliction'));

const rollToggleEntries = computed(() => Object.entries(props.rawSys.rollOptionToggles ?? {}));

function addCondition(): void {
  if (!props.ctx.editable) return;
  const spec = CONDITION_CATALOG[newCondSlug.value];
  const prev = props.rawSys.conditions[newCondSlug.value];
  if (spec?.valued) {
    const nextVal = Math.min(spec.maxValue ?? 4, (typeof prev === 'number' ? prev : 0) + 1);
    emit('patch-conditions', { [newCondSlug.value]: nextVal });
  } else {
    emit('patch-conditions', { [newCondSlug.value]: true });
  }
}

function stepCondition(slug: string, delta: number, maxVal: number): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.conditions[slug];
  if (typeof cur === 'number') {
    const nv = Math.min(maxVal, cur + delta);
    emit('patch-conditions', { [slug]: nv <= 0 ? null : nv });
  } else if (delta < 0) {
    emit('patch-conditions', { [slug]: null });
  }
}

function effectDurationText(item: ItemDocument): string {
  if (item.system?.['expired']) return t('pf2e.character.expired');
  const dur = item.system?.['duration'] as { value?: number; unit?: string } | undefined;
  if (!dur || !dur.unit || dur.unit === 'unlimited' || (dur.value ?? -1) < 0) {
    return t('pf2e.character.unlimited');
  }
  return `${dur.value} ${t(`pf2e.character.durationUnits.${dur.unit}`)}`;
}

function canDecrementRounds(item: ItemDocument): boolean {
  const dur = item.system?.['duration'] as { value?: number; unit?: string } | undefined;
  return Boolean(dur && dur.unit === 'rounds' && (dur.value ?? 0) > 0);
}

function decrementRound(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  const dur = (item.system?.['duration'] as { value: number; unit: string } | undefined) ?? {
    value: 1,
    unit: 'rounds',
  };
  const nextVal = Math.max(0, (dur.value ?? 1) - 1);
  props.ctx.updateEmbeddedItem(item.id, {
    system: {
      ...item.system,
      duration: { ...dur, value: nextVal },
      expired: nextVal === 0,
    },
  });
}

function toggleSustained(item: ItemDocument, sustained: boolean): void {
  if (!props.ctx.editable) return;
  const dur = (item.system?.['duration'] as Record<string, unknown> | undefined) ?? {};
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, duration: { ...dur, sustained } },
  });
}

function isSustained(item: ItemDocument): boolean {
  return Boolean((item.system?.['duration'] as { sustained?: boolean } | undefined)?.sustained);
}

function badgeValueOf(item: ItemDocument): number | null {
  const b = item.system?.['badge'] as { value?: number } | null | undefined;
  return b && typeof b.value === 'number' ? b.value : null;
}

function stepBadge(item: ItemDocument, delta: number): void {
  if (!props.ctx.editable) return;
  const b = item.system?.['badge'] as { type?: string; value?: number } | null | undefined;
  if (!b) return;
  props.ctx.updateEmbeddedItem(item.id, {
    system: {
      ...item.system,
      badge: { ...b, value: Math.max(0, (b.value ?? 1) + delta) },
    },
  });
}

interface AfflictionStageView {
  stage: number;
  duration?: string;
  damage?: string;
  conditions?: string[];
  description?: string;
}

function afflictionStages(item: ItemDocument): AfflictionStageView[] {
  const raw = item.system?.['stages'];
  return Array.isArray(raw) ? (raw as AfflictionStageView[]) : [];
}

function activeStageOf(item: ItemDocument): AfflictionStageView | null {
  const stage = Number(item.system?.['stage'] ?? 1);
  if (stage <= 0) return null;
  const stages = afflictionStages(item);
  return stages.find((s) => s.stage === stage) ?? stages[stage - 1] ?? null;
}

function stepAfflictionStage(item: ItemDocument, delta: number): void {
  if (!props.ctx.editable) return;
  const maxStage = Math.max(1, afflictionStages(item).length);
  const cur = Number(item.system?.['stage'] ?? 1);
  const next = Math.max(0, Math.min(maxStage, cur + delta));
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, stage: next },
  });
}

function addRollToggle(): void {
  const key = newToggleKey.value.trim();
  if (!key || !props.ctx.editable) return;
  emit('patch-system', {
    rollOptionToggles: { ...props.rawSys.rollOptionToggles, [key]: true },
  });
  newToggleKey.value = '';
}

function setRollToggle(key: string, val: boolean): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    rollOptionToggles: { ...props.rawSys.rollOptionToggles, [key]: val },
  });
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Active Conditions (Color Icons) -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.browser.conditions')} (${activeConditions.length})` }}</span>
        <div v-if="ctx.editable" class="pf2e-row">
          <DuiSelect v-model="newCondSlug" :options="conditionOptions" size="sm" />
          <DuiButton
            variant="secondary"
            icon="plus"
            size="sm"
            data-testid="pf2e-add-condition-btn"
            @click="addCondition"
          >
            {{ t('pf2e.common.add') }}
          </DuiButton>
        </div>
      </div>

      <p v-if="activeConditions.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noActiveConditions') }}
      </p>
      <div class="pf2e-conditions-row">
        <div
          v-for="cond in activeConditions"
          :key="cond.slug"
          class="pf2e-cond-chip pce-cond-pill"
          :data-testid="`pf2e-cond-${cond.slug}`"
        >
          <img :src="cond.icon" :alt="cond.label" class="pce-cond-icon" loading="lazy" />
          <strong>{{ cond.label }}</strong>
          <DuiBadge v-if="cond.value !== null" tone="danger">{{ cond.value }}</DuiBadge>
          <template v-if="ctx.editable">
            <button
              v-if="cond.valued"
              type="button"
              class="pf2e-cond-btn"
              @click="stepCondition(cond.slug, -1, cond.maxValue)"
            >
              -
            </button>
            <button
              v-if="cond.valued"
              type="button"
              class="pf2e-cond-btn"
              @click="stepCondition(cond.slug, 1, cond.maxValue)"
            >
              +
            </button>
            <button
              type="button"
              class="pf2e-cond-btn"
              @click="emit('patch-conditions', { [cond.slug]: null })"
            >
              ×
            </button>
          </template>
        </div>
      </div>
    </div>

    <!-- Active Effects (Durations, Sustained, Badges) -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.character.effects')} (${effectItems.length})` }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="library"
          size="sm"
          @click="ctx.openCompendium({ tab: 'other', category: 'effect' })"
        >
          {{ t('pf2e.browser.effects') }}
        </DuiButton>
      </div>

      <p v-if="effectItems.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noActiveEffects') }}
      </p>
      <div
        v-for="ef in effectItems"
        :key="ef.id"
        class="pf2e-list-item"
        data-testid="pf2e-effect-row"
      >
        <div class="pf2e-list-main">
          <img
            :src="resolvePf2eIcon(ef.img, ef.type)"
            :alt="ef.name"
            class="pf2e-entity-icon"
            loading="lazy"
          />
          <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(ef)">
            {{ ef.name }}
          </button>
          <DuiBadge :tone="ef.system?.['expired'] ? 'danger' : 'neutral'">
            {{ effectDurationText(ef) }}
          </DuiBadge>
          <span v-if="badgeValueOf(ef) !== null" class="pf2e-cond-chip">
            <strong>{{ badgeValueOf(ef) }}</strong>
            <template v-if="ctx.editable">
              <button type="button" class="pf2e-cond-btn" @click="stepBadge(ef, -1)">-</button>
              <button type="button" class="pf2e-cond-btn" @click="stepBadge(ef, 1)">+</button>
            </template>
          </span>
        </div>

        <div class="pf2e-row">
          <DuiCheckbox
            :model-value="isSustained(ef)"
            :disabled="!ctx.editable"
            :label="t('pf2e.item.sustained')"
            data-testid="pf2e-effect-sustained"
            @update:model-value="toggleSustained(ef, $event)"
          />
          <DuiButton
            v-if="ctx.editable && canDecrementRounds(ef)"
            variant="secondary"
            size="sm"
            @click="decrementRound(ef)"
          >
            {{ t('pf2e.character.minusOneRound') }}
          </DuiButton>
          <DuiIconButton
            icon="message-square"
            size="sm"
            :label="t('pf2e.common.toChat')"
            @click="emit('post-item', ef, ef.type)"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="ctx.deleteEmbeddedItem(ef.id)"
          />
        </div>
      </div>
    </div>

    <!-- Active Afflictions (Diseases, Poisons, Curses) -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.browser.afflictions')} (${afflictionItems.length})` }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="library"
          size="sm"
          @click="ctx.openCompendium({ tab: 'other', category: 'affliction' })"
        >
          {{ t('pf2e.browser.afflictions') }}
        </DuiButton>
      </div>

      <p v-if="afflictionItems.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noActiveAfflictions') }}
      </p>
      <div
        v-for="aff in afflictionItems"
        :key="aff.id"
        class="pce-affliction-card"
        data-testid="pf2e-affliction-row"
      >
        <div class="pf2e-row-between">
          <div class="pf2e-list-main">
            <img
              :src="resolvePf2eIcon(aff.img, 'affliction')"
              :alt="aff.name"
              class="pf2e-entity-icon"
              loading="lazy"
            />
            <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(aff)">
              {{ aff.name }}
            </button>
            <DuiBadge tone="warning">
              {{ String(aff.system?.['category'] ?? 'poison') }}
            </DuiBadge>
            <DuiBadge tone="danger">
              {{
                `${t('pf2e.character.stage')} ${Number(aff.system?.['stage'] ?? 1)} / ${Math.max(1, afflictionStages(aff).length)}`
              }}
            </DuiBadge>
            <span class="pf2e-muted">
              {{
                `${t('pf2e.common.dc')} ${Number(aff.system?.['saveDC'] ?? 15)} (${getSaveLabel((aff.system?.['saveType'] as SaveType) ?? 'fortitude', locale)})`
              }}
            </span>
          </div>

          <div class="pf2e-row">
            <template v-if="ctx.editable">
              <button
                type="button"
                class="pf2e-cond-btn"
                @click="stepAfflictionStage(aff, -1)"
              >
                -
              </button>
              <button
                type="button"
                class="pf2e-cond-btn"
                @click="stepAfflictionStage(aff, 1)"
              >
                +
              </button>
            </template>
            <button
              type="button"
              class="pf2e-roll-btn primary"
              data-testid="pf2e-affliction-save-btn"
              @click="emit('roll-affliction-save', aff)"
            >
              {{ t('pf2e.character.rollAfflictionSave') }}
            </button>
            <DuiIconButton
              v-if="ctx.editable"
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              @click="ctx.deleteEmbeddedItem(aff.id)"
            />
          </div>
        </div>
        <div v-if="activeStageOf(aff)" class="pf2e-muted">
          <span v-if="activeStageOf(aff)!.damage">{{ `${activeStageOf(aff)!.damage} · ` }}</span>
          <span v-if="activeStageOf(aff)!.description">{{ activeStageOf(aff)!.description }}</span>
        </div>
      </div>
    </div>

    <!-- Active Auras & Custom Roll Options -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.aurasAndToggles') }}</div>
      <div v-for="aura in derived.auras" :key="aura.slug" class="pf2e-list-item">
        <span>{{
          `${t('pf2e.character.aura')} ${aura.slug} (${t('pf2e.common.feet', { n: aura.radius })})`
        }}</span>
        <DuiBadge tone="accent">{{ aura.effects.join(', ') }}</DuiBadge>
      </div>
      <div class="pf2e-row">
        <DuiSwitch
          v-for="[k, val] in rollToggleEntries"
          :key="k"
          :model-value="Boolean(val)"
          :label="k"
          :disabled="!ctx.editable"
          @update:model-value="setRollToggle(k, $event)"
        />
      </div>
      <div v-if="ctx.editable" class="pf2e-row">
        <DuiTextField
          v-model="newToggleKey"
          :placeholder="t('pf2e.character.newTogglePlaceholder')"
          size="sm"
          @keyup.enter="addRollToggle"
        />
        <DuiButton variant="secondary" icon="plus" size="sm" @click="addRollToggle">
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pce-cond-pill {
  padding: 3px 8px;
}

.pce-cond-icon {
  width: 18px;
  height: 18px;
  border-radius: 3px;
  object-fit: cover;
}

.pce-affliction-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}
</style>
