<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiButton,
  DuiDialog,
  DuiIconButton,
  DuiSelect,
  DuiTextField,
  useI18n,
  type SelectOption,
} from '@delve/ui';
import {
  SKILL_DEFINITIONS,
  SKILL_SLUGS,
  slugifyLoreSkill,
  type SkillSlug,
} from '../../constants/index.js';
import { createPf2eItem, type NpcSkillData, type NpcSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eStatField from './Pf2eStatField.vue';

/** Skills, their notes and special cases, and lores of a creature (`NPCSkillsEditor` of `foundryvtt/pf2e`). */
const props = defineProps<{
  open: boolean;
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: NpcSystemData;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ close: []; 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

type Special = NpcSkillData['special'][number];
const nameOf = (slug: SkillSlug): string => SKILL_DEFINITIONS[slug][props.locale];
const byLabel = (a: { label: string }, b: { label: string }): number =>
  a.label.localeCompare(b.label, props.locale);

const skills = computed(() =>
  SKILL_SLUGS.flatMap((slug) => {
    const skill = props.rawSys.skills[slug];
    if (!skill) return [];
    const attribute = props.rawSys.abilities[SKILL_DEFINITIONS[slug].attribute];
    return [{ slug, label: nameOf(slug), skill, attribute }];
  }).sort(byLabel),
);
const lores = computed(() => props.actor.items.filter((item) => item.type === 'lore'));

const untrained = computed<SelectOption<SkillSlug>[]>(() =>
  SKILL_SLUGS.filter((slug) => !props.rawSys.skills[slug])
    .map((slug) => ({ value: slug, label: nameOf(slug) }))
    .sort(byLabel),
);
const picked = ref<SkillSlug | null>(null);
const chosen = computed(() =>
  untrained.value.some(({ value }) => value === picked.value)
    ? picked.value
    : (untrained.value[0]?.value ?? null),
);

const setSkills = (next: Record<string, NpcSkillData>): void =>
  emit('patch-system', { skills: next });
function patchSkill(slug: string, patch: Partial<NpcSkillData>): void {
  const all = props.rawSys.skills;
  setSkills({ ...all, [slug]: { ...all[slug]!, ...patch } });
}
function addSkill(): void {
  if (!chosen.value) return;
  setSkills({ ...props.rawSys.skills, [chosen.value]: { base: 0, note: '', special: [] } });
  picked.value = null;
}
function removeSkill(slug: string): void {
  const { [slug]: _gone, ...rest } = props.rawSys.skills;
  setSkills(rest);
}

function addSpecial(slug: string, { base, special }: NpcSkillData): void {
  const added = { label: t('pf2e.npc.skills.special'), base: base ?? 0, predicate: [] };
  patchSkill(slug, { special: [...special, added] });
}
function patchSpecial(slug: string, index: number, patch: Partial<Special>): void {
  const { special } = props.rawSys.skills[slug]!;
  patchSkill(slug, { special: special.map((it, i) => (i === index ? { ...it, ...patch } : it)) });
}
function removeSpecial(slug: string, index: number): void {
  const { special } = props.rawSys.skills[slug]!;
  patchSkill(slug, { special: special.filter((_, i) => i !== index) });
}

/** Predicates that could not be read, by the place they are in. */
const broken = ref<Record<string, boolean>>({});
function setPredicate(slug: string, index: number, typed: string): void {
  let predicate: unknown;
  try {
    predicate = typed.trim() ? JSON.parse(typed) : [];
  } catch {
    predicate = null;
  }
  const isList = Array.isArray(predicate);
  broken.value = { ...broken.value, [`${slug}-${index}`]: !isList };
  if (isList) patchSpecial(slug, index, { predicate: predicate as unknown[] });
}
const predicateText = ({ predicate }: Special): string =>
  predicate.length > 0 ? JSON.stringify(predicate) : '';

const newLore = ref('');
const loreSlugOf = (item: ItemDocument): string =>
  slugifyLoreSkill(String(item.system.slug || '') || item.name);
const loreExists = computed(() => {
  const slug = newLore.value.trim() && slugifyLoreSkill(newLore.value);
  return Boolean(slug) && lores.value.some((item) => loreSlugOf(item) === slug);
});
function addLore(): void {
  const name = newLore.value.trim();
  if (!name || loreExists.value) return;
  props.ctx.addEmbeddedItem(createPf2eItem('lore', name));
  newLore.value = '';
}
function renameLore(item: ItemDocument, ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const name = field.value.trim();
  if (!name) field.value = item.name;
  else if (name !== item.name) {
    // The slug follows the name
    const { slug: _old, ...system } = item.system;
    props.ctx.updateEmbeddedItem(item.id, { name, system });
  }
}
const textOf = (ev: Event): string => (ev.target as HTMLInputElement).value.trim();
</script>

<template>
  <DuiDialog
    :open="open"
    :title="t('pf2e.npc.skills.title', { name: actor.name })"
    size="lg"
    @update:open="emit('close')"
  >
    <div class="editor" data-testid="pf2e-npc-skills-dialog">
      <table>
        <thead>
          <tr>
            <th>{{ t('pf2e.npc.skills.skill') }}</th>
            <th>{{ t('pf2e.npc.skills.note') }}</th>
            <th>{{ t('pf2e.npc.skills.modifier') }}</th>
            <th />
          </tr>
        </thead>
        <tbody v-for="{ slug, label, skill, attribute } in skills" :key="slug">
          <tr :data-testid="`pf2e-npc-skill-${slug}`">
            <th scope="row">{{ label }}</th>
            <td>
              <input
                type="text"
                class="text"
                :value="skill.note"
                :aria-label="`${label}: ${t('pf2e.npc.skills.note')}`"
                data-field="note"
                @change="patchSkill(slug, { note: textOf($event) })"
              />
            </td>
            <td>
              <Pf2eStatField
                :value="skill.base"
                :base="skill.base"
                :label="label"
                :placeholder="String(attribute)"
                signed
                nullable
                data-field="base"
                @change="patchSkill(slug, { base: $event })"
              />
            </td>
            <td class="buttons">
              <DuiIconButton
                icon="plus"
                size="sm"
                :label="t('pf2e.npc.skills.addSpecial')"
                data-field="add-special"
                @click="addSpecial(slug, skill)"
              />
              <DuiIconButton
                icon="trash-2"
                size="sm"
                :label="t('pf2e.iwr.remove', { name: label })"
                data-field="remove"
                @click="removeSkill(slug)"
              />
            </td>
          </tr>
          <tr
            v-for="(special, index) in skill.special"
            :key="index"
            class="special"
            :data-testid="`pf2e-npc-special-${slug}-${index}`"
          >
            <td>
              <input
                type="text"
                class="text"
                :value="special.label"
                :aria-label="t('pf2e.npc.skills.special')"
                data-field="label"
                @change="patchSpecial(slug, index, { label: textOf($event) })"
              />
            </td>
            <td>
              <input
                type="text"
                class="text code"
                :class="{ broken: broken[`${slug}-${index}`] }"
                :value="predicateText(special)"
                :placeholder="t('pf2e.npc.skills.predicate')"
                :aria-label="t('pf2e.npc.skills.predicate')"
                :aria-invalid="broken[`${slug}-${index}`]"
                spellcheck="false"
                data-field="predicate"
                @change="setPredicate(slug, index, textOf($event))"
              />
              <span v-if="broken[`${slug}-${index}`]" class="error" role="alert">
                {{ t('pf2e.npc.skills.predicateError') }}
              </span>
            </td>
            <td>
              <Pf2eStatField
                :value="special.base"
                :base="special.base"
                :label="special.label"
                signed
                data-field="base"
                @change="patchSpecial(slug, index, { base: $event ?? 0 })"
              />
            </td>
            <td class="buttons">
              <DuiIconButton
                icon="trash-2"
                size="sm"
                :label="t('pf2e.npc.skills.removeSpecial')"
                data-field="remove"
                @click="removeSpecial(slug, index)"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="chosen" class="pf2e-row">
        <DuiSelect
          class="grow"
          :model-value="chosen"
          :options="untrained"
          size="sm"
          data-testid="pf2e-npc-new-skill"
          @update:model-value="picked = $event"
        />
        <DuiButton
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-npc-add-skill"
          @click="addSkill"
        >
          {{ t('pf2e.npc.skills.addSkill') }}
        </DuiButton>
      </div>

      <h4>{{ t('pf2e.proficiency.lores') }}</h4>
      <table v-if="lores.length > 0">
        <tbody>
          <tr v-for="lore in lores" :key="lore.id" data-testid="pf2e-npc-lore">
            <td>
              <input
                type="text"
                class="text"
                :value="lore.name"
                :aria-label="t('pf2e.npc.skills.loreName')"
                data-field="name"
                @change="renameLore(lore, $event)"
              />
            </td>
            <td class="number">
              <Pf2eStatField
                :value="Number(lore.system.mod ?? 0)"
                :base="Number(lore.system.mod ?? 0)"
                :label="lore.name"
                signed
                :max="999"
                data-field="base"
                @change="
                  ctx.updateEmbeddedItem(lore.id, { system: { ...lore.system, mod: $event ?? 0 } })
                "
              />
            </td>
            <td class="buttons">
              <DuiIconButton
                icon="pencil"
                size="sm"
                :label="t('pf2e.character.editItem')"
                @click="ctx.openItemSheet(lore)"
              />
              <DuiIconButton
                icon="trash-2"
                size="sm"
                :label="t('pf2e.iwr.remove', { name: lore.name })"
                data-field="remove"
                @click="ctx.deleteEmbeddedItem(lore.id)"
              />
            </td>
          </tr>
        </tbody>
      </table>
      <form class="pf2e-row" @submit.prevent="addLore">
        <DuiTextField
          v-model="newLore"
          class="grow"
          size="sm"
          :placeholder="t('pf2e.npc.skills.loreName')"
          :error="loreExists ? t('pf2e.npc.skills.loreExists') : undefined"
          data-testid="pf2e-npc-new-lore"
        />
        <DuiButton
          type="submit"
          variant="secondary"
          icon="plus"
          size="sm"
          :disabled="!newLore.trim() || loreExists"
          data-testid="pf2e-npc-add-lore"
        >
          {{ t('pf2e.npc.skills.addLore') }}
        </DuiButton>
      </form>
    </div>
  </DuiDialog>
</template>

<style scoped>
.editor {
  display: grid;
  gap: 10px;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th {
  color: var(--dui-text-muted);
  font-size: 0.76rem;
  text-align: left;
}

th[scope='row'] {
  width: 30%;
  color: var(--dui-text);
  font-size: 0.88rem;
}

th,
td {
  padding: 3px 8px 3px 0;
}

tbody > tr:first-child > * {
  border-top: 1px solid var(--dui-divider);
}

.special td:first-child {
  padding-left: 14px;
}

.text {
  box-sizing: border-box;
  width: 100%;
  padding: 3px 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
  color: var(--dui-text);
  font: inherit;
  font-size: 0.84rem;
}

.code {
  font-family: var(--dui-font-mono);
}

.broken {
  border-color: var(--dui-danger);
}

.error {
  color: var(--dui-danger);
  font-size: 0.74rem;
}

.buttons {
  width: 70px;
  text-align: right;
  white-space: nowrap;
}

.number {
  width: 64px;
}

.grow {
  flex: 1 1 200px;
}

h4 {
  margin: 6px 0 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1rem;
}
</style>
