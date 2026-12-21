<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIcon,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiTextArea,
  DuiTextField,
  vTooltip,
  useI18n,
} from '@delve/ui';
import { SAVE_TYPES } from '../constants/index.js';
import {
  prepareNpcData,
  type NpcAdjustment,
  type NpcDerivedData,
  type PreparedNpcStrike,
} from '../actors/index.js';
import { NpcSystemSchema, createPf2eItem, type NpcSystemData } from '../schemas/index.js';
import { formatCheckFormula, type RollInspectionReport } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  extractTemplateFromText,
  formatBreakdownTooltip,
  formatSigned,
  getRarityLabel,
  getSaveLabel,
  reportToSheetModifiers,
} from './pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const editing = ref(false);
const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const preparedNpc = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  if (doc.system?.derived) return doc;
  return prepareNpcData(doc);
});

const rawSys = computed<NpcSystemData>(() =>
  NpcSystemSchema.parse(preparedNpc.value?.system ?? {}),
);
const derived = computed<NpcDerivedData | null>(
  () => (preparedNpc.value?.system?.derived as NpcDerivedData | undefined) ?? null,
);

const adjustmentOptions = computed(() => [
  { value: 'weak', label: t('pf2e.npc.weak') },
  { value: 'normal', label: t('pf2e.npc.normal') },
  { value: 'elite', label: t('pf2e.npc.elite') },
]);

const abilities = computed(() =>
  (preparedNpc.value?.items ?? []).filter((i) => ['action', 'feat', 'spell'].includes(i.type)),
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function setAdjustment(adj: string): void {
  patchSystem({
    details: { ...rawSys.value.details, adjustment: adj as NpcAdjustment },
  });
}

function setHp(val: number): void {
  patchSystem({
    attributes: {
      ...rawSys.value.attributes,
      hp: { ...rawSys.value.attributes.hp, value: Math.max(0, val) },
    },
  });
}

function addMeleeStrike(): void {
  if (!props.ctx.editable) return;
  const item = createPf2eItem('melee', t('pf2e.common.strike'), {
    bonus: (derived.value?.effectiveLevel ?? 1) + 7,
    damageRolls: [{ damage: '1d6+3', damageType: 'slashing' }],
  });
  props.ctx.addEmbeddedItem(item);
}

function rollReport(
  report: RollInspectionReport,
  label: string,
  kind: 'check' | 'save' | 'skill',
  ev?: MouseEvent,
): void {
  if (!preparedNpc.value) return;
  props.ctx.roll({
    label,
    formula: report.formula,
    kind,
    modifiers: reportToSheetModifiers(report, loc.value),
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

function rollNpcStrike(strike: PreparedNpcStrike, mapIdx: 0 | 1 | 2, ev?: MouseEvent): void {
  if (!preparedNpc.value) return;
  const pen = strike.map[mapIdx];
  const dmg = strike.damageRolls[0]?.damage;
  const dmgType = strike.damageRolls[0]?.damageType;
  const item = preparedNpc.value.items.find((it) => it.id === strike.itemId);
  props.ctx.roll({
    label: `${strike.name}${pen ? ` (MAP ${pen})` : ''}`,
    formula: formatCheckFormula(strike.attackModifier + pen),
    kind: 'attack',
    modifiers: reportToSheetModifiers(strike.inspector, loc.value),
    traits: [...strike.traits],
    damageFormula: dmg,
    damageType: dmgType,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1',
    skipDialog: ev?.shiftKey,
    speakerAlias: preparedNpc.value.name,
  });
}

function postNpcStrikeToChat(strike: PreparedNpcStrike): void {
  if (!preparedNpc.value) return;
  const dmg = strike.damageRolls[0]?.damage;
  const dmgType = strike.damageRolls[0]?.damageType;
  const item = preparedNpc.value.items.find((it) => it.id === strike.itemId);
  props.ctx.postChatCard({
    title: strike.name,
    subtitle: `${formatSigned(strike.attackModifier)} · ${strike.damageRolls.map((d) => `${d.damage} ${d.damageType}`).join(' + ')}`,
    traits: [...strike.traits],
    content: strike.attackEffects.join(', ') || strike.name,
    damageFormula: dmg,
    damageType: dmgType,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1',
    speakerAlias: preparedNpc.value.name,
  });
}

function rollNpcDamage(strike: PreparedNpcStrike, crit: boolean): void {
  if (!preparedNpc.value) return;
  const raw = strike.damageRolls[0]?.damage || '1d6';
  const dmgType = strike.damageRolls[0]?.damageType || 'bludgeoning';
  props.ctx.roll({
    label: `${strike.name} — ${crit ? t('pf2e.npc.critDamage') : t('pf2e.common.damage')} (${dmgType})`,
    formula: crit ? `(${raw}) * 2` : raw,
    kind: 'damage',
    damageType: dmgType,
    speakerAlias: preparedNpc.value.name,
  });
}

function rollRecallKnowledge(): void {
  if (!preparedNpc.value || !derived.value) return;
  props.ctx.postChatCard({
    title: `${t('pf2e.npc.recallKnowledge')}: ${preparedNpc.value.name}`,
    subtitle: `${t('pf2e.common.dc')} ${derived.value.recallKnowledgeDC}`,
    content: rawSys.value.details.blurb || preparedNpc.value.name,
    rollMode: 'gmroll',
  });
}

function postAbility(item: ItemDocument): void {
  const desc = String(item.system?.['description'] ?? '') || item.name;
  props.ctx.postChatCard({
    title: item.name,
    subtitle: preparedNpc.value?.name,
    content: desc,
    img: resolvePf2eIcon(item.img, item.type),
    template: extractTemplateFromText(desc),
  });
}
</script>

<template>
  <div v-if="preparedNpc && derived" class="pf2e-sheet">
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <DuiAvatar
          :src="
            preparedNpc.img ||
            heraldicPortraitDataUrl({ seed: preparedNpc.id, name: preparedNpc.name, size: 128 })
          "
          :name="preparedNpc.name"
          size="lg"
        />
        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="editing && ctx.editable"
              :model-value="preparedNpc.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ preparedNpc.name }}</h2>
            <span class="pf2e-level-pill">
              {{ t('pf2e.npc.creature') }} {{ derived.effectiveLevel }}
            </span>
          </div>
          <div class="pf2e-traits">
            <span class="pf2e-trait">{{ getRarityLabel(rawSys.traits.rarity, loc) }}</span>
            <span class="pf2e-trait">{{ rawSys.traits.size }}</span>
            <span v-for="tr in rawSys.traits.value" :key="tr" class="pf2e-trait">{{ tr }}</span>
          </div>
        </div>

        <div class="pf2e-head-actions">
          <DuiButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            variant="primary"
            icon="user-plus"
            size="sm"
            @click="ctx.spawnTokenOnScene()"
          >
            {{ t('pf2e.common.spawn') }}
          </DuiButton>
          <DuiIconButton
            v-if="ctx.editable"
            :icon="editing ? 'check' : 'pencil'"
            size="sm"
            :label="t('pf2e.npc.edit')"
            @click="editing = !editing"
          />
          <DuiIconButton
            v-if="ctx.editable"
            icon="user"
            size="sm"
            :label="t('pf2e.common.prototypeToken')"
            @click="ctx.openPrototypeTokenConfig()"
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

      <div v-if="!ctx.isLimited" class="pf2e-row-between">
        <DuiSegmented
          v-if="ctx.editable"
          :model-value="rawSys.details.adjustment"
          :options="adjustmentOptions"
          :label="t('pf2e.npc.adjustment')"
          size="sm"
          @update:model-value="setAdjustment"
        />
        <DuiButton
          v-if="ctx.isGm"
          variant="secondary"
          icon="book-open"
          size="sm"
          @click="rollRecallKnowledge"
        >
          {{ t('pf2e.npc.recallDc') }} {{ derived.recallKnowledgeDC }}
        </DuiButton>
      </div>
    </header>

    <div v-if="ctx.isLimited" class="pf2e-limited">
      <DuiIcon name="eye-off" :size="24" />
      <strong>{{ preparedNpc.name }}</strong>
      <p>{{ rawSys.details.blurb || t('pf2e.npc.statblockHidden') }}</p>
    </div>

    <div v-else class="pf2e-body">
      <div class="pf2e-scroll">
        <!-- Compact Statblock Vitals -->
        <div class="pf2e-vitals-bar">
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hp') }}</span>
            <div class="pf2e-hp-inline">
              <input
                type="number"
                class="pf2e-mini-num"
                :value="derived.currentHp"
                :disabled="!ctx.editable"
                @change="setHp(Number(($event.target as HTMLInputElement).value) || 0)"
              />
              <span>/</span>
              <strong>{{ derived.maxHp }}</strong>
            </div>
          </div>

          <div v-tooltip="formatBreakdownTooltip(derived.ac, loc)" class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac.totalModifier }}</span>
          </div>

          <button
            v-tooltip="formatBreakdownTooltip(derived.perception, loc)"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollReport(derived.perception, t('pf2e.common.perception'), 'check', $event)"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.perception.totalModifier) }}</span>
          </button>

          <button
            v-for="save in SAVE_TYPES"
            :key="save"
            v-tooltip="formatBreakdownTooltip(derived.saves[save], loc)"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollReport(derived.saves[save], getSaveLabel(save, loc), 'save', $event)"
          >
            <span class="pf2e-stat-label">{{ getSaveLabel(save, loc) }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.saves[save].totalModifier) }}</span>
          </button>
        </div>

        <!-- Edit Base Stats when editing=true -->
        <div v-if="editing && ctx.editable" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.npc.baseNPCParameters') }}</div>
          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.details.level"
              :label="t('pf2e.npc.baseLevel')"
              :min="-1"
              :max="30"
              size="sm"
              @update:model-value="
                $event !== null && patchSystem({ details: { ...rawSys.details, level: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.ac"
              :label="t('pf2e.npc.baseAc')"
              size="sm"
              @update:model-value="
                $event !== null && patchSystem({ attributes: { ...rawSys.attributes, ac: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hp.max"
              :label="t('pf2e.npc.baseMaxHp')"
              :min="1"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({
                  attributes: {
                    ...rawSys.attributes,
                    hp: { ...rawSys.attributes.hp, max: $event, value: $event },
                  },
                })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.perception"
              :label="t('pf2e.common.perception')"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ attributes: { ...rawSys.attributes, perception: $event } })
              "
            />
          </div>
          <DuiTextArea
            :model-value="rawSys.details.publicNotes"
            :label="t('pf2e.npc.description')"
            :rows="3"
            @update:model-value="
              patchSystem({ details: { ...rawSys.details, publicNotes: $event } })
            "
          />
        </div>

        <div v-if="!editing && rawSys.details.publicNotes.trim()" class="pf2e-card">
          <DuiEnrichedText :content="rawSys.details.publicNotes" :is-gm="ctx.isGm" />
        </div>

        <!-- Skills -->
        <div v-if="Object.keys(derived.skills).length > 0" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.common.skills') }}</div>
          <div class="pf2e-row">
            <button
              v-for="(rep, slug) in derived.skills"
              :key="slug"
              v-tooltip="formatBreakdownTooltip(rep, loc)"
              type="button"
              class="pf2e-roll-btn"
              @click="rollReport(rep, rep.label, 'skill', $event)"
            >
              {{ rep.label }} {{ formatSigned(rep.totalModifier) }}
            </button>
          </div>
        </div>

        <!-- Strikes -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.common.strikes') }}</span>
            <DuiButton
              v-if="ctx.editable"
              variant="secondary"
              icon="plus"
              size="sm"
              @click="addMeleeStrike"
            >
              {{ t('pf2e.npc.addStrike') }}
            </DuiButton>
          </div>
          <p v-if="derived.strikes.length === 0" class="pf2e-muted">
            {{ t('pf2e.npc.noStrikesConfigured') }}
          </p>
          <div v-for="st in derived.strikes" :key="st.itemId" class="pf2e-strike-row">
            <div class="pf2e-strike-info">
              <strong>{{ st.name }}</strong>
              <span class="pf2e-muted">
                {{ st.damageRolls.map((d) => `${d.damage} ${d.damageType}`).join(' + ') }}
                <template v-if="st.attackEffects.length > 0">
                  · {{ st.attackEffects.join(', ') }}</template
                >
              </span>
            </div>
            <div class="pf2e-strike-btns">
              <button
                v-tooltip="formatBreakdownTooltip(st.inspector, loc)"
                type="button"
                class="pf2e-roll-btn primary"
                @click="rollNpcStrike(st, 0, $event)"
              >
                {{ formatSigned(st.attackModifier) }}
              </button>
              <button type="button" class="pf2e-roll-btn" @click="rollNpcStrike(st, 1, $event)">
                {{ formatSigned(st.attackModifier + st.map[1]) }}
              </button>
              <button type="button" class="pf2e-roll-btn" @click="rollNpcStrike(st, 2, $event)">
                {{ formatSigned(st.attackModifier + st.map[2]) }}
              </button>
              <button type="button" class="pf2e-roll-btn" @click="rollNpcDamage(st, false)">
                {{ t('pf2e.npc.damageShort') }}
              </button>
              <button type="button" class="pf2e-roll-btn" @click="rollNpcDamage(st, true)">
                {{ t('pf2e.common.crit') }}
              </button>
              <DuiIconButton
                icon="message-square"
                size="sm"
                :label="t('pf2e.common.toChat')"
                @click="postNpcStrikeToChat(st)"
              />
            </div>
          </div>
        </div>

        <!-- Abilities & Spells -->
        <div v-if="abilities.length > 0" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.npc.abilitiesSpells') }}</div>
          <div v-for="ab in abilities" :key="ab.id" class="pf2e-list-item">
            <div class="pf2e-list-main">
              <DuiBadge tone="neutral">{{ ab.type }}</DuiBadge>
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(ab)">
                {{ ab.name }}
              </button>
            </div>
            <DuiIconButton
              icon="message-square"
              size="sm"
              :label="t('pf2e.common.toChat')"
              @click="postAbility(ab)"
            />
          </div>
        </div>

        <!-- IWR Summary -->
        <div
          v-if="
            derived.iwr.immunities.length > 0 ||
            derived.iwr.weaknesses.length > 0 ||
            derived.iwr.resistances.length > 0
          "
          class="pf2e-card"
        >
          <div class="pf2e-card-head">{{ t('pf2e.npc.iwr') }}</div>
          <div class="pf2e-row">
            <DuiBadge v-for="im in derived.iwr.immunities" :key="im.type" tone="neutral">
              {{ t('pf2e.npc.immShort') }} {{ im.type }}
            </DuiBadge>
            <DuiBadge v-for="wk in derived.iwr.weaknesses" :key="wk.type" tone="danger">
              {{ t('pf2e.npc.weakShort') }} {{ wk.type }} {{ wk.value }}
            </DuiBadge>
            <DuiBadge v-for="rs in derived.iwr.resistances" :key="rs.type" tone="accent">
              {{ t('pf2e.npc.resShort') }} {{ rs.type }} {{ rs.value }}
            </DuiBadge>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
