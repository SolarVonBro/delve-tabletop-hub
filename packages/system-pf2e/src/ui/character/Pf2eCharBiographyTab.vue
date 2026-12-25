<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiIconButton, DuiTextField, useI18n } from '@delve/ui';
import {
  BIOGRAPHY_SECTIONS,
  type BiographySection,
  type CharacterBiography,
  type CharacterSystemData,
} from '../../schemas/index.js';
import Pf2eRichField from '../Pf2eRichField.vue';

/**
 * Biography of four sections; its owner opens each of them to the others with the eye
 * (`tabs/biography.hbs` of `foundryvtt/pf2e`). The host does not send the closed ones at all.
 */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
}>();
const emit = defineEmits<{ 'patch-details': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const bio = computed(() => props.rawSys.details.biography);
/** Everybody with access sees the open sections, the owner and the GM see them all. */
const sections = computed(() =>
  BIOGRAPHY_SECTIONS.filter((id) => props.ctx.editable || bio.value.visibility[id]),
);

const LINES = {
  first: ['attitude', 'beliefs'],
  last: ['likes', 'dislikes', 'catchphrases'],
} as const;
const LISTS = ['edicts', 'anathema'] as const;
const CAMPAIGN = ['campaignNotes', 'allies', 'enemies', 'organizations'] as const;

function patch(next: Partial<CharacterBiography>): void {
  emit('patch-details', { biography: { ...bio.value, ...next } });
}

function toggle(section: BiographySection): void {
  const { visibility } = bio.value;
  patch({ visibility: { ...visibility, [section]: !visibility[section] } });
}

function setLine(list: (typeof LISTS)[number], index: number, text: string): void {
  patch({ [list]: bio.value[list].map((line, i) => (i === index ? text : line)) });
}

const removeLine = (list: (typeof LISTS)[number], index: number): void =>
  patch({ [list]: bio.value[list].filter((_, i) => i !== index) });

const typed = (ev: Event): string => (ev.target as HTMLInputElement).value;
</script>

<template>
  <div class="pf2e-scroll">
    <section
      v-for="section in sections"
      :key="section"
      class="pf2e-card"
      :data-testid="`pf2e-bio-${section}`"
    >
      <div class="pf2e-card-head">
        <span>{{ t(`pf2e.bio.sections.${section}`) }}</span>
        <DuiIconButton
          v-if="ctx.editable"
          :icon="bio.visibility[section] ? 'eye' : 'eye-off'"
          size="sm"
          :pressed="bio.visibility[section]"
          :label="t(bio.visibility[section] ? 'pf2e.bio.hide' : 'pf2e.bio.show')"
          :data-testid="`pf2e-bio-eye-${section}`"
          @click="toggle(section)"
        />
      </div>

      <template v-if="section === 'appearance'">
        <Pf2eRichField
          :ctx="ctx"
          name="appearance"
          :text="bio.appearance"
          :label="t('pf2e.bio.sections.appearance')"
          @save="patch({ appearance: $event })"
        />
        <div class="pf2e-grid-2">
          <DuiTextField
            v-for="key in ['height', 'weight'] as const"
            :key="key"
            :model-value="rawSys.details[key]"
            :label="t(`pf2e.character.${key}`)"
            :disabled="!ctx.editable"
            size="sm"
            @change="emit('patch-details', { [key]: typed($event) })"
          />
        </div>
      </template>

      <template v-else-if="section === 'backstory'">
        <Pf2eRichField
          :ctx="ctx"
          name="backstory"
          :text="bio.backstory"
          :label="t('pf2e.bio.sections.backstory')"
          @save="patch({ backstory: $event })"
        />
        <DuiTextField
          :model-value="bio.birthPlace"
          :label="t('pf2e.bio.birthPlace')"
          :disabled="!ctx.editable"
          size="sm"
          data-testid="pf2e-bio-birthPlace"
          @change="patch({ birthPlace: typed($event) })"
        />
      </template>

      <template v-else-if="section === 'personality'">
        <DuiTextField
          v-for="key in LINES.first"
          :key="key"
          :model-value="bio[key]"
          :label="t(`pf2e.bio.${key}`)"
          :disabled="!ctx.editable"
          size="sm"
          :data-testid="`pf2e-bio-${key}`"
          @change="patch({ [key]: typed($event) })"
        />
        <div v-for="list in LISTS" :key="list" class="lines" :data-testid="`pf2e-bio-${list}`">
          <div class="pf2e-row-between">
            <span class="caption">{{ t(`pf2e.bio.${list}`) }}</span>
            <DuiIconButton
              v-if="ctx.editable"
              icon="plus"
              size="sm"
              :label="t(`pf2e.bio.add.${list}`)"
              :data-testid="`pf2e-bio-add-${list}`"
              @click="patch({ [list]: [...bio[list], ''] })"
            />
          </div>
          <div v-for="(line, index) in bio[list]" :key="`${index}-${line}`" class="line">
            <template v-if="ctx.editable">
              <DuiTextField
                class="grow"
                :model-value="line"
                size="sm"
                @change="setLine(list, index, typed($event))"
              />
              <DuiIconButton
                icon="trash-2"
                size="sm"
                :label="t('pf2e.iwr.remove', { name: line })"
                @click="removeLine(list, index)"
              />
            </template>
            <span v-else>{{ line }}</span>
          </div>
        </div>
        <DuiTextField
          v-for="key in LINES.last"
          :key="key"
          :model-value="bio[key]"
          :label="t(`pf2e.bio.${key}`)"
          :disabled="!ctx.editable"
          size="sm"
          :data-testid="`pf2e-bio-${key}`"
          @change="patch({ [key]: typed($event) })"
        />
      </template>

      <template v-else>
        <div v-for="key in CAMPAIGN" :key="key" class="lines">
          <span class="caption">{{ t(`pf2e.bio.${key}`) }}</span>
          <Pf2eRichField
            :ctx="ctx"
            :name="key"
            :text="bio[key]"
            :label="t(`pf2e.bio.${key}`)"
            @save="patch({ [key]: $event })"
          />
        </div>
      </template>
    </section>

    <p v-if="sections.length === 0" class="pf2e-muted" data-testid="pf2e-bio-closed">
      {{ t('pf2e.bio.closed') }}
    </p>

    <!-- Only the GM has these notes: they come from Delve and go back there -->
    <section v-if="ctx.isGm" class="pf2e-card" data-testid="pf2e-gm-notes-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.gmNotes') }}</div>
      <Pf2eRichField
        :ctx="ctx"
        name="gmNotes"
        :text="actor.gmNotes"
        :label="t('pf2e.character.gmNotes')"
        @save="ctx.updateDocument({ gmNotes: $event })"
      />
    </section>
  </div>
</template>

<style scoped>
.lines {
  display: grid;
  gap: 4px;
}

.caption {
  color: var(--dui-text-muted);
  font-size: 0.78rem;
}

.line {
  display: flex;
  align-items: center;
  gap: 4px;
}

.grow {
  flex: 1 1 auto;
}
</style>
