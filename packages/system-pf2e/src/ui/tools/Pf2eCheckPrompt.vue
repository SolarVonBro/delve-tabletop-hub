<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import type { SystemToolContext } from '@delve/sdk';
import {
  DuiButton,
  DuiCheckbox,
  DuiIcon,
  DuiNumberField,
  DuiSegmented,
  DuiSelect,
  DuiSlider,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import { calculateSimpleDC, livePreparation, type CharacterDerivedData } from '../../actors/index.js';
import { formatTraitLabel } from '../../compendium/index.js';
import { SAVE_LABELS, SKILL_DEFINITIONS, type ProficiencyRank } from '../../constants/index.js';
import {
  DC_ADJUSTMENTS,
  promptChecks,
  type CheckPrompt,
  type DcAdjustment,
} from '../../tools/checkPrompt.js';
import type { LazyPf2eCompendiumStore } from '../lazyCompendiumStore.js';
import Pf2eTagField from './Pf2eTagField.vue';

const props = defineProps<{ ctx: SystemToolContext; store: LazyPf2eCompendiumStore }>();
const { t } = useI18n();
const locale = computed(() => props.ctx.locale.value);
const withoutLevel = livePreparation().proficiencyWithoutLevel === true;

// The party: its members know lores, its level is the usual one for the DC
const party = props.ctx.getWorldActors().find((actor) => actor.type === 'party');
const memberIds = (party?.system.members as { actorId?: string }[] | undefined)?.map((m) => m.actorId) ?? [];
const characters = props.ctx
  .getWorldActors()
  .filter((actor) => actor.type === 'character' && (!party || memberIds.includes(actor.id)));
const derivedOf = (actor: (typeof characters)[number]): Partial<CharacterDerivedData> =>
  (actor.system.derived ?? {}) as Partial<CharacterDerivedData>;
const levels = characters.map((actor) => derivedOf(actor).level ?? 1);
const partyLevel = levels.length > 0 ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : 1;

const title = ref('');
const dcTab = ref<CheckPrompt['dc']['by']>('static');
const staticDc = ref<number | null>(null);
const simpleRank = ref<string>('');
const level = ref(Math.min(25, Math.max(1, partyLevel)));
const adjustment = ref<DcAdjustment | ''>('');

const checksTab = ref<CheckPrompt['checks']['kind']>('skills');
const skills = ref<string[]>([]);
const lores = ref<string[]>([]);
const actions = ref<string[]>([]);
const traits = ref<string[]>([]);
const secret = ref(false);
const showsOptions = ref(false);
const saves = ref<string[]>([]);
const basic = ref(false);

const word = (key: string): string => t(`pf2e.tools.checkPrompt.${key}`);
const byLabel = (a: SelectOption<string>, b: SelectOption<string>): number =>
  a.label.localeCompare(b.label, locale.value);

const dcTabs = computed(() =>
  (['static', 'simple', 'level'] as const).map((value) => ({ value, label: word(`dc.${value}`) })),
);
const checksTabs = computed(() => [
  { value: 'skills' as const, label: word('skills') },
  { value: 'saves' as const, label: word('saves') },
]);
const rankOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...([0, 1, 2, 3, 4] as ProficiencyRank[]).map((rank) => ({
    value: String(rank),
    label: `${word(`ranks.${rank}`)} (${calculateSimpleDC(rank, { proficiencyWithoutLevel: withoutLevel })})`,
  })),
]);
const adjustmentOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: '—' },
  ...Object.entries(DC_ADJUSTMENTS).map(([value, by]) => ({
    value,
    label: `${word(`adjustments.${value}`)} (${by > 0 ? '+' : '−'}${Math.abs(by)})`,
  })),
]);
const skillOptions = computed(() =>
  [
    { value: 'perception', label: t('pf2e.common.perception') },
    ...Object.values(SKILL_DEFINITIONS).map((skill) => ({ value: skill.slug as string, label: skill[locale.value] })),
  ].sort(byLabel),
);
const saveOptions = computed(() =>
  Object.entries(SAVE_LABELS).map(([value, label]) => ({ value, label: label[locale.value] })),
);
const loreOptions = [
  ...new Map(
    characters
      .flatMap((actor) => derivedOf(actor).loreSkills ?? [])
      .map((lore) => [
        lore.slug,
        { value: lore.slug, label: props.ctx.locale.value === 'ru' ? lore.labelRu : lore.labelEn },
      ]),
  ).values(),
];

const actionOptions = shallowRef<SelectOption<string>[]>([]);
const traitOptions = shallowRef<SelectOption<string>[]>([]);
onMounted(async () => {
  await props.store.ensureLoaded();
  // "(Vampire) Drink Blood": actions of creature families are not asked for
  const entries = (await props.store.listCategory('action')).filter((entry) => !entry.nameEn.startsWith('('));
  actionOptions.value = [
    ...new Map(
      entries.map((entry) => [
        entry.slug,
        { value: entry.slug, label: locale.value === 'ru' ? entry.nameRu || entry.nameEn : entry.nameEn },
      ]),
    ).values(),
  ].sort(byLabel);
  const labels = props.store.getTraitLabels();
  traitOptions.value = Object.keys(labels)
    .map((value) => ({ value, label: formatTraitLabel(value, locale.value, labels) }))
    .sort(byLabel);
});

const prompt = computed<CheckPrompt>(() => ({
  dc:
    dcTab.value === 'static'
      ? { by: 'static', value: staticDc.value }
      : dcTab.value === 'level'
        ? { by: 'level', level: level.value }
        : { by: 'simple', rank: simpleRank.value ? (Number(simpleRank.value) as ProficiencyRank) : null },
  adjustment: adjustment.value || null,
  checks:
    checksTab.value === 'skills'
      ? {
          kind: 'skills',
          types: skills.value,
          lores: lores.value,
          actions: actions.value,
          traits: traits.value,
          secret: secret.value,
        }
      : { kind: 'saves', types: saves.value, basic: basic.value },
}));
const checks = computed(() => promptChecks(prompt.value, withoutLevel));

function submit(): void {
  if (checks.value.length > 0) {
    props.ctx.postChatCard?.({
      title: title.value.trim(),
      content: checks.value.map((check) => `<p>${check}</p>`).join('\n'),
    });
  }
  props.ctx.close();
}
</script>

<template>
  <form class="check-prompt" data-testid="pf2e-check-prompt" @submit.prevent="submit">
    <DuiTextField v-model="title" :label="word('promptTitle')" size="sm" data-testid="prompt-title" />

    <DuiSegmented v-model="dcTab" :label="word('dcKind')" :options="dcTabs" size="sm" block />
    <DuiNumberField
      v-if="dcTab === 'static'"
      v-model="staticDc"
      :label="word('dc.static')"
      :min="0"
      :max="99"
      nullable
      size="sm"
      data-testid="prompt-static-dc"
    />
    <DuiSelect
      v-else-if="dcTab === 'simple'"
      v-model="simpleRank"
      :label="word('dc.simple')"
      :options="rankOptions"
      size="sm"
    />
    <DuiSlider v-else v-model="level" :label="word('level')" :min="1" :max="25" :step="1" show-value />
    <DuiSelect v-model="adjustment" :label="word('adjust')" :options="adjustmentOptions" size="sm" />

    <DuiSegmented v-model="checksTab" :label="word('checksKind')" :options="checksTabs" size="sm" block />
    <template v-if="checksTab === 'skills'">
      <Pf2eTagField v-model="skills" :options="skillOptions" :placeholder="word('skills')" data-testid="prompt-skills" />
      <Pf2eTagField v-model="lores" :options="loreOptions" :placeholder="word('lores')" free data-testid="prompt-lores" />
      <div class="row">
        <button
          type="button"
          class="fold"
          :aria-expanded="showsOptions"
          data-testid="prompt-options"
          @click="showsOptions = !showsOptions"
        >
          <DuiIcon :name="showsOptions ? 'minus' : 'plus'" :size="14" />
          {{ word('rollOptions') }}
        </button>
        <DuiCheckbox v-model="secret" :label="word('secret')" />
      </div>
      <template v-if="showsOptions">
        <Pf2eTagField v-model="actions" :options="actionOptions" :placeholder="word('actions')" free />
        <Pf2eTagField v-model="traits" :options="traitOptions" :placeholder="word('rollOptions')" free />
      </template>
    </template>
    <template v-else>
      <Pf2eTagField v-model="saves" :options="saveOptions" :placeholder="word('saves')" data-testid="prompt-saves" />
      <DuiCheckbox v-model="basic" :label="word('basic')" />
    </template>

    <output class="preview" data-testid="prompt-preview">{{ checks.join('\n') || word('preview') }}</output>

    <footer>
      <DuiButton type="submit" variant="primary" icon="dice-d20" size="sm" data-testid="prompt-submit">
        {{ word('submit') }}
      </DuiButton>
      <DuiButton variant="ghost" size="sm" @click="ctx.close()">{{ word('cancel') }}</DuiButton>
    </footer>
  </form>
</template>

<style scoped>
.check-prompt {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  height: 100%;
  padding: var(--dui-space-3);
  overflow-y: auto;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.fold {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dui-text-secondary);
  font: inherit;
  cursor: pointer;
}

.fold:hover {
  color: var(--dui-accent);
}

.preview {
  min-height: 56px;
  padding: var(--dui-space-2);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-secondary);
  font-family: var(--dui-font-mono);
  font-size: var(--dui-text-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--dui-space-2);
}
</style>
