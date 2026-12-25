<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiDialog,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  useI18n,
  vTooltip,
  type SelectOption,
} from '@delve/ui';
import {
  PROFICIENCY_RANK_LABELS,
  SAVE_TYPES,
  SKILL_SLUGS,
  condenseSenses,
  senseLabel,
  type ProficiencyRank,
} from '../../constants/index.js';
import { getDyingDeathThreshold } from '../../combat/dying.js';
import { headerPoints } from '../../checks/rerolls.js';
import { unrecoverableHp, type CharacterDerivedData } from '../../actors/index.js';
import { iwrLabel, type IwrProfile } from '../../damage/iwr.js';
import { resourcesOf } from '../../hud/extras.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import Pf2eIwrEditor from '../Pf2eIwrEditor.vue';
import Pf2eMaxHp from '../Pf2eMaxHp.vue';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import Pf2ePips from './Pf2ePips.vue';
import {
  formatSigned,
  getProficiencyShort,
  getSaveLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

/** Always visible part of the sheet (`partials/sidebar.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'patch-conditions': [patch: Record<string, number | boolean | null>];
  'toggle-shield': [];
  'shield-hp': [value: number];
  resource: [key: string, delta: number];
  rest: [];
  'roll-initiative': [ev?: MouseEvent];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save',
    ev?: MouseEvent,
    secret?: boolean,
  ];
  'roll-recovery': [];
  'heroic-recovery': [];
}>();
const { t } = useI18n();

const conditionValue = (slug: string): number => {
  const value = props.rawSys.conditions[slug];
  return typeof value === 'number' ? value : 0;
};
const dying = computed(() => conditionValue('dying'));
const wounded = computed(() => conditionValue('wounded'));
const doomed = computed(() => conditionValue('doomed'));
const dyingLimit = computed(() => props.derived.dying.max);
const dyingMax = computed(() => getDyingDeathThreshold(doomed.value, dyingLimit.value));

/** Healing stops here while a part of the hit points is lost for now. */
const healableHp = computed(() =>
  Math.max(0, props.derived.maxHp - unrecoverableHp(props.derived.synthetics)),
);
const canRecoverHeroically = computed(() => {
  const points = headerPoints(props.actor, (key) => props.ctx.getSystemSetting?.(key));
  return dying.value > 0 && points.slug === 'hero-points' && points.value > 0;
});

function setHp(patch: Record<string, unknown>): void {
  emit('patch-attributes', { hp: { ...props.rawSys.attributes.hp, ...patch } });
}

function stepCondition(slug: 'dying' | 'wounded', delta: number, max: number): void {
  const next = Math.max(0, Math.min(max, conditionValue(slug) + delta));
  emit('patch-conditions', { [slug]: next || null });
}

const resources = computed(() => resourcesOf(props.actor, props.locale));
const senses = computed(() =>
  condenseSenses(props.derived.senses).map((sense) => senseLabel(sense, props.locale)),
);

/** Rolled once an encounter (`CharacterSheetPF2e#toggleInitiativeLink`). */
const initiativeBlock = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.initiativeBlock?.() ?? null;
});
const initiativeOptions = computed<SelectOption<string>[]>(() =>
  [
    { value: 'perception', label: t('pf2e.common.perception') },
    ...SKILL_SLUGS.map((slug) => props.derived.skills[slug])
      .concat(props.derived.loreSkills)
      .map((skill) => ({
        value: skill.slug,
        label: props.locale === 'ru' ? skill.labelRu : skill.labelEn,
      })),
  ].sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);

const rankName = (rank: ProficiencyRank): string => PROFICIENCY_RANK_LABELS[rank][props.locale];

const IWR_KINDS = ['immunities', 'weaknesses', 'resistances'] as const;
const editedIwr = ref<keyof IwrProfile | null>(null);
const iwr = computed(() =>
  IWR_KINDS.map((kind) => ({
    kind,
    entries: props.derived.iwr[kind].map((entry) => iwrLabel(entry, props.locale)),
  })),
);

const setModifiers = (customModifiers: unknown[]): void =>
  emit('patch-system', { customModifiers });
</script>

<template>
  <aside class="side" :aria-label="t('pf2e.sidebar.label')" data-testid="pf2e-sidebar">
    <!-- Hit points -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.hitPoints') }}</h3>
        <Pf2eModifierList
          :report="derived.hitPoints"
          :title="t('pf2e.sidebar.hitPoints')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button type="button" class="more" data-testid="pf2e-hp-modifiers" @click="toggle">
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>
      <div class="cells hp">
        <label>
          <span>{{ t('pf2e.sidebar.tempHp') }}</span>
          <Pf2eDeltaInput
            :value="derived.tempHp"
            :label="t('pf2e.character.tempHp')"
            :disabled="!ctx.editable"
            data-testid="pf2e-temp-hp-input"
            @change="setHp({ temp: $event })"
          />
        </label>
        <label>
          <span>{{ t('pf2e.sidebar.currentHp') }}</span>
          <Pf2eDeltaInput
            class="big"
            :value="derived.currentHp"
            :max="healableHp"
            :label="t('pf2e.common.currentHp')"
            :title="t('pf2e.character.hpDeltaHint')"
            :disabled="!ctx.editable"
            data-testid="pf2e-hp-input"
            @change="setHp({ value: $event })"
          />
        </label>
        <div class="cell">
          <span>{{ t('pf2e.sidebar.maxHp') }}</span>
          <Pf2eMaxHp class="big" :max-hp="derived.maxHp" :synthetics="derived.synthetics" />
        </div>
      </div>
      <div class="dying">
        <DuiIconButton
          icon="dice-d20"
          size="sm"
          :disabled="dying < 1 || !ctx.editable"
          :label="t('pf2e.character.recoveryCheck', { dc: derived.dying.recoveryDC + dying })"
          data-testid="pf2e-recovery-check-btn"
          @click="emit('roll-recovery')"
        />
        <Pf2ePips
          :label="t('pf2e.character.dyingShort')"
          :value="dying"
          :max="dying >= dyingMax ? dyingLimit : dyingMax"
          :skulls="dying >= dyingMax ? 0 : doomed"
          :dead="dying >= dyingMax"
          icon="circle-x"
          :disabled="!ctx.editable"
          data-testid="pf2e-dying"
          @step="stepCondition('dying', $event, dyingMax)"
        />
        <Pf2ePips
          :label="t('pf2e.character.woundedShort')"
          :value="wounded"
          :max="dyingLimit - 1"
          icon="circle-dot"
          :disabled="!ctx.editable"
          data-testid="pf2e-wounded"
          @step="stepCondition('wounded', $event, dyingLimit - 1)"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="bed"
          size="sm"
          :label="t('pf2e.character.restForTheNight')"
          data-testid="pf2e-rest-btn"
          @click="emit('rest')"
        />
      </div>
      <DuiButton
        v-if="ctx.editable && canRecoverHeroically"
        v-tooltip="t('pf2e.sidebar.heroicHint')"
        variant="secondary"
        size="sm"
        class="heroic"
        data-testid="pf2e-heroic-recovery-btn"
        @click="emit('heroic-recovery')"
      >
        {{ t('pf2e.character.heroicRecovery') }}
      </DuiButton>
    </section>

    <!-- Stamina and Resolve of the variant rule -->
    <section v-if="derived.stamina" data-testid="pf2e-stamina">
      <header>
        <h3>{{ t('pf2e.sidebar.stamina') }}</h3>
      </header>
      <div class="cells">
        <label>
          <span>{{ t('pf2e.sidebar.staminaShort') }}</span>
          <span class="ratio">
            <Pf2eDeltaInput
              :value="derived.stamina.value"
              :max="derived.stamina.max"
              :label="t('pf2e.sidebar.staminaShort')"
              :disabled="!ctx.editable"
              data-testid="pf2e-stamina-input"
              @change="
                emit('patch-attributes', { sp: { value: $event, max: derived.stamina!.max } })
              "
            />
            {{ `/ ${derived.stamina.max}` }}
          </span>
        </label>
        <label>
          <span>{{ t('pf2e.sidebar.resolve') }}</span>
          <span class="ratio">
            <Pf2eDeltaInput
              :value="derived.stamina.resolve"
              :max="derived.stamina.maxResolve"
              :label="t('pf2e.sidebar.resolve')"
              :disabled="!ctx.editable"
              data-testid="pf2e-resolve-input"
              @change="emit('patch-attributes', { resolve: { value: $event } })"
            />
            {{ `/ ${derived.stamina.maxResolve}` }}
          </span>
        </label>
      </div>
    </section>

    <!-- Armor Class and the shield -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.armorClass') }}</h3>
        <Pf2eModifierList
          :report="derived.ac"
          :title="t('pf2e.sidebar.armorClass')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button type="button" class="more" data-testid="pf2e-ac-modifiers" @click="toggle">
              {{ t('pf2e.modifiers.title') }}
            </button>
          </template>
        </Pf2eModifierList>
      </header>
      <div class="cells armor">
        <div class="cell">
          <span>{{ t('pf2e.common.ac') }}</span>
          <strong class="big accent" data-testid="pf2e-ac">{{ derived.ac.dc }}</strong>
        </div>
        <template v-if="derived.shield">
          <label>
            <span>{{ t('pf2e.sidebar.shieldHp') }}</span>
            <span class="ratio">
              <Pf2eDeltaInput
                :value="derived.shield.hp"
                :max="derived.shield.maxHp"
                :label="t('pf2e.sidebar.shieldHp')"
                :disabled="!ctx.editable || !derived.shield.itemId"
                data-testid="pf2e-shield-hp"
                @change="emit('shield-hp', $event)"
              />
              {{ `/ ${derived.shield.maxHp}` }}
            </span>
          </label>
          <DuiIconButton
            icon="shield-check"
            size="sm"
            :pressed="derived.shield.raised"
            :disabled="!ctx.editable || !derived.shield.itemId || derived.shield.broken"
            :label="
              t(derived.shield.raised ? 'pf2e.sidebar.lowerShield' : 'pf2e.sidebar.raiseShield')
            "
            data-testid="pf2e-shield-toggle"
            @click="emit('toggle-shield')"
          />
        </template>
      </div>
      <ul v-if="derived.shield" class="tags" data-testid="pf2e-shield">
        <li v-tooltip="t('pf2e.sidebar.shieldAc')">
          <DuiIcon name="shield" :size="12" />{{ formatSigned(derived.shield.acBonus) }}
        </li>
        <li>{{ `${t('pf2e.common.hardness')} ${derived.shield.hardness}` }}</li>
        <li>{{ `${t('pf2e.common.bt')} ${derived.shield.brokenThreshold}` }}</li>
        <li v-if="derived.shield.destroyed || derived.shield.broken" class="bad">
          {{ t(derived.shield.destroyed ? 'pf2e.sidebar.destroyed' : 'pf2e.sidebar.broken') }}
        </li>
      </ul>
    </section>

    <!-- Special resources of classes and rules -->
    <section v-if="resources.length > 0" data-testid="pf2e-resources">
      <header>
        <h3>{{ t('pf2e.sidebar.resources') }}</h3>
      </header>
      <label v-for="res in resources" :key="res.key" class="resource">
        <span>{{ res.label }}</span>
        <span class="ratio">
          <Pf2eDeltaInput
            :value="res.value"
            :max="res.max"
            :label="res.label"
            :disabled="!ctx.editable"
            :data-testid="`pf2e-resource-${res.key}`"
            @change="emit('resource', res.key, $event - res.value)"
          />
          {{ `/ ${res.max}` }}
        </span>
      </label>
    </section>

    <!-- Perception -->
    <section>
      <header>
        <h3>{{ t('pf2e.common.perception') }}</h3>
      </header>
      <div class="roll">
        <DuiIconButton
          icon="dice-d20"
          size="sm"
          :label="t('pf2e.sidebar.perceptionCheck')"
          data-testid="pf2e-roll-perception"
          @click="
            emit('roll-report', derived.perception, t('pf2e.common.perception'), 'check', $event)
          "
        />
        <DuiIconButton
          icon="eye-off"
          size="sm"
          :label="t('pf2e.sidebar.secretCheck')"
          data-testid="pf2e-roll-perception-secret"
          @click="
            emit(
              'roll-report',
              derived.perception,
              t('pf2e.common.perception'),
              'check',
              $event,
              true,
            )
          "
        />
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
              class="mod"
              data-testid="pf2e-perception-modifiers"
              @click="toggle"
            >
              {{ formatSigned(derived.perception.totalModifier) }}
            </button>
          </template>
        </Pf2eModifierList>
        <span
          v-tooltip="rankName(derived.ranks.perception)"
          class="pf2e-rank-pill"
          :data-rank="derived.ranks.perception"
          data-testid="pf2e-perception-rank"
        >
          {{ getProficiencyShort(derived.ranks.perception, locale) }}
        </span>
      </div>
      <ul v-if="senses.length > 0" class="tags" data-testid="pf2e-senses">
        <li v-for="sense in senses" :key="sense">{{ sense }}</li>
      </ul>
    </section>

    <!-- Initiative -->
    <section>
      <header>
        <h3>{{ t('pf2e.character.initiative') }}</h3>
      </header>
      <div class="roll">
        <DuiIconButton
          icon="dice-d20"
          size="sm"
          class="initiative"
          :class="{ blocked: initiativeBlock }"
          :aria-disabled="initiativeBlock !== null"
          :label="
            initiativeBlock
              ? t(`pf2e.character.initiativeBlock.${initiativeBlock}`, { actor: actor.name })
              : t('pf2e.sidebar.rollInitiative')
          "
          data-testid="pf2e-roll-initiative-btn"
          @click="initiativeBlock || emit('roll-initiative', $event)"
        />
        <Pf2eModifierList
          :report="derived.initiative"
          :title="t('pf2e.character.initiative')"
          :stored="rawSys.customModifiers"
          :editable="ctx.editable"
          :locale="locale"
          @change="setModifiers"
        >
          <template #default="{ toggle }">
            <button type="button" class="mod" @click="toggle">
              {{ formatSigned(derived.initiativeModifier) }}
            </button>
          </template>
        </Pf2eModifierList>
        <DuiSelect
          class="statistic"
          :model-value="rawSys.attributes.initiativeStatistic"
          :options="initiativeOptions"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-initiative-select"
          @update:model-value="emit('patch-attributes', { initiativeStatistic: $event })"
        />
      </div>
    </section>

    <!-- Saving throws -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.saves') }}</h3>
      </header>
      <ul class="saves">
        <li v-for="save in SAVE_TYPES" :key="save">
          <span class="save-name">{{ getSaveLabel(save, locale) }}</span>
          <span
            v-tooltip="rankName(derived.ranks[save])"
            class="pf2e-rank-pill"
            :data-rank="derived.ranks[save]"
          >
            {{ getProficiencyShort(derived.ranks[save], locale) }}
          </span>
          <span class="roll">
            <DuiIconButton
              icon="dice-d20"
              size="sm"
              :label="t('pf2e.sidebar.rollSave', { name: getSaveLabel(save, locale) })"
              :data-testid="`pf2e-roll-${save}`"
              @click="
                emit('roll-report', derived.saves[save], getSaveLabel(save, locale), 'save', $event)
              "
            />
            <Pf2eModifierList
              :report="derived.saves[save]"
              :title="getSaveLabel(save, locale)"
              :stored="rawSys.customModifiers"
              :editable="ctx.editable"
              :locale="locale"
              @change="setModifiers"
            >
              <template #default="{ toggle }">
                <button
                  type="button"
                  class="mod"
                  :data-testid="`pf2e-${save}-modifiers`"
                  @click="toggle"
                >
                  {{ formatSigned(derived.saves[save].totalModifier) }}
                </button>
              </template>
            </Pf2eModifierList>
          </span>
        </li>
      </ul>
    </section>

    <!-- Immunities, weaknesses and resistances -->
    <section v-for="{ kind, entries } in iwr" :key="kind" :data-testid="`pf2e-iwr-${kind}`">
      <header>
        <h3>{{ t(`pf2e.sidebar.${kind}`) }}</h3>
        <button
          v-if="ctx.editable"
          type="button"
          class="more"
          :data-testid="`pf2e-edit-${kind}`"
          @click="editedIwr = kind"
        >
          {{ t('pf2e.iwr.edit') }}
        </button>
      </header>
      <ul v-if="entries.length > 0" class="tags">
        <li v-for="entry in entries" :key="entry">{{ entry }}</li>
      </ul>
    </section>

    <DuiDialog
      :open="editedIwr !== null"
      :title="editedIwr ? t(`pf2e.sidebar.${editedIwr}`) : ''"
      @update:open="editedIwr = null"
    >
      <Pf2eIwrEditor
        v-if="editedIwr"
        :only="editedIwr"
        :stored="rawSys.attributes.iwr"
        :prepared="derived.iwr"
        :editable="ctx.editable"
        :locale="locale"
        @change="emit('patch-attributes', { iwr: $event })"
      />
    </DuiDialog>
  </aside>
</template>

<style scoped>
.side {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 9px;
  width: 204px;
  overflow: hidden auto;
  padding: 8px 9px 12px;
  border-right: 2px solid var(--dui-border-brass-strong);
  background: var(--dui-sunken);
}

section {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  border-bottom: 1px solid var(--dui-border-brass);
}

h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 0.95rem;
  line-height: 1.35;
}

.heroic {
  padding-inline: 4px;
  font-size: 0.74rem;
}

.more {
  padding: 0;
  border: 0;
  background: none;
  color: var(--dui-text-muted);
  font-size: 0.68rem;
  cursor: pointer;
}

.more:hover,
.mod:hover {
  color: var(--dui-accent);
}

.cells {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 6px;
}

.cells > label,
.cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

label > span:first-child,
.cell > span {
  color: var(--dui-text-muted);
  font-size: 0.68rem;
}

.cells :deep(input) {
  width: 46px;
}

.cells .big,
.cells :deep(input.big) {
  min-width: 46px;
  font-size: 1.15rem;
  line-height: 28px;
  text-align: center;
}

.accent {
  color: var(--dui-accent);
}

.ratio {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--dui-text);
  font-size: 0.82rem;
}

.dying {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.resource {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.resource > span:first-child {
  min-width: 0;
  color: var(--dui-text);
  font-size: 0.78rem;
  overflow-wrap: anywhere;
}

.resource > .ratio {
  flex: none;
  white-space: nowrap;
}

.resource :deep(input) {
  width: 38px;
}

.roll {
  display: flex;
  align-items: center;
  gap: 3px;
}

.mod {
  min-width: 34px;
  padding: 2px 4px;
  border: 0;
  background: none;
  color: var(--dui-text);
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
}

.statistic {
  flex: 1 1 auto;
  min-width: 0;
}

.blocked {
  opacity: 0.5;
  cursor: not-allowed;
}

.saves {
  display: grid;
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.saves li {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 5px;
}

.save-name {
  font-size: 0.84rem;
}

.pf2e-rank-pill {
  cursor: default;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tags li {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border: 1px solid var(--dui-border-brass);
  border-radius: 3px;
  background: var(--dui-panel);
  font-size: 0.72rem;
}

.tags .bad {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}
</style>
