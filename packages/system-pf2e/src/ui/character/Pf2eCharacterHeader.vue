<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiBadge, DuiProgressBar, useI18n } from '@delve/ui';
import { headerPoints, pointTexts, withPoints } from '../../checks/rerolls.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2ePips from './Pf2ePips.vue';

/** Name, Hero or Mythic Points, level and experience (`partials/header.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-details': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
}>();
const { t } = useI18n();

const points = computed(() =>
  headerPoints(props.actor, (key) => props.ctx.getSystemSetting?.(key)),
);
const pointsName = computed(() => pointTexts(points.value.slug, props.locale).name);
const xp = computed(() => props.rawSys.details.xp);

/** Name being typed: changes that come from the others must not wipe it. */
const draft = ref<string | null>(null);

function rename(): void {
  const name = draft.value?.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  draft.value = null;
}

function stepPoints(delta: number): void {
  const { value, max } = points.value;
  const next = Math.max(0, Math.min(max, value + delta));
  if (next !== value) {
    emit('patch-attributes', withPoints(props.rawSys.attributes, points.value, next));
  }
}
</script>

<template>
  <header class="head">
    <div class="who">
      <input
        class="name"
        type="text"
        spellcheck="false"
        :value="draft ?? actor.name"
        :aria-label="t('pf2e.head.name')"
        :disabled="!ctx.editable"
        data-testid="pf2e-name-input"
        @input="draft = ($event.target as HTMLInputElement).value"
        @change="rename"
      />
      <div class="row">
        <Pf2ePips
          class="points"
          :label="pointsName"
          :hint="`${points.value}/${points.max} — ${pointsName}`"
          :value="points.value"
          :max="points.max"
          icon="circle-dot"
          :disabled="!ctx.editable"
          data-testid="pf2e-points"
          @step="stepPoints"
        />
        <DuiBadge v-if="!ctx.editable" tone="warning">{{ t('pf2e.character.readOnly') }}</DuiBadge>
      </div>
    </div>
    <div class="growth">
      <label class="level">
        <span>{{ t('pf2e.common.level') }}</span>
        <Pf2eDeltaInput
          :value="rawSys.details.level"
          :min="1"
          :max="20"
          :label="t('pf2e.common.level')"
          :disabled="!ctx.editable"
          data-testid="pf2e-level-input"
          @change="emit('patch-details', { level: $event })"
        />
      </label>
      <div class="xp">
        <div class="row">
          <Pf2eDeltaInput
            :value="xp.value"
            :label="t('pf2e.character.xp')"
            :disabled="!ctx.editable"
            data-testid="pf2e-xp-input"
            @change="emit('patch-details', { xp: { ...xp, value: $event } })"
          />
          <span>/</span>
          <Pf2eDeltaInput
            :value="xp.max"
            :min="1"
            :label="t('pf2e.head.xpMax')"
            :disabled="!ctx.editable"
            data-testid="pf2e-xp-max-input"
            @change="emit('patch-details', { xp: { ...xp, max: $event } })"
          />
        </div>
        <DuiProgressBar :value="xp.value / xp.max" size="sm" :label="t('pf2e.character.xp')" />
      </div>
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 12px;
  background:
    linear-gradient(135deg, var(--dui-crimson-soft) 0%, transparent 52%), var(--dui-header-grad);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
}

.who {
  flex: 1 1 auto;
  min-width: 0;
}

.name {
  width: 100%;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.5rem;
  font-weight: 700;
}

.name:hover:not(:disabled),
.name:focus {
  border-color: var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.points {
  flex-direction: row;
  gap: 6px;
}

.points :deep(.name) {
  width: auto;
  padding: 0;
  font-family: inherit;
  font-size: 0.8rem;
  font-weight: 400;
}

.growth {
  display: flex;
  flex: none;
  align-items: flex-end;
  gap: 12px;
}

.level {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  color: var(--dui-text-muted);
  font-size: 0.7rem;
}

.level :deep(input) {
  width: 44px;
  font-size: 1.15rem;
}

.xp {
  display: grid;
  gap: 5px;
  color: var(--dui-text-muted);
}

.xp :deep(input) {
  width: 56px;
}
</style>
