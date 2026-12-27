<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, useI18n, vTooltip } from '@delve/ui';
import { SKILL_DEFINITIONS, SKILL_SLUGS } from '../../constants/index.js';
import type { FamiliarDerivedData } from '../../actors/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { FamiliarSystemData, Pf2eCustomModifierData } from '../../schemas/index.js';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import { formatBreakdownTooltip, formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Left column with Perception, all 16 skills and Attack Roll (`familiar/sheet.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  rawSys: FamiliarSystemData;
  derived: FamiliarDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'skill',
    ev?: MouseEvent,
  ];
}>();

const { t } = useI18n();

const skillRows = computed(() =>
  SKILL_SLUGS.map((slug) => ({
    slug,
    label: SKILL_DEFINITIONS[slug][props.locale],
    report: props.derived.skills[slug],
  })).sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);

const hintOf = (report: RollInspectionReport): string =>
  formatBreakdownTooltip(report, props.locale);

const setModifiers = (customModifiers: Pf2eCustomModifierData[]): void =>
  emit('patch-system', { customModifiers });
</script>

<template>
  <aside
    class="skills-sidebar"
    :aria-label="t('pf2e.familiar.skills')"
    data-testid="pf2e-familiar-skills"
  >
    <header class="side-head">
      <h3>{{ t('pf2e.familiar.skills') }}</h3>
    </header>

    <div v-if="derived.masterId" class="side-body">
      <!-- Perception -->
      <div class="stat-row perception-row">
        <button
          v-tooltip="hintOf(derived.perception)"
          type="button"
          class="stat-btn"
          :disabled="ctx.isCompendiumPreview"
          data-testid="pf2e-familiar-perception"
          @click="emit('roll-report', derived.perception, t('pf2e.common.perception'), 'check', $event)"
        >
          <span class="mod">{{ formatSigned(derived.perception.totalModifier) }}</span>
          <span class="name">{{ t('pf2e.common.perception') }}</span>
        </button>
        <Pf2eModifierList
          :report="derived.perception"
          :title="t('pf2e.common.perception')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="mod-btn"
              :aria-label="`${t('pf2e.modifiers.title')}: ${t('pf2e.common.perception')}`"
              data-testid="pf2e-familiar-perception-mods"
              @click="toggle"
            >
              <DuiIcon name="sliders-horizontal" :size="12" />
            </button>
          </template>
        </Pf2eModifierList>
      </div>

      <!-- 16 Skills sorted alphabetically -->
      <div v-for="skill in skillRows" :key="skill.slug" class="stat-row">
        <button
          v-tooltip="hintOf(skill.report)"
          type="button"
          class="stat-btn"
          :disabled="ctx.isCompendiumPreview"
          :data-testid="`pf2e-familiar-${skill.slug}`"
          @click="emit('roll-report', skill.report, skill.label, 'skill', $event)"
        >
          <span class="mod">{{ formatSigned(skill.report.totalModifier) }}</span>
          <span class="name">{{ skill.label }}</span>
        </button>
        <Pf2eModifierList
          :report="skill.report"
          :title="skill.label"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="mod-btn"
              :aria-label="`${t('pf2e.modifiers.title')}: ${skill.label}`"
              :data-testid="`pf2e-familiar-mods-${skill.slug}`"
              @click="toggle"
            >
              <DuiIcon name="sliders-horizontal" :size="12" />
            </button>
          </template>
        </Pf2eModifierList>
      </div>

      <!-- Attack Roll -->
      <div class="stat-row attack-row">
        <button
          v-tooltip="hintOf(derived.attack)"
          type="button"
          class="stat-btn attack-btn"
          :disabled="ctx.isCompendiumPreview"
          data-testid="pf2e-familiar-attack-roll"
          @click="emit('roll-report', derived.attack, t('pf2e.familiar.attackRoll'), 'check', $event)"
        >
          <strong class="name">{{ t('pf2e.familiar.attackRoll') }}</strong>
          <span class="mod">{{ formatSigned(derived.attack.totalModifier) }}</span>
        </button>
        <Pf2eModifierList
          :report="derived.attack"
          :title="t('pf2e.familiar.attackRoll')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button
              type="button"
              class="mod-btn"
              :aria-label="`${t('pf2e.modifiers.title')}: ${t('pf2e.familiar.attackRoll')}`"
              data-testid="pf2e-familiar-attack-mods"
              @click="toggle"
            >
              <DuiIcon name="sliders-horizontal" :size="12" />
            </button>
          </template>
        </Pf2eModifierList>
      </div>
    </div>

    <div v-else class="side-empty">
      <p class="pf2e-muted">{{ t('pf2e.familiar.selectMasterHint') }}</p>
    </div>
  </aside>
</template>

<style scoped>
.skills-sidebar {
  display: flex;
  flex: 0 0 190px;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--dui-border-brass);
  background: var(--dui-sunken);
}

.side-head {
  padding: 6px 10px;
  border-bottom: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
}

.side-head h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 0.96rem;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.side-body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  padding: 6px;
  overflow-y: auto;
}

.side-empty {
  padding: 12px 10px;
  font-size: 0.82rem;
}

.side-empty p {
  margin: 0;
}

.stat-row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.perception-row {
  margin-bottom: 5px;
  padding-bottom: 5px;
  border-bottom: 1px solid var(--dui-divider);
}

.attack-row {
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid var(--dui-divider);
}

.stat-btn {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 3px 6px;
  border: 1px solid var(--dui-divider);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text);
  font: inherit;
  font-size: 0.82rem;
  text-align: left;
  cursor: pointer;
}

.stat-btn:hover {
  border-color: var(--dui-accent);
  background: var(--dui-hover);
}

.attack-btn {
  justify-content: space-between;
  border-color: var(--dui-border-brass);
}

.mod {
  flex: none;
  min-width: 24px;
  color: var(--dui-accent);
  font-weight: 700;
  text-align: center;
}

.name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mod-btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-muted);
  opacity: 0.45;
  cursor: pointer;
}

.stat-row:hover .mod-btn,
.mod-btn:focus-visible {
  opacity: 1;
  color: var(--dui-accent);
  background: var(--dui-hover);
}
</style>
