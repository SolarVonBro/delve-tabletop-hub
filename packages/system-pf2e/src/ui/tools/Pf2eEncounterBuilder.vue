<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SystemToolContext, SystemToolSpawnTokenInput } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiNumberField,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import type { NpcAdjustment } from '../../actors/index.js';
import { preparePf2eActor } from '../../actors/index.js';
import type { Pf2eCompendiumEntry } from '../../compendium/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import {
  evaluateEncounter,
  type EncounterParticipantInput,
  type EncounterThreatSeverity,
} from '../../tools/encounterBuilder.js';
import type { LazyPf2eCompendiumStore } from '../lazyCompendiumStore.js';

interface RosterEntry {
  key: string;
  entryId: string;
  name: string;
  img: string;
  kind: EncounterParticipantInput['kind'];
  baseLevel: number;
  adjustment: NpcAdjustment;
  count: number;
}

const props = defineProps<{
  ctx: SystemToolContext;
  store: LazyPf2eCompendiumStore;
}>();

const { t } = useI18n();

const partyLevel = ref(1);
const partySize = ref(4);
const pickerTab = ref<'npc' | 'hazard'>('npc');
const searchText = ref('');
const levelRangeOnly = ref(true);
const loading = ref(false);
const spawning = ref(false);
const searchResults = ref<Pf2eCompendiumEntry[]>([]);
const roster = ref<RosterEntry[]>([]);

const locale = computed(() => props.ctx.locale.value);

const detectedParty = computed(() => {
  void props.ctx.revision.value;
  const actors = props.ctx.getWorldActors();
  const party = actors.find((a) => a.type === 'party');
  const pcs = actors.filter((a) => a.type === 'character');
  if (party) {
    const sys = (party.system ?? {}) as Record<string, unknown>;
    const memberIds = Array.isArray(sys.members) ? (sys.members as string[]) : [];
    const members = pcs.filter((p) => memberIds.includes(p.id));
    const source = members.length > 0 ? members : pcs;
    if (source.length > 0) {
      const avg =
        source.reduce((sum, pc) => {
          const lv = Number(
            ((pc.system?.details as Record<string, unknown> | undefined)?.level ?? 1) as number,
          );
          return sum + (Number.isFinite(lv) ? lv : 1);
        }, 0) / source.length;
      return { level: Math.max(1, Math.min(20, Math.round(avg))), size: source.length };
    }
  }
  if (pcs.length > 0) {
    const avg =
      pcs.reduce((sum, pc) => {
        const lv = Number(
          ((pc.system?.details as Record<string, unknown> | undefined)?.level ?? 1) as number,
        );
        return sum + (Number.isFinite(lv) ? lv : 1);
      }, 0) / pcs.length;
    return { level: Math.max(1, Math.min(20, Math.round(avg))), size: pcs.length };
  }
  return null;
});

function syncFromParty(): void {
  const detected = detectedParty.value;
  if (!detected) return;
  partyLevel.value = detected.level;
  partySize.value = Math.max(1, Math.min(10, detected.size));
}

const evaluation = computed(() =>
  evaluateEncounter(
    partyLevel.value,
    partySize.value,
    roster.value.map((r) => ({
      id: r.key,
      name: r.name,
      kind: r.kind,
      baseLevel: r.baseLevel,
      adjustment: r.adjustment,
      count: r.count,
    })),
  ),
);

const severityTone = computed<'neutral' | 'info' | 'success' | 'warning' | 'danger'>(() => {
  const map: Record<EncounterThreatSeverity, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
    trivial: 'neutral',
    low: 'info',
    moderate: 'success',
    severe: 'warning',
    extreme: 'danger',
  };
  return map[evaluation.value.severity];
});

const budgetPercent = computed(() => {
  const max = Math.max(1, evaluation.value.budget.extreme);
  return Math.min(100, Math.round((evaluation.value.totalXp / max) * 100));
});

const totalTokenCount = computed(() => roster.value.reduce((sum, r) => sum + r.count, 0));

function entryLabel(entry: Pf2eCompendiumEntry): string {
  return locale.value === 'en' ? entry.nameEn || entry.nameRu : entry.nameRu || entry.nameEn;
}

function entryIcon(entry: Pf2eCompendiumEntry): string {
  return resolvePf2eIcon(entry.img, entry.category);
}

async function runSearch(): Promise<void> {
  loading.value = true;
  try {
    const res = await props.store.searchEntries({
      text: searchText.value.trim() || undefined,
      categories: [pickerTab.value],
      minLevel: levelRangeOnly.value ? Math.max(-1, partyLevel.value - 4) : undefined,
      maxLevel: levelRangeOnly.value ? Math.min(25, partyLevel.value + 4) : undefined,
      limit: 60,
      sortBy: 'level-asc',
    });
    searchResults.value = res.entries;
  } finally {
    loading.value = false;
  }
}

function addEntry(entry: Pf2eCompendiumEntry): void {
  const isComplex =
    entry.category === 'hazard' &&
    entry.traits.some((tr) => tr.toLowerCase().includes('complex'));
  const kind: EncounterParticipantInput['kind'] =
    entry.category === 'hazard'
      ? isComplex
        ? 'complex-hazard'
        : 'simple-hazard'
      : 'creature';
  const existing = roster.value.find(
    (r) => r.entryId === entry.id && r.adjustment === 'normal' && r.kind === kind,
  );
  if (existing) {
    existing.count += 1;
    roster.value = [...roster.value];
    return;
  }
  roster.value = [
    ...roster.value,
    {
      key: `${entry.id}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 6)}`,
      entryId: entry.id,
      name: entryLabel(entry),
      img: entryIcon(entry),
      kind,
      baseLevel: entry.level,
      adjustment: 'normal',
      count: 1,
    },
  ];
}

function setAdjustment(key: string, adjustment: NpcAdjustment): void {
  roster.value = roster.value.map((r) => (r.key === key ? { ...r, adjustment } : r));
}

function toggleHazardComplexity(key: string): void {
  roster.value = roster.value.map((r) => {
    if (r.key !== key) return r;
    const nextKind = r.kind === 'simple-hazard' ? 'complex-hazard' : 'simple-hazard';
    return { ...r, kind: nextKind };
  });
}

function changeCount(key: string, delta: number): void {
  roster.value = roster.value
    .map((r) => (r.key === key ? { ...r, count: r.count + delta } : r))
    .filter((r) => r.count > 0);
}

function removeRow(key: string): void {
  roster.value = roster.value.filter((r) => r.key !== key);
}

function clearRoster(): void {
  roster.value = [];
}

function summaryFor(key: string) {
  return evaluation.value.participants.find((p) => p.id === key);
}

async function spawnEncounter(addToCombat: boolean): Promise<void> {
  if (roster.value.length === 0 || spawning.value) return;
  spawning.value = true;
  try {
    const tokensToSpawn: SystemToolSpawnTokenInput[] = [];
    for (const row of roster.value) {
      const instantiated = await props.store.instantiateEntry(row.entryId, locale.value);
      if (!instantiated || instantiated.kind !== 'Actor') continue;
      let actorDoc: ActorDocument = JSON.parse(JSON.stringify(instantiated.doc)) as ActorDocument;
      if (actorDoc.type === 'npc' && row.adjustment !== 'normal') {
        const details = {
          ...((actorDoc.system.details as Record<string, unknown> | undefined) ?? {}),
          adjustment: row.adjustment,
        };
        const suffix =
          row.adjustment === 'elite'
            ? t('pf2e.tools.encounter.eliteSuffix')
            : t('pf2e.tools.encounter.weakSuffix');
        actorDoc = preparePf2eActor({
          ...actorDoc,
          id: `${actorDoc.id}-${row.adjustment}-${Date.now().toString(36)}`,
          name: `${actorDoc.name} ${suffix}`,
          system: {
            ...actorDoc.system,
            details,
          },
        });
      }
      for (let i = 0; i < row.count; i++) {
        const tokenName = row.count > 1 ? `${actorDoc.name} #${i + 1}` : actorDoc.name;
        tokensToSpawn.push({
          actor: actorDoc,
          name: tokenName,
          disposition: 'hostile',
        });
      }
    }

    if (tokensToSpawn.length > 0) {
      const spawned = props.ctx.spawnTokensOnScene(tokensToSpawn, {
        addToCombat,
      });
      props.ctx.notify?.(
        addToCombat
          ? t('pf2e.tools.encounter.spawnedCombatToast', { count: spawned.length })
          : t('pf2e.tools.encounter.spawnedSceneToast', { count: spawned.length }),
        'success',
      );
    }
  } finally {
    spawning.value = false;
  }
}

watch([pickerTab, searchText, levelRangeOnly, partyLevel], () => {
  void runSearch();
});

onMounted(() => {
  if (detectedParty.value) {
    syncFromParty();
  }
  void runSearch();
});
</script>

<template>
  <div class="pf2e-tool-shell pf2e-enc" data-testid="pf2e-encounter-builder">
    <!-- Left Column: Compendium Bestiary & Hazards Picker -->
    <aside class="enc-picker">
      <div class="enc-picker-tabs">
        <button
          type="button"
          class="enc-seg-btn"
          :class="{ active: pickerTab === 'npc' }"
          data-testid="pf2e-enc-tab-npc"
          @click="pickerTab = 'npc'"
        >
          <DuiIcon name="skull" :size="14" />
          {{ t('pf2e.tools.encounter.creatures') }}
        </button>
        <button
          type="button"
          class="enc-seg-btn"
          :class="{ active: pickerTab === 'hazard' }"
          data-testid="pf2e-enc-tab-hazard"
          @click="pickerTab = 'hazard'"
        >
          <DuiIcon name="triangle-alert" :size="14" />
          {{ t('pf2e.tools.encounter.hazards') }}
        </button>
      </div>

      <div class="enc-search-row">
        <DuiTextField
          v-model="searchText"
          :placeholder="t('pf2e.tools.encounter.searchPlaceholder')"
          size="sm"
          data-testid="pf2e-enc-search"
        />
        <DuiButton
          size="sm"
          :variant="levelRangeOnly ? 'primary' : 'secondary'"
          @click="levelRangeOnly = !levelRangeOnly"
        >
          {{
            levelRangeOnly
              ? t('pf2e.tools.encounter.rangeNear')
              : t('pf2e.tools.encounter.rangeAll')
          }}
        </DuiButton>
      </div>

      <div class="enc-list">
        <div v-if="loading" class="enc-empty">{{ t('pf2e.tools.common.loading') }}</div>
        <div v-else-if="searchResults.length === 0" class="enc-empty">
          {{ t('pf2e.tools.encounter.noResults') }}
        </div>
        <div
          v-for="entry in searchResults"
          :key="entry.id"
          class="enc-pick-row"
          data-testid="pf2e-enc-pick-row"
        >
          <img :src="entryIcon(entry)" alt="" class="enc-pick-icon" />
          <div class="enc-pick-meta">
            <span class="enc-pick-name">{{ entryLabel(entry) }}</span>
            <span class="enc-pick-sub">
              {{ t('pf2e.common.lv') }} {{ entry.level }}
              <template v-if="entry.traits.length > 0">
                · {{ entry.traits.slice(0, 3).join(', ') }}
              </template>
            </span>
          </div>
          <DuiButton
            size="sm"
            variant="secondary"
            icon="plus"
            :aria-label="t('pf2e.tools.encounter.addParticipant')"
            data-testid="pf2e-enc-add-btn"
            @click="addEntry(entry)"
          />
        </div>
      </div>
    </aside>

    <!-- Right Column: Party Settings, Live XP Budget & Roster -->
    <section class="enc-main">
      <div class="enc-party-bar">
        <DuiNumberField
          :model-value="partyLevel"
          :label="t('pf2e.tools.encounter.partyLevel')"
          :min="1"
          :max="20"
          :step="1"
          size="sm"
          @update:model-value="$event !== null && (partyLevel = $event)"
        />
        <DuiNumberField
          :model-value="partySize"
          :label="t('pf2e.tools.encounter.partySize')"
          :min="1"
          :max="10"
          :step="1"
          size="sm"
          @update:model-value="$event !== null && (partySize = $event)"
        />
        <DuiButton
          v-if="detectedParty"
          variant="secondary"
          size="sm"
          icon="users"
          @click="syncFromParty"
        >
          {{ t('pf2e.tools.encounter.syncParty') }}
        </DuiButton>
      </div>

      <!-- Live XP Budget Card -->
      <div class="enc-budget-card" data-testid="pf2e-enc-budget">
        <div class="enc-budget-top">
          <div class="enc-budget-xp">
            <span class="enc-xp-num" data-testid="pf2e-enc-xp">{{ evaluation.totalXp }}</span>
            <span class="enc-xp-unit">{{ t('pf2e.tools.encounter.xpUnit') }}</span>
          </div>
          <DuiBadge :tone="severityTone" size="md" data-testid="pf2e-enc-severity">
            {{ t(`pf2e.tools.encounter.severity.${evaluation.severity}`) }}
          </DuiBadge>
        </div>

        <div class="enc-meter-track">
          <div
            class="enc-meter-fill"
            :class="`tone-${evaluation.severity}`"
            :style="{ width: `${budgetPercent}%` }"
          />
        </div>

        <div class="enc-thresholds">
          <span :class="{ current: evaluation.severity === 'trivial' }">
            {{ t('pf2e.tools.encounter.severity.trivial') }}: {{ evaluation.budget.trivial }}
          </span>
          <span :class="{ current: evaluation.severity === 'low' }">
            {{ t('pf2e.tools.encounter.severity.low') }}: {{ evaluation.budget.low }}
          </span>
          <span :class="{ current: evaluation.severity === 'moderate' }">
            {{ t('pf2e.tools.encounter.severity.moderate') }}: {{ evaluation.budget.moderate }}
          </span>
          <span :class="{ current: evaluation.severity === 'severe' }">
            {{ t('pf2e.tools.encounter.severity.severe') }}: {{ evaluation.budget.severe }}
          </span>
          <span :class="{ current: evaluation.severity === 'extreme' }">
            {{ t('pf2e.tools.encounter.severity.extreme') }}: {{ evaluation.budget.extreme }}
          </span>
        </div>
      </div>

      <!-- Active Encounter Roster -->
      <div class="enc-roster">
        <div v-if="roster.length === 0" class="enc-empty">
          {{ t('pf2e.tools.encounter.emptyRoster') }}
        </div>
        <div
          v-for="row in roster"
          :key="row.key"
          class="enc-roster-row"
          data-testid="pf2e-enc-roster-row"
        >
          <img :src="row.img" alt="" class="enc-pick-icon" />
          <div class="enc-roster-info">
            <span class="enc-pick-name">{{ row.name }}</span>
            <span class="enc-pick-sub">
              {{ t('pf2e.common.lv') }} {{ summaryFor(row.key)?.effectiveLevel ?? row.baseLevel }}
              · {{ summaryFor(row.key)?.xpTotal ?? 0 }} {{ t('pf2e.tools.encounter.xpUnit') }}
            </span>
          </div>

          <!-- Weak / Normal / Elite for creatures -->
          <div v-if="row.kind === 'creature'" class="enc-adj-group">
            <button
              type="button"
              class="enc-adj-btn"
              :class="{ active: row.adjustment === 'weak' }"
              data-testid="pf2e-enc-adj-weak"
              @click="setAdjustment(row.key, 'weak')"
            >
              {{ t('pf2e.tools.encounter.weak') }}
            </button>
            <button
              type="button"
              class="enc-adj-btn"
              :class="{ active: row.adjustment === 'normal' }"
              @click="setAdjustment(row.key, 'normal')"
            >
              {{ t('pf2e.tools.encounter.normal') }}
            </button>
            <button
              type="button"
              class="enc-adj-btn"
              :class="{ active: row.adjustment === 'elite' }"
              data-testid="pf2e-enc-adj-elite"
              @click="setAdjustment(row.key, 'elite')"
            >
              {{ t('pf2e.tools.encounter.elite') }}
            </button>
          </div>
          <!-- Simple / Complex toggle for hazards -->
          <DuiButton
            v-else
            size="sm"
            variant="secondary"
            @click="toggleHazardComplexity(row.key)"
          >
            {{
              row.kind === 'complex-hazard'
                ? t('pf2e.tools.encounter.complexHazard')
                : t('pf2e.tools.encounter.simpleHazard')
            }}
          </DuiButton>

          <!-- Quantity stepper -->
          <div class="enc-qty">
            <DuiButton
              size="sm"
              variant="ghost"
              icon="minus"
              :aria-label="t('pf2e.tools.encounter.decreaseQty')"
              @click="changeCount(row.key, -1)"
            />
            <span class="enc-qty-num">{{ row.count }}</span>
            <DuiButton
              size="sm"
              variant="ghost"
              icon="plus"
              :aria-label="t('pf2e.tools.encounter.increaseQty')"
              @click="changeCount(row.key, 1)"
            />
          </div>

          <DuiButton
            size="sm"
            variant="ghost"
            icon="trash-2"
            :aria-label="t('pf2e.tools.common.remove')"
            @click="removeRow(row.key)"
          />
        </div>
      </div>

      <!-- Footer Actions -->
      <div class="enc-footer">
        <DuiButton
          variant="ghost"
          size="sm"
          icon="trash-2"
          :disabled="roster.length === 0"
          data-testid="pf2e-encounter-clear"
          @click="clearRoster"
        >
          {{ t('pf2e.tools.encounter.clear') }}
        </DuiButton>
        <div class="enc-footer-right">
          <DuiButton
            variant="secondary"
            size="sm"
            icon="map-pin"
            :disabled="roster.length === 0 || spawning"
            data-testid="pf2e-encounter-spawn-only"
            @click="spawnEncounter(false)"
          >
            {{ t('pf2e.tools.encounter.spawnOnly', { count: totalTokenCount }) }}
          </DuiButton>
          <DuiButton
            variant="primary"
            size="sm"
            icon="swords"
            :disabled="roster.length === 0 || spawning"
            :loading="spawning"
            data-testid="pf2e-encounter-spawn-combat"
            @click="spawnEncounter(true)"
          >
            {{ t('pf2e.tools.encounter.spawnAndCombat', { count: totalTokenCount }) }}
          </DuiButton>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.pf2e-enc {
  display: grid;
  grid-template-columns: minmax(260px, 340px) minmax(0, 1fr);
  gap: 12px;
  height: 100%;
  min-height: 0;
  padding: 12px;
  background: var(--dui-bg);
  color: var(--dui-text);
}

.enc-picker,
.enc-main {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.enc-picker {
  border-right: 1px solid var(--dui-border);
  padding-right: 12px;
}

.enc-picker-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.enc-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  font-weight: 600;
  cursor: pointer;
}

.enc-seg-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.enc-search-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.enc-list,
.enc-roster {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.enc-pick-row,
.enc-roster-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.enc-pick-icon {
  width: 28px;
  height: 28px;
  border-radius: var(--dui-radius-sm);
  object-fit: cover;
  flex: none;
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-bg);
}

.enc-pick-meta,
.enc-roster-info {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.enc-pick-name {
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.enc-pick-sub {
  font-size: 11px;
  color: var(--dui-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.enc-party-bar {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.enc-budget-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
}

.enc-budget-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.enc-budget-xp {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.enc-xp-num {
  font-size: 22px;
  font-weight: 700;
  color: var(--dui-accent);
  font-variant-numeric: tabular-nums;
}

.enc-xp-unit {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.enc-meter-track {
  height: 7px;
  border-radius: 999px;
  background: var(--dui-bg);
  overflow: hidden;
}

.enc-meter-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.2s ease;
}

.enc-meter-fill.tone-trivial {
  background: var(--dui-text-muted);
}
.enc-meter-fill.tone-low {
  background: var(--dui-info);
}
.enc-meter-fill.tone-moderate {
  background: var(--dui-success);
}
.enc-meter-fill.tone-severe {
  background: var(--dui-warning);
}
.enc-meter-fill.tone-extreme {
  background: var(--dui-danger);
}

.enc-thresholds {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--dui-text-muted);
}

.enc-thresholds .current {
  color: var(--dui-accent);
  font-weight: 700;
}

.enc-adj-group {
  display: inline-flex;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  overflow: hidden;
  flex: none;
}

.enc-adj-btn {
  padding: 3px 7px;
  border: none;
  background: transparent;
  color: var(--dui-text-muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.enc-adj-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.enc-qty {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.enc-qty-num {
  min-width: 20px;
  text-align: center;
  font-size: var(--dui-text-xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.enc-empty {
  padding: 20px;
  text-align: center;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.enc-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dui-border);
}

.enc-footer-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
