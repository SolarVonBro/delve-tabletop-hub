<script setup lang="ts">
import { computed, ref } from 'vue';
import { heraldicPortraitDataUrl, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiAvatar,
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiTextArea,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import Pf2eMaxHp from './Pf2eMaxHp.vue';
import { SAVE_TYPES, SKILL_SLUGS, SPEED_TYPES, type AttributeSlug } from '../constants/index.js';
import { CONDITION_CATALOG, type ConditionSlug } from '../conditions/index.js';
import { prepareFamiliarData, type FamiliarDerivedData } from '../actors/index.js';
import { FamiliarSystemSchema, type FamiliarSystemData } from '../schemas/index.js';
import { getStatistic, statisticCheck, type HudStatistic } from '../hud/stats.js';
import { formatCheckFormula } from '../rules/modifiers/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { COMMON_FAMILIAR_ABILITIES } from './sheets/sheetDomainHelpers.js';
import {
  formatSigned,
  getAttributeOptions,
  getConditionLabel,
  getSaveLabel,
} from './pf2eSheetHelpers.js';

const DELVE_DRAG_MIME = 'application/x-delve-drag';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
}>();

const newAbility = ref('');
const quickPickAbility = ref('');

const loc = computed(() => props.ctx.locale.value);
const { t } = useI18n();

const prepared = computed<ActorDocument | null>(() => {
  void props.ctx.revision.value;
  const doc = props.ctx.getDocument();
  if (!doc) return null;
  return prepareFamiliarData(doc, { worldActors: props.ctx.getWorldActors() });
});

const rawSys = computed<FamiliarSystemData>(() =>
  FamiliarSystemSchema.parse(prepared.value?.system ?? {}),
);
const derived = computed<FamiliarDerivedData | null>(
  () => (prepared.value?.system?.derived as FamiliarDerivedData | undefined) ?? null,
);

const masterOptions = computed<SelectOption<string>[]>(() => {
  void props.ctx.revision.value;
  return [
    { value: '', label: t('pf2e.familiar.noMaster') },
    ...props.ctx
      .getWorldActors()
      .filter((a) => a.type === 'character')
      .map((a) => ({ value: a.id, label: a.name })),
  ];
});

const abilityAttrOptions = computed(() => getAttributeOptions(loc.value));

const quickAbilityOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('pf2e.familiar.quickPickAbility') },
  ...COMMON_FAMILIAR_ABILITIES.map((ab) => ({
    value: loc.value === 'ru' ? ab.ru : ab.en,
    label: `${loc.value === 'ru' ? ab.ru : ab.en} (${ab.category})`,
  })),
]);

const activeConditions = computed(() =>
  Object.entries(rawSys.value.conditions ?? {})
    .filter(([, v]) => v === true || (typeof v === 'number' && v > 0))
    .map(([slug, val]) => ({
      slug,
      value: typeof val === 'number' ? val : null,
      label: getConditionLabel(slug, loc.value),
      icon: resolvePf2eIcon(`conditions/${slug}.webp`, 'condition'),
      valued: Boolean(CONDITION_CATALOG[slug as ConditionSlug]?.valued),
    })),
);

function patchSystem(patch: Record<string, unknown>): void {
  if (!props.ctx.editable) return;
  const base = { ...(props.ctx.getRawDocument()?.system ?? {}) };
  delete base['derived'];
  props.ctx.updateDocument({ system: { ...base, ...patch } });
}

function pickPortrait(): void {
  if (!props.ctx.editable || !props.ctx.openFilePicker) return;
  props.ctx.openFilePicker({
    accept: 'image',
    onPick: (refStr) => props.ctx.updateDocument({ img: refStr }),
  });
}

function addFamiliarAbility(explicitName?: string): void {
  const clean = (explicitName ?? newAbility.value).trim();
  if (!props.ctx.editable || !clean) return;
  if (rawSys.value.details.abilities.includes(clean)) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      abilities: [...rawSys.value.details.abilities, clean],
    },
  });
  if (!explicitName) newAbility.value = '';
  quickPickAbility.value = '';
}

function removeFamiliarAbility(idx: number): void {
  if (!props.ctx.editable) return;
  patchSystem({
    details: {
      ...rawSys.value.details,
      abilities: rawSys.value.details.abilities.filter((_, i) => i !== idx),
    },
  });
}

function setCurrentHp(val: number): void {
  if (!props.ctx.editable || !derived.value) return;
  patchSystem({
    attributes: {
      ...rawSys.value.attributes,
      hp: {
        ...rawSys.value.attributes.hp,
        value: Math.max(0, Math.min(derived.value.maxHp, Math.trunc(val))),
      },
    },
  });
}

/** Every skill by name, then the attack roll (`familiar/sheet.hbs`). */
const skills = computed<HudStatistic[]>(() => {
  const actor = prepared.value;
  if (!actor) return [];
  const statOf = (slug: string): HudStatistic[] => {
    const stat = getStatistic(actor, slug, loc.value);
    return stat ? [stat] : [];
  };
  return [
    ...SKILL_SLUGS.flatMap(statOf).sort((a, b) => a.label.localeCompare(b.label, loc.value)),
    ...statOf('attack-roll'),
  ];
});

function rollStatistic(slug: string, ev?: MouseEvent): void {
  const stat = prepared.value && getStatistic(prepared.value, slug, loc.value);
  if (!prepared.value || !stat) return;
  const isSave = (SAVE_TYPES as readonly string[]).includes(slug);
  props.ctx.roll({
    label: stat.label,
    formula: formatCheckFormula(stat.mod),
    kind: isSave ? 'save' : slug === 'perception' || slug === 'attack-roll' ? 'check' : 'skill',
    check: statisticCheck(slug),
    skipDialog: ev?.shiftKey,
    speakerAlias: prepared.value.name,
  });
}

function onDropSheet(ev: DragEvent): void {
  if (!props.ctx.editable || !ev.dataTransfer) return;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as { name?: string };
    if (parsed.name) addFamiliarAbility(parsed.name);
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
          class="pfs-portrait-btn"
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
            <span class="pf2e-level-pill">
              {{ `${t('pf2e.familiar.familiarLv')} ${derived.level}` }}
            </span>
            <button
              v-if="derived.masterName && derived.masterId"
              type="button"
              class="pf2e-roll-btn primary"
              data-testid="pf2e-familiar-master-btn"
              @click="ctx.openActorSheet?.(derived.masterId)"
            >
              {{ `${t('pf2e.familiar.master')} ${derived.masterName}` }}
            </button>
          </div>
        </div>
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
        <!-- Auto-Inherited Vitals -->
        <div class="pf2e-vitals-bar">
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.hp') }}</span>
            <div class="pf2e-hp-inline">
              <input
                type="number"
                class="pf2e-mini-num"
                :value="derived.currentHp"
                :disabled="!ctx.editable"
                @change="setCurrentHp(Number(($event.target as HTMLInputElement).value) || 0)"
              />
              <span>/</span>
              <Pf2eMaxHp :max-hp="derived.maxHp" :synthetics="derived.synthetics" />
            </div>
          </div>
          <div class="pf2e-stat-box">
            <span class="pf2e-stat-label">{{ t('pf2e.common.ac') }}</span>
            <span class="pf2e-stat-val accent">{{ derived.ac }}</span>
          </div>
          <button
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollStatistic('perception', $event)"
          >
            <span class="pf2e-stat-label">{{ t('pf2e.common.perception') }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.perception) }}</span>
          </button>
          <button
            v-for="save in SAVE_TYPES"
            :key="save"
            type="button"
            class="pf2e-stat-box clickable"
            @click="rollStatistic(save, $event)"
          >
            <span class="pf2e-stat-label">{{ getSaveLabel(save, loc) }}</span>
            <span class="pf2e-stat-val">{{ formatSigned(derived.saves[save]) }}</span>
          </button>
        </div>

        <!-- Skills: a familiar without a master has none -->
        <div v-if="derived.masterId" class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.familiar.skills') }}</div>
          <div class="pfs-skills">
            <button
              v-for="skill in skills"
              :key="skill.slug"
              type="button"
              class="pfs-skill"
              :data-testid="`pf2e-familiar-${skill.slug}`"
              @click="rollStatistic(skill.slug, $event)"
            >
              <span class="pfs-skill-mod">{{ formatSigned(skill.mod) }}</span>
              <span>{{ skill.label }}</span>
            </button>
          </div>
        </div>

        <!-- Speeds & Conditions -->
        <div class="pf2e-row pf2e-muted">
          <span v-for="sp in SPEED_TYPES" v-show="rawSys.attributes.speed[sp] > 0" :key="sp">
            {{
              `${t(`pf2e.common.speedTypes.${sp}`)} ${t('pf2e.common.feet', { n: rawSys.attributes.speed[sp] })}`
            }}
          </span>
          <span v-for="c in activeConditions" :key="c.slug" class="pf2e-cond-chip">
            <img :src="c.icon" :alt="c.label" class="pfs-cond-icon" />
            <span>{{ c.label }}</span>
          </span>
        </div>

        <!-- Master Binding -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">{{ t('pf2e.familiar.masterBinding') }}</div>
          <div class="pf2e-grid-3">
            <DuiSelect
              :model-value="rawSys.master.id ?? ''"
              :options="masterOptions"
              :label="t('pf2e.familiar.masterLabel')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchSystem({ master: { ...rawSys.master, id: $event || null } })
              "
            />
            <DuiSelect
              :model-value="rawSys.master.ability"
              :options="abilityAttrOptions"
              :label="t('pf2e.familiar.spellcastingAttribute')"
              :disabled="!ctx.editable"
              size="sm"
              @update:model-value="
                patchSystem({ master: { ...rawSys.master, ability: $event as AttributeSlug } })
              "
            />
            <DuiNumberField
              :model-value="rawSys.details.abilityCount"
              :label="t('pf2e.familiar.abilitySlots')"
              :disabled="!ctx.editable"
              :min="0"
              :max="12"
              size="sm"
              @update:model-value="
                $event !== null &&
                patchSystem({ details: { ...rawSys.details, abilityCount: $event } })
              "
            />
          </div>
        </div>

        <!-- Familiar & Master Abilities Pool -->
        <div class="pf2e-card">
          <div class="pf2e-card-head">
            <span>
              {{
                `${t('pf2e.familiar.familiarMasterAbilities')} (${derived.usedAbilities} / ${derived.abilityLimit})`
              }}
            </span>
            <DuiButton
              v-if="ctx.editable"
              variant="secondary"
              icon="library"
              size="sm"
              data-testid="pf2e-familiar-browse-btn"
              @click="ctx.openCompendium({ tab: 'other', category: 'familiar' })"
            >
              {{ t('pf2e.character.browseCompendium') }}
            </DuiButton>
          </div>
          <div class="pf2e-row">
            <span
              v-for="(ab, idx) in rawSys.details.abilities"
              :key="idx"
              class="pf2e-cond-chip"
              data-testid="pf2e-familiar-ability-chip"
            >
              <span>{{ ab }}</span>
              <button
                v-if="ctx.editable"
                type="button"
                class="pf2e-cond-btn"
                @click="removeFamiliarAbility(idx)"
              >
                ×
              </button>
            </span>
            <span v-if="rawSys.details.abilities.length === 0" class="pf2e-muted">—</span>
          </div>
          <div v-if="ctx.editable" class="pf2e-grid-2">
            <div class="pf2e-row">
              <DuiSelect v-model="quickPickAbility" :options="quickAbilityOptions" size="sm" />
              <DuiButton
                variant="secondary"
                icon="plus"
                size="sm"
                :disabled="!quickPickAbility"
                data-testid="pf2e-familiar-quick-add"
                @click="addFamiliarAbility(quickPickAbility)"
              >
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
            <div class="pf2e-row">
              <DuiTextField
                v-model="newAbility"
                :placeholder="t('pf2e.familiar.abilitiesPlaceholder')"
                size="sm"
                @keyup.enter="addFamiliarAbility()"
              />
              <DuiButton variant="secondary" icon="plus" size="sm" @click="addFamiliarAbility()">
                {{ t('pf2e.common.add') }}
              </DuiButton>
            </div>
          </div>
        </div>

        <DuiTextArea
          v-if="ctx.editable"
          :model-value="rawSys.details.description"
          :label="t('pf2e.common.description')"
          :rows="3"
          @update:model-value="patchSystem({ details: { ...rawSys.details, description: $event } })"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.pfs-skills {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 2px 8px;
}

.pfs-skill {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 3px 6px;
  font: inherit;
  color: var(--dui-text);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: 4px;
}

.pfs-skill:hover {
  background: var(--dui-hover);
}

.pfs-skill-mod {
  min-width: 26px;
  font-weight: 700;
  color: var(--dui-accent);
}

.pfs-portrait-btn {
  padding: 0;
  border: 2px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  cursor: pointer;
  flex: none;
  overflow: hidden;
  line-height: 0;
}

.pfs-portrait-btn:disabled {
  cursor: default;
}

.pfs-cond-icon {
  width: 16px;
  height: 16px;
  border-radius: 3px;
}
</style>
