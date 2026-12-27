<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiDialog, DuiIcon, DuiIconButton, DuiSelect, useI18n, vTooltip } from '@delve/ui';
import { SAVE_TYPES, SPEED_LABELS, SPEED_TYPES } from '../../constants/index.js';
import { troopThresholdForHp, unrecoverableHp, type NpcDerivedData } from '../../actors/index.js';
import { initiativeStatistics } from '../../checks/initiative.js';
import { iwrLabel, type IwrProfile } from '../../damage/iwr.js';
import { resourcesOf } from '../../hud/extras.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { NpcSystemData } from '../../schemas/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import Pf2eIwrEditor from '../Pf2eIwrEditor.vue';
import Pf2ePips from '../character/Pf2ePips.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  getSaveLabel,
  iwrSourceLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import Pf2eNoteField from './Pf2eNoteField.vue';
import Pf2eNpcSpeedsDialog from './Pf2eNpcSpeedsDialog.vue';
import Pf2eStatField from './Pf2eStatField.vue';

/** Always visible part of the sheet of a creature (`npc/partials/sidebar.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  derived: NpcDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-attributes': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save' | 'skill',
    ev?: MouseEvent,
  ];
}>();
const { t } = useI18n();

const attributes = computed(() => props.rawSys.attributes);
const hintOf = (report: RollInspectionReport): string =>
  formatBreakdownTooltip(report, props.locale);

// Portrait
const portrait = computed(() => {
  const { img, id, name } = props.actor;
  const src = img && (props.ctx.imageUrl?.(img) ?? img);
  return src || heraldicPortraitDataUrl({ seed: id, name, size: 256 });
});
function pickPortrait(): void {
  if (!props.ctx.editable) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}

// Hit points
const lostHp = computed(() => unrecoverableHp(props.derived.synthetics));
const activeThresholdSegments = computed(
  () => troopThresholdForHp(props.derived.thresholds, props.derived.currentHp)?.segments ?? null,
);
const setHp = (patch: Record<string, unknown>): void =>
  emit('patch-attributes', { hp: { ...attributes.value.hp, ...patch } });

// Armor Class, hardness and the shield
const isHard = computed(
  () => props.derived.traits.includes('construct') || props.derived.hardness > 0,
);
function setShieldHp(value: number): void {
  const item = props.actor.items.find((it) => it.id === props.derived.shield?.itemId);
  if (!item) return;
  const { hp, maxHp: max } = props.derived.shield!;
  const stored = (item.system.hp as { value: number; max: number } | undefined) ?? {
    value: hp,
    max,
  };
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, hp: { ...stored, value } },
  });
}

// Initiative
const initiativeBlock = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.initiativeBlock?.() ?? null;
});
const initiative = computed(() => {
  const { selected = 'perception', options = [] } =
    initiativeStatistics(props.actor, props.locale) ?? {};
  return {
    selected,
    options: [...options].sort((a, b) => a.label.localeCompare(b.label, props.locale)),
  };
});

// Resources
const MYTHIC_POINTS = 3;
const isMythic = computed(() => props.derived.traits.includes('mythic'));
const resources = computed(() => resourcesOf(props.actor, props.locale));
function stepMythic(delta: number): void {
  const value = attributes.value.mythicPoints.value + delta;
  emit('patch-attributes', {
    mythicPoints: { value: Math.max(0, Math.min(MYTHIC_POINTS, value)) },
  });
}

// Immunities, weaknesses and resistances
const IWR_KINDS = ['immunities', 'weaknesses', 'resistances'] as const;
const editedIwr = ref<keyof IwrProfile | null>(null);
const iwr = computed(() =>
  IWR_KINDS.map((kind) => ({
    kind,
    entries: props.derived.iwr[kind].map((entry) => ({
      label: iwrLabel(entry, props.locale),
      source: iwrSourceLabel((entry as { source?: string }).source, props.locale),
    })),
  })).filter(({ entries }) => props.ctx.editable || entries.length > 0),
);

// Speeds
const editsSpeeds = ref(false);
const speeds = computed(() =>
  SPEED_TYPES.flatMap((type) => {
    const value = props.derived.speeds[type];
    const report = props.derived.speedReports[type];
    if (type === 'land' || !value) return [];
    const base = attributes.value.speed[type];
    return [
      {
        type,
        label: `${SPEED_LABELS[type][props.locale]} ${t('pf2e.common.feet', { n: value })}`,
        hint: report && hintOf(report),
        change: base === 0 || value === base ? undefined : value > base ? 'higher' : 'lower',
      },
    ];
  }),
);
</script>

<template>
  <aside class="side" :aria-label="t('pf2e.sidebar.label')" data-testid="pf2e-npc-sidebar">
    <!-- Portrait -->
    <div class="portrait">
      <button
        type="button"
        class="image"
        :disabled="!ctx.editable || !ctx.openFilePicker"
        :aria-label="t('pf2e.character.changePortrait')"
        :title="ctx.editable ? t('pf2e.character.changePortrait') : undefined"
        data-testid="pf2e-portrait-btn"
        @click="pickPortrait"
      >
        <img :src="portrait" :alt="actor.name" />
      </button>
      <DuiIconButton
        v-if="ctx.showImage && actor.img"
        class="show"
        icon="image"
        size="sm"
        :label="t('pf2e.character.showPortrait')"
        data-testid="pf2e-portrait-show"
        @click="ctx.showImage({ src: actor.img, title: actor.name })"
      />
    </div>

    <!-- Armor Class and hardness -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.armorClass') }}</h3>
        <Pf2eStatField
          class="main"
          :value="derived.ac.totalModifier"
          :base="attributes.ac"
          :label="t('pf2e.sidebar.armorClass')"
          :hint="hintOf(derived.ac)"
          :min="1"
          :disabled="!ctx.editable"
          data-testid="pf2e-npc-ac"
          @change="emit('patch-attributes', { ac: $event })"
        />
      </header>
      <Pf2eNoteField
        :value="attributes.acDetails"
        :placeholder="t('pf2e.npc.details.ac')"
        :disabled="!ctx.editable"
        data-testid="pf2e-npc-ac-details"
        @change="emit('patch-attributes', { acDetails: $event })"
      />
      <label v-if="isHard" class="resource">
        <span>{{ t('pf2e.common.hardness') }}</span>
        <Pf2eStatField
          :value="derived.hardness"
          :base="attributes.hardness"
          :label="t('pf2e.common.hardness')"
          :min="0"
          :disabled="!ctx.editable"
          data-testid="pf2e-npc-hardness"
          @change="emit('patch-attributes', { hardness: $event })"
        />
      </label>
    </section>

    <!-- Shield -->
    <section v-if="derived.shield" data-testid="pf2e-shield">
      <header>
        <h3>{{ t('pf2e.npc.shield') }}</h3>
        <DuiIconButton
          icon="shield-check"
          size="sm"
          :pressed="derived.shield.raised"
          :disabled="!ctx.editable || !derived.shield.itemId || derived.shield.broken"
          :label="
            t(derived.shield.raised ? 'pf2e.sidebar.lowerShield' : 'pf2e.sidebar.raiseShield')
          "
          data-testid="pf2e-shield-toggle"
          @click="actOnSheet(ctx, 'toggle-raise-shield')"
        />
      </header>
      <label class="resource">
        <span>{{ t('pf2e.sidebar.shieldHp') }}</span>
        <span class="ratio">
          <Pf2eDeltaInput
            :value="derived.shield.hp"
            :max="derived.shield.maxHp"
            :label="t('pf2e.sidebar.shieldHp')"
            :disabled="!ctx.editable || !derived.shield.itemId"
            data-testid="pf2e-shield-hp"
            @change="setShieldHp"
          />
          {{ `/ ${derived.shield.maxHp}` }}
        </span>
      </label>
      <ul class="tags">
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

    <!-- Hit points -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.hitPoints') }}</h3>
      </header>
      <div class="cells hp">
        <label>
          <span>{{ t('pf2e.sidebar.currentHp') }}</span>
          <Pf2eDeltaInput
            class="big"
            :value="derived.currentHp"
            :max="Math.max(0, derived.maxHp - lostHp)"
            :label="t('pf2e.common.currentHp')"
            :title="t('pf2e.character.hpDeltaHint')"
            :disabled="!ctx.editable"
            data-testid="pf2e-hp-input"
            @change="setHp({ value: $event })"
          />
        </label>
        <label>
          <span>
            {{ t('pf2e.sidebar.maxHp') }}
            <span
              v-if="lostHp > 0"
              class="bad"
              :title="t('pf2e.character.unrecoverableHp', { value: lostHp })"
              data-testid="pf2e-unrecoverable-hp"
              >*</span
            >
          </span>
          <Pf2eStatField
            class="big"
            :value="derived.maxHp"
            :base="attributes.hp.max"
            :label="t('pf2e.sidebar.maxHp')"
            :hint="hintOf(derived.maxHpReport)"
            :min="1"
            :disabled="!ctx.editable"
            data-testid="pf2e-npc-max-hp"
            @change="setHp({ max: $event })"
          />
        </label>
        <label>
          <span>{{ t('pf2e.sidebar.tempHp') }}</span>
          <Pf2eDeltaInput
            :value="attributes.hp.temp"
            :label="t('pf2e.character.tempHp')"
            :disabled="!ctx.editable"
            data-testid="pf2e-temp-hp-input"
            @change="setHp({ temp: $event })"
          />
        </label>
      </div>
      <Pf2eNoteField
        :value="attributes.hp.details"
        :placeholder="t('pf2e.npc.details.hp')"
        :disabled="!ctx.editable"
        data-testid="pf2e-npc-hp-details"
        @change="setHp({ details: $event })"
      />
    </section>

    <!-- Troop -->
    <section v-if="derived.thresholds.length > 0" data-testid="pf2e-npc-thresholds">
      <header>
        <h3 class="threshold-head">
          <DuiIcon name="users" :size="13" />
          <span>{{ t('pf2e.npc.thresholds') }}</span>
        </h3>
      </header>
      <ul class="lines">
        <li
          v-for="step in derived.thresholds"
          :key="step.segments"
          class="threshold"
          :class="{ selected: step.segments === activeThresholdSegments }"
          :data-selected="step.segments === activeThresholdSegments ? 'true' : undefined"
          data-testid="pf2e-npc-threshold"
        >
          <span>{{ t('pf2e.npc.segments', { n: step.segments }) }}</span>
          <strong class="threshold-hp">{{ step.hp }} {{ t('pf2e.common.hp') }}</strong>
        </li>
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
          :class="{ blocked: initiativeBlock }"
          :disabled="ctx.isCompendiumPreview"
          :aria-disabled="initiativeBlock !== null"
          :label="
            initiativeBlock
              ? t(`pf2e.character.initiativeBlock.${initiativeBlock}`, { actor: actor.name })
              : t('pf2e.sidebar.rollInitiative')
          "
          data-testid="pf2e-npc-initiative"
          @click="initiativeBlock || actOnSheet(ctx, 'roll-initiative', $event)"
        />
        <DuiSelect
          class="statistic"
          :model-value="initiative.selected"
          :options="initiative.options"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-npc-initiative-select"
          @update:model-value="emit('patch-attributes', { initiativeStatistic: $event })"
        />
      </div>
    </section>

    <!-- Resources -->
    <section v-if="isMythic || resources.length > 0" data-testid="pf2e-resources">
      <header>
        <h3>{{ t('pf2e.sidebar.resources') }}</h3>
      </header>
      <Pf2ePips
        v-if="isMythic"
        :label="t('pf2e.npc.mythicPoints')"
        :value="attributes.mythicPoints.value"
        :max="MYTHIC_POINTS"
        icon="circle-dot"
        :disabled="!ctx.editable"
        data-testid="pf2e-npc-mythic"
        @step="stepMythic"
      />
      <label v-for="res in resources" :key="res.key" class="resource">
        <span>{{ res.label }}</span>
        <span class="ratio">
          <Pf2eDeltaInput
            :value="res.value"
            :max="res.max"
            :label="res.label"
            :disabled="!ctx.editable"
            :data-testid="`pf2e-resource-${res.key}`"
            @change="actOnSheet(ctx, `adjust-resource:${res.key}:${$event - res.value}`)"
          />
          {{ `/ ${res.max}` }}
        </span>
      </label>
    </section>

    <!-- Immunities, weaknesses and resistances -->
    <section v-for="{ kind, entries } in iwr" :key="kind" :data-testid="`pf2e-iwr-${kind}`">
      <header>
        <h3>{{ t(`pf2e.sidebar.${kind}`) }}</h3>
        <DuiIconButton
          v-if="ctx.editable"
          icon="pencil"
          size="sm"
          :label="t('pf2e.npc.editList', { name: t(`pf2e.sidebar.${kind}`) })"
          :data-testid="`pf2e-edit-${kind}`"
          @click="editedIwr = kind"
        />
      </header>
      <ul v-if="entries.length > 0" class="tags">
        <li v-for="entry in entries" :key="entry.label" v-tooltip="entry.source">
          {{ entry.label }}
        </li>
      </ul>
    </section>

    <!-- Saving throws -->
    <section>
      <header>
        <h3>{{ t('pf2e.sidebar.saves') }}</h3>
      </header>
      <ul class="lines">
        <li v-for="save in SAVE_TYPES" :key="save">
          <button
            v-tooltip="hintOf(derived.saves[save])"
            type="button"
            class="pf2e-link-btn"
            :disabled="ctx.isCompendiumPreview"
            :aria-label="t('pf2e.sidebar.rollSave', { name: getSaveLabel(save, locale) })"
            :data-testid="`pf2e-roll-${save}`"
            @click="
              emit('roll-report', derived.saves[save], getSaveLabel(save, locale), 'save', $event)
            "
          >
            {{ getSaveLabel(save, locale) }}
          </button>
          <Pf2eStatField
            :value="derived.saves[save].totalModifier"
            :base="attributes.saves[save]"
            :label="getSaveLabel(save, locale)"
            signed
            :disabled="!ctx.editable"
            :data-testid="`pf2e-npc-${save}`"
            @change="emit('patch-attributes', { saves: { ...attributes.saves, [save]: $event } })"
          />
        </li>
      </ul>
      <Pf2eNoteField
        :value="attributes.saves.details"
        :placeholder="t('pf2e.npc.details.saves')"
        :disabled="!ctx.editable"
        data-testid="pf2e-npc-saves-details"
        @change="emit('patch-attributes', { saves: { ...attributes.saves, details: $event } })"
      />
    </section>

    <!-- Speeds -->
    <section data-testid="pf2e-npc-speeds">
      <header>
        <h3>{{ t('pf2e.npc.speeds') }}</h3>
        <DuiIconButton
          v-if="ctx.editable"
          icon="pencil"
          size="sm"
          :label="t('pf2e.npc.editList', { name: t('pf2e.npc.speeds') })"
          data-testid="pf2e-edit-speeds"
          @click="editsSpeeds = true"
        />
      </header>
      <ul class="lines">
        <li>
          <span>{{ SPEED_LABELS.land[locale] }}</span>
          <Pf2eStatField
            :value="derived.speeds.land ?? 0"
            :base="attributes.speed.land"
            :label="SPEED_LABELS.land[locale]"
            :hint="derived.speedReports.land && hintOf(derived.speedReports.land)"
            :min="0"
            :disabled="!ctx.editable"
            data-testid="pf2e-npc-speed-land"
            @change="emit('patch-attributes', { speed: { ...attributes.speed, land: $event } })"
          />
        </li>
      </ul>
      <Pf2eNoteField
        :value="attributes.speed.notes"
        :placeholder="t('pf2e.npc.details.speeds')"
        :disabled="!ctx.editable"
        data-testid="pf2e-npc-speeds-details"
        @change="emit('patch-attributes', { speed: { ...attributes.speed, notes: $event } })"
      />
      <ul v-if="speeds.length > 0" class="tags">
        <li
          v-for="speed in speeds"
          :key="speed.type"
          v-tooltip="speed.hint"
          :data-change="speed.change"
          :data-testid="`pf2e-npc-speed-${speed.type}`"
        >
          {{ speed.label }}
        </li>
      </ul>
    </section>

    <Pf2eNpcSpeedsDialog
      :open="editsSpeeds"
      :speed="attributes.speed"
      :locale="locale"
      @close="editsSpeeds = false"
      @change="emit('patch-attributes', { speed: $event })"
    />
    <DuiDialog
      :open="editedIwr !== null"
      :title="editedIwr ? t(`pf2e.sidebar.${editedIwr}`) : ''"
      @update:open="editedIwr = null"
    >
      <Pf2eIwrEditor
        v-if="editedIwr"
        :only="editedIwr"
        :stored="attributes.iwr"
        :prepared="derived.iwr"
        :editable="ctx.editable"
        :locale="locale"
        @change="emit('patch-attributes', { iwr: $event })"
      />
    </DuiDialog>
  </aside>
</template>

<style scoped src="../character/sidebar.css"></style>
<style scoped>
/* Someone who only looks at the sheet sees plain numbers, not fields */
:deep(input:disabled) {
  border-color: transparent;
  background: none;
  opacity: 1;
}

.portrait {
  position: relative;
  flex: none;
  line-height: 0;
}

.image {
  width: 100%;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

.image img {
  width: 100%;
  height: 128px;
  object-fit: contain;
}

.show {
  position: absolute;
  right: 5px;
  bottom: 5px;
  background: var(--dui-panel);
}

.main {
  font-size: 1.1rem;
}

.hp {
  align-items: flex-start;
}

.hp :deep(input) {
  height: 32px;
  box-sizing: border-box;
}

.lines {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.lines li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 26px;
  font-size: 0.84rem;
}

.threshold-head {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.threshold {
  padding: 0 4px;
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-secondary);
}

.threshold .threshold-hp {
  font-weight: 500;
}

.threshold.selected {
  background: var(--dui-accent-soft);
  color: var(--dui-text);
  font-weight: 600;
}

.threshold.selected .threshold-hp {
  color: var(--dui-accent);
  font-weight: 700;
}

.bad {
  color: var(--dui-danger);
}

[data-change='higher'] {
  color: var(--dui-success);
}

[data-change='lower'] {
  color: var(--dui-danger);
}
</style>
