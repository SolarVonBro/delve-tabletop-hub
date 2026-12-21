<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import {
  DuiEnrichedText,
  DuiSegmented,
  DuiTextArea,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import type { CharacterSystemData } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';

const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  rawSys: CharacterSystemData;
  locale: Pf2eLocale;
}>();

const emit = defineEmits<{
  'patch-details': [patch: Record<string, unknown>];
}>();

const { t } = useI18n();

const mode = ref<'read' | 'edit'>('read');

const modeOptions = computed(() => [
  { value: 'read', label: t('pf2e.character.bioRead') },
  { value: 'edit', label: t('pf2e.character.bioEdit') },
]);

const isEditMode = computed(() => props.ctx.editable && mode.value === 'edit');

const richSections = [
  { key: 'appearance', labelKey: 'pf2e.character.bioAppearance' },
  { key: 'biography', labelKey: 'pf2e.character.bioBackstory' },
  { key: 'campaignNotes', labelKey: 'pf2e.character.bioCampaignNotes' },
  { key: 'allies', labelKey: 'pf2e.character.bioAllies' },
  { key: 'enemies', labelKey: 'pf2e.character.bioEnemies' },
  { key: 'organizations', labelKey: 'pf2e.character.bioOrganizations' },
] as const;

type RichDetailKey = (typeof richSections)[number]['key'];

function detailText(key: RichDetailKey): string {
  return props.rawSys.details[key] ?? '';
}

function updateDetail(key: string, val: string): void {
  if (!props.ctx.editable) return;
  emit('patch-details', { [key]: val });
}
</script>

<template>
  <div class="pf2e-scroll">
    <!-- Demographics & Creed -->
    <div class="pf2e-card">
      <div class="pf2e-card-head">
        <span>{{ t('pf2e.character.demographics') }}</span>
        <DuiSegmented
          v-if="ctx.editable"
          v-model="mode"
          :options="modeOptions"
          :label="t('pf2e.character.biography')"
          size="sm"
          data-testid="pf2e-bio-mode-toggle"
        />
      </div>

      <div class="pf2e-grid-3">
        <DuiTextField
          :model-value="rawSys.details.age"
          :label="t('pf2e.character.age')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('age', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.height"
          :label="t('pf2e.character.height')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('height', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.weight"
          :label="t('pf2e.character.weight')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('weight', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.gender"
          :label="t('pf2e.character.gender')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('gender', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.ethnicity"
          :label="t('pf2e.character.ethnicity')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('ethnicity', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.nationality"
          :label="t('pf2e.character.nationality')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('nationality', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.deity"
          :label="t('pf2e.character.deity')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('deity', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.edicts"
          :label="t('pf2e.character.edicts')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('edicts', $event)"
        />
        <DuiTextField
          :model-value="rawSys.details.anathema"
          :label="t('pf2e.character.anathema')"
          :disabled="!ctx.editable"
          size="sm"
          @update:model-value="updateDetail('anathema', $event)"
        />
      </div>
    </div>

    <!-- Rich-Text Biography & Notes Sections -->
    <div v-for="sec in richSections" :key="sec.key" class="pf2e-card">
      <div class="pf2e-card-head">{{ t(sec.labelKey) }}</div>
      <template v-if="isEditMode">
        <component
          :is="ctx.richTextEditor"
          v-if="ctx.richTextEditor"
          :model-value="detailText(sec.key)"
          @update:model-value="updateDetail(sec.key, $event)"
        />
        <DuiTextArea
          v-else
          :model-value="detailText(sec.key)"
          :rows="4"
          :data-testid="`pf2e-bio-input-${sec.key}`"
          @update:model-value="updateDetail(sec.key, $event)"
        />
      </template>
      <template v-else>
        <DuiEnrichedText
          v-if="detailText(sec.key)"
          :content="detailText(sec.key)"
          :is-gm="ctx.isGm"
          class="pcb-read-body"
        />
        <p v-else class="pf2e-muted">—</p>
      </template>
    </div>

    <!-- GM Secret Notes -->
    <div v-if="ctx.isGm" class="pf2e-card" data-testid="pf2e-gm-notes-card">
      <div class="pf2e-card-head">{{ t('pf2e.character.gmNotes') }}</div>
      <template v-if="isEditMode">
        <component
          :is="ctx.richTextEditor"
          v-if="ctx.richTextEditor"
          :model-value="actor.gmNotes"
          @update:model-value="ctx.updateDocument({ gmNotes: $event })"
        />
        <DuiTextArea
          v-else
          :model-value="actor.gmNotes"
          :rows="4"
          data-testid="pf2e-gm-notes-input"
          @update:model-value="ctx.updateDocument({ gmNotes: $event })"
        />
      </template>
      <template v-else>
        <DuiEnrichedText
          v-if="actor.gmNotes"
          :content="actor.gmNotes"
          :is-gm="true"
          class="pcb-read-body"
        />
        <p v-else class="pf2e-muted">—</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.pcb-read-body {
  font-size: 0.84rem;
  line-height: 1.5;
}
</style>
