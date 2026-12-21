<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { DuiBadge, DuiButton, DuiDialog, DuiSwitch, useI18n } from '@delve/ui';
import { ATTRIBUTE_ABBREVIATIONS, type AttributeSlug } from '../../constants/index.js';
import {
  allowedBoostsForTier,
  computeAbcAttributes,
  type AttributeBoostMatrix,
} from './characterSheetData.js';
import { formatSigned, getAttributeShort, type Pf2eLocale } from '../pf2eSheetHelpers.js';

const props = defineProps<{
  open: boolean;
  level: number;
  locale: Pf2eLocale;
  matrix: AttributeBoostMatrix;
  currentAbilities: Record<AttributeSlug, number>;
  apexAttr: AttributeSlug | null;
  gradualAbilityBoosts: boolean;
}>();

const emit = defineEmits<{
  'update:open': [val: boolean];
  apply: [payload: { matrix: AttributeBoostMatrix; abilities: Record<AttributeSlug, number> }];
}>();

const { t } = useI18n();

function cloneMatrix(m: AttributeBoostMatrix): AttributeBoostMatrix {
  return {
    ancestry: [...m.ancestry],
    ancestryFlaws: [...m.ancestryFlaws],
    background: [...m.background],
    class: m.class,
    free1: [...m.free1],
    level5: [...m.level5],
    level10: [...m.level10],
    level15: [...m.level15],
    level20: [...m.level20],
    voluntaryFlaws: [...m.voluntaryFlaws],
    voluntaryBoost: m.voluntaryBoost,
    manualMode: m.manualMode,
  };
}

const draft = ref<AttributeBoostMatrix>(cloneMatrix(props.matrix));
const manualAbilities = ref<Record<AttributeSlug, number>>({ ...props.currentAbilities });

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    draft.value = cloneMatrix(props.matrix);
    manualAbilities.value = { ...props.currentAbilities };
  },
);

const computedAbc = computed(() =>
  computeAbcAttributes(draft.value, props.level, {
    gradualAbilityBoosts: props.gradualAbilityBoosts,
  }),
);

const previewAbilities = computed<Record<AttributeSlug, number>>(() =>
  draft.value.manualMode ? manualAbilities.value : computedAbc.value.modifiers,
);

type ArrayBoostKey =
  | 'ancestry'
  | 'ancestryFlaws'
  | 'background'
  | 'free1'
  | 'level5'
  | 'level10'
  | 'level15'
  | 'level20'
  | 'voluntaryFlaws';

function toggleInRow(key: ArrayBoostKey, attr: AttributeSlug, maxCount: number): void {
  const list = [...draft.value[key]];
  const idx = list.indexOf(attr);
  if (idx >= 0) {
    list.splice(idx, 1);
  } else if (list.length < maxCount) {
    list.push(attr);
  }
  draft.value = { ...draft.value, [key]: list };
}

function setSingle(key: 'class' | 'voluntaryBoost', attr: AttributeSlug): void {
  draft.value = { ...draft.value, [key]: draft.value[key] === attr ? null : attr };
}

function stepManual(attr: AttributeSlug, delta: number): void {
  const next = Math.max(-5, Math.min(10, (manualAbilities.value[attr] ?? 0) + delta));
  manualAbilities.value = { ...manualAbilities.value, [attr]: next };
}

function tierCap(tier: 5 | 10 | 15 | 20): number {
  return allowedBoostsForTier(tier, props.level, props.gradualAbilityBoosts);
}

function submit(): void {
  emit('apply', {
    matrix: cloneMatrix(draft.value),
    abilities: { ...previewAbilities.value },
  });
  emit('update:open', false);
}
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.character.abcBuilder.title')"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="abc-wrap" data-testid="pf2e-abc-builder">
      <!-- Live 6-Attribute Result Strip -->
      <div class="pf2e-grid-6">
        <div v-for="attr in ATTRIBUTE_ABBREVIATIONS" :key="attr" class="pf2e-stat-box abc-total">
          <span class="pf2e-stat-label">{{ getAttributeShort(attr, locale) }}</span>
          <span class="pf2e-stat-val accent">
            {{ formatSigned(previewAbilities[attr]) }}
            <sup v-if="!draft.manualMode && computedAbc.partials[attr]" class="abc-partial">½</sup>
          </span>
          <DuiBadge v-if="apexAttr === attr" tone="accent">
            {{ t('pf2e.character.abcBuilder.apex') }}
          </DuiBadge>
          <div v-if="draft.manualMode" class="pf2e-row">
            <button type="button" class="pf2e-cond-btn" @click="stepManual(attr, -1)">-</button>
            <button type="button" class="pf2e-cond-btn" @click="stepManual(attr, 1)">+</button>
          </div>
        </div>
      </div>

      <div class="pf2e-row-between">
        <DuiSwitch
          :model-value="draft.manualMode"
          :label="t('pf2e.character.abcBuilder.manualMode')"
          @update:model-value="draft = { ...draft, manualMode: $event }"
        />
        <DuiBadge v-if="gradualAbilityBoosts" tone="accent">
          {{ t('pf2e.character.abcBuilder.gradualActive') }}
        </DuiBadge>
      </div>

      <div v-if="!draft.manualMode" class="abc-matrix">
        <!-- Ancestry Boosts (max 3) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.ancestryBoosts') }}</strong>
            <span class="pf2e-muted">{{ `${draft.ancestry.length} / 3` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn"
              :class="{ on: draft.ancestry.includes(attr) }"
              :data-testid="`abc-ancestry-${attr}`"
              @click="toggleInRow('ancestry', attr, 3)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Ancestry Flaw (max 1) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.ancestryFlaw') }}</strong>
            <span class="pf2e-muted">{{ `${draft.ancestryFlaws.length} / 1` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn flaw"
              :class="{ on: draft.ancestryFlaws.includes(attr) }"
              @click="toggleInRow('ancestryFlaws', attr, 1)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Background Boosts (max 2) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.backgroundBoosts') }}</strong>
            <span class="pf2e-muted">{{ `${draft.background.length} / 2` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn"
              :class="{ on: draft.background.includes(attr) }"
              :data-testid="`abc-background-${attr}`"
              @click="toggleInRow('background', attr, 2)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Class Key Boost (1) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.classBoost') }}</strong>
            <span class="pf2e-muted">{{ `${draft.class ? 1 : 0} / 1` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn"
              :class="{ on: draft.class === attr }"
              :data-testid="`abc-class-${attr}`"
              @click="setSingle('class', attr)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Level 1 Free Boosts (4) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.freeBoosts1') }}</strong>
            <span class="pf2e-muted">{{ `${draft.free1.length} / 4` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn"
              :class="{ on: draft.free1.includes(attr) }"
              :data-testid="`abc-free1-${attr}`"
              @click="toggleInRow('free1', attr, 4)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Voluntary Flaws (2-for-1) -->
        <div class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.voluntaryFlaws') }}</strong>
            <span class="pf2e-muted">{{ `${draft.voluntaryFlaws.length} / 2` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn flaw"
              :class="{ on: draft.voluntaryFlaws.includes(attr) }"
              @click="toggleInRow('voluntaryFlaws', attr, 2)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <div v-if="draft.voluntaryFlaws.length >= 2" class="abc-row">
          <div class="abc-row-lbl">
            <strong>{{ t('pf2e.character.abcBuilder.voluntaryBoost') }}</strong>
            <span class="pf2e-muted">{{ `${draft.voluntaryBoost ? 1 : 0} / 1` }}</span>
          </div>
          <div class="abc-cells">
            <button
              v-for="attr in ATTRIBUTE_ABBREVIATIONS"
              :key="attr"
              type="button"
              class="abc-btn"
              :class="{ on: draft.voluntaryBoost === attr }"
              @click="setSingle('voluntaryBoost', attr)"
            >
              {{ getAttributeShort(attr, locale) }}
            </button>
          </div>
        </div>

        <!-- Level 5, 10, 15, 20 Tiers -->
        <template
          v-for="tier in [
            { key: 'level5' as const, lv: 5 as const },
            { key: 'level10' as const, lv: 10 as const },
            { key: 'level15' as const, lv: 15 as const },
            { key: 'level20' as const, lv: 20 as const },
          ]"
          :key="tier.key"
        >
          <div v-if="tierCap(tier.lv) > 0" class="abc-row">
            <div class="abc-row-lbl">
              <strong>{{ t('pf2e.character.abcBuilder.levelBoosts', { lv: tier.lv }) }}</strong>
              <span class="pf2e-muted">{{ `${draft[tier.key].length} / ${tierCap(tier.lv)}` }}</span>
            </div>
            <div class="abc-cells">
              <button
                v-for="attr in ATTRIBUTE_ABBREVIATIONS"
                :key="attr"
                type="button"
                class="abc-btn"
                :class="{ on: draft[tier.key].includes(attr) }"
                @click="toggleInRow(tier.key, attr, tierCap(tier.lv))"
              >
                {{ getAttributeShort(attr, locale) }}
              </button>
            </div>
          </div>
        </template>
      </div>

      <div class="abc-footer">
        <DuiButton variant="secondary" size="sm" @click="emit('update:open', false)">
          {{ t('pf2e.character.abcBuilder.cancel') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          icon="check"
          size="sm"
          data-testid="pf2e-abc-apply"
          @click="submit"
        >
          {{ t('pf2e.character.abcBuilder.apply') }}
        </DuiButton>
      </div>
    </div>
  </DuiDialog>
</template>

<style scoped>
.abc-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.abc-total {
  align-items: center;
  text-align: center;
}

.abc-partial {
  font-size: 0.72em;
  color: var(--dui-text-muted);
}

.abc-matrix {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.abc-row {
  display: grid;
  grid-template-columns: 215px 1fr;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.abc-row-lbl {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 0.78rem;
}

.abc-row-lbl .pf2e-muted {
  white-space: nowrap;
  flex: none;
}

.abc-cells {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.abc-btn {
  padding: 4px 2px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.74rem;
  font-weight: 700;
  cursor: pointer;
}

.abc-btn:hover {
  border-color: var(--dui-border-brass);
  color: var(--dui-text);
}

.abc-btn.on {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.abc-btn.flaw.on {
  border-color: var(--dui-danger);
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
}

.abc-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dui-border);
}
</style>
