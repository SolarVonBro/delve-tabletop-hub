<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSwitch,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import { slugifyPf2e } from '../../constants/index.js';
import { copperToCoins } from '../../inventory/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { calculateCraftBatch } from './characterSheetData.js';
import { formatCoinsLabel, formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save' | 'skill',
    ev?: MouseEvent,
  ];
}>();

const { t } = useI18n();

const newFormulaName = ref('');
const newFormulaLevel = ref<number | null>(1);
const newFormulaPriceGp = ref<number | null>(4);

const calcName = ref('');
const calcLevel = ref<number | null>(1);
const calcPriceGp = ref<number | null>(10);
const calcBatchSize = ref<number | null>(1);
const calcHasFormula = ref(true);

const formulas = computed(() => props.rawSys.crafting.formulas);
const vials = computed(() => props.rawSys.crafting.versatileVials);
const infusions = computed(() => props.rawSys.crafting.dailyInfusions);

const craftEstimate = computed(() =>
  calculateCraftBatch({
    itemLevel: calcLevel.value ?? 1,
    unitPriceCp: Math.round((calcPriceGp.value ?? 0) * 100),
    batchSize: calcBatchSize.value ?? 1,
    hasFormula: calcHasFormula.value,
    characterLevel: props.derived.level,
    craftingRank: props.rawSys.proficiencies.skills.crafting,
  }),
);

function patchCrafting(patch: Partial<CharacterSystemData['crafting']>): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    crafting: { ...props.rawSys.crafting, ...patch },
  });
}

function addFormula(): void {
  const name = newFormulaName.value.trim();
  if (!name || !props.ctx.editable) return;
  const entry = {
    id: `formula-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    slug: slugifyPf2e(name),
    level: Math.max(0, Math.min(20, Math.trunc(newFormulaLevel.value ?? 1))),
    priceCp: Math.max(0, Math.round((newFormulaPriceGp.value ?? 0) * 100)),
    img: '',
  };
  patchCrafting({ formulas: [...formulas.value, entry] });
  newFormulaName.value = '';
}

function removeFormula(id: string): void {
  if (!props.ctx.editable) return;
  patchCrafting({ formulas: formulas.value.filter((f) => f.id !== id) });
}

function selectFormulaForCalc(f: CharacterSystemData['crafting']['formulas'][number]): void {
  calcName.value = f.name;
  calcLevel.value = f.level;
  calcPriceGp.value = Number((f.priceCp / 100).toFixed(2));
  calcHasFormula.value = true;
}

function onDropFormula(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as {
      id?: string;
      name?: string;
      level?: number;
      priceCp?: number;
    };
    if (!parsed.name) return;
    const id = parsed.id || `formula-${Date.now()}`;
    if (formulas.value.some((f) => f.id === id)) return;
    patchCrafting({
      formulas: [
        ...formulas.value,
        {
          id,
          name: parsed.name,
          slug: slugifyPf2e(parsed.name),
          level: Math.max(0, Math.min(20, Number(parsed.level ?? 1))),
          priceCp: Math.max(0, Number(parsed.priceCp ?? 0)),
          img: '',
        },
      ],
    });
  } catch {
    // ignore invalid drops
  }
}

function stepResource(
  key: 'versatileVials' | 'dailyInfusions',
  delta: number,
  nextMax?: number,
): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.crafting[key];
  const max = nextMax !== undefined ? Math.max(0, Math.min(50, Math.trunc(nextMax))) : cur.max;
  const value = Math.max(0, Math.min(max, cur.value + delta));
  patchCrafting({ [key]: { value, max } });
}

function rollCraftingCheck(ev?: MouseEvent): void {
  const craftSkill = props.derived.skills.crafting;
  const baseLabel = calcName.value.trim()
    ? `${t('pf2e.character.craftingTab')}: ${calcName.value.trim()} (${t('pf2e.common.dc')} ${craftEstimate.value.dc})`
    : `${t('pf2e.character.craftingTab')} (${t('pf2e.common.dc')} ${craftEstimate.value.dc})`;
  emit('roll-report', craftSkill.inspector, baseLabel, 'skill', ev);
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Alchemical / Class Crafting Resources -->
    <div class="pf2e-grid-2">
      <div class="pf2e-card">
        <div class="pf2e-card-head">
          <span>{{ t('pf2e.character.versatileVials') }}</span>
          <DuiBadge tone="accent">{{ `${vials.value} / ${vials.max}` }}</DuiBadge>
        </div>
        <div class="pf2e-row">
          <template v-if="ctx.editable">
            <DuiButton variant="secondary" size="sm" @click="stepResource('versatileVials', -1)">
              -1
            </DuiButton>
            <DuiButton variant="secondary" size="sm" @click="stepResource('versatileVials', 1)">
              +1
            </DuiButton>
            <span class="pf2e-muted">{{ t('pf2e.character.max') }}</span>
            <input
              type="number"
              class="pf2e-mini-num"
              :value="vials.max"
              min="0"
              max="50"
              @change="
                stepResource(
                  'versatileVials',
                  0,
                  Number(($event.target as HTMLInputElement).value) || 0,
                )
              "
            />
          </template>
        </div>
      </div>

      <div class="pf2e-card">
        <div class="pf2e-card-head">
          <span>{{ t('pf2e.character.dailyInfusions') }}</span>
          <DuiBadge tone="accent">{{ `${infusions.value} / ${infusions.max}` }}</DuiBadge>
        </div>
        <div class="pf2e-row">
          <template v-if="ctx.editable">
            <DuiButton variant="secondary" size="sm" @click="stepResource('dailyInfusions', -1)">
              -1
            </DuiButton>
            <DuiButton variant="secondary" size="sm" @click="stepResource('dailyInfusions', 1)">
              +1
            </DuiButton>
            <span class="pf2e-muted">{{ t('pf2e.character.max') }}</span>
            <input
              type="number"
              class="pf2e-mini-num"
              :value="infusions.max"
              min="0"
              max="50"
              @change="
                stepResource(
                  'dailyInfusions',
                  0,
                  Number(($event.target as HTMLInputElement).value) || 0,
                )
              "
            />
          </template>
        </div>
      </div>
    </div>

    <!-- Formula Book (Dropzone + Manual Add) -->
    <div class="pf2e-card" @dragover.prevent @drop.prevent.stop="onDropFormula($event)">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.character.formulaBook')} (${formulas.length})` }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="library"
          size="sm"
          @click="ctx.openCompendium({ tab: 'equipment' })"
        >
          {{ t('pf2e.character.browseFormulas') }}
        </DuiButton>
      </div>

      <div v-if="ctx.editable" class="pcr-formula-add">
        <DuiTextField
          v-model="newFormulaName"
          :placeholder="t('pf2e.character.formulaNamePlaceholder')"
          size="sm"
          data-testid="pf2e-formula-name-input"
          @keyup.enter="addFormula"
        />
        <DuiNumberField
          v-model="newFormulaLevel"
          :label="t('pf2e.common.lv')"
          :min="0"
          :max="20"
          size="sm"
        />
        <DuiNumberField
          v-model="newFormulaPriceGp"
          :label="t('pf2e.item.priceGp')"
          :min="0"
          size="sm"
        />
        <DuiButton
          variant="primary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-formula-btn"
          @click="addFormula"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>

      <p v-if="formulas.length === 0" class="pf2e-muted">
        {{ t('pf2e.character.noFormulasYet') }}
      </p>
      <div
        v-for="f in formulas"
        :key="f.id"
        class="pf2e-list-item"
        data-testid="pf2e-formula-row"
      >
        <div class="pf2e-list-main">
          <DuiBadge tone="neutral">{{ `${t('pf2e.common.lv')} ${f.level}` }}</DuiBadge>
          <strong>{{ f.name }}</strong>
          <span class="pf2e-muted">{{ formatCoinsLabel(copperToCoins(f.priceCp), locale) }}</span>
        </div>
        <div class="pf2e-row">
          <DuiButton
            variant="secondary"
            size="sm"
            data-testid="pf2e-use-formula-btn"
            @click="selectFormulaForCalc(f)"
          >
            {{ t('pf2e.character.loadIntoCalc') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="removeFormula(f.id)"
          />
        </div>
      </div>
    </div>

    <!-- Crafting Calculator -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.character.craftCalculator') }}</span>
        <button
          type="button"
          class="pf2e-roll-btn primary"
          data-testid="pf2e-roll-crafting-btn"
          @click="rollCraftingCheck($event)"
        >
          {{
            `${t('pf2e.character.rollCrafting')} (${formatSigned(derived.skills.crafting.totalModifier)} · ${t('pf2e.common.dc')} ${craftEstimate.dc})`
          }}
        </button>
      </div>

      <div class="pf2e-grid-4">
        <DuiTextField
          v-model="calcName"
          :label="t('pf2e.character.craftItemName')"
          :disabled="!ctx.editable"
          size="sm"
        />
        <DuiNumberField
          v-model="calcLevel"
          :label="t('pf2e.common.level')"
          :min="0"
          :max="20"
          :disabled="!ctx.editable"
          size="sm"
        />
        <DuiNumberField
          v-model="calcPriceGp"
          :label="t('pf2e.item.priceGp')"
          :min="0"
          :disabled="!ctx.editable"
          size="sm"
        />
        <DuiNumberField
          v-model="calcBatchSize"
          :label="t('pf2e.character.batchSize')"
          :min="1"
          :max="20"
          :disabled="!ctx.editable"
          size="sm"
        />
      </div>

      <DuiSwitch
        v-model="calcHasFormula"
        :label="t('pf2e.character.hasFormula')"
        :disabled="!ctx.editable"
      />

      <div class="pf2e-grid-4">
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.craftDc') }}</span>
          <strong class="pf2e-stat-val accent">{{ craftEstimate.dc }}</strong>
        </div>
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.craftMaterials') }}</span>
          <strong class="pf2e-stat-val">
            {{ formatCoinsLabel(copperToCoins(craftEstimate.materialsCp), locale) }}
          </strong>
        </div>
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.craftSetupDays') }}</span>
          <strong class="pf2e-stat-val">{{ craftEstimate.setupDays }}</strong>
        </div>
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.craftDailyDiscount') }}</span>
          <strong class="pf2e-stat-val">
            {{ formatCoinsLabel(copperToCoins(craftEstimate.dailyDiscountCp), locale) }}
          </strong>
          <span v-if="craftEstimate.daysForFreeRemainder > 0" class="pf2e-stat-sub">
            {{ t('pf2e.character.daysToZero', { n: craftEstimate.daysForFreeRemainder }) }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pcr-formula-add {
  display: grid;
  grid-template-columns: 2fr 90px 110px auto;
  gap: 6px;
  align-items: end;
}
</style>
