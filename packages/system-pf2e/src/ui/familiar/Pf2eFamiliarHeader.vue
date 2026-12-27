<script setup lang="ts">
import { computed } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIcon, DuiIconButton, DuiSelect, useI18n, vTooltip, type SelectOption } from '@delve/ui';
import { SAVE_TYPES } from '../../constants/index.js';
import { getDyingDeathThreshold } from '../../combat/dying.js';
import { unrecoverableHp, type FamiliarDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import type { FamiliarSystemData, Pf2eCustomModifierData } from '../../schemas/index.js';
import { CREATURE_SIZE_LABELS } from '../compendiumBrowserConfig.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import Pf2eMaxHp from '../Pf2eMaxHp.vue';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import Pf2ePips from '../character/Pf2ePips.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  getSaveLabel,
  type ConditionPatch,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

/** Portrait, name, traits, size, master selector, HP/dying and defenses (`familiar/sheet.hbs`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: FamiliarSystemData;
  derived: FamiliarDerivedData;
  masterOptions: SelectOption<string>[];
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'patch-conditions': [patch: ConditionPatch];
  'roll-report': [report: RollInspectionReport, label: string, kind: 'save', ev?: MouseEvent];
  'roll-recovery': [];
}>();

const { t } = useI18n();

const portrait = computed(() => {
  const { img, id, name } = props.actor;
  const own = img && (props.ctx.imageUrl?.(img) ?? img);
  return own || heraldicPortraitDataUrl({ seed: id, name, size: 256 });
});
const canPickPortrait = computed(
  () => props.ctx.editable && props.ctx.openFilePicker !== undefined,
);

function pickPortrait(): void {
  if (!canPickPortrait.value) return;
  props.ctx.openFilePicker?.({
    accept: 'image',
    onPick: (img) => props.ctx.updateDocument({ img }),
  });
}

function showPortrait(): void {
  if (props.actor.img) {
    props.ctx.showImage?.({ src: props.actor.img, title: props.actor.name });
  }
}

function rename(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (name && name !== props.actor.name) props.ctx.updateDocument({ name });
  else field.value = props.actor.name;
}

const sizeLabel = computed(() => CREATURE_SIZE_LABELS[props.derived.effectiveSize][props.locale]);
const traits = computed(() =>
  props.derived.traits.map((slug) => ({
    slug,
    label: formatTraitLabel(slug, props.locale),
  })),
);

const conditionValue = (slug: string): number => {
  const value = props.rawSys.conditions[slug];
  return typeof value === 'number' ? value : 0;
};
const dying = computed(() => conditionValue('dying'));
const doomed = computed(() => conditionValue('doomed'));
const dyingLimit = computed(() => props.derived.dying.max);
const dyingMax = computed(() => getDyingDeathThreshold(doomed.value, dyingLimit.value));
const healableHp = computed(() =>
  Math.max(0, props.derived.maxHp - unrecoverableHp(props.derived.synthetics)),
);

function setHp(patch: Record<string, unknown>): void {
  emit('patch-attributes', { hp: { ...props.rawSys.attributes.hp, ...patch } });
}

function stepDying(delta: 1 | -1): void {
  const next = Math.max(0, Math.min(dyingMax.value, dying.value + delta));
  emit('patch-conditions', { dying: next || null });
}

const setModifiers = (customModifiers: Pf2eCustomModifierData[]): void =>
  emit('patch-system', { customModifiers });

const hintOf = (report: RollInspectionReport): string =>
  formatBreakdownTooltip(report, props.locale);
</script>

<template>
  <header class="pf2e-header head">
    <div class="portrait">
      <button
        type="button"
        class="image"
        :disabled="!canPickPortrait"
        :aria-label="canPickPortrait ? t('pf2e.character.changePortrait') : actor.name"
        :title="canPickPortrait ? t('pf2e.character.changePortrait') : undefined"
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
        @click="showPortrait"
      />
    </div>

    <div class="content">
      <div class="charname">
        <input
          v-if="ctx.editable"
          class="name-input"
          type="text"
          :value="actor.name"
          :placeholder="t('pf2e.familiar.title')"
          :aria-label="t('pf2e.familiar.title')"
          data-testid="pf2e-familiar-name"
          @change="rename"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <h2 v-else class="pf2e-name-title name-title" data-testid="pf2e-familiar-name">
          {{ actor.name }}
        </h2>

        <span class="type-pill" data-testid="pf2e-familiar-level">
          <span>{{ t('pf2e.familiar.title') }}</span>
          <strong v-if="derived.masterId">{{ derived.level }}</strong>
        </span>

        <div class="pf2e-head-actions">
          <DuiIconButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            icon="user-plus"
            size="sm"
            :label="t('pf2e.common.spawn')"
            @click="ctx.spawnTokenOnScene()"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
          />
          <DuiIconButton
            v-if="ctx.isGm && !ctx.isCompendiumPreview"
            icon="key-round"
            size="sm"
            :label="t('pf2e.common.ownership')"
            @click="ctx.openOwnership()"
          />
        </div>
      </div>

      <div class="sub-header">
        <ul class="pf2e-traits tags">
          <li
            v-for="tr in traits"
            :key="tr.slug"
            class="pf2e-trait"
            data-testid="pf2e-familiar-trait"
          >
            {{ tr.label }}
          </li>
          <li class="pf2e-trait size" data-testid="pf2e-familiar-size">{{ sizeLabel }}</li>
        </ul>

        <div class="master-pick">
          <span class="master-lbl">{{ t('pf2e.familiar.masterLabel') }}</span>
          <template v-if="ctx.isLimited">
            <span class="master-name" data-testid="pf2e-familiar-master-name">
              {{ derived.masterName || t('pf2e.familiar.noMaster') }}
            </span>
          </template>
          <template v-else>
            <DuiSelect
              class="master-select"
              inline
              size="sm"
              :model-value="rawSys.master.id ?? ''"
              :options="masterOptions"
              :disabled="!ctx.editable"
              :aria-label="t('pf2e.familiar.masterLabel')"
              data-testid="pf2e-familiar-master-select"
              @update:model-value="
                emit('patch-system', { master: { ...rawSys.master, id: $event || null } })
              "
            />
            <DuiIconButton
              v-if="derived.masterId && derived.masterName && ctx.openActorSheet"
              icon="external-link"
              size="sm"
              :label="`${t('pf2e.familiar.openMaster')}: ${derived.masterName}`"
              data-testid="pf2e-familiar-master-btn"
              @click="ctx.openActorSheet?.(derived.masterId)"
            />
          </template>
        </div>
      </div>

      <section v-if="!ctx.isLimited" class="details" data-testid="pf2e-familiar-header-details">
        <div class="hp-grid">
          <div class="hp-lbl">
            <DuiIcon name="heart" :size="14" class="heart" />
            <span>{{ t('pf2e.common.hp') }}</span>
          </div>
          <div class="hp-val">
            <Pf2eDeltaInput
              :value="derived.currentHp"
              :max="healableHp"
              :label="t('pf2e.common.currentHp')"
              :title="t('pf2e.character.hpDeltaHint')"
              :disabled="!ctx.editable"
              data-testid="pf2e-familiar-hp"
              @change="setHp({ value: $event })"
            />
            <span class="slash">/</span>
            <Pf2eModifierList
              :report="derived.hitPoints"
              :title="t('pf2e.sidebar.hitPoints')"
              :stored="rawSys.customModifiers"
              :editable="ctx.editable"
              :locale="locale"
              @change="setModifiers"
            >
              <template #default="{ toggle }">
                <button
                  v-tooltip="hintOf(derived.hitPoints)"
                  type="button"
                  class="max-hp-btn"
                  data-testid="pf2e-familiar-max-hp"
                  @click="toggle"
                >
                  <Pf2eMaxHp :max-hp="derived.maxHp" :synthetics="derived.synthetics" />
                </button>
              </template>
            </Pf2eModifierList>
            <label class="temp-hp" :title="t('pf2e.character.tempHp')">
              <span>(+</span>
              <Pf2eDeltaInput
                :value="derived.tempHp"
                :label="t('pf2e.character.tempHp')"
                :disabled="!ctx.editable"
                data-testid="pf2e-familiar-temp-hp"
                @change="setHp({ temp: $event })"
              />
              <span>)</span>
            </label>
          </div>

          <div class="hp-lbl">
            <DuiIcon name="heart-crack" :size="14" class="dying-icon" />
            <span>{{ t('pf2e.familiar.dying') }}</span>
          </div>
          <div class="dying-val">
            <DuiIconButton
              v-if="dying > 0"
              icon="dice-d20"
              size="sm"
              :disabled="!ctx.editable || ctx.isCompendiumPreview"
              :label="t('pf2e.character.recoveryCheck', { dc: derived.dying.recoveryDC + dying })"
              data-testid="pf2e-familiar-recovery-btn"
              @click="emit('roll-recovery')"
            />
            <Pf2ePips
              label=""
              :hint="t('pf2e.familiar.dyingHint')"
              :value="dying"
              :max="dying >= dyingMax ? dyingLimit : dyingMax"
              :skulls="dying >= dyingMax ? 0 : doomed"
              :dead="dying >= dyingMax"
              icon="circle-x"
              :disabled="!ctx.editable"
              data-testid="pf2e-familiar-dying"
              @step="stepDying"
            />
          </div>
        </div>

        <div v-if="derived.masterId" class="defenses" data-testid="pf2e-familiar-defenses">
          <Pf2eModifierList
            :report="derived.ac"
            :title="t('pf2e.sidebar.armorClass')"
            :stored="rawSys.customModifiers"
            :editable="ctx.editable"
            :locale="locale"
            @change="setModifiers"
          >
            <template #default="{ toggle }">
              <button
                v-tooltip="hintOf(derived.ac)"
                type="button"
                class="def-box ac-box"
                data-testid="pf2e-familiar-ac"
                @click="toggle"
              >
                <span class="def-name">{{ t('pf2e.common.ac') }}</span>
                <span class="def-num accent">
                  <DuiIcon name="shield" :size="14" />
                  {{ derived.ac.dc }}
                </span>
              </button>
            </template>
          </Pf2eModifierList>

          <div v-for="save in SAVE_TYPES" :key="save" class="save-wrap">
            <button
              v-tooltip="hintOf(derived.saves[save])"
              type="button"
              class="def-box"
              :disabled="ctx.isCompendiumPreview"
              :data-testid="`pf2e-familiar-save-${save}`"
              @click="emit('roll-report', derived.saves[save], getSaveLabel(save, locale), 'save', $event)"
            >
              <span class="def-name">{{ getSaveLabel(save, locale) }}</span>
              <span class="def-num">{{ formatSigned(derived.saves[save].totalModifier) }}</span>
            </button>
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
                  class="mod-dot"
                  :aria-label="`${t('pf2e.modifiers.title')}: ${getSaveLabel(save, locale)}`"
                  :data-testid="`pf2e-familiar-save-mods-${save}`"
                  @click="toggle"
                >
                  <DuiIcon name="sliders-horizontal" :size="11" />
                </button>
              </template>
            </Pf2eModifierList>
          </div>
        </div>
      </section>
    </div>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  flex-direction: row;
  gap: 12px;
  align-items: flex-start;
}

.portrait {
  position: relative;
  flex: none;
  width: 112px;
  line-height: 0;
}

.image {
  width: 112px;
  height: 112px;
  padding: 0;
  overflow: hidden;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
}

.image:disabled {
  cursor: default;
}

.image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.show {
  position: absolute;
  right: 4px;
  bottom: 4px;
  background: var(--dui-panel);
}

.content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.charname {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.name-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 6px;
  border: 0;
  border-bottom: 1px solid var(--dui-border-brass);
  background: transparent;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.35rem;
  font-weight: 700;
}

.name-input:focus {
  outline: none;
  border-bottom-color: var(--dui-accent);
  background: var(--dui-sunken);
}

.name-title {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 1.35rem;
}

.type-pill {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  flex: none;
  padding: 2px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.type-pill strong {
  color: var(--dui-accent);
  font-size: 0.88rem;
}

.sub-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
}

.tags {
  margin: 0;
  padding: 0;
  list-style: none;
}

.size {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.master-pick {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.master-lbl {
  color: var(--dui-text-muted);
  font-size: 0.76rem;
  font-weight: 700;
  text-transform: uppercase;
}

.master-select {
  min-width: 148px;
  max-width: 210px;
}

.master-name {
  color: var(--dui-text);
  font-size: 0.85rem;
  font-weight: 600;
}

.details {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding-top: 4px;
  border-top: 1px solid var(--dui-divider);
}

.hp-grid {
  display: grid;
  grid-template-columns: auto auto;
  gap: 4px 8px;
  align-items: center;
}

.hp-lbl {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dui-text-secondary);
  font-size: 0.76rem;
  font-weight: 700;
  white-space: nowrap;
}

.heart {
  color: var(--dui-danger);
}

.dying-icon {
  color: var(--dui-warning);
}

.hp-val {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.88rem;
}

.hp-val :deep(input) {
  width: 34px;
  text-align: center;
}

.slash {
  color: var(--dui-text-muted);
}

.max-hp-btn {
  padding: 1px 4px;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.max-hp-btn:hover {
  background: var(--dui-hover);
  color: var(--dui-accent);
}

.temp-hp {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  margin-left: 4px;
  color: var(--dui-text-muted);
  font-size: 0.8rem;
}

.temp-hp :deep(input) {
  width: 30px;
}

.dying-val {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.defenses {
  display: flex;
  align-items: stretch;
  gap: 6px;
}

.def-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 56px;
  padding: 5px 10px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font: inherit;
  cursor: pointer;
}

.save-wrap .def-box {
  padding-right: 16px;
}

.def-box:hover {
  border-color: var(--dui-accent);
  background: var(--dui-hover);
}

.ac-box {
  margin-right: 2px;
  border-color: var(--dui-border-brass-strong);
}

.def-name {
  color: var(--dui-text-muted);
  font-size: 0.64rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  white-space: nowrap;
}

.def-num {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.96rem;
  font-weight: 700;
}

.def-num.accent {
  color: var(--dui-accent);
}

.save-wrap {
  position: relative;
  display: inline-flex;
}

.mod-dot {
  position: absolute;
  top: 2px;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--dui-text-muted);
  opacity: 0.55;
  cursor: pointer;
}

.save-wrap:hover .mod-dot,
.mod-dot:focus-visible {
  opacity: 1;
  color: var(--dui-accent);
  background: var(--dui-panel);
}
</style>
