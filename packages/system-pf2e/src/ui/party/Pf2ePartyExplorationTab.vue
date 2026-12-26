<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiEnrichedText, DuiIcon, DuiIconButton, useI18n } from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import type { PartyDerivedData, PartyMemberSummary } from '../../actors/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

/** Party Exploration tab (`actors/party/regions/exploration.hbs`): travel speed, hexploration & activities. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  derived: PartyDerivedData;
  restricted: boolean;
  isMemberRestricted: (memberId: string) => boolean;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'clear-exploration': [];
  'check-prompt': [];
  rest: [];
}>();

const { t } = useI18n();
const expandedActivity = ref<string | null>(null);

const characterMembers = computed(() =>
  props.derived.members.filter((m) => m.actorType === 'character'),
);

function portraitOf(m: PartyMemberSummary): string {
  const own = m.img && (props.ctx.imageUrl?.(m.img) ?? m.img);
  return own || heraldicPortraitDataUrl({ seed: m.id, name: m.name, size: 96 });
}

function hpPercent(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / max) * 100)));
}

function toggleActivity(key: string): void {
  expandedActivity.value = expandedActivity.value === key ? null : key;
}
</script>

<template>
  <div class="exploration" data-testid="pf2e-party-exploration">
    <aside class="sidebar">
      <div v-if="derived.members.length === 0" class="pf2e-muted blank">
        {{ t('pf2e.party.blankSlate') }}
      </div>
      <ol v-else class="box-list">
        <li class="box summary-box" data-testid="pf2e-party-travel-box">
          <header class="box-head">{{ t('pf2e.party.travelHeader') }}</header>
          <div class="sum-rows">
            <div class="sum-row">
              <span>{{ t('pf2e.party.travelSpeed') }}</span>
              <strong>{{ t('pf2e.common.feet', { n: derived.explorationSummary.speed }) }}</strong>
            </div>
            <div class="sum-divider" />
            <div class="sum-row">
              <span>{{ t('pf2e.party.feetPerMinute') }}</span>
              <strong>{{ derived.explorationSummary.feetPerMinute }}</strong>
            </div>
            <div class="sum-row">
              <span>{{ t('pf2e.party.milesPerHour') }}</span>
              <strong>{{ derived.explorationSummary.milesPerHour }}</strong>
            </div>
            <div class="sum-row">
              <span>{{ t('pf2e.party.milesPerDay') }}</span>
              <strong>{{ derived.explorationSummary.milesPerDay }}</strong>
            </div>
            <div class="sum-divider" />
            <div class="sum-row">
              <span>{{ t('pf2e.party.hexplorationActivities') }}</span>
              <strong class="accent">{{ derived.explorationSummary.activities }}</strong>
            </div>
          </div>
        </li>

        <li
          v-for="m in derived.members"
          :key="m.id"
          class="box member-box"
          data-testid="pf2e-party-exp-member"
        >
          <button
            type="button"
            class="member-link"
            @click="ctx.openActorSheet?.(m.id)"
          >
            <img :src="portraitOf(m)" :alt="m.name" class="m-avatar" />
            <span class="m-name">{{ m.name }}</span>
          </button>

          <template v-if="!isMemberRestricted(m.id)">
            <div class="sub-stats">
              <span :title="t('pf2e.party.travelSpeed')">
                <DuiIcon name="footprints" :size="12" />
                {{ t('pf2e.common.feet', { n: m.travelSpeed }) }}
              </span>
              <span :title="t('pf2e.common.perception')">
                <DuiIcon name="eye" :size="12" />
                {{ m.perceptionDc }}
              </span>
            </div>
            <div class="mini-hp">
              <div class="mini-fill" :style="{ width: `${hpPercent(m.hp, m.maxHp)}%` }" />
              <span>
                <DuiIcon name="heart" :size="10" />
                {{ `${m.hp} / ${m.maxHp}` }}
              </span>
            </div>
          </template>
        </li>
      </ol>
    </aside>

    <section class="content">
      <header v-if="ctx.editable" class="content-head">
        <DuiButton
          variant="ghost"
          icon="eraser"
          size="sm"
          data-testid="pf2e-party-clear-exploration"
          @click="emit('clear-exploration')"
        >
          {{ t('pf2e.party.clearExploration') }}
        </DuiButton>

        <div class="head-btns">
          <DuiIconButton
            v-if="ctx.isGm && ctx.openSystemTool"
            icon="dice-d20"
            size="sm"
            :label="t('pf2e.tools.checkPrompt.short')"
            data-testid="pf2e-party-check-prompt"
            @click="emit('check-prompt')"
          />
          <DuiButton
            variant="secondary"
            icon="moon"
            size="sm"
            data-testid="pf2e-party-rest-btn"
            @click="emit('rest')"
          >
            {{ t('pf2e.party.partyRest') }}
          </DuiButton>
        </div>
      </header>

      <div class="activities">
        <section
          v-for="m in characterMembers"
          :key="m.id"
          class="member-activity"
          data-testid="pf2e-party-exp-row"
        >
          <button
            type="button"
            class="act-avatar"
            :aria-label="m.name"
            @click="ctx.openActorSheet?.(m.id, 'exploration')"
          >
            <img :src="portraitOf(m)" :alt="m.name" />
          </button>

          <div v-if="m.activities.length > 0" class="activity-list">
            <div
              v-for="act in m.activities"
              :key="act.id"
              class="activity-card"
              data-testid="pf2e-party-activity-card"
            >
              <button
                type="button"
                class="activity-btn"
                @click="toggleActivity(`${m.id}:${act.id}`)"
              >
                <span class="act-name">{{ act.name }}</span>
                <span v-if="act.traits.length > 0" class="act-traits">
                  <span v-for="tr in act.traits" :key="tr" class="act-trait">
                    {{ formatTraitLabel(tr, locale) }}
                  </span>
                </span>
              </button>
              <div
                v-if="expandedActivity === `${m.id}:${act.id}` && act.description"
                class="act-desc"
              >
                <DuiEnrichedText :content="act.description" :is-gm="ctx.isGm" />
              </div>
            </div>
          </div>

          <button
            v-else
            type="button"
            class="empty-slot"
            @click="ctx.openActorSheet?.(m.id, 'exploration')"
          >
            <span class="empty-icon"><DuiIcon name="plus" :size="15" /></span>
            <span class="empty-text">
              <strong>{{ t('pf2e.party.activitySlotTitle') }}</strong>
              <span>{{ t('pf2e.party.activitySlotHint') }}</span>
            </span>
          </button>
        </section>
      </div>
    </section>
  </div>
</template>

<style scoped>
.exploration {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.sidebar {
  width: 224px;
  flex: none;
  padding: 10px;
  border-right: 1px solid var(--dui-border-brass);
  background: var(--dui-bg);
  overflow-y: auto;
}

.blank {
  font-size: 0.82rem;
}

.box-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.box {
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  overflow: hidden;
}

.box-head {
  padding: 5px 8px;
  background: var(--dui-sunken);
  border-bottom: 1px solid var(--dui-divider);
  color: var(--dui-accent);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sum-rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 7px 8px;
  font-size: 0.78rem;
}

.sum-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: var(--dui-text-secondary);
}

.sum-row strong {
  color: var(--dui-text);
  font-variant-numeric: tabular-nums;
}

.sum-row strong.accent {
  color: var(--dui-accent);
}

.sum-divider {
  height: 1px;
  margin: 2px 0;
  background: var(--dui-divider);
}

.member-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 8px;
}

.member-link {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  font-size: 0.84rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.member-link:hover {
  color: var(--dui-accent);
}

.m-avatar {
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: var(--dui-radius-sm);
  object-fit: cover;
  border: 1px solid var(--dui-border);
}

.m-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sub-stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--dui-text-secondary);
  font-size: 0.75rem;
}

.sub-stats span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.mini-hp {
  position: relative;
  height: 16px;
  overflow: hidden;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.mini-fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--dui-success-soft);
}

.mini-hp span {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 100%;
  font-size: 0.68rem;
  font-weight: 700;
}

.content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  overflow-y: auto;
  padding: 10px 12px;
  gap: 10px;
}

.content-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--dui-divider);
}

.head-btns {
  display: flex;
  align-items: center;
  gap: 6px;
}

.activities {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.member-activity {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.act-avatar {
  width: 48px;
  height: 48px;
  flex: none;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  cursor: pointer;
}

.act-avatar:hover {
  border-color: var(--dui-accent);
}

.act-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.activity-list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.activity-card {
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

.activity-btn {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  background: transparent;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.activity-btn:hover {
  background: var(--dui-hover);
}

.act-name {
  font-weight: 700;
  font-size: 0.86rem;
}

.act-traits {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.act-trait {
  padding: 1px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
  color: var(--dui-text-secondary);
  font-size: 0.68rem;
  text-transform: uppercase;
}

.act-desc {
  padding: 0 10px 8px;
  border-top: 1px solid var(--dui-divider);
  color: var(--dui-text-secondary);
  font-size: 0.8rem;
}

.empty-slot {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px dashed var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-muted);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.empty-slot:hover {
  border-color: var(--dui-accent);
  color: var(--dui-text);
}

.empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-accent);
}

.empty-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  font-size: 0.78rem;
}

.empty-text strong {
  color: var(--dui-text-secondary);
  font-size: 0.82rem;
}
</style>
