<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  OWNERSHIP_LEVELS,
  heraldicPortraitDataUrl,
  type ActorDocument,
} from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  confirmDialog,
  useI18n,
  vTooltip,
  type SelectOption,
} from '@delve/ui';
import {
  PROFICIENCY_RANK_LABELS,
  SKILL_DEFINITIONS,
  languageLabel,
  senseLabel,
  senseName,
  type ProficiencyRank,
  type SkillSlug,
} from '../../constants/index.js';
import type {
  PartyDerivedData,
  PartyMemberSummary,
  PartySummarySkill,
} from '../../actors/index.js';
import { headerPoints, pointTexts, withPoints, type PointPool } from '../../checks/rerolls.js';
import Pf2ePips from '../character/Pf2ePips.vue';
import {
  formatSigned,
  getSaveLabel,
  reportToSheetModifiers,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import { checkOfReport } from '../sheetRolls.js';

/** Party Overview tab (`actors/party/regions/overview.hbs`): Languages/Skills/RK summary + Member cards + XP bar. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  derived: PartyDerivedData;
  availableCreatures: SelectOption<string>[];
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'add-member': [actorId: string];
  'remove-member': [actorId: string];
  'award-xp': [amount: number];
}>();

const { t } = useI18n();

const summaryView = ref<'languages' | 'skills' | 'rk'>('languages');
const selectedCreature = ref('');
const awardXpAmount = ref<number | null>(80);

const worldActorsById = computed(() => {
  void props.ctx.revision.value;
  return new Map(props.ctx.getWorldActors().map((a) => [a.id, a]));
});

const memberNameById = computed(
  () => new Map(props.derived.members.map((m) => [m.id, m.name])),
);

const languageEntries = computed(() =>
  props.derived.allLanguages
    .map((slug) => {
      const ids = props.derived.languageSpeakers[slug] ?? [];
      const names = ids.map((id) => memberNameById.value.get(id) ?? id);
      return {
        slug,
        label: languageLabel(slug, props.locale),
        count: names.length,
        tooltip: `${t('pf2e.party.summary.membersLabel')} ${names.join(', ')}`,
      };
    })
    .sort((a, b) =>
      a.slug === 'common'
        ? -1
        : b.slug === 'common'
          ? 1
          : a.label.localeCompare(b.label, props.locale),
    ),
);

function skillLabel(slug: string, customLabel?: string): string {
  if (customLabel) return customLabel;
  const def = SKILL_DEFINITIONS[slug as SkillSlug];
  return def ? def[props.locale] : slug;
}

const sortedSkillsSummary = computed(() =>
  [...props.derived.skillsSummary].sort((a, b) =>
    skillLabel(a.slug).localeCompare(skillLabel(b.slug), props.locale),
  ),
);

function skillBreakdownTooltip(entry: PartySummarySkill): string {
  return entry.members
    .map((m) => {
      const prof = PROFICIENCY_RANK_LABELS[m.rank][props.locale];
      return `${m.name} (${prof}) ${formatSigned(m.mod)}`;
    })
    .join('\n');
}

function portraitOf(m: PartyMemberSummary): string {
  const own = m.img && (props.ctx.imageUrl?.(m.img) ?? m.img);
  return own || heraldicPortraitDataUrl({ seed: m.id, name: m.name, size: 128 });
}

function hpPercent(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / max) * 100)));
}

function blurbText(m: PartyMemberSummary): string {
  if (m.blurbKind === 'character') {
    return t('pf2e.party.blurbCharacter', { level: m.level, details: m.blurb });
  }
  if (m.blurbKind === 'familiar') {
    return t('pf2e.party.blurbFamiliar', { master: m.masterName });
  }
  return m.blurb;
}

function actorTypeBadge(m: PartyMemberSummary): string | null {
  if (m.actorType === 'npc') return t('pf2e.npc.creature');
  if (m.actorType === 'familiar') return t('pf2e.familiar.title');
  return null;
}

function memberResource(memberId: string): PointPool | null {
  const actor = worldActorsById.value.get(memberId);
  if (!actor || actor.type !== 'character') return null;
  const pool = headerPoints(actor, (key) => props.ctx.getSystemSetting?.(key));
  return pool.max > 0 ? pool : null;
}

function canAdjustResource(memberId: string): boolean {
  if (props.ctx.isGm) return true;
  const actor = worldActorsById.value.get(memberId);
  if (!actor) return false;
  return (
    actor.ownership.default >= OWNERSHIP_LEVELS.OWNER ||
    Object.values(actor.ownership.users).some((lvl) => lvl >= OWNERSHIP_LEVELS.OWNER)
  );
}

function stepResource(memberId: string, delta: 1 | -1): void {
  const actor = worldActorsById.value.get(memberId);
  const pool = memberResource(memberId);
  if (!actor || !pool || !props.ctx.updateWorldActor) return;
  const next = Math.max(0, Math.min(pool.max, pool.value + delta));
  if (next === pool.value) return;
  const { derived: _d, ...own } = actor.system;
  props.ctx.updateWorldActor(memberId, {
    system: { ...own, attributes: withPoints(own.attributes, pool, next) },
  });
}

function rollSecretPerception(m: PartyMemberSummary, ev: MouseEvent): void {
  if (!props.ctx.isGm || !props.ctx.rollActor) return;
  const actor = worldActorsById.value.get(m.id);
  const report = m.perceptionReport;
  props.ctx.rollActor(m.id, {
    label: t('pf2e.common.perception'),
    formula: report.formula,
    kind: 'check',
    rollMode: 'gmroll',
    modifiers: reportToSheetModifiers(report, props.locale),
    check: actor ? checkOfReport(actor, report) : undefined,
    skipDialog: ev.shiftKey,
    speakerAlias: m.name,
  });
}

async function confirmRemove(m: PartyMemberSummary, ev: MouseEvent): Promise<void> {
  if (!props.ctx.isGm) return;
  const ok =
    ev.shiftKey ||
    (await confirmDialog({
      title: t('pf2e.party.removeConfirmTitle'),
      message: t('pf2e.party.removeConfirmBody', { name: m.name }),
      confirmLabel: t('pf2e.party.remove'),
      danger: true,
    }));
  if (ok) emit('remove-member', m.id);
}

function submitAdd(): void {
  if (!selectedCreature.value) return;
  emit('add-member', selectedCreature.value);
  selectedCreature.value = '';
}

function submitXp(): void {
  const xp = Math.trunc(awardXpAmount.value ?? 0);
  if (xp > 0) emit('award-xp', xp);
}

const rankClass = (rank: ProficiencyRank): string => `rank-${rank}`;
</script>

<template>
  <div class="overview" data-testid="pf2e-party-overview">
    <!-- GM controls: add any creature + Delve XP award bar -->
    <div v-if="ctx.editable" class="gm-bar">
      <div class="add-group">
        <DuiSelect
          v-model="selectedCreature"
          :options="availableCreatures"
          size="sm"
          data-testid="pf2e-party-add-select"
        />
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          :disabled="!selectedCreature"
          data-testid="pf2e-party-add-btn"
          @click="submitAdd"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>

      <div v-if="derived.memberCount > 0" class="xp-group">
        <DuiNumberField
          v-model="awardXpAmount"
          :label="t('pf2e.party.awardXp')"
          :min="10"
          :step="10"
          size="sm"
          data-testid="pf2e-party-xp-input"
        />
        <DuiButton
          variant="primary"
          icon="crown"
          size="sm"
          data-testid="pf2e-party-award-xp"
          @click="submitXp"
        >
          {{ t('pf2e.party.awardAll') }}
        </DuiButton>
      </div>
    </div>

    <div v-if="derived.members.length === 0" class="pf2e-card blank-slate">
      {{ t('pf2e.party.blankSlate') }}
    </div>

    <!-- Summary card: Languages / Skills / Recall Knowledge -->
    <section v-if="derived.members.length > 0" class="pf2e-card summary" data-testid="pf2e-party-summary">
      <nav class="summary-nav">
        <button
          type="button"
          class="sum-btn"
          :class="{ active: summaryView === 'languages' }"
          data-testid="pf2e-party-view-languages"
          @click="summaryView = 'languages'"
        >
          {{ t('pf2e.party.summary.languages') }}
        </button>
        <button
          type="button"
          class="sum-btn"
          :class="{ active: summaryView === 'skills' }"
          data-testid="pf2e-party-view-skills"
          @click="summaryView = 'skills'"
        >
          {{ t('pf2e.party.summary.skills') }}
        </button>
        <button
          type="button"
          class="sum-btn"
          :class="{ active: summaryView === 'rk' }"
          data-testid="pf2e-party-view-rk"
          @click="summaryView = 'rk'"
        >
          {{ t('pf2e.party.summary.recallKnowledge') }}
        </button>
      </nav>

      <ul v-if="summaryView === 'languages'" class="tag-row" data-testid="pf2e-party-languages">
        <li v-if="languageEntries.length === 0" class="pf2e-muted">
          {{ t('pf2e.party.summary.none') }}
        </li>
        <li
          v-for="lang in languageEntries"
          :key="lang.slug"
          v-tooltip="lang.tooltip"
          class="lang-tag"
          :data-language="lang.slug"
        >
          {{ lang.count > 1 ? `${lang.label} (${lang.count})` : lang.label }}
        </li>
      </ul>

      <div v-else-if="summaryView === 'skills'" class="skill-tags" data-testid="pf2e-party-skills">
        <span
          v-for="sk in sortedSkillsSummary"
          :key="sk.slug"
          v-tooltip="skillBreakdownTooltip(sk)"
          class="skill-tag"
          :class="rankClass(sk.rank)"
          :data-slug="sk.slug"
        >
          {{ `${skillLabel(sk.slug)} ${formatSigned(sk.mod)}` }}
        </span>
      </div>

      <div v-else class="rk-groups" data-testid="pf2e-party-rk">
        <div class="skill-tags">
          <span
            v-for="sk in derived.knowledgeRegular"
            :key="sk.slug"
            v-tooltip="skillBreakdownTooltip(sk)"
            class="skill-tag"
            :class="rankClass(sk.rank)"
            :data-slug="sk.slug"
          >
            {{ `${skillLabel(sk.slug)} ${formatSigned(sk.mod)}` }}
          </span>
        </div>
        <div v-if="derived.knowledgeLore.length > 0" class="skill-tags lore-row">
          <span
            v-for="sk in derived.knowledgeLore"
            :key="sk.slug"
            v-tooltip="skillBreakdownTooltip(sk)"
            class="skill-tag"
            :class="rankClass(sk.rank)"
            :data-slug="sk.slug"
          >
            {{ `${skillLabel(sk.slug, sk.label)} ${formatSigned(sk.mod)}` }}
          </span>
        </div>
      </div>
    </section>

    <!-- Member cards -->
    <section
      v-for="m in derived.members"
      :key="m.id"
      class="pf2e-card member-card"
      :data-actor-id="m.id"
      data-testid="pf2e-party-member-card"
    >
      <div class="m-portrait">
        <button
          type="button"
          class="m-img-btn"
          :aria-label="m.name"
          @click="ctx.openActorSheet?.(m.id)"
        >
          <img :src="portraitOf(m)" :alt="m.name" />
        </button>
        <div class="hp-bar" :title="`${m.hp} / ${m.maxHp}`">
          <div class="hp-fill" :style="{ width: `${hpPercent(m.hp, m.maxHp)}%` }" />
          <div
            v-if="m.tempHp > 0"
            class="hp-temp"
            :style="{ width: `${hpPercent(m.tempHp, m.maxHp)}%` }"
          />
          <span class="hp-text">
            <DuiIcon name="heart" :size="11" />
            {{ m.tempHp > 0 ? `${m.hp}/${m.maxHp} (+${m.tempHp})` : `${m.hp} / ${m.maxHp}` }}
          </span>
        </div>
      </div>

      <div class="m-data">
        <header class="m-head">
          <div class="m-title-block">
            <div class="m-name-row">
              <button
                type="button"
                class="m-name-link"
                @click="ctx.openActorSheet?.(m.id)"
              >
                {{ m.name }}
              </button>
              <span v-if="actorTypeBadge(m)" class="m-type-badge">{{ actorTypeBadge(m) }}</span>
              <DuiIconButton
                v-if="ctx.isGm"
                icon="x"
                size="sm"
                :label="t('pf2e.party.remove')"
                data-testid="pf2e-party-remove-member"
                @click="confirmRemove(m, $event)"
              />
            </div>
            <div v-if="blurbText(m) || m.genderPronouns" class="m-blurb">
              <span v-if="blurbText(m)">{{ blurbText(m) }}</span>
              <span v-if="blurbText(m) && m.genderPronouns" class="sep">·</span>
              <span v-if="m.genderPronouns">{{ m.genderPronouns }}</span>
            </div>
          </div>

          <Pf2ePips
            v-if="memberResource(m.id)"
            class="m-resource"
            :label="pointTexts(memberResource(m.id)!.slug, locale).name"
            :value="memberResource(m.id)!.value"
            :max="memberResource(m.id)!.max"
            :icon="memberResource(m.id)!.slug === 'mythic-points' ? 'flame' : 'sparkles'"
            :disabled="!canAdjustResource(m.id)"
            data-testid="pf2e-party-member-resource"
            @step="stepResource(m.id, $event)"
          />
        </header>

        <div class="m-stats">
          <div class="score-box ac-score">
            <span class="score-lbl">{{ t('pf2e.common.ac') }}</span>
            <strong class="score-val accent">{{ m.ac }}</strong>
          </div>

          <div class="saves-group">
            <div class="score-box">
              <span class="score-lbl">{{ getSaveLabel('fortitude', locale) }}</span>
              <strong class="score-val">{{ formatSigned(m.fortitude) }}</strong>
            </div>
            <div class="score-box">
              <span class="score-lbl">{{ getSaveLabel('reflex', locale) }}</span>
              <strong class="score-val">{{ formatSigned(m.reflex) }}</strong>
            </div>
            <div class="score-box">
              <span class="score-lbl">{{ getSaveLabel('will', locale) }}</span>
              <strong class="score-val">{{ formatSigned(m.will) }}</strong>
            </div>
          </div>

          <div class="senses-box">
            <span class="score-lbl">{{ t('pf2e.character.senses') }}</span>
            <div class="senses-list">
              <span
                v-for="sense in m.senseEntries"
                :key="sense.type"
                v-tooltip="senseLabel(sense, locale)"
                class="sense-pill"
              >
                {{ senseName(sense.type, locale) }}
              </span>
              <span v-if="m.senseEntries.length === 0" class="pf2e-muted sense-none">
                {{ t('pf2e.party.noSpecialSenses') }}
              </span>
            </div>
          </div>
        </div>

        <div class="m-skills">
          <button
            v-tooltip="ctx.isGm ? t('pf2e.party.secretPerceptionHint') : undefined"
            type="button"
            class="skill-tag perception-btn"
            :class="[rankClass(m.perceptionRank), { clickable: ctx.isGm }]"
            :disabled="!ctx.isGm"
            data-testid="pf2e-party-member-perception"
            @click="rollSecretPerception(m, $event)"
          >
            <DuiIcon v-if="ctx.isGm" name="eye" :size="11" />
            <span>{{ `${t('pf2e.common.perception')} ${formatSigned(m.perception)}` }}</span>
          </button>

          <span
            v-for="sk in m.bestSkills"
            :key="sk.slug"
            class="skill-tag"
            :class="rankClass(sk.rank)"
          >
            {{ `${skillLabel(sk.slug)} ${formatSigned(sk.mod)}` }}
          </span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.overview {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
}

.gm-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 10px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
}

.add-group,
.xp-group {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.add-group :deep(.dui-select) {
  min-width: 175px;
}

.xp-group :deep(.dui-number) {
  width: 92px;
}

.blank-slate {
  color: var(--dui-text-muted);
  text-align: center;
  padding: 18px 12px;
}

.summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.summary-nav {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--dui-divider);
  padding-bottom: 6px;
}

.sum-btn {
  padding: 4px 10px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.sum-btn:hover {
  border-color: var(--dui-border-brass);
  color: var(--dui-text);
}

.sum-btn.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.tag-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.lang-tag {
  padding: 2px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text);
  font-size: 0.78rem;
  cursor: default;
}

.rk-groups {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lore-row {
  padding-top: 6px;
  border-top: 1px solid var(--dui-divider);
}

.skill-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.skill-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-secondary);
  font: inherit;
  font-size: 0.76rem;
  font-weight: 600;
  white-space: nowrap;
}

.skill-tag.rank-1 {
  border-color: var(--dui-info);
  color: var(--dui-text);
}

.skill-tag.rank-2 {
  border-color: var(--dui-accent);
  color: var(--dui-accent);
}

.skill-tag.rank-3 {
  border-color: var(--dui-warning);
  color: var(--dui-warning);
}

.skill-tag.rank-4 {
  border-color: var(--dui-danger);
  color: var(--dui-danger);
}

.perception-btn {
  cursor: default;
}

.perception-btn.clickable {
  cursor: pointer;
}

.perception-btn.clickable:hover {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.member-card {
  display: flex;
  flex-direction: row;
  gap: 12px;
  align-items: flex-start;
}

.m-portrait {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
  width: 84px;
}

.m-img-btn {
  width: 84px;
  height: 84px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  cursor: pointer;
}

.m-img-btn:hover {
  border-color: var(--dui-accent);
}

.m-img-btn img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.hp-bar {
  position: relative;
  height: 18px;
  overflow: hidden;
  border: 1px solid var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.hp-fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dui-success-soft);
  border-right: 1px solid var(--dui-success);
}

.hp-temp {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dui-info-soft);
}

.hp-text {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 100%;
  color: var(--dui-text);
  font-size: 0.7rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.m-data {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.m-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px 10px;
}

.m-title-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.m-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.m-name-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dui-text);
  font-family: var(--dui-font-heading);
  font-size: 1.08rem;
  font-weight: 700;
  text-align: left;
  cursor: pointer;
}

.m-name-link:hover {
  color: var(--dui-accent);
}

.m-type-badge {
  padding: 1px 6px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
}

.m-blurb {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  color: var(--dui-text-muted);
  font-size: 0.78rem;
}

.sep {
  opacity: 0.6;
}

.m-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 6px 10px;
}

.saves-group {
  display: flex;
  gap: 4px;
}

.score-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 52px;
  padding: 3px 7px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.ac-score {
  border-color: var(--dui-border-brass);
}

.score-lbl {
  color: var(--dui-text-muted);
  font-size: 0.64rem;
  font-weight: 700;
  text-transform: uppercase;
  white-space: nowrap;
}

.score-val {
  font-size: 0.9rem;
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

.score-val.accent {
  color: var(--dui-accent);
}

.senses-box {
  display: flex;
  flex: 1 1 150px;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding: 3px 8px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.senses-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.sense-pill {
  padding: 1px 6px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text-secondary);
  font-size: 0.72rem;
}

.sense-none {
  font-size: 0.74rem;
}

.m-skills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
</style>
