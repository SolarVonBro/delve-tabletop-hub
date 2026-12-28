<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiDialog, DuiIconButton, useI18n, vTooltip } from '@delve/ui';
import {
  SKILL_CASE_OPTION,
  dcAdjustmentLabel,
  type NpcDerivedData,
  type PreparedNpcStrike,
} from '../../actors/index.js';
import {
  ATTRIBUTE_ABBREVIATIONS,
  LANGUAGE_LABELS,
  SKILL_DEFINITIONS,
  condenseSenses,
  languageLabel,
  languageSlug,
  senseLabel,
} from '../../constants/index.js';
import { parseActionGlyph, sysOf } from '../../hud/shared.js';
import type { RollInspectionReport } from '../../rules/modifiers/index.js';
import { createPf2eItem, type NpcSystemData } from '../../schemas/index.js';
import Pf2eActionRow from '../character/Pf2eActionRow.vue';
import Pf2eRollToggles from '../character/Pf2eRollToggles.vue';
import {
  formatBreakdownTooltip,
  formatSigned,
  getAttributeShort,
  type Pf2eLocale,
} from '../pf2eSheetHelpers.js';
import Pf2eTagField from '../tools/Pf2eTagField.vue';
import type { SheetDragPayload } from './npcSheet.js';
import Pf2eNoteField from './Pf2eNoteField.vue';
import Pf2eNpcKnowledgeDialog from './Pf2eNpcKnowledgeDialog.vue';
import Pf2eNpcSensesDialog from './Pf2eNpcSensesDialog.vue';
import Pf2eNpcSkillsDialog from './Pf2eNpcSkillsDialog.vue';
import Pf2eNpcStrikeRow from './Pf2eNpcStrikeRow.vue';
import Pf2eStatField from './Pf2eStatField.vue';

/** What a creature knows, notices and does (`npc/tabs/main.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  derived: NpcDerivedData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  'patch-system': [patch: Record<string, unknown>];
  'patch-details': [patch: Record<string, unknown>];
  'patch-attributes': [patch: Record<string, unknown>];
  'roll-report': [
    report: RollInspectionReport,
    label: string,
    kind: 'check' | 'save' | 'skill',
    ev?: MouseEvent,
    options?: string[],
  ];
  drag: [ev: DragEvent, payload: SheetDragPayload];
}>();
const { t } = useI18n();

const edited = ref<'knowledge' | 'senses' | 'languages' | 'skills' | null>(null);

// Recall Knowledge
const knowledge = computed(() => {
  const { skills, standard, lore } = props.derived.knowledge;
  const dcOf = ({ dc, start }: typeof standard): string =>
    `${t('pf2e.common.dc')} ${dc} (${dcAdjustmentLabel(start, props.locale)})`;
  return {
    skills:
      skills.length > 0
        ? `${skills.map((slug) => SKILL_DEFINITIONS[slug][props.locale]).join(', ')}: ${dcOf(standard)}`
        : null,
    lore: t('pf2e.npc.knowledge.lore', { easy: dcOf(lore[0]), easiest: dcOf(lore[1]) }),
  };
});

// Senses and languages
const senses = computed(() => [
  ...condenseSenses(props.derived.senses).map((sense) => senseLabel(sense, props.locale)),
  ...(props.rawSys.attributes.vision ? [] : [t('pf2e.npc.senses.noVision')]),
]);
const languages = computed(() => props.rawSys.details.languages.map(languageSlug));
const languageOptions = computed(() =>
  Object.keys(LANGUAGE_LABELS)
    .map((value) => ({ value, label: languageLabel(value, props.locale) }))
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);

// Skills
const skills = computed(() =>
  Object.entries(props.derived.skills)
    .map(([slug, report]) => {
      const { labelRu, labelEn, note, special } = props.derived.skillInfo[slug]!;
      const base = props.rawSys.skills[slug]?.base ?? loreBase(slug);
      const total = report.totalModifier;
      return {
        slug,
        report,
        label: props.locale === 'ru' ? labelRu : labelEn,
        note,
        special,
        change: base === null || total === base ? undefined : total > base ? 'higher' : 'lower',
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, props.locale)),
);
function loreBase(slug: string): number | null {
  const id = props.derived.skillInfo[slug]?.itemId;
  const lore = props.actor.items.find((it) => it.id === id);
  return lore ? Number(lore.system.mod ?? 0) : null;
}

// Attacks and abilities
const abilities = computed(() => {
  const all = props.actor.items.filter((it) => it.type === 'action' || it.type === 'feat');
  const isPassive = (it: (typeof all)[number]): boolean => {
    const { actionType, actions } = sysOf(it);
    return (
      parseActionGlyph(actionType === 'action' ? (actions ?? 1) : (actionType ?? 'passive')) === 'P'
    );
  };
  return [
    { list: 'actions' as const, items: all.filter((it) => !isPassive(it)) },
    { list: 'passives' as const, items: all.filter(isPassive) },
  ];
});

function createStrike(): void {
  props.ctx.addEmbeddedItem(
    createPf2eItem('melee', t('pf2e.npc.newItem.strike'), {
      weaponType: 'melee',
      bonus: props.derived.baseLevel + 7,
      damageRolls: [{ damage: '1d6', damageType: 'bludgeoning', category: null }],
    }),
  );
}
function createAbility(list: 'actions' | 'passives'): void {
  const actionType = list === 'actions' ? 'action' : 'passive';
  props.ctx.addEmbeddedItem(
    createPf2eItem('action', t(`pf2e.npc.newItem.${actionType}`), {
      actionType,
      actions: actionType === 'action' ? 1 : null,
    }),
  );
}

const dragStrike = (ev: DragEvent, strike: PreparedNpcStrike): void =>
  emit('drag', ev, {
    id: `pf2e-strike-${strike.itemId}`,
    name: strike.name,
    img: strike.img,
    type: 'melee',
    itemId: strike.itemId,
    actionKind: 'strike',
  });
</script>

<template>
  <div class="pf2e-scroll tab" data-testid="pf2e-npc-main">
    <Pf2eRollToggles
      :ctx="ctx"
      :actor="actor"
      :locale="locale"
      placement="actions"
      @drag="
        (ev, entry) =>
          emit('drag', ev, {
            id: `roll-option-${entry.option}`,
            name: entry.text[locale],
            img: actor.items.find((it) => it.id === entry.itemId)?.img,
            type: 'action',
          })
      "
    />

    <!-- Recall Knowledge -->
    <section class="pf2e-card" data-testid="pf2e-npc-knowledge">
      <div class="pf2e-card-head">
        {{ t('pf2e.npc.recallKnowledge') }}
        <button
          type="button"
          class="pf2e-link-btn add"
          data-testid="pf2e-npc-knowledge-attempts"
          @click="edited = 'knowledge'"
        >
          {{ t('pf2e.npc.knowledge.attempts') }}
        </button>
      </div>
      <div class="flow">
        <span v-if="knowledge.skills" v-tooltip="t('pf2e.npc.knowledge.skillsHint')" class="tag">
          {{ knowledge.skills }}
        </span>
        <span v-tooltip="t('pf2e.npc.knowledge.loreHint')" class="tag">{{ knowledge.lore }}</span>
      </div>
    </section>

    <div class="pair">
      <!-- Attribute modifiers -->
      <section class="pf2e-card">
        <div class="pf2e-card-head">{{ t('pf2e.npc.attributes') }}</div>
        <div class="attributes">
          <label v-for="slug in ATTRIBUTE_ABBREVIATIONS" :key="slug">
            <span>{{ getAttributeShort(slug, locale) }}</span>
            <Pf2eStatField
              :value="rawSys.abilities[slug]"
              :base="rawSys.abilities[slug]"
              :label="getAttributeShort(slug, locale)"
              signed
              :min="-10"
              :max="20"
              :disabled="!ctx.editable"
              :data-testid="`pf2e-npc-attribute-${slug}`"
              @change="emit('patch-system', { abilities: { ...rawSys.abilities, [slug]: $event } })"
            />
          </label>
        </div>
      </section>

      <!-- Perception and senses -->
      <section class="pf2e-card">
        <div class="pf2e-card-head">
          {{ t('pf2e.npc.senses.head') }}
          <DuiIconButton
            v-if="ctx.editable"
            icon="pencil"
            size="sm"
            :label="t('pf2e.npc.editList', { name: t('pf2e.npc.senses.title') })"
            data-testid="pf2e-edit-senses"
            @click="edited = 'senses'"
          />
        </div>
        <div class="flow">
          <button
            v-tooltip="formatBreakdownTooltip(derived.perception, locale)"
            type="button"
            class="pf2e-link-btn"
            :disabled="ctx.isCompendiumPreview"
            data-testid="pf2e-roll-perception"
            @click="
              emit('roll-report', derived.perception, t('pf2e.common.perception'), 'check', $event)
            "
          >
            {{ t('pf2e.common.perception') }}
          </button>
          <Pf2eStatField
            :value="derived.perception.totalModifier"
            :base="rawSys.attributes.perception"
            :label="t('pf2e.common.perception')"
            signed
            :disabled="!ctx.editable"
            data-testid="pf2e-npc-perception"
            @change="emit('patch-attributes', { perception: $event })"
          />
          <span data-testid="pf2e-npc-senses">{{ senses.join(', ') }}</span>
        </div>
        <Pf2eNoteField
          :value="rawSys.attributes.perceptionDetails"
          :placeholder="t('pf2e.npc.details.senses')"
          :disabled="!ctx.editable"
          data-testid="pf2e-npc-perception-details"
          @change="emit('patch-attributes', { perceptionDetails: $event })"
        />
      </section>
    </div>

    <!-- Languages -->
    <section class="pf2e-card">
      <div class="pf2e-card-head">
        {{ t('pf2e.character.languages') }}
        <DuiIconButton
          v-if="ctx.editable"
          icon="pencil"
          size="sm"
          :label="t('pf2e.npc.editList', { name: t('pf2e.character.languages') })"
          data-testid="pf2e-edit-languages"
          @click="edited = 'languages'"
        />
      </div>
      <p class="text" data-testid="pf2e-npc-languages">
        {{
          [
            languages.map((slug) => languageLabel(slug, locale)).join(', '),
            rawSys.details.languageDetails,
          ]
            .filter(Boolean)
            .join('; ') || '—'
        }}
      </p>
    </section>

    <!-- Skills -->
    <section class="pf2e-card">
      <div class="pf2e-card-head">
        {{ t('pf2e.common.skills') }}
        <DuiIconButton
          v-if="ctx.editable"
          icon="pencil"
          size="sm"
          :label="t('pf2e.npc.editList', { name: t('pf2e.common.skills') })"
          data-testid="pf2e-edit-skills"
          @click="edited = 'skills'"
        />
      </div>
      <div class="flow">
        <span
          v-for="skill in skills"
          :key="skill.slug"
          class="tag"
          :data-testid="`pf2e-npc-roll-${skill.slug}`"
        >
          <button
            v-tooltip="formatBreakdownTooltip(skill.report, locale)"
            type="button"
            class="pf2e-link-btn"
            :disabled="ctx.isCompendiumPreview"
            @click="emit('roll-report', skill.report, skill.label, 'skill', $event)"
          >
            {{ skill.label }}
            <span :data-change="skill.change">{{ formatSigned(skill.report.totalModifier) }}</span>
            {{ skill.note && `(${skill.note})` }}
          </button>
          <button
            v-for="(special, index) in skill.special"
            :key="index"
            type="button"
            class="pf2e-link-btn special"
            :disabled="ctx.isCompendiumPreview"
            data-testid="pf2e-npc-roll-special"
            @click="
              emit(
                'roll-report',
                skill.report,
                `${skill.label}: ${special.label}`,
                'skill',
                $event,
                [`${SKILL_CASE_OPTION}${index}`],
              )
            "
          >
            {{ `(${formatSigned(special.modifier)} ${special.label})` }}
          </button>
        </span>
        <span v-if="skills.length === 0" class="pf2e-muted">—</span>
      </div>
    </section>

    <!-- Attacks -->
    <section class="pf2e-card" data-testid="pf2e-npc-attacks">
      <div class="pf2e-card-head">
        {{ t('pf2e.actionsTab.attacks') }}
        <DuiIconButton
          v-if="ctx.editable"
          icon="plus"
          size="sm"
          :label="t('pf2e.npc.addStrike')"
          data-testid="pf2e-npc-add-strike"
          @click="createStrike"
        />
      </div>
      <ul class="rows">
        <Pf2eNpcStrikeRow
          v-for="strike in derived.strikes"
          :key="strike.itemId"
          :ctx="ctx"
          :actor="actor"
          :strike="strike"
          :locale="locale"
          @drag="dragStrike"
        />
      </ul>
      <p v-if="derived.strikes.length === 0" class="pf2e-muted text">
        {{ t('pf2e.npc.noStrikesConfigured') }}
      </p>
    </section>

    <!-- Actions, then what works by itself -->
    <section
      v-for="{ list, items } in abilities"
      :key="list"
      class="pf2e-card"
      :data-testid="`pf2e-npc-${list}`"
    >
      <div class="pf2e-card-head">
        {{ t(`pf2e.npc.${list}`) }}
        <span v-if="ctx.editable" class="controls">
          <DuiIconButton
            icon="library"
            size="sm"
            :label="t('pf2e.npc.browseActions')"
            @click="ctx.openCompendium({ tab: 'actions' })"
          />
          <DuiIconButton
            icon="plus"
            size="sm"
            :label="t(`pf2e.npc.add.${list}`)"
            :data-testid="`pf2e-npc-add-${list}`"
            @click="createAbility(list)"
          />
        </span>
      </div>
      <ul v-if="items.length > 0" class="rows">
        <Pf2eActionRow
          v-for="item in items"
          :key="item.id"
          :ctx="ctx"
          :item="item"
          :locale="locale"
          :active="null"
          creature
          @drag="
            (ev, dragged) =>
              emit('drag', ev, {
                id: `pf2e-action-${dragged.id}`,
                name: dragged.name,
                img: dragged.img,
                type: dragged.type,
                itemId: dragged.id,
                actionKind: 'action',
              })
          "
        />
      </ul>
      <p v-else class="pf2e-muted text">{{ t('pf2e.actionsTab.nothing') }}</p>
    </section>

    <Pf2eNpcKnowledgeDialog
      :open="edited === 'knowledge'"
      :name="actor.name"
      :knowledge="derived.knowledge"
      :locale="locale"
      @close="edited = null"
    />
    <Pf2eNpcSensesDialog
      :open="edited === 'senses'"
      :vision="rawSys.attributes.vision"
      :stored="rawSys.senses"
      :prepared="derived.senses"
      :locale="locale"
      @close="edited = null"
      @vision="emit('patch-attributes', { vision: $event })"
      @change="emit('patch-system', { senses: $event })"
    />
    <Pf2eNpcSkillsDialog
      :open="edited === 'skills'"
      :ctx="ctx"
      :actor="actor"
      :raw-sys="rawSys"
      :locale="locale"
      @close="edited = null"
      @patch-system="emit('patch-system', $event)"
    />
    <DuiDialog
      :open="edited === 'languages'"
      :title="t('pf2e.character.languages')"
      @update:open="edited = null"
    >
      <div class="languages" data-testid="pf2e-npc-languages-dialog">
        <Pf2eTagField
          :model-value="languages"
          :options="languageOptions"
          :placeholder="t('pf2e.npc.addLanguage')"
          free
          @update:model-value="emit('patch-details', { languages: $event })"
        />
        <Pf2eNoteField
          :value="rawSys.details.languageDetails"
          :placeholder="t('pf2e.npc.details.languages')"
          data-testid="pf2e-npc-language-details"
          @change="emit('patch-details', { languageDetails: $event })"
        />
      </div>
    </DuiDialog>
  </div>
</template>

<style scoped>
.tab {
  gap: 7px;
}

.tab .pf2e-card {
  gap: 5px;
  padding: 5px 10px 8px;
}

.tab .pf2e-card-head {
  min-height: 28px;
  padding-bottom: 2px;
}

.add {
  padding: 2px 6px;
  font-family: var(--dui-font-ui);
  font-size: 0.8rem;
  font-weight: 600;
}

.pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 7px;
}

.attributes {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}

.attributes label {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  color: var(--dui-text-secondary);
  font-size: 0.74rem;
}

.attributes :deep(input) {
  width: 100%;
  max-width: 46px;
  box-sizing: border-box;
  padding-inline: 0;
}

.flow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 8px;
  font-size: 0.86rem;
}

.tag {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 5px;
  padding: 2px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: 3px;
  background: var(--dui-panel);
}

.tag .pf2e-link-btn {
  font-size: inherit;
  text-align: left;
}

.special {
  color: var(--dui-text-secondary);
}

.text {
  margin: 0;
  font-size: 0.86rem;
  overflow-wrap: anywhere;
}

.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.controls {
  display: inline-flex;
  gap: 2px;
}

.languages {
  display: grid;
  gap: 8px;
}

[data-change='higher'] {
  color: var(--dui-success);
}

[data-change='lower'] {
  color: var(--dui-danger);
}
</style>
