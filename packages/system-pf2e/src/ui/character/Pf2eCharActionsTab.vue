<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiCheckbox,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiSegmented,
  DuiSwitch,
  vTooltip,
  useI18n,
} from '@delve/ui';
import { formatTraitLabel } from '../../compendium/index.js';
import type { CharacterDerivedData, PreparedWeaponStrike } from '../../actors/index.js';
import { describeDamage } from '../../damage/index.js';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../../icons/index.js';
import {
  linkWeaponAmmo,
  loadWeapon,
  selectLoadedAmmo,
  setLoadedAmount,
  unloadWeapon,
  weaponAmmoState,
  type WeaponAmmoState,
} from '../../inventory/index.js';
import {
  BASIC_SKILL_ACTIONS,
  DOWNTIME_ACTIVITY_SPECS,
  EXPLORATION_ACTIVITY_SPECS,
  type BasicSkillActionSpec,
} from './characterSheetData.js';
import {
  formatActionCost,
  formatBreakdownTooltip,
  formatSigned,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import { actOnSheet, isUsableAction } from '../sheetRolls.js';

const MODULAR_TYPES = ['bludgeoning', 'piercing', 'slashing'] as const;

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'roll-strike': [strike: PreparedWeaponStrike, mapIndex: 0 | 1 | 2, ev?: MouseEvent];
  'roll-strike-damage': [strike: PreparedWeaponStrike, critical: boolean, ev: MouseEvent];
  'post-strike': [strike: PreparedWeaponStrike];
  'drag-strike': [ev: DragEvent, strike: PreparedWeaponStrike];
  'roll-report': [report: RollInspectionReport, label: string, kind: 'check' | 'save' | 'skill', ev?: MouseEvent];
  'post-item': [item: ItemDocument, category?: string];
  'drag-item': [ev: DragEvent, item: ItemDocument, actionKind: 'spell' | 'item' | 'action'];
}>();

const { t } = useI18n();
const subTab = ref<'encounter' | 'exploration' | 'downtime'>('encounter');
const showBasicActions = ref(true);
const expandedActionId = ref<string | null>(null);

const subTabOptions = computed(() => [
  { value: 'encounter', label: t('pf2e.character.subTabs.encounter') },
  { value: 'exploration', label: t('pf2e.character.subTabs.exploration') },
  { value: 'downtime', label: t('pf2e.character.subTabs.downtime') },
]);

const actionItems = computed(() =>
  props.actor.items.filter(
    (i) =>
      i.type === 'action' ||
      (i.type === 'feat' &&
        i.system?.['actionType'] &&
        String(i.system['actionType']) !== 'passive'),
  ),
);

function strikeIconFor(strike: PreparedWeaponStrike): string {
  const item = props.actor.items.find((i) => i.id === strike.itemId);
  return resolvePf2eIcon(item?.img, 'weapon');
}

function weaponModeFor(itemId: string) {
  return (
    props.rawSys.weaponModes[itemId] ?? {
      twoHand: false,
      versatile: null,
      modular: null,
    }
  );
}

function patchWeaponMode(itemId: string, patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const prev = weaponModeFor(itemId);
  emit('patch-system', {
    weaponModes: {
      ...props.rawSys.weaponModes,
      [itemId]: { ...prev, ...patch },
    },
  });
}

/** Ammunition of every attack that uses some, by weapon. */
const ammoByWeapon = computed(() => {
  const items = props.actor.items;
  return new Map(
    items.flatMap((item): [string, WeaponAmmoState][] => {
      const ammo = item.type === 'weapon' ? weaponAmmoState(item, items) : null;
      return ammo && !ammo.builtIn ? [[item.id, ammo]] : [];
    }),
  );
});

const loadable = (ammo: WeaponAmmoState): ItemDocument[] =>
  ammo.compatible.filter(
    (a) => a.system['carryType'] !== 'stowed' && Number(a.system['quantity'] ?? 1) > 0,
  );

const quantityLabel = (item: ItemDocument): string =>
  `${item.name} (${Number(item.system['quantity'] ?? 1)})`;

/** Runs an ammunition change on the stored items (never on prepared copies) and saves the result. */
function commitItems(change: (items: readonly ItemDocument[]) => ItemDocument[] | null): boolean {
  if (!props.ctx.editable) return false;
  const next = change(props.ctx.getRawDocument()?.items ?? []);
  if (!next) return false;
  props.ctx.updateDocument({ items: next });
  return true;
}

function reload(strike: PreparedWeaponStrike, ammoId: string): void {
  if (commitItems((items) => loadWeapon(items, strike.itemId, ammoId))) {
    runAuxiliary(strike, 'reload');
  }
}

function changeLoaded(strike: PreparedWeaponStrike, ammoId: string, ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const amount = Number(input.value);
  commitItems((items) => setLoadedAmount(items, strike.itemId, ammoId, amount));
}

function runAuxiliary(
  strike: PreparedWeaponStrike,
  action: 'draw' | 'sheathe' | 'release' | 'grip' | 'reload',
): void {
  const item = props.actor.items.find((i) => i.id === strike.itemId);
  if (action === 'grip' && strike.twoHandDie) {
    patchWeaponMode(strike.itemId, { twoHand: !strike.usingTwoHand });
  } else if (action === 'sheathe' && item && props.ctx.editable) {
    props.ctx.updateEmbeddedItem(item.id, {
      system: { ...item.system, carryType: 'worn', equipped: false },
    });
  } else if (action === 'release' && item && props.ctx.editable) {
    props.ctx.updateEmbeddedItem(item.id, {
      system: { ...item.system, carryType: 'dropped', equipped: false },
    });
  }
  props.ctx.postChatCard({
    title: `${t(`pf2e.character.aux.${action}`)}: ${strike.name}`,
    subtitle: props.actor.name,
    content: t(`pf2e.character.aux.${action}`),
    img: strikeIconFor(strike),
    actionCost:
      action === 'release'
        ? 'free'
        : action === 'reload'
          ? String(ammoByWeapon.value.get(strike.itemId)?.reloadActions || 1)
          : '1',
    speakerAlias: props.actor.name,
  });
}

function skillReportFor(skill: BasicSkillActionSpec['skill']): RollInspectionReport {
  if (skill === 'perception' || skill === 'flat') return props.derived.perception;
  return props.derived.skills[skill].inspector;
}

function rollBasicAction(act: BasicSkillActionSpec, ev?: MouseEvent): void {
  const report = skillReportFor(act.skill);
  const label = props.locale === 'ru' ? act.ru : act.en;
  emit('roll-report', report, label, act.skill === 'perception' ? 'check' : 'skill', ev);
}

function postBasicAction(act: BasicSkillActionSpec): void {
  props.ctx.postChatCard({
    title: props.locale === 'ru' ? act.ru : act.en,
    content: props.locale === 'ru' ? act.summaryRu : act.summaryEn,
    traits: act.traits.map((tr) => formatTraitLabel(tr, props.locale)),
    actionCost: act.actionCost,
    speakerAlias: props.actor.name,
  });
}

function frequencyOf(item: ItemDocument): { value: number; max: number; per: string } | null {
  const f = item.system?.['frequency'] as { value?: number; max?: number; per?: string } | null;
  if (!f || typeof f.max !== 'number' || f.max <= 0) return null;
  return { value: f.value ?? f.max, max: f.max, per: f.per ?? 'day' };
}

function stepFrequency(item: ItemDocument, delta: number): void {
  if (!props.ctx.editable) return;
  const f = frequencyOf(item);
  if (!f) return;
  const next = Math.max(0, Math.min(f.max, f.value + delta));
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, frequency: { ...f, value: next } },
  });
}

function toggleExploration(slug: string, active: boolean): void {
  if (!props.ctx.editable) return;
  const cur = new Set(props.rawSys.exploration);
  if (active) cur.add(slug);
  else cur.delete(slug);
  emit('patch-system', { exploration: [...cur] });
}

function toggleRollOption(key: string, val: boolean): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    rollOptionToggles: { ...props.rawSys.rollOptionToggles, [key]: val },
  });
}
</script>

<template>
  <div class="pf2e-scroll">
    <div class="pf2e-row-between">
      <DuiSegmented
        v-model="subTab"
        :options="subTabOptions"
        :label="t('pf2e.character.actions')"
        size="sm"
      />
      <DuiButton
        v-if="ctx.editable && subTab === 'encounter'"
        variant="secondary"
        icon="library"
        size="sm"
        @click="
          ctx.openCompendium({
            tab: 'equipment',
            category: 'weapon',
            filters: { maxLevel: derived.level },
          })
        "
      >
        {{ t('pf2e.character.addWeapon') }}
      </DuiButton>
    </div>

    <!-- ENCOUNTER SUB-TAB -->
    <template v-if="subTab === 'encounter'">
      <!-- Strikes -->
      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.common.strikes') }}</div>
        <div
          v-for="strike in derived.strikes"
          :key="strike.itemId"
          class="pf2e-strike-row pca-strike-card"
          data-testid="pf2e-strike-row"
          draggable="true"
          @dragstart="emit('drag-strike', $event, strike)"
        >
          <div class="pf2e-row-between pca-strike-top">
            <div class="pf2e-row">
              <img
                :src="strikeIconFor(strike)"
                :alt="strike.name"
                class="pf2e-entity-icon"
                loading="lazy"
              />
              <div class="pf2e-strike-info">
                <strong>{{ strike.name }}</strong>
                <div class="pf2e-traits">
                  <span v-for="tr in strike.traits" :key="tr" class="pf2e-trait">
                    {{ formatTraitLabel(tr, locale) }}
                  </span>
                  <span class="pf2e-muted">
                    {{ describeDamage(strike.damage.typed, locale) }}
                  </span>
                </div>
              </div>
            </div>

            <div class="pf2e-strike-btns">
              <button
                v-tooltip="formatBreakdownTooltip(strike.inspector, locale)"
                type="button"
                class="pf2e-roll-btn primary"
                data-testid="pf2e-strike-roll-1"
                @click="emit('roll-strike', strike, 0, $event)"
              >
                {{ `${t('pf2e.common.strike')} ${formatSigned(strike.attackModifier)}` }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike', strike, 1, $event)"
              >
                {{ formatSigned(strike.attackModifier + strike.map[1]) }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike', strike, 2, $event)"
              >
                {{ formatSigned(strike.attackModifier + strike.map[2]) }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike-damage', strike, false, $event)"
              >
                {{ t('pf2e.common.damage') }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike-damage', strike, true, $event)"
              >
                {{ t('pf2e.common.crit') }}
              </button>
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="emit('post-strike', strike)"
              />
            </div>
          </div>

          <!-- Other ways to attack with the weapon: thrown -->
          <div
            v-for="(alt, altIndex) in strike.altUsages ?? []"
            :key="`${alt.itemId}-${altIndex}`"
            class="pf2e-row-between pca-alt-usage"
            data-testid="pf2e-strike-alt"
          >
            <span class="pf2e-muted">
              {{
                `${t('pf2e.character.thrownMode')} (${t('pf2e.common.feet', { n: alt.range ?? 0 })}) · ${describeDamage(alt.damage.typed, locale)}`
              }}
            </span>
            <div class="pf2e-strike-btns">
              <button
                v-for="i in [0, 1, 2] as const"
                :key="i"
                v-tooltip="i === 0 ? formatBreakdownTooltip(alt.inspector, locale) : undefined"
                type="button"
                class="pf2e-roll-btn"
                :class="{ primary: i === 0 }"
                @click="emit('roll-strike', alt, i, $event)"
              >
                {{ formatSigned(alt.attackModifier + alt.map[i]) }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike-damage', alt, false, $event)"
              >
                {{ t('pf2e.common.damage') }}
              </button>
              <button
                type="button"
                class="pf2e-roll-btn"
                @click="emit('roll-strike-damage', alt, true, $event)"
              >
                {{ t('pf2e.common.crit') }}
              </button>
            </div>
          </div>

          <!-- Weapon mode toggles (1H/2H, versatile, modular), ammunition and auxiliary actions -->
          <div v-if="strike.itemId !== 'unarmed-fist'" class="pca-weapon-modes">
            <!-- 1H / 2H -->
            <button
              v-if="strike.twoHandDie"
              type="button"
              class="pca-mode-pill"
              :class="{ active: strike.usingTwoHand }"
              :disabled="!ctx.editable"
              data-testid="pf2e-toggle-2h"
              @click="patchWeaponMode(strike.itemId, { twoHand: !strike.usingTwoHand })"
            >
              {{ strike.usingTwoHand ? `2H (${strike.twoHandDie})` : '1H' }}
            </button>

            <!-- Both barrels -->
            <button
              v-if="strike.hasDoubleBarrel"
              type="button"
              class="pca-mode-pill"
              :class="{ active: strike.usingDoubleBarrel }"
              :disabled="!ctx.editable"
              data-testid="pf2e-toggle-double-barrel"
              @click="patchWeaponMode(strike.itemId, { doubleBarrel: !strike.usingDoubleBarrel })"
            >
              {{ t('pf2e.character.doubleBarrel') }}
            </button>

            <!-- Versatile Damage Type -->
            <template v-if="strike.versatileTypes && strike.versatileTypes.length > 0">
              <button
                type="button"
                class="pca-mode-pill"
                :class="{ active: !weaponModeFor(strike.itemId).versatile }"
                :disabled="!ctx.editable"
                @click="patchWeaponMode(strike.itemId, { versatile: null })"
              >
                {{ t('pf2e.character.baseDamageType') }}
              </button>
              <button
                v-for="vt in strike.versatileTypes"
                :key="vt"
                type="button"
                class="pca-mode-pill"
                :class="{ active: weaponModeFor(strike.itemId).versatile === vt }"
                :disabled="!ctx.editable"
                :data-testid="`pf2e-versatile-${vt}`"
                @click="patchWeaponMode(strike.itemId, { versatile: vt })"
              >
                {{ formatTraitLabel(vt, locale) }}
              </button>
            </template>

            <!-- Modular Damage Type -->
            <template v-if="strike.isModular">
              <button
                v-for="mt in MODULAR_TYPES"
                :key="mt"
                type="button"
                class="pca-mode-pill"
                :class="{ active: strike.activeDamageType === mt }"
                :disabled="!ctx.editable"
                @click="patchWeaponMode(strike.itemId, { modular: mt })"
              >
                {{ formatTraitLabel(mt, locale) }}
              </button>
            </template>

            <!-- Ammunition: a linked stack, or what is loaded -->
            <template v-if="ammoByWeapon.get(strike.itemId)">
              <template v-if="ammoByWeapon.get(strike.itemId)!.requiresReload">
                <span
                  v-for="loaded in ammoByWeapon.get(strike.itemId)!.loaded"
                  :key="loaded.item.id"
                  class="pca-loaded"
                >
                  <button
                    type="button"
                    class="pca-mode-pill"
                    :class="{
                      active: ammoByWeapon.get(strike.itemId)!.selected?.id === loaded.item.id,
                    }"
                    :disabled="!ctx.editable"
                    @click="
                      commitItems((items) => selectLoadedAmmo(items, strike.itemId, loaded.item.id))
                    "
                  >
                    {{ loaded.item.name }}
                  </button>
                  <input
                    type="number"
                    class="pf2e-mini-num pca-ammo-input"
                    min="0"
                    :max="loaded.max"
                    :value="loaded.quantity"
                    :disabled="!ctx.editable"
                    :aria-label="t('pf2e.character.ammo')"
                    @change="changeLoaded(strike, loaded.item.id, $event)"
                  />
                  <DuiIconButton
                    v-if="ctx.editable"
                    icon="x"
                    size="sm"
                    :label="t('pf2e.character.unload')"
                    @click="
                      commitItems((items) => unloadWeapon(items, strike.itemId, loaded.item.id))
                    "
                  />
                </span>
                <select
                  v-if="ctx.editable && ammoByWeapon.get(strike.itemId)!.remaining > 0"
                  class="pca-ammo-select"
                  data-testid="pf2e-reload"
                  :aria-label="t('pf2e.character.aux.reload')"
                  :disabled="loadable(ammoByWeapon.get(strike.itemId)!).length === 0"
                  value=""
                  @change="reload(strike, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">
                    {{
                      loadable(ammoByWeapon.get(strike.itemId)!).length === 0
                        ? t('pf2e.character.noAmmo')
                        : `${t('pf2e.character.reload')}: ${strike.reload}`
                    }}
                  </option>
                  <option
                    v-for="a in loadable(ammoByWeapon.get(strike.itemId)!)"
                    :key="a.id"
                    :value="a.id"
                  >
                    {{ quantityLabel(a) }}
                  </option>
                </select>
              </template>
              <select
                v-else
                class="pca-ammo-select"
                data-testid="pf2e-link-ammo"
                :aria-label="t('pf2e.character.ammo')"
                :value="ammoByWeapon.get(strike.itemId)!.selected?.id ?? ''"
                :disabled="!ctx.editable"
                @change="
                  commitItems((items) =>
                    linkWeaponAmmo(
                      items,
                      strike.itemId,
                      ($event.target as HTMLSelectElement).value,
                    ),
                  )
                "
              >
                <option value="">{{ t('pf2e.character.noAmmo') }}</option>
                <option
                  v-for="a in ammoByWeapon.get(strike.itemId)!.compatible"
                  :key="a.id"
                  :value="a.id"
                >
                  {{ quantityLabel(a) }}
                </option>
              </select>
            </template>

            <!-- Auxiliary Actions -->
            <div class="pca-aux-group">
              <button
                type="button"
                class="pca-aux-btn"
                @click="runAuxiliary(strike, 'draw')"
              >
                {{ t('pf2e.character.aux.draw') }}
              </button>
              <button
                type="button"
                class="pca-aux-btn"
                @click="runAuxiliary(strike, 'sheathe')"
              >
                {{ t('pf2e.character.aux.sheathe') }}
              </button>
              <button
                type="button"
                class="pca-aux-btn"
                @click="runAuxiliary(strike, 'release')"
              >
                {{ t('pf2e.character.aux.release') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Roll Option Toggles -->
      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.rollOptionToggles') }}</div>
        <div class="pf2e-row">
          <DuiSwitch
            :model-value="Boolean(rawSys.rollOptionToggles['target:condition:off-guard'])"
            :label="t('pf2e.character.targetOffGuard')"
            :disabled="!ctx.editable"
            @update:model-value="toggleRollOption('target:condition:off-guard', $event)"
          />
          <DuiSwitch
            :model-value="Boolean(rawSys.rollOptionToggles['self:cover:standard'])"
            :label="t('pf2e.character.standardCover')"
            :disabled="!ctx.editable"
            @update:model-value="toggleRollOption('self:cover:standard', $event)"
          />
        </div>
      </div>

      <!-- Collapsible Basic Skill Actions (17 PF2e Remaster Actions) -->
      <div class="pf2e-card">
        <button
          type="button"
          class="pf2e-card-head pca-collapse-btn"
          @click="showBasicActions = !showBasicActions"
        >
          <span>{{ t('pf2e.character.basicSkillActions') }} ({{ BASIC_SKILL_ACTIONS.length }})</span>
          <DuiIcon :name="showBasicActions ? 'chevron-down' : 'chevron-right'" :size="14" />
        </button>
        <div v-if="showBasicActions" class="pca-basic-grid">
          <div
            v-for="act in BASIC_SKILL_ACTIONS"
            :key="act.slug"
            class="pca-basic-row"
            :data-testid="`pf2e-basic-action-${act.slug}`"
          >
            <div class="pca-basic-main">
              <DuiBadge tone="accent">{{
                act.actionCost === 'reaction' ? 'R' : `${act.actionCost}A`
              }}</DuiBadge>
              <span class="pca-basic-name" :title="locale === 'ru' ? act.summaryRu : act.summaryEn">
                {{ locale === 'ru' ? act.ru : act.en }}
              </span>
            </div>
            <div class="pf2e-row">
              <button
                type="button"
                class="pf2e-roll-btn primary"
                @click="rollBasicAction(act, $event)"
              >
                {{ formatSigned(skillReportFor(act.skill).totalModifier) }}
              </button>
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="postBasicAction(act)"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- Custom Actions & Active Abilities with Frequency -->
      <div class="pf2e-card">
        <div class="pf2e-card-head">
          <span>{{ t('pf2e.character.actionsReactionsFree') }} ({{ actionItems.length }})</span>
          <DuiButton
            v-if="ctx.editable"
            variant="secondary"
            icon="library"
            size="sm"
            @click="ctx.openCompendium({ tab: 'actions' })"
          >
            {{ t('pf2e.browser.tabs.actions') }}
          </DuiButton>
        </div>
        <p v-if="actionItems.length === 0" class="pf2e-muted">
          {{ t('pf2e.character.noCustomActionsYet') }}
        </p>
        <div
          v-for="act in actionItems"
          :key="act.id"
          class="pca-action-block"
          draggable="true"
          @dragstart="emit('drag-item', $event, act, 'action')"
        >
          <div class="pf2e-list-item">
            <div class="pf2e-list-main">
              <img
                :src="resolvePf2eIcon(act.img, 'action')"
                :alt="act.name"
                class="pf2e-entity-icon"
                loading="lazy"
              />
              <DuiBadge tone="accent">
                {{
                  formatActionCost(
                    String(act.system['actions'] ?? act.system['actionType'] ?? '1'),
                    locale,
                  )
                }}
              </DuiBadge>
              <button
                type="button"
                class="pf2e-link-btn"
                @click="expandedActionId = expandedActionId === act.id ? null : act.id"
              >
                {{ act.name }}
              </button>
              <!-- Frequency counter -->
              <span v-if="frequencyOf(act)" class="pf2e-cond-chip">
                <span>{{ `${frequencyOf(act)!.value}/${frequencyOf(act)!.max}` }}</span>
                <template v-if="ctx.editable">
                  <button type="button" class="pf2e-cond-btn" @click="stepFrequency(act, -1)">
                    -
                  </button>
                  <button type="button" class="pf2e-cond-btn" @click="stepFrequency(act, 1)">
                    +
                  </button>
                </template>
              </span>
            </div>
            <div class="pf2e-row">
              <button
                v-if="ctx.editable && isUsableAction(act)"
                type="button"
                class="pf2e-roll-btn primary"
                data-testid="pf2e-use-action"
                @click="actOnSheet(ctx, `use-on-sheet:${act.id}`)"
              >
                {{ t('pf2e.character.useAction') }}
              </button>
              <DuiIconButton
                icon="pencil"
                size="sm"
                :label="t('pf2e.npc.edit')"
                @click="ctx.openItemSheet(act)"
              />
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="emit('post-item', act, 'action')"
              />
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(act.id)"
              />
            </div>
          </div>
          <DuiEnrichedText
            v-if="expandedActionId === act.id && typeof act.system?.['description'] === 'string'"
            :content="String(act.system['description'])"
            :is-gm="ctx.isGm"
            :origin="{ itemId: act.id }"
            class="pca-expanded-desc"
          />
        </div>
      </div>
    </template>

    <!-- EXPLORATION SUB-TAB -->
    <div v-else-if="subTab === 'exploration'" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.subTabs.exploration') }}</div>
      <div v-for="exp in EXPLORATION_ACTIVITY_SPECS" :key="exp.slug" class="pf2e-list-item">
        <div class="pf2e-list-main">
          <DuiCheckbox
            :model-value="rawSys.exploration.includes(exp.slug)"
            :disabled="!ctx.editable"
            :label="locale === 'ru' ? exp.ru : exp.en"
            @update:model-value="toggleExploration(exp.slug, $event)"
          />
          <span class="pf2e-muted">{{ locale === 'ru' ? exp.descRu : exp.descEn }}</span>
        </div>
        <button
          v-if="exp.skill"
          type="button"
          class="pf2e-roll-btn primary"
          @click="
            emit(
              'roll-report',
              exp.skill === 'perception' ? derived.perception : derived.skills[exp.skill].inspector,
              locale === 'ru' ? exp.ru : exp.en,
              exp.skill === 'perception' ? 'check' : 'skill',
              $event,
            )
          "
        >
          {{
            formatSigned(
              exp.skill === 'perception'
                ? derived.perception.totalModifier
                : derived.skills[exp.skill].totalModifier,
            )
          }}
        </button>
      </div>
    </div>

    <!-- DOWNTIME SUB-TAB -->
    <div v-else class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.subTabs.downtime') }}</div>
      <div v-for="dt in DOWNTIME_ACTIVITY_SPECS" :key="dt.slug" class="pf2e-list-item">
        <div class="pf2e-list-main">
          <strong>{{ locale === 'ru' ? dt.ru : dt.en }}</strong>
          <span class="pf2e-muted">{{ locale === 'ru' ? dt.descRu : dt.descEn }}</span>
        </div>
        <button
          type="button"
          class="pf2e-roll-btn primary"
          @click="
            emit(
              'roll-report',
              derived.skills[dt.skill].inspector,
              locale === 'ru' ? dt.ru : dt.en,
              'skill',
              $event,
            )
          "
        >
          {{ formatSigned(derived.skills[dt.skill].totalModifier) }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pca-strike-card {
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.pca-strike-top {
  width: 100%;
}

.pca-weapon-modes {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding-top: 5px;
  border-top: 1px dashed var(--dui-divider);
}

.pca-mode-pill {
  padding: 2px 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.pca-mode-pill.active {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
}

.pca-loaded {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pca-ammo-select {
  max-width: 180px;
  padding: 2px 4px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  color: var(--dui-text);
  font-size: 0.7rem;
}

.pca-alt-usage {
  width: 100%;
  padding-top: 5px;
  border-top: 1px dashed var(--dui-divider);
  font-size: 0.75rem;
}

.pca-ammo-input {
  width: 44px;
  font-size: 0.72rem;
  padding: 1px 4px;
}

.pca-aux-group {
  margin-left: auto;
  display: inline-flex;
  gap: 4px;
}

.pca-aux-btn {
  padding: 2px 6px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  color: var(--dui-text-muted);
  font-size: 0.68rem;
  cursor: pointer;
}

.pca-aux-btn:hover {
  color: var(--dui-accent);
  border-color: var(--dui-border-brass);
}

.pca-collapse-btn {
  width: 100%;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0 0 4px;
}

.pca-basic-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

.pca-basic-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 7px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
}

.pca-basic-main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pca-basic-name {
  font-size: 0.78rem;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pca-action-block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pca-expanded-desc {
  padding: 6px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-sunken);
  font-size: 0.8rem;
}
</style>
