<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCombobox,
  DuiDialog,
  DuiIconButton,
  confirmDialog,
  vTooltip,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import {
  BASE_WEAPONS,
  SKILL_SLUGS,
  WEAPON_GROUPS,
  slugifyLoreSkill,
  type ProficiencyRank,
  type SkillSlug,
} from '../../constants/index.js';
import {
  martialLabel,
  type CharacterDerivedData,
  type MartialProficiency,
} from '../../actors/index.js';
import { createPf2eItem, type CharacterSystemData } from '../../schemas/index.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import Pf2eModifierList from '../Pf2eModifierList.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  getProficiencyLabel,
  getProficiencyOptions,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';

/** Skills, lores and proficiencies (`tabs/proficiencies.hbs` of `foundryvtt/pf2e`). */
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

const nameOf = (it: { readonly labelRu: string; readonly labelEn: string }): string =>
  props.locale === 'ru' ? it.labelRu : it.labelEn;
const byName = <T extends { readonly name: string }>(list: T[]): T[] =>
  list.sort((a, b) => a.name.localeCompare(b.name, props.locale));

const ranks = computed(() => getProficiencyOptions(props.locale));

/** The browser has already shown the new rank; the character decides whether it is so. */
function rankFrom(ev: Event, shown: ProficiencyRank): ProficiencyRank {
  const select = ev.target as HTMLSelectElement;
  const rank = Number(select.value) as ProficiencyRank;
  select.value = String(shown);
  return rank;
}

const patchRanks = (patch: Record<string, unknown>): void =>
  emit('patch-system', { proficiencies: { ...props.rawSys.proficiencies, ...patch } });

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------
const skills = computed(() =>
  byName(
    SKILL_SLUGS.map((slug) => {
      const skill = props.derived.skills[slug];
      return { ...skill, key: slug, name: nameOf(skill), auto: skill.autoRank ?? 0 };
    }),
  ),
);

function setSkillRank(slug: SkillSlug, ev: Event): void {
  if (!props.ctx.editable) return;
  const { rank: shown, autoRank = 0 } = props.derived.skills[slug];
  const rank = rankFrom(ev, shown);
  // The rank that the build gives anyway is not an increase
  patchRanks({
    skills: { ...props.rawSys.proficiencies.skills, [slug]: rank > autoRank ? rank : 0 },
  });
}

// ---------------------------------------------------------------------------
// Lores
// ---------------------------------------------------------------------------
const lores = computed(() =>
  byName(props.derived.loreSkills.map((lore) => ({ ...lore, name: nameOf(lore) }))),
);
const loreList = ref<HTMLElement | null>(null);

const loreItem = (id: string) => props.actor.items.find((it) => it.id === id && it.type === 'lore');

/** Lores there were when a new one was asked for: it comes a little later, and its name is typed at once. */
let known: ReadonlySet<string | undefined> | null = null;
function addLore(): void {
  if (!props.ctx.editable) return;
  known = new Set(lores.value.map((it) => it.itemId));
  props.ctx.addEmbeddedItem(
    createPf2eItem('lore', t('pf2e.proficiency.newLore'), { proficient: 1 }),
  );
}
watch(
  lores,
  (list) => {
    const added = known && list.find((it) => it.itemId && !known?.has(it.itemId));
    if (!added) return;
    known = null;
    const row = loreList.value?.querySelector(`[data-item-id="${added.itemId}"]`);
    row?.querySelector('input')?.select();
  },
  { flush: 'post' },
);

function renameLore(id: string, ev: Event): void {
  const item = loreItem(id);
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (!item || !name || name === item.name) {
    if (item) field.value = item.name;
    return;
  }
  props.ctx.updateEmbeddedItem(id, {
    name,
    system: { ...item.system, slug: slugifyLoreSkill(name) },
  });
}

function setLoreRank(id: string, shown: ProficiencyRank, ev: Event): void {
  const rank = rankFrom(ev, shown);
  const item = loreItem(id);
  if (item) props.ctx.updateEmbeddedItem(id, { system: { ...item.system, proficient: rank } });
}

// ---------------------------------------------------------------------------
// Weapons and armor
// ---------------------------------------------------------------------------
/** Without training a weapon is not worth a line, unless the player has added it. */
const listed = (list: readonly MartialProficiency[]) =>
  byName(list.filter((it) => it.rank > 0 || it.custom).map((it) => ({ ...it, name: nameOf(it) })));

const attacks = computed(() => listed(props.derived.martial.attacks));
const defenses = computed(() => listed(props.derived.martial.defenses));

const adding = ref(false);
const chosen = ref<string | null>(null);
const weaponOptions = computed<SelectOption[]>(() => {
  const taken = new Set(props.derived.martial.attacks.map((it) => it.slug));
  const options = (slugs: readonly string[], description: string): SelectOption[] =>
    slugs
      .filter((slug) => !taken.has(slug))
      .map((value) => ({ value, label: martialLabel(value)[props.locale], description }))
      .sort((a, b) => a.label.localeCompare(b.label, props.locale));
  return [
    ...options(
      WEAPON_GROUPS.map((slug) => `weapon-group-${slug}`),
      t('pf2e.proficiency.group'),
    ),
    ...options(
      BASE_WEAPONS.map(({ value }) => `weapon-base-${value}`),
      t('pf2e.proficiency.base'),
    ),
  ];
});

function openAdding(): void {
  chosen.value = null;
  adding.value = true;
}

function addAttack(): void {
  const slug = chosen.value;
  adding.value = false;
  if (!props.ctx.editable || !slug) return;
  patchRanks({ custom: [...props.rawSys.proficiencies.custom, { slug, rank: 0 }] });
}

function setAttackRank(slug: string, shown: ProficiencyRank, ev: Event): void {
  if (!props.ctx.editable) return;
  const rank = rankFrom(ev, shown);
  patchRanks({
    custom: props.rawSys.proficiencies.custom.map((it) => (it.slug === slug ? { slug, rank } : it)),
  });
}

async function removeAttack(slug: string, name: string): Promise<void> {
  const agreed = await confirmDialog({
    title: t('pf2e.proficiency.removeTitle'),
    message: t('pf2e.proficiency.removeText', { name }),
    confirmLabel: t('pf2e.common.delete'),
  });
  if (!agreed || !props.ctx.editable) return;
  patchRanks({ custom: props.rawSys.proficiencies.custom.filter((it) => it.slug !== slug) });
}

// ---------------------------------------------------------------------------
// Class DCs
// ---------------------------------------------------------------------------
const classDCs = computed(() => {
  const list = props.derived.classDCs.map((dc) => ({ ...dc, name: nameOf(dc) }));
  const shown = list.length > 1 ? list : list.filter((dc) => dc.rank > 0);
  return byName(shown).sort((a, b) => Number(b.primary) - Number(a.primary));
});
</script>

<template>
  <div class="pf2e-scroll">
    <section class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.proficiency.skills') }}</div>
      <ul class="pcp-list">
        <li v-for="skill in skills" :key="skill.key" :data-testid="`pf2e-skill-${skill.key}`">
          <DuiIconButton
            icon="dice-d20"
            size="sm"
            :label="t('pf2e.proficiency.roll', { name: skill.name })"
            :data-testid="`pf2e-skill-roll-${skill.key}`"
            @click="emit('roll-report', skill.inspector, skill.name, 'skill', $event)"
          />
          <Pf2eModifierList
            :report="skill.inspector"
            :title="skill.name"
            :stored="rawSys.customModifiers"
            :editable="ctx.editable"
            :locale="locale"
            @change="emit('patch-system', { customModifiers: $event })"
          >
            <template #default="{ toggle }">
              <button
                v-tooltip="formatBreakdownTooltip(skill.inspector, locale)"
                type="button"
                class="pcp-value link"
                :data-testid="`pf2e-skill-modifiers-${skill.key}`"
                @click="toggle"
              >
                {{ formatSigned(skill.totalModifier) }}
              </button>
            </template>
          </Pf2eModifierList>
          <span class="pcp-name">{{ skill.name }}</span>
          <select
            class="pcp-rank"
            :data-rank="skill.rank"
            :value="String(skill.rank)"
            :disabled="!ctx.editable"
            :aria-label="t('pf2e.proficiency.rankOf', { name: skill.name })"
            :data-testid="`pf2e-skill-rank-${skill.key}`"
            @change="setSkillRank(skill.key, $event)"
          >
            <option
              v-for="rank in ranks"
              :key="rank.value"
              :value="String(rank.value)"
              :disabled="rank.value < skill.auto"
            >
              {{ rank.label }}
            </option>
          </select>
        </li>
      </ul>
    </section>

    <section class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.proficiency.lores') }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-lore-btn"
          @click="addLore"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
      <ul v-if="lores.length > 0" ref="loreList" class="pcp-list wide">
        <li
          v-for="lore in lores"
          :key="lore.itemId ?? lore.slug"
          :data-item-id="lore.itemId"
          data-testid="pf2e-lore-row"
        >
          <DuiIconButton
            icon="dice-d20"
            size="sm"
            :label="t('pf2e.proficiency.roll', { name: lore.name })"
            @click="emit('roll-report', lore.inspector, lore.name, 'skill', $event)"
          />
          <button
            v-tooltip="formatBreakdownTooltip(lore.inspector, locale)"
            type="button"
            class="pcp-value"
            @click="emit('roll-report', lore.inspector, lore.name, 'skill', $event)"
          >
            {{ formatSigned(lore.totalModifier) }}
          </button>
          <input
            v-if="lore.itemId && ctx.editable"
            class="pcp-name"
            type="text"
            :value="lore.name"
            :aria-label="t('pf2e.proficiency.loreName')"
            data-testid="pf2e-lore-name"
            @change="renameLore(lore.itemId, $event)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
          <span v-else class="pcp-name">{{ lore.name }}</span>
          <select
            class="pcp-rank"
            :data-rank="lore.rank"
            :value="String(lore.rank)"
            :disabled="!ctx.editable || !lore.itemId"
            :aria-label="t('pf2e.proficiency.rankOf', { name: lore.name })"
            data-testid="pf2e-lore-rank"
            @change="setLoreRank(lore.itemId!, lore.rank, $event)"
          >
            <option v-for="rank in ranks" :key="rank.value" :value="String(rank.value)">
              {{ rank.label }}
            </option>
          </select>
          <DuiIconButton
            v-if="ctx.editable"
            class="pcp-delete"
            :class="{ none: !lore.itemId }"
            icon="trash-2"
            size="sm"
            :disabled="!lore.itemId"
            :label="t('pf2e.common.delete')"
            data-testid="pf2e-lore-delete"
            @click="lore.itemId && ctx.deleteEmbeddedItem(lore.itemId)"
          />
        </li>
      </ul>
    </section>

    <section class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.proficiency.attacks') }}</span>
        <DuiButton
          v-if="ctx.editable"
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-add-attack-btn"
          @click="openAdding"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </div>
      <ul v-if="attacks.length > 0" class="pcp-list">
        <li v-for="it in attacks" :key="it.slug" :data-testid="`pf2e-attack-${it.slug}`">
          <span class="pcp-value">{{ formatSigned(it.bonus) }}</span>
          <span class="pcp-name">{{ it.name }}</span>
          <select
            v-if="it.custom && ctx.editable"
            class="pcp-rank"
            :data-rank="it.rank"
            :value="String(it.rank)"
            :aria-label="t('pf2e.proficiency.rankOf', { name: it.name })"
            @change="setAttackRank(it.slug, it.rank, $event)"
          >
            <option v-for="rank in ranks" :key="rank.value" :value="String(rank.value)">
              {{ rank.label }}
            </option>
          </select>
          <span v-else class="pcp-rank" :data-rank="it.rank">
            {{ getProficiencyLabel(it.rank, locale) }}
          </span>
          <DuiIconButton
            v-if="it.custom && ctx.editable"
            icon="trash-2"
            size="sm"
            :label="t('pf2e.common.delete')"
            data-testid="pf2e-attack-delete"
            @click="removeAttack(it.slug, it.name)"
          />
        </li>
      </ul>
    </section>

    <section v-if="defenses.length > 0" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.proficiency.defenses') }}</div>
      <ul class="pcp-list">
        <li v-for="it in defenses" :key="it.slug" :data-testid="`pf2e-defense-${it.slug}`">
          <span class="pcp-value">{{ formatSigned(it.bonus) }}</span>
          <span class="pcp-name">{{ it.name }}</span>
          <span class="pcp-rank" :data-rank="it.rank">
            {{ getProficiencyLabel(it.rank, locale) }}
          </span>
        </li>
      </ul>
    </section>

    <section v-if="derived.baseSpellcasting.rank > 0" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.proficiency.spells') }}</div>
      <ul class="pcp-list">
        <li data-testid="pf2e-spellcasting-proficiency">
          <span class="pcp-value">{{ formatSigned(derived.baseSpellcasting.bonus) }}</span>
          <span class="pcp-name">{{ t('pf2e.proficiency.spellcasting') }}</span>
          <span class="pcp-rank" :data-rank="derived.baseSpellcasting.rank">
            {{ getProficiencyLabel(derived.baseSpellcasting.rank, locale) }}
          </span>
        </li>
      </ul>
    </section>

    <section v-if="classDCs.length > 0" class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.proficiency.classDCs') }}</div>
      <ul class="pcp-list">
        <li v-for="dc in classDCs" :key="dc.slug" :data-testid="`pf2e-class-dc-${dc.slug}`">
          <Pf2eModifierList
            :report="dc.report"
            :title="t('pf2e.character.classDc')"
            :stored="rawSys.customModifiers"
            :editable="ctx.editable"
            :locale="locale"
            @change="emit('patch-system', { customModifiers: $event })"
          >
            <template #default="{ toggle }">
              <button
                v-tooltip="formatBreakdownTooltip(dc.report, locale)"
                type="button"
                class="pcp-value link"
                @click="toggle"
              >
                {{ dc.report.dc }}
              </button>
            </template>
          </Pf2eModifierList>
          <span class="pcp-name">{{ dc.name }}</span>
          <span class="pcp-rank" :data-rank="dc.rank">
            {{ getProficiencyLabel(dc.rank, locale) }}
          </span>
        </li>
      </ul>
    </section>

    <DuiDialog v-model:open="adding" size="sm" :title="t('pf2e.proficiency.addTitle')">
      <form class="pcp-adding" @submit.prevent="addAttack">
        <div data-testid="pf2e-attack-choice">
          <DuiCombobox
            v-model="chosen"
            :label="t('pf2e.proficiency.addText')"
            :options="weaponOptions"
            :limit="300"
          />
        </div>
        <DuiButton
          type="submit"
          variant="primary"
          :disabled="!chosen"
          data-testid="pf2e-attack-choice-add"
        >
          {{ t('pf2e.common.add') }}
        </DuiButton>
      </form>
    </DuiDialog>
  </div>
</template>

<style scoped>
.pf2e-card {
  padding: 10px 8px;
}

.pcp-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.pcp-list.wide {
  grid-template-columns: minmax(0, 1fr);
}

.pcp-list > li {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  padding: 2px 4px 2px 2px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-panel);
}

.pcp-list > li:only-child {
  grid-column: 1 / -1;
}

.pcp-value {
  flex: none;
  min-width: 26px;
  padding: 2px 0;
  border: none;
  background: none;
  color: var(--dui-accent);
  font: inherit;
  font-weight: 700;
  text-align: right;
}

button.pcp-value {
  cursor: pointer;
}

.pcp-value.link {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.pcp-name {
  flex: 1;
  min-width: 0;
  padding-left: 2px;
  font-size: 0.84rem;
  line-height: 1.15;
  overflow-wrap: break-word;
}

input.pcp-name {
  padding: 3px 6px;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text);
  font: inherit;
}

input.pcp-name:hover,
input.pcp-name:focus {
  border-color: var(--dui-border);
  background: var(--dui-sunken);
}

.pcp-rank {
  flex: none;
  width: 90px;
  height: 22px;
  padding: 0 2px;
  appearance: none;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  color: var(--dui-text-muted);
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 20px;
  text-align: center;
  text-align-last: center;
}

select.pcp-rank:not(:disabled) {
  cursor: pointer;
}

.pcp-rank option {
  background: var(--dui-raised);
  color: var(--dui-text);
}

.pcp-rank option:disabled {
  color: var(--dui-text-muted);
}

.pcp-rank[data-rank='1'] {
  border-color: #5a9ad6;
  background: rgba(90, 154, 214, 0.16);
  color: #8bc2f5;
}

.pcp-rank[data-rank='2'] {
  border-color: #a47ae8;
  background: rgba(164, 122, 232, 0.18);
  color: #c5a8f7;
}

.pcp-rank[data-rank='3'] {
  border-color: #d69c4f;
  background: rgba(214, 156, 79, 0.2);
  color: #f0c27d;
}

.pcp-rank[data-rank='4'] {
  border-color: #d96b6b;
  background: rgba(217, 107, 107, 0.22);
  color: #f59b9b;
}

.pcp-delete.none {
  visibility: hidden;
}

.pcp-adding {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pcp-adding > :last-child {
  align-self: flex-end;
}
</style>
