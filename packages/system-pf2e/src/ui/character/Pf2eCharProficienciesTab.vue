<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  vTooltip,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  SAVE_TYPES,
  SKILL_SLUGS,
  type ProficiencyRank,
  type SaveType,
  type SkillSlug,
} from '../../constants/index.js';
import type { CharacterDerivedData } from '../../actors/index.js';
import { createPf2eItem, type CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import {
  formatBreakdownTooltip,
  formatSigned,
  getAttributeShort,
  getProficiencyOptions,
  getProficiencyShort,
  getSaveLabel,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

const DEFENSE_KEYS = ['unarmored', 'light', 'medium', 'heavy'] as const;
const ATTACK_KEYS = ['unarmed', 'simple', 'martial', 'advanced'] as const;

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  derived: CharacterDerivedData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save' | 'skill',
    ev?: MouseEvent,
  ];
}>();

const { t } = useI18n();

const newLoreName = ref('');
const newCustomLabel = ref('');
const newCustomCat = ref<'weapon' | 'armor' | 'other'>('weapon');
const newCustomRank = ref<ProficiencyRank>(1);

const loreItems = computed(() => props.actor.items.filter((i) => i.type === 'lore'));

const profOptions = computed<SelectOption<ProficiencyRank>[]>(() =>
  getProficiencyOptions(props.locale),
);

const customCatOptions = computed<SelectOption<'weapon' | 'armor' | 'other'>[]>(() => [
  { value: 'weapon', label: t('pf2e.browser.weapons') },
  { value: 'armor', label: t('pf2e.browser.armor') },
  { value: 'other', label: t('pf2e.browser.tabs.other') },
]);

function nextRank(cur: ProficiencyRank): ProficiencyRank {
  return ((cur + 1) % 5) as ProficiencyRank;
}

function cycleSkillRank(slug: SkillSlug): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.proficiencies.skills[slug] ?? 0;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      skills: { ...props.rawSys.proficiencies.skills, [slug]: nextRank(cur) },
    },
  });
}

function cycleSaveRank(save: SaveType): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.proficiencies.saves[save] ?? 0;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      saves: { ...props.rawSys.proficiencies.saves, [save]: nextRank(cur) },
    },
  });
}

function cycleDefenseRank(key: (typeof DEFENSE_KEYS)[number]): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.proficiencies.defenses[key] ?? 0;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      defenses: { ...props.rawSys.proficiencies.defenses, [key]: nextRank(cur) },
    },
  });
}

function cycleAttackRank(key: (typeof ATTACK_KEYS)[number]): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.proficiencies.attacks[key] ?? 0;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      attacks: { ...props.rawSys.proficiencies.attacks, [key]: nextRank(cur) },
    },
  });
}

function cycleCoreRank(key: 'perception' | 'classDC'): void {
  if (!props.ctx.editable) return;
  const cur = props.rawSys.proficiencies[key] ?? 0;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      [key]: nextRank(cur),
    },
  });
}

function addLoreSkill(): void {
  const name = newLoreName.value.trim();
  if (!name || !props.ctx.editable) return;
  const lore = createPf2eItem('lore', name, { proficient: 1 });
  props.ctx.addEmbeddedItem(lore);
  newLoreName.value = '';
}

function cycleLoreItemRank(item: ItemDocument): void {
  if (!props.ctx.editable) return;
  const cur = (Number(item.system?.['proficient'] ?? 1) as ProficiencyRank) || 0;
  props.ctx.updateEmbeddedItem(item.id, {
    system: { ...item.system, proficient: nextRank(cur) },
  });
}

function findLoreItem(slug: string): ItemDocument | null {
  return (
    loreItems.value.find(
      (i) => String(i.system?.['slug'] ?? '') === slug || i.name.toLowerCase().includes(slug),
    ) ?? null
  );
}

function addCustomProficiency(): void {
  const label = newCustomLabel.value.trim();
  if (!label || !props.ctx.editable) return;
  const entry = {
    id: `cprof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    category: newCustomCat.value,
    rank: newCustomRank.value,
  };
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      custom: [...props.rawSys.proficiencies.custom, entry],
    },
  });
  newCustomLabel.value = '';
}

function cycleCustomRank(id: string): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      custom: props.rawSys.proficiencies.custom.map((c) =>
        c.id === id ? { ...c, rank: nextRank(c.rank) } : c,
      ),
    },
  });
}

function removeCustomProficiency(id: string): void {
  if (!props.ctx.editable) return;
  emit('patch-system', {
    proficiencies: {
      ...props.rawSys.proficiencies,
      custom: props.rawSys.proficiencies.custom.filter((c) => c.id !== id),
    },
  });
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Core 16 Skills (TEML) -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.skillsLoreTEML') }}</div>
      <div class="pf2e-grid-2">
        <div v-for="slug in SKILL_SLUGS" :key="slug" class="pf2e-skill-row">
          <div class="pf2e-row">
            <strong>{{
              locale === 'ru' ? derived.skills[slug].labelRu : derived.skills[slug].labelEn
            }}</strong>
            <span class="pf2e-muted">
              {{ getAttributeShort(derived.skills[slug].attribute, locale) }}
            </span>
          </div>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="derived.skills[slug].rank"
            :disabled="!ctx.editable"
            :data-testid="`pf2e-skill-rank-${slug}`"
            @click="cycleSkillRank(slug)"
          >
            {{ getProficiencyShort(derived.skills[slug].rank, locale) }}
          </button>
          <span class="pf2e-muted">{{ `${t('pf2e.common.dc')} ${derived.skills[slug].dc}` }}</span>
          <button
            v-tooltip="formatBreakdownTooltip(derived.skills[slug].inspector, locale)"
            type="button"
            class="pf2e-roll-btn primary"
            @click="
              emit(
                'roll-report',
                derived.skills[slug].inspector,
                locale === 'ru' ? derived.skills[slug].labelRu : derived.skills[slug].labelEn,
                'skill',
                $event,
              )
            "
          >
            {{ formatSigned(derived.skills[slug].totalModifier) }}
          </button>
        </div>
      </div>
    </div>

    <!-- Lore Skills -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ `${t('pf2e.character.loreSkills')} (${derived.loreSkills.length})` }}</span>
      </div>

      <div
        v-for="lore in derived.loreSkills"
        :key="lore.slug"
        class="pf2e-skill-row"
        data-testid="pf2e-lore-row"
      >
        <div class="pf2e-row">
          <button
            v-if="findLoreItem(lore.slug)"
            type="button"
            class="pf2e-link-btn"
            @click="ctx.openItemSheet(findLoreItem(lore.slug)!)"
          >
            {{ lore.labelRu }}
          </button>
          <strong v-else>{{ lore.labelRu }}</strong>
        </div>
        <button
          type="button"
          class="pf2e-rank-pill"
          :data-rank="lore.rank"
          :disabled="!ctx.editable || !findLoreItem(lore.slug)"
          @click="findLoreItem(lore.slug) && cycleLoreItemRank(findLoreItem(lore.slug)!)"
        >
          {{ getProficiencyShort(lore.rank, locale) }}
        </button>
        <button
          v-tooltip="formatBreakdownTooltip(lore.inspector, locale)"
          type="button"
          class="pf2e-roll-btn primary"
          @click="emit('roll-report', lore.inspector, lore.labelRu, 'skill', $event)"
        >
          {{ formatSigned(lore.totalModifier) }}
        </button>
        <DuiIconButton
          v-if="ctx.editable && findLoreItem(lore.slug)"
          icon="trash-2"
          size="sm"
          :label="t('pf2e.common.delete')"
          @click="ctx.deleteEmbeddedItem(findLoreItem(lore.slug)!.id)"
        />
      </div>

      <div v-if="ctx.editable" class="pf2e-row">
        <DuiTextField
          v-model="newLoreName"
          :placeholder="t('pf2e.character.newLoreSkill')"
          size="sm"
          data-testid="pf2e-add-lore-input"
          @keyup.enter="addLoreSkill"
        />
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-lore-btn"
          @click="addLoreSkill"
        >
          {{ t('pf2e.character.addLore') }}
        </DuiButton>
      </div>
    </div>

    <!-- Combat & Core Proficiencies Matrix (Defenses, Attacks, Saves, Perception, Class DC) -->
    <div class="pf2e-grid-2">
      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.defenseProficiencies') }}</div>
        <div class="pf2e-grid-2">
          <div v-for="def in DEFENSE_KEYS" :key="def" class="pf2e-list-item">
            <span>{{ t(`pf2e.character.armorCats.${def}`) }}</span>
            <button
              type="button"
              class="pf2e-rank-pill"
              :data-rank="rawSys.proficiencies.defenses[def]"
              :disabled="!ctx.editable"
              @click="cycleDefenseRank(def)"
            >
              {{ getProficiencyShort(rawSys.proficiencies.defenses[def], locale) }}
            </button>
          </div>
        </div>
      </div>

      <div class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.character.attackProficiencies') }}</div>
        <div class="pf2e-grid-2">
          <div v-for="atk in ATTACK_KEYS" :key="atk" class="pf2e-list-item">
            <span>{{ t(`pf2e.character.weaponCats.${atk}`) }}</span>
            <button
              type="button"
              class="pf2e-rank-pill"
              :data-rank="rawSys.proficiencies.attacks[atk]"
              :disabled="!ctx.editable"
              @click="cycleAttackRank(atk)"
            >
              {{ getProficiencyShort(rawSys.proficiencies.attacks[atk], locale) }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.coreProficiencies') }}</div>
      <div class="pf2e-row">
        <div v-for="save in SAVE_TYPES" :key="save" class="pf2e-cond-chip">
          <span>{{ getSaveLabel(save, locale) }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="rawSys.proficiencies.saves[save]"
            :disabled="!ctx.editable"
            @click="cycleSaveRank(save)"
          >
            {{ getProficiencyShort(rawSys.proficiencies.saves[save], locale) }}
          </button>
        </div>
        <div class="pf2e-cond-chip">
          <span>{{ t('pf2e.common.perception') }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="rawSys.proficiencies.perception"
            :disabled="!ctx.editable"
            @click="cycleCoreRank('perception')"
          >
            {{ getProficiencyShort(rawSys.proficiencies.perception, locale) }}
          </button>
        </div>
        <div class="pf2e-cond-chip">
          <span>{{ t('pf2e.character.classDc') }}</span>
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="rawSys.proficiencies.classDC"
            :disabled="!ctx.editable"
            @click="cycleCoreRank('classDC')"
          >
            {{ getProficiencyShort(rawSys.proficiencies.classDC, locale) }}
          </button>
        </div>
      </div>
    </div>

    <!-- Custom Proficiencies -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.customProficiencies') }}</div>
      <div
        v-for="cp in rawSys.proficiencies.custom"
        :key="cp.id"
        class="pf2e-list-item"
        data-testid="pf2e-custom-prof-row"
      >
        <div class="pf2e-list-main">
          <strong>{{ cp.label }}</strong>
          <DuiBadge tone="neutral">{{ cp.category }}</DuiBadge>
        </div>
        <div class="pf2e-row">
          <button
            type="button"
            class="pf2e-rank-pill"
            :data-rank="cp.rank"
            :disabled="!ctx.editable"
            @click="cycleCustomRank(cp.id)"
          >
            {{ getProficiencyShort(cp.rank, locale) }}
          </button>
          <DuiIconButton
            v-if="ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            @click="removeCustomProficiency(cp.id)"
          />
        </div>
      </div>
      <div v-if="ctx.editable" class="pf2e-row">
        <DuiTextField
          v-model="newCustomLabel"
          :placeholder="t('pf2e.character.customProfPlaceholder')"
          size="sm"
          @keyup.enter="addCustomProficiency"
        />
        <DuiSelect v-model="newCustomCat" :options="customCatOptions" size="sm" />
        <DuiSelect v-model="newCustomRank" :options="profOptions" size="sm" />
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-custom-prof-btn"
          @click="addCustomProficiency"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>
