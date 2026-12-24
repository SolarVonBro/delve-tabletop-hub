<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument, type ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiBadge,
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSwitch,
  DuiTextArea,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  DAMAGE_TYPES,
  SAVE_TYPES,
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  type SaveType,
  type SkillSlug,
} from '../constants/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import { prepareHazardData, type HazardDerivedData } from '../actors/index.js';
import { HazardSystemSchema, createPf2eItem, type HazardSystemData } from '../schemas/index.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  extractTemplateFromText,
  formatSigned,
  getRarityLabel,
  getSaveLabel,
} from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const descMode = ref<'read' | 'edit'>('read');
const newDisableSkill = ref<SkillSlug>('thievery');
const newDisableDc = ref<number | null>(18);
const newDisableNotes = ref('');
const iwrKind = ref<'immunities' | 'weaknesses' | 'resistances'>('immunities');
const iwrType = ref<string>('mental');
const iwrValue = ref<number | null>(5);

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return doc.system?.derived ? doc : prepareHazardData(doc);
});

const rawSys = computed<HazardSystemData>(() =>
  HazardSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<HazardDerivedData | null>(
  () => (prepared.value?.system?.derived as HazardDerivedData | undefined) ?? null,
);

const modeOptions = computed(() => [
  { value: 'read', label: t('pf2e.character.bioRead') },
  { value: 'edit', label: t('pf2e.character.bioEdit') },
]);
const isEditDesc = computed(() => props.ctx.editable && descMode.value === 'edit');

const skillOptions = computed<SelectOption<SkillSlug>[]>(() =>
  SKILL_SLUGS.map((s) => ({
    value: s,
    label: loc.value === 'ru' ? SKILL_DEFINITIONS[s].ru : SKILL_DEFINITIONS[s].en,
  })),
);

const iwrKindOptions = computed<SelectOption<'immunities' | 'weaknesses' | 'resistances'>[]>(() => [
  { value: 'immunities', label: t('pf2e.character.iwrImmunities') },
  { value: 'weaknesses', label: t('pf2e.character.iwrWeaknesses') },
  { value: 'resistances', label: t('pf2e.character.iwrResistances') },
]);

const iwrTypeOptions = computed<SelectOption<string>[]>(() =>
  DAMAGE_TYPES.map((d) => ({ value: d, label: formatTraitLabel(d, loc.value) })),
);

const hazardAttacks = computed(() =>
  (prepared.value?.items ?? []).filter((i) => i.type === 'melee' || i.type === 'action'),
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function patchDetails(patch: Record<string, unknown>): void {
  patchSystem({ details: { ...rawSys.value.details, ...patch } });
}

function patchAttributes(patch: Record<string, unknown>): void {
  patchSystem({ attributes: { ...rawSys.value.attributes, ...patch } });
}

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function rollStealth(ev?: MouseEvent): void {
  if (!prepared.value || !derived.value) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${t('pf2e.hazard.stealthInitiative')}`,
    formula: formatCheckFormula(derived.value.stealthBonus),
    kind: 'check',
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function rollSave(save: SaveType, ev?: MouseEvent): void {
  if (!prepared.value) return;
  const val = rawSys.value.attributes.saves[save];
  if (val === null) return;
  props.ctx.roll({
    label: `${prepared.value.name} — ${getSaveLabel(save, loc.value)}`,
    formula: formatCheckFormula(val),
    kind: 'save',
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function addDisableCheck(): void {
  if (!props.ctx.editable) return;
  patchDetails({
    disableChecks: [
      ...rawSys.value.details.disableChecks,
      {
        skill: newDisableSkill.value,
        dc: Math.max(1, Math.trunc(newDisableDc.value ?? 15)),
        minRank: 1 as const,
        notes: newDisableNotes.value.trim(),
      },
    ],
  });
  newDisableNotes.value = '';
}

function removeDisableCheck(idx: number): void {
  if (!props.ctx.editable) return;
  patchDetails({
    disableChecks: rawSys.value.details.disableChecks.filter((_, i) => i !== idx),
  });
}

function addIwr(): void {
  if (!props.ctx.editable || !iwrType.value) return;
  const cur = rawSys.value.attributes.iwr;
  if (iwrKind.value === 'immunities') {
    patchAttributes({
      iwr: {
        ...cur,
        immunities: [
          ...cur.immunities.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, exceptions: [] },
        ],
      },
    });
  } else if (iwrKind.value === 'weaknesses') {
    patchAttributes({
      iwr: {
        ...cur,
        weaknesses: [
          ...cur.weaknesses.filter((x) => x.type !== iwrType.value),
          { type: iwrType.value, value: Math.max(1, iwrValue.value ?? 1), exceptions: [] },
        ],
      },
    });
  } else {
    patchAttributes({
      iwr: {
        ...cur,
        resistances: [
          ...cur.resistances.filter((x) => x.type !== iwrType.value),
          {
            type: iwrType.value,
            value: Math.max(1, iwrValue.value ?? 1),
            exceptions: [],
            doubleVs: [],
          },
        ],
      },
    });
  }
}

function removeIwr(kind: 'immunities' | 'weaknesses' | 'resistances', type: string): void {
  if (!props.ctx.editable) return;
  const cur = rawSys.value.attributes.iwr;
  patchAttributes({ iwr: { ...cur, [kind]: cur[kind].filter((x) => x.type !== type) } });
}

function addHazardAttack(): void {
  if (!props.ctx.editable) return;
  const lv = derived.value?.level ?? 1;
  const atk = createPf2eItem('melee', t('pf2e.common.strike'), {
    bonus: lv + 8,
    damageRolls: [{ damage: '2d6+4', damageType: 'piercing' }],
  });
  props.ctx.addEmbeddedItem(atk);
}

function rollHazardAttack(item: ItemDocument, ev?: MouseEvent): void {
  if (!prepared.value) return;
  const bonus = Number(item.system?.['bonus'] ?? 0);
  const rolls = Array.isArray(item.system?.['damageRolls'])
    ? (item.system['damageRolls'] as Array<{ damage: string; damageType: string }>)
    : [];
  props.ctx.roll({
    label: `${prepared.value.name} — ${item.name}`,
    formula: formatCheckFormula(bonus),
    kind: 'attack',
    damageFormula: rolls[0]?.damage,
    damageType: rolls[0]?.damageType,
    img: resolvePf2eIcon(item.img, item.type),
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function sendHazardToChat(): void {
  if (!prepared.value || !derived.value) return;
  const desc =
    rawSys.value.details.description || rawSys.value.details.routine || prepared.value.name;
  props.ctx.postChatCard({
    title: prepared.value.name,
    subtitle: `${t('pf2e.hazard.hazard')} ${derived.value.level} · ${t('pf2e.common.stealth')} ${t('pf2e.common.dc')} ${derived.value.stealthDC}`,
    traits: [...rawSys.value.traits.value],
    content: desc,
    img: resolvePf2eIcon(prepared.value.img, 'hazard'),
    template: extractTemplateFromText(desc),
  });
}

function onDropSheet(ev: DragEvent): void {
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
    if (!parsed.kind || !parsed.id || parsed.kind === 'SystemAction') return;
    props.ctx.handleDrop({
      kind: parsed.kind,
      id: parsed.id,
      name: parsed.name ?? parsed.id,
      packId: parsed.packId,
      documentType: parsed.documentType,
    });
  } catch {
    // ignore
  }
}
</script>

<template>
  <div
    v-if="prepared && derived"
    class="pf2e-sheet"
    @dragover.prevent
    @drop.prevent.stop="onDropSheet"
  >
    <header class="pf2e-header">
      <div class="pf2e-head-top">
        <button
          type="button"
          class="phs-portrait-btn"
          :disabled="!ctx.editable || !ctx.openFilePicker"
          :title="t('pf2e.character.changePortrait')"
          @click="pickPortrait"
        >
          <DuiAvatar
            :src="
              prepared.img ||
              heraldicPortraitDataUrl({ seed: prepared.id, name: prepared.name, size: 128 })
            "
            :name="prepared.name"
            size="lg"
          />
        </button>

        <div class="pf2e-head-main">
          <div class="pf2e-name-row">
            <DuiTextField
              v-if="ctx.editable"
              :model-value="prepared.name"
              size="sm"
              @update:model-value="ctx.updateDocument({ name: $event })"
            />
            <h2 v-else class="pf2e-name-title">{{ prepared.name }}</h2>
            <span class="pf2e-level-pill">{{ `${t('pf2e.hazard.hazard')} ${derived.level}` }}</span>
            <DuiBadge :tone="derived.isComplex ? 'warning' : 'neutral'">
              {{ derived.isComplex ? t('pf2e.hazard.complex') : t('pf2e.hazard.simple') }}
            </DuiBadge>
            <DuiBadge v-if="derived.isDestroyed" tone="danger">
              {{ t('pf2e.hazard.destroyed') }}
            </DuiBadge>
            <DuiBadge v-else-if="derived.isBroken" tone="warning">
              {{ t('pf2e.hazard.broken') }}
            </DuiBadge>
          </div>
          <div class="pf2e-traits">
            <span class="pf2e-trait" :data-rarity="rawSys.traits.rarity">
              {{ getRarityLabel(rawSys.traits.rarity, loc) }}
            </span>
            <span v-for="tr in rawSys.traits.value" :key="tr" class="pf2e-trait">
              {{ formatTraitLabel(tr, loc) }}
            </span>
          </div>
        </div>

        <div class="pf2e-head-actions">
          <DuiButton variant="secondary" icon="message-square" size="sm" @click="sendHazardToChat">
            {{ t('pf2e.common.toChat') }}
          </DuiButton>
          <DuiButton
            v-if="ctx.isGm && ctx.spawnTokenOnScene"
            variant="secondary"
            icon="user-plus"
            size="sm"
            @click="ctx.spawnTokenOnScene()"
          >
            {{ t('pf2e.common.spawn') }}
          </DuiButton>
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
    </header>

    <div class="pf2e-body">
      <div class="pf2e-scroll">
        <!-- Vitals & Saves Strip -->
        <div class="pf2e-vitals-bar">
          <button type="button" class="pf2e-stat-box clickable" @click="rollStealth($event)">
            <span class="pf2e-stat-label">{{ t('pf2e.common.stealth') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.stealthBonus) }}</span>
            <span class="pf2e-stat-sub">{{ `${t('pf2e.common.dc')} ${derived.stealthDC}` }}</span>
          </button>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hardness') }}</span>
            <span class="pf2e-stat-val">{{ derived.hardness }}</span>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hpBt') }}</span>
            <span class="pf2e-stat-val">{{ `${derived.hp} / ${derived.maxHp}` }}</span>
            <span class="pf2e-stat-sub">{{ `${t('pf2e.common.bt')} ${derived.brokenThreshold}` }}</span>
          </div>
          <button
            v-for="sv in SAVE_TYPES"
            v-show="rawSys.attributes.saves[sv] !== null"
            :key="sv"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollSave(sv, $event)"
          >
            <span class="pf2e-stat-label">{{ getSaveLabel(sv, loc) }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(rawSys.attributes.saves[sv] ?? 0) }}</span>
          </button>
        </div>

        <!-- Disable Checks -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.disable') }}</div>
          <DuiTextField
            :model-value="rawSys.details.disable"
            :disabled="!ctx.editable"
            size="sm"
            @update:model-value="patchDetails({ disable: $event })"
          />
          <div
            v-for="(dcItem, idx) in rawSys.details.disableChecks"
            :key="`dc-${idx}`"
            class="pf2e-list-item"
            data-testid="pf2e-hazard-disable-row"
          >
            <div class="pf2e-list-main">
              <DuiBadge tone="accent">{{ `${t('pf2e.common.dc')} ${dcItem.dc}` }}</DuiBadge>
              <strong>{{ formatTraitLabel(dcItem.skill, loc) }}</strong>
              <span v-if="dcItem.notes" class="pf2e-muted">{{ dcItem.notes }}</span>
            </div>
            <DuiIconButton
              v-if="ctx.editable"
              icon="trash-2"
              size="sm"
              :label="t('pf2e.common.delete')"
              @click="removeDisableCheck(idx)"
            />
          </div>
          <div v-if="ctx.editable" class="pf2e-row">
            <DuiSelect v-model="newDisableSkill" :options="skillOptions" size="sm" />
            <DuiNumberField v-model="newDisableDc" :min="1" size="sm" />
            <DuiTextField
              v-model="newDisableNotes"
              :placeholder="t('pf2e.common.description')"
              size="sm"
            />
            <DuiButton
              variant="secondary"
              icon="plus"
              size="sm"
              data-testid="pf2e-hazard-add-disable"
              @click="addDisableCheck"
            >
              {{ t('pf2e.common.add') }}
            </DuiButton>
          </div>
        </div>

        <!-- Attacks & Triggers -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ `${t('pf2e.hazard.attacksTriggers')} (${hazardAttacks.length})` }}</span>
            <DuiButton
              v-if="ctx.editable"
              variant="secondary"
              icon="plus"
              size="sm"
              @click="addHazardAttack"
            >
              {{ t('pf2e.npc.addStrike') }}
            </DuiButton>
          </div>
          <div v-for="it in hazardAttacks" :key="it.id" class="pf2e-list-item">
            <div class="pf2e-list-main">
              <img
                :src="resolvePf2eIcon(it.img, it.type)"
                :alt="it.name"
                class="pf2e-entity-icon"
                loading="lazy"
              />
              <button type="button" class="pf2e-link-btn" @click="ctx.openItemSheet(it)">
                {{ it.name }}
              </button>
            </div>
            <div class="pf2e-row">
              <button
                v-if="it.type === 'melee'"
                type="button"
                class="pf2e-roll-btn primary"
                @click="rollHazardAttack(it, $event)"
              >
                {{ formatSigned(Number(it.system?.['bonus'] ?? 0)) }}
              </button>
              <DuiIconButton
                v-if="ctx.editable"
                icon="trash-2"
                size="sm"
                :label="t('pf2e.common.delete')"
                @click="ctx.deleteEmbeddedItem(it.id)"
              />
            </div>
          </div>
          <p v-if="hazardAttacks.length === 0" class="pf2e-muted">—</p>
        </div>

        <!-- Configuration, Region Link & IWR -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.hazard.hazardConfiguration') }}</div>
          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.details.level"
              :label="t('pf2e.common.level')"
              :disabled="!ctx.editable"
              :min="-1"
              :max="30"
              size="sm"
              @update:model-value="$event !== null && patchDetails({ level: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.attributes.ac"
              :label="t('pf2e.common.ac')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="$event !== null && patchAttributes({ ac: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hardness"
              :label="t('pf2e.common.hardness')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="$event !== null && patchAttributes({ hardness: $event })"
            />
            <DuiNumberField
              :model-value="rawSys.attributes.hp.value"
              :label="t('pf2e.common.currentHp')"
              :disabled="!ctx.editable"
              :min="0"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchAttributes({ hp: { ...rawSys.attributes.hp, value: $event } })
              "
            />
          </div>
          <div class="pf2e-grid-4">
            <DuiNumberField
              :model-value="rawSys.attributes.stealth.dc"
              :label="t('pf2e.hazard.stealthDc')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchAttributes({ stealth: { ...rawSys.attributes.stealth, dc: $event } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.attributes.stealth.value"
              :label="t('pf2e.hazard.stealthBonus')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchAttributes({ stealth: { ...rawSys.attributes.stealth, value: $event } })
              "
            />
            <DuiTextField
              :model-value="rawSys.details.regionId ?? ''"
              :label="t('pf2e.hazard.regionLink')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="patchDetails({ regionId: $event || null })"
            />
            <DuiSwitch
              :model-value="rawSys.details.isComplex"
              :label="t('pf2e.hazard.complexHazard')"
              :disabled="!ctx.editable"
              @update:model-value="patchDetails({ isComplex: $event })"
            />
          </div>
          <div class="pf2e-row">
            <span
              v-for="im in rawSys.attributes.iwr.immunities"
              :key="`im-${im.type}`"
              class="pf2e-cond-chip"
            >
              <strong>{{ `${t('pf2e.npc.immShort')} ${formatTraitLabel(im.type, loc)}` }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeIwr('immunities', im.type)"
              >
                ×
              </button>
            </span>
            <span
              v-for="wk in rawSys.attributes.iwr.weaknesses"
              :key="`wk-${wk.type}`"
              class="pf2e-cond-chip"
            >
              <strong>{{
                `${t('pf2e.npc.weakShort')} ${formatTraitLabel(wk.type, loc)} ${wk.value}`
              }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeIwr('weaknesses', wk.type)"
              >
                ×
              </button>
            </span>
            <span
              v-for="rs in rawSys.attributes.iwr.resistances"
              :key="`rs-${rs.type}`"
              class="pf2e-cond-chip"
            >
              <strong>{{
                `${t('pf2e.npc.resShort')} ${formatTraitLabel(rs.type, loc)} ${rs.value}`
              }}</strong>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeIwr('resistances', rs.type)"
              >
                ×
              </button>
            </span>
          </div>
          <div v-if="ctx.editable" class="pf2e-row">
            <DuiSelect v-model="iwrKind" :options="iwrKindOptions" size="sm" />
            <DuiSelect v-model="iwrType" :options="iwrTypeOptions" size="sm" />
            <DuiNumberField v-if="iwrKind !== 'immunities'" v-model="iwrValue" :min="1" size="sm" />
            <DuiButton variant="secondary" icon="plus" size="sm" @click="addIwr">
              {{ t('pf2e.common.add') }}
            </DuiButton>
          </div>
        </div>

        <!-- Routine, Reset & Description (TipTap + Enrichers) -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>{{ t('pf2e.hazard.descriptionReset') }}</span>
            <DuiSegmented
              v-if="ctx.editable"
              v-model="descMode"
              :options="modeOptions"
              :label="t('pf2e.hazard.descriptionReset')"
              size="sm"
            />
          </div>
          <template v-if="isEditDesc">
            <DuiTextArea
              v-if="rawSys.details.isComplex"
              :model-value="rawSys.details.routine"
              :label="t('pf2e.hazard.routine')"
              :rows="3"
              @update:model-value="patchDetails({ routine: $event })"
            />
            <DuiTextField
              :model-value="rawSys.details.reset"
              :label="t('pf2e.hazard.reset')"
              size="sm"
              @update:model-value="patchDetails({ reset: $event })"
            />
            <component
              :is="ctx.richTextEditor"
              v-if="ctx.richTextEditor"
              :model-value="rawSys.details.description"
              @update:model-value="patchDetails({ description: $event })"
            />
            <DuiTextArea
              v-else
              :model-value="rawSys.details.description"
              :rows="4"
              @update:model-value="patchDetails({ description: $event })"
            />
          </template>
          <template v-else>
            <div v-if="rawSys.details.isComplex && rawSys.details.routine.trim()">
              <strong>{{ t('pf2e.hazard.routine') }}</strong>
              <DuiEnrichedText :content="rawSys.details.routine" :is-gm="ctx.isGm" />
            </div>
            <div v-if="rawSys.details.reset.trim()" class="pf2e-muted">
              <strong>{{ `${t('pf2e.hazard.reset')}: ` }}</strong>{{ rawSys.details.reset }}
            </div>
            <DuiEnrichedText
              v-if="rawSys.details.description.trim()"
              :content="rawSys.details.description"
              :is-gm="ctx.isGm"
            />
            <p v-else class="pf2e-muted">—</p>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.phs-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.phs-portrait-btn:disabled {
  cursor: default;
}
</style>
