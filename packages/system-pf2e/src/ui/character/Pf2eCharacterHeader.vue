<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  USER_ROLES,
  heraldicPortraitDataUrl,
  type ActorDocument,
  type ItemDocument,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  vTooltip,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import Pf2eMaxHp from '../Pf2eMaxHp.vue';
import {
  SAVE_TYPES,
  SKILL_SLUGS,
  SPEED_TYPES,
  type SkillSlug,
} from '../../constants/index.js';
import { getDyingDeathThreshold } from '../../combat/dying.js';
import { headerPoints, pointTexts, withPoints } from '../../checks/rerolls.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import {
  formatBreakdownTooltip,
  formatSigned,
  getProficiencyShort,
  getSaveLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-details': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'patch-conditions': [patch: Record<string, number | boolean | null>];
  'toggle-shield': [];
  'adjust-shield-hp': [val: number];
  rest: [];
  'roll-initiative': [ev?: MouseEvent];
  'roll-report': [report: RollInspectionReport, label: string, kind: 'check' | 'save' | 'skill', ev?: MouseEvent];
  'roll-recovery': [];
  'heroic-recovery': [];
  'send-summary': [];
}>();

const { t } = useI18n();
const xpDeltaOpen = ref(false);
const xpDeltaText = ref('100');

const ancestryItem = computed(() => props.actor.items.find((i) => i.type === 'ancestry') ?? null);
const heritageItem = computed(() => props.actor.items.find((i) => i.type === 'heritage') ?? null);
const backgroundItem = computed(() => props.actor.items.find((i) => i.type === 'background') ?? null);
const classItem = computed(() => props.actor.items.find((i) => i.type === 'class') ?? null);
const deityItem = computed(() => props.actor.items.find((i) => i.type === 'deity') ?? null);

interface AbcSlot {
  readonly key: 'ancestry' | 'heritage' | 'background' | 'class' | 'deity';
  readonly labelKey: string;
  readonly item: ItemDocument | null;
  readonly fallbackText?: string;
}

const abcSlots = computed<AbcSlot[]>(() => [
  { key: 'ancestry', labelKey: 'pf2e.builder.ancestry', item: ancestryItem.value },
  { key: 'heritage', labelKey: 'pf2e.builder.heritage', item: heritageItem.value },
  { key: 'background', labelKey: 'pf2e.builder.background', item: backgroundItem.value },
  { key: 'class', labelKey: 'pf2e.builder.class', item: classItem.value },
  {
    key: 'deity',
    labelKey: 'pf2e.character.deity',
    item: deityItem.value,
    fallbackText: props.rawSys.details.deity || undefined,
  },
]);

const dyingVal = computed(() => {
  const v = props.rawSys.conditions['dying'];
  return typeof v === 'number' ? v : 0;
});
const woundedVal = computed(() => {
  const v = props.rawSys.conditions['wounded'];
  return typeof v === 'number' ? v : 0;
});
const doomedVal = computed(() => {
  const v = props.rawSys.conditions['doomed'];
  return typeof v === 'number' ? v : 0;
});
const dyingLimit = computed(() => props.derived.dying.max);
const dyingMax = computed(() => getDyingDeathThreshold(doomedVal.value, dyingLimit.value));

const assignedUserId = computed(() => {
  return props.ctx.getWorldUsers().find((u) => u.characterId === props.actor.id)?.id ?? '';
});

const playerOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.character.unassigned') },
  ...props.ctx
    .getWorldUsers()
    .filter((u) => u.role < USER_ROLES.GM)
    .map((u) => ({ value: u.id, label: u.name })),
]);

/** Rolled once an encounter (`CharacterSheetPF2e#toggleInitiativeLink`). */
const initiativeBlock = computed(() => {
  void props.ctx.revision.value;
  return props.ctx.initiativeBlock?.() ?? null;
});

const initiativeOptions = computed<SelectOption<string>[]>(() => [
  { value: 'perception', label: t('pf2e.common.perception') },
  ...SKILL_SLUGS.map((slug: SkillSlug) => ({
    value: slug,
    label:
      props.locale === 'ru'
        ? props.derived.skills[slug].labelRu
        : props.derived.skills[slug].labelEn,
  })),
  ...props.derived.loreSkills.map((lore) => ({
    value: lore.slug,
    label: props.locale === 'ru' ? lore.labelRu : lore.labelEn,
  })),
]);

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => {
      props.ctx.updateDocument({ img: refStr });
    },
  });
}

function applyHpInput(raw: string): void {
  if (!props.ctx.editable) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  const cur = props.derived.currentHp;
  const max = props.derived.maxHp;
  let next: number;
  if (/^[+-]\d+$/.test(trimmed)) {
    next = cur + Number(trimmed);
  } else {
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return;
    next = n;
  }
  emit('patch-attributes', {
    hp: { ...props.rawSys.attributes.hp, value: Math.max(0, Math.min(max, Math.trunc(next))) },
  });
}

function applyTempHp(val: number): void {
  if (!props.ctx.editable) return;
  emit('patch-attributes', {
    hp: { ...props.rawSys.attributes.hp, temp: Math.max(0, Math.trunc(val)) },
  });
}

const points = computed(() =>
  headerPoints(props.actor, (key) => props.ctx.getSystemSetting?.(key)),
);
const pointsName = computed(() => pointTexts(points.value.slug, props.locale).name);

function setPoints(val: number): void {
  if (!props.ctx.editable) return;
  emit('patch-attributes', withPoints(props.rawSys.attributes, points.value, val));
}

function setConditionNumeric(slug: 'dying' | 'wounded' | 'doomed', val: number, max: number): void {
  if (!props.ctx.editable) return;
  const clamped = Math.max(0, Math.min(max, val));
  emit('patch-conditions', { [slug]: clamped === 0 ? null : clamped });
}

function addXpDelta(): void {
  if (!props.ctx.editable) return;
  const delta = Math.trunc(Number(xpDeltaText.value) || 0);
  if (delta === 0) {
    xpDeltaOpen.value = false;
    return;
  }
  const cur = props.rawSys.details.xp.value;
  emit('patch-details', {
    xp: { ...props.rawSys.details.xp, value: Math.max(0, cur + delta) },
  });
  xpDeltaOpen.value = false;
}

function onDropAbcSlot(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as {
      kind?: string;
      id?: string;
      name?: string;
      packId?: string;
      documentType?: string;
    };
    if (!parsed.kind || !parsed.id) return;
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
      replaceSingleton: true,
    });
  } catch {
    // ignore malformed drops
  }
}
</script>

<template>
  <header class="pf2e-header">
    <!-- Top Identity & Action Row -->
    <div class="pf2e-head-top">
      <button
        type="button"
        class="pch-portrait-btn"
        :disabled="!ctx.editable || !ctx.openFilePicker"
        :title="t('pf2e.character.changePortrait')"
        data-testid="pf2e-portrait-btn"
        @click="pickPortrait"
      >
        <DuiAvatar
          :src="
            actor.img ||
            heraldicPortraitDataUrl({ seed: actor.id, name: actor.name, size: 128 })
          "
          :name="actor.name"
          size="lg"
        />
      </button>

      <div class="pf2e-head-main">
        <div class="pf2e-name-row">
          <DuiTextField
            v-if="ctx.editable"
            :model-value="actor.name"
            size="sm"
            @update:model-value="ctx.updateDocument({ name: $event })"
          />
          <h2 v-else class="pf2e-name-title">{{ actor.name }}</h2>

          <!-- Level -->
          <span class="pf2e-level-pill">
            {{ t('pf2e.common.lv') }}
            <input
              v-if="ctx.editable"
              type="number"
              class="pf2e-mini-num"
              :value="derived.level"
              min="1"
              max="20"
              data-testid="pf2e-level-input"
              @change="
                emit('patch-details', {
                  level: Math.max(
                    1,
                    Math.min(20, Number(($event.target as HTMLInputElement).value) || 1),
                  ),
                })
              "
            />
            <strong v-else>{{ derived.level }}</strong>
          </span>

          <!-- XP / 1000 + Quick +XP -->
          <div class="pch-xp-box">
            <span class="pf2e-muted">{{ t('pf2e.character.xpShort') }}</span>
            <input
              v-if="ctx.editable"
              type="number"
              class="pf2e-mini-num"
              :value="rawSys.details.xp.value"
              min="0"
              data-testid="pf2e-xp-input"
              @change="
                emit('patch-details', {
                  xp: {
                    ...rawSys.details.xp,
                    value: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0),
                  },
                })
              "
            />
            <strong v-else>{{ rawSys.details.xp.value }}</strong>
            <span class="pf2e-muted">{{ `/ ${rawSys.details.xp.max}` }}</span>
            <button
              v-if="ctx.editable"
              type="button"
              class="pf2e-cond-btn pch-xp-btn"
              data-testid="pf2e-xp-add-toggle"
              @click="xpDeltaOpen = !xpDeltaOpen"
            >
              {{ t('pf2e.character.plusXp') }}
            </button>
            <template v-if="xpDeltaOpen && ctx.editable">
              <input
                v-model="xpDeltaText"
                type="number"
                class="pf2e-mini-num"
                data-testid="pf2e-xp-delta-input"
                @keyup.enter="addXpDelta"
              />
              <DuiButton
                variant="primary"
                size="sm"
                data-testid="pf2e-xp-delta-apply"
                @click="addXpDelta"
              >
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </template>
          </div>

          <DuiBadge v-if="!ctx.editable" tone="warning">
            {{ t('pf2e.character.readOnly') }}
          </DuiBadge>
        </div>

        <!-- ABC + Deity interactive slots -->
        <div class="pch-abc-row">
          <div
            v-for="slot in abcSlots"
            :key="slot.key"
            class="pch-abc-slot"
            @dragover.prevent
            @drop.prevent.stop="onDropAbcSlot($event)"
          >
            <span class="pch-abc-lbl">{{ t(slot.labelKey) }}</span>
            <button
              v-if="slot.item"
              type="button"
              class="pf2e-link-btn pch-abc-val"
              @click="ctx.openItemSheet(slot.item)"
            >
              {{ slot.item.name }}
            </button>
            <span v-else-if="slot.fallbackText" class="pch-abc-val">{{ slot.fallbackText }}</span>
            <span v-else class="pf2e-muted">—</span>
            <DuiIconButton
              v-if="ctx.editable"
              icon="search"
              size="sm"
              :label="t('pf2e.character.browseCompendium')"
              :data-testid="`pf2e-browse-${slot.key}`"
              @click="ctx.openCompendium({ tab: 'other', category: slot.key })"
            />
          </div>
        </div>
      </div>

      <!-- Header Tools -->
      <div class="pf2e-head-actions">
        <DuiButton
          v-if="ctx.editable && ctx.openCharacterBuilder"
          variant="secondary"
          icon="wand-sparkles"
          size="sm"
          @click="ctx.openCharacterBuilder(actor.id)"
        >
          {{ t('pf2e.character.builder') }}
        </DuiButton>
        <DuiIconButton
          icon="message-square"
          size="sm"
          :label="t('pf2e.character.sendSummaryToChat')"
          data-testid="pf2e-summary-chat-btn"
          @click="emit('send-summary')"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="moon"
          size="sm"
          :label="t('pf2e.character.restForTheNight')"
          data-testid="pf2e-rest-btn"
          @click="emit('rest')"
        />
        <DuiIconButton
          v-if="ctx.editable"
          icon="user"
          size="sm"
          :label="t('pf2e.common.prototypeToken')"
          @click="ctx.openPrototypeTokenConfig()"
        />
        <DuiIconButton
          v-if="ctx.isGm && ctx.spawnTokenOnScene"
          icon="user-plus"
          size="sm"
          :label="t('pf2e.character.placeToken')"
          @click="ctx.spawnTokenOnScene()"
        />
        <DuiIconButton
          v-if="ctx.isGm"
          icon="key-round"
          size="sm"
          :label="t('pf2e.common.ownership')"
          @click="ctx.openOwnership()"
        />
      </div>
    </div>

    <!-- Combat Vitals Strip -->
    <template v-if="!ctx.isLimited">
      <div class="pf2e-vitals-bar">
        <!-- HP / Max / Temp (supports +/- deltas) -->
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.hpMaxTemp') }}</span>
          <div class="pf2e-hp-inline">
            <input
              type="text"
              inputmode="numeric"
              class="pf2e-mini-num"
              :value="derived.currentHp"
              :disabled="!ctx.editable"
              :title="t('pf2e.character.hpDeltaHint')"
              data-testid="pf2e-hp-input"
              @change="applyHpInput(($event.target as HTMLInputElement).value)"
            />
            <span>/</span>
            <Pf2eMaxHp :max-hp="derived.maxHp" :synthetics="derived.synthetics" />
            <input
              type="number"
              class="pf2e-mini-num"
              :value="derived.tempHp"
              :disabled="!ctx.editable"
              :aria-label="t('pf2e.character.tempHp')"
              @change="applyTempHp(Number(($event.target as HTMLInputElement).value) || 0)"
            />
          </div>
          <div class="pch-dying-row">
            <span class="pch-micro-stat" data-testid="pf2e-dying-box">
              {{ t('pf2e.character.dyingShort') }}
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="setConditionNumeric('dying', dyingVal - 1, dyingMax)"
              >
                -
              </button>
              <strong>{{ `${dyingVal}/${dyingMax}` }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                data-testid="pf2e-dying-plus"
                @click="setConditionNumeric('dying', dyingVal + 1, dyingMax)"
              >
                +
              </button>
            </span>
            <span class="pch-micro-stat">
              {{ t('pf2e.character.woundedShort') }}
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="setConditionNumeric('wounded', woundedVal - 1, dyingLimit - 1)"
              >
                -
              </button>
              <strong>{{ woundedVal }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="setConditionNumeric('wounded', woundedVal + 1, dyingLimit - 1)"
              >
                +
              </button>
            </span>
            <span class="pch-micro-stat">
              {{ t('pf2e.character.doomedShort') }}
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="setConditionNumeric('doomed', doomedVal - 1, dyingLimit)"
              >
                -
              </button>
              <strong>{{ doomedVal }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="setConditionNumeric('doomed', doomedVal + 1, dyingLimit)"
              >
                +
              </button>
            </span>
          </div>
          <div v-if="dyingVal > 0 && ctx.editable" class="pf2e-row">
            <button
              type="button"
              class="pf2e-roll-btn primary"
              data-testid="pf2e-recovery-check-btn"
              @click="emit('roll-recovery')"
            >
              {{ t('pf2e.character.recoveryCheck', { dc: derived.dying.recoveryDC + dyingVal }) }}
            </button>
            <button
              v-if="points.slug === 'hero-points' && points.value > 0"
              type="button"
              class="pf2e-roll-btn"
              data-testid="pf2e-heroic-recovery-btn"
              @click="emit('heroic-recovery')"
            >
              {{ t('pf2e.character.heroicRecovery') }}
            </button>
          </div>
        </div>

        <!-- Stamina (when Variant Rule enabled) -->
        <div v-if="derived.stamina" class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ t('pf2e.character.staminaSp') }}</span>
          <span class="pf2e-stat-val">{{ `${derived.stamina.value} / ${derived.stamina.max}` }}</span>
        </div>

        <!-- AC & Shield Widget -->
        <div v-tooltip="formatBreakdownTooltip(derived.ac, locale)" class="pf2e-stat-box">
          <div class="pf2e-row-between">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <strong class="pf2e-stat-val accent">{{ derived.ac.dc }}</strong>
          </div>
          <template v-if="derived.shield">
            <div class="pf2e-row">
              <button
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: derived.shield.raised }"
                :disabled="!ctx.editable || derived.shield.broken"
                data-testid="pf2e-shield-toggle"
                @click="emit('toggle-shield')"
              >
                {{
                  derived.shield.raised
                    ? t('pf2e.character.shieldUp')
                    : t('pf2e.character.shieldDown')
                }}
              </button>
              <DuiBadge v-if="derived.shield.broken" tone="danger">
                {{ t('pf2e.hazard.broken') }}
              </DuiBadge>
            </div>
            <div class="pch-micro-stat">
              <span>{{ `${t('pf2e.common.hardness')} ${derived.shield.hardness}` }}</span>
              <span>·</span>
              <input
                v-if="ctx.editable"
                type="number"
                class="pf2e-mini-num pch-shield-hp"
                :value="derived.shield.hp"
                min="0"
                :max="derived.shield.maxHp"
                @change="
                  emit(
                    'adjust-shield-hp',
                    Math.max(0, Number(($event.target as HTMLInputElement).value) || 0),
                  )
                "
              />
              <span v-else>{{ derived.shield.hp }}</span>
              <span>{{ `/${derived.shield.maxHp} (${t('pf2e.common.bt')} ${derived.shield.brokenThreshold})` }}</span>
            </div>
          </template>
        </div>

        <!-- 3 Saves -->
        <button
          v-for="save in SAVE_TYPES"
          :key="save"
          v-tooltip="formatBreakdownTooltip(derived.saves[save], locale)"
          type="button"
          class="pf2e-stat-box clickable"
          @click="emit('roll-report', derived.saves[save], getSaveLabel(save, locale), 'save', $event)"
        >
          <span class="pf2e-stat-label">{{ getSaveLabel(save, locale) }}</span>
          <span class="pf2e-stat-val">{{ formatSigned(derived.saves[save].totalModifier) }}</span>
          <span class="pf2e-stat-sub">
            {{ getProficiencyShort(rawSys.proficiencies.saves[save], locale) }}
          </span>
        </button>

        <!-- Perception & Initiative Selector -->
        <div class="pf2e-stat-box">
          <div class="pf2e-row-between">
            <button
              v-tooltip="formatBreakdownTooltip(derived.perception, locale)"
              type="button"
              class="pf2e-link-btn"
              @click="emit('roll-report', derived.perception, t('pf2e.common.perception'), 'check', $event)"
            >
              <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
              <strong class="pf2e-stat-val">{{
                ` ${formatSigned(derived.perception.totalModifier)}`
              }}</strong>
            </button>
            <button
              v-tooltip="
                initiativeBlock
                  ? t(`pf2e.character.initiativeBlock.${initiativeBlock}`, { actor: actor.name })
                  : formatBreakdownTooltip(derived.initiative, locale)
              "
              type="button"
              class="pf2e-roll-btn primary"
              :class="{ blocked: initiativeBlock }"
              :aria-disabled="initiativeBlock !== null"
              data-testid="pf2e-roll-initiative-btn"
              @click="initiativeBlock || emit('roll-initiative', $event)"
            >
              {{ `${t('pf2e.character.initShort')} ${formatSigned(derived.initiativeModifier)}` }}
            </button>
          </div>
          <DuiSelect
            v-if="ctx.editable"
            :model-value="rawSys.attributes.initiativeStatistic"
            :options="initiativeOptions"
            size="sm"
            data-testid="pf2e-initiative-select"
            @update:model-value="emit('patch-attributes', { initiativeStatistic: $event })"
          />
        </div>

        <!-- Class DC & Speeds -->
        <div class="pf2e-stat-box">
          <div v-tooltip="formatBreakdownTooltip(derived.classDC, locale)" class="pf2e-row-between">
            <span class="pf2e-stat-label">{{ t('pf2e.character.classDc') }}</span>
            <strong class="pf2e-stat-val">{{ derived.classDC.dc }}</strong>
          </div>
          <div class="pch-speeds-inline">
            <span
              v-for="sp in SPEED_TYPES"
              v-show="derived.speeds[sp] > 0"
              :key="sp"
              class="pf2e-stat-sub"
            >
              {{ `${t(`pf2e.common.speedTypes.${sp}`)} ${t('pf2e.common.feet', { n: derived.speeds[sp] })}` }}
            </span>
          </div>
        </div>

        <!-- Hero Points or Mythic Points -->
        <div class="pf2e-stat-box">
          <span class="pf2e-stat-label">{{ pointsName }}</span>
          <div class="pf2e-pips">
            <button
              v-for="n in 3"
              :key="n"
              type="button"
              class="pf2e-pip pch-hero-pip"
              :class="{ filled: points.value >= n }"
              :aria-label="`${pointsName}: ${n}`"
              @click="setPoints(points.value === n ? n - 1 : n)"
            />
          </div>
        </div>

        <!-- GM Player Assignment -->
        <div v-if="ctx.isGm" class="pf2e-stat-box">
          <DuiSelect
            :model-value="assignedUserId"
            :options="playerOptions"
            :label="t('pf2e.character.player')"
            size="sm"
            @update:model-value="ctx.assignCharacterToUser($event || null)"
          />
        </div>
      </div>
    </template>
  </header>
</template>

<style scoped>
.pch-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pch-portrait-btn:hover:not(:disabled) {
  border-color: var(--dui-accent);
}

.pch-portrait-btn:disabled {
  cursor: default;
}

.pch-xp-box {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.78rem;
}

.pch-xp-btn {
  padding: 2px 5px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-raised);
  color: var(--dui-accent);
  font-weight: 700;
}

.pch-abc-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.pch-abc-slot {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  font-size: 0.75rem;
}

.pch-abc-lbl {
  color: var(--dui-text-muted);
  font-size: 0.68rem;
  text-transform: uppercase;
}

.pch-abc-val {
  font-weight: 600;
  font-size: 0.76rem;
}

.pch-dying-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pch-micro-stat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.7rem;
  color: var(--dui-text-muted);
}

.pch-shield-hp {
  width: 40px;
  font-size: 0.72rem;
  padding: 1px 3px;
}

.pch-speeds-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pch-hero-pip {
  border-radius: 3px;
  transform: rotate(45deg);
}
</style>
