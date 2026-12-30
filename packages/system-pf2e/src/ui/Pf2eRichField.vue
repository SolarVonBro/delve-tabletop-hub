<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SheetContext } from '@delve/sdk';
import { containsHiddenCheckReference } from '@delve/shared';
import {
  DuiButton,
  DuiEnrichedText,
  DuiIconButton,
  DuiTextArea,
  pushToast,
  useI18n,
} from '@delve/ui';

/** Formatted text of a sheet: read as it is, changed in the editor after a press on the pencil. */
const props = defineProps<{
  ctx: Pick<SheetContext, 'editable' | 'isGm' | 'richTextEditor'>;
  text: string;
  /** What the text is about: the name of the pencil button. */
  label: string;
  name: string;
  /** Written by the sheet and read together with the text, but not edited. */
  before?: string;
  /** The text belongs to something else and is only read here. */
  fixed?: boolean;
}>();
const emit = defineEmits<{ save: [text: string]; editing: [open: boolean] }>();
const { t } = useI18n();

const draft = ref<string | null>(null);
watch(draft, (now, before) => {
  if ((now === null) !== (before === null)) emit('editing', now !== null);
});

const checksLocked = computed(() => containsHiddenCheckReference(props.text));

function startEdit(): void {
  if (checksLocked.value) {
    pushToast({ title: t('pf2e.common.richField.checksLocked'), tone: 'warning' });
    return;
  }
  draft.value = props.text;
}

function save(): void {
  if (draft.value !== null && draft.value !== props.text) emit('save', draft.value);
  draft.value = null;
}
</script>

<template>
  <div class="rich" :data-testid="`pf2e-rich-${name}`">
    <template v-if="draft === null">
      <DuiEnrichedText
        v-if="text.trim() || before"
        class="text"
        :content="(before ?? '') + text"
        :is-gm="ctx.isGm"
      />
      <p v-else class="pf2e-muted text">—</p>
      <DuiIconButton
        v-if="ctx.editable && !fixed"
        class="pencil"
        icon="pencil"
        size="sm"
        :label="t('pf2e.bio.edit', { name: label })"
        @click="startEdit"
      />
    </template>
    <template v-else>
      <component
        :is="ctx.richTextEditor"
        v-if="ctx.richTextEditor"
        :model-value="draft"
        @update:model-value="draft = $event"
      />
      <DuiTextArea v-else v-model="draft" :rows="5" />
      <div class="pf2e-row">
        <DuiButton
          variant="primary"
          size="sm"
          icon="check"
          data-testid="pf2e-rich-save"
          @click="save"
        >
          {{ t('pf2e.iwr.save') }}
        </DuiButton>
        <DuiButton variant="ghost" size="sm" @click="draft = null">
          {{ t('pf2e.iwr.cancel') }}
        </DuiButton>
      </div>
    </template>
  </div>
</template>

<style scoped>
.rich {
  position: relative;
  display: grid;
  gap: 6px;
  min-height: 28px;
}

.text {
  margin: 0;
  padding-right: 32px;
  font-size: 0.86rem;
  line-height: 1.5;
}

.pencil {
  position: absolute;
  top: 0;
  right: 0;
}
</style>
