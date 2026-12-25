<script setup lang="ts">
import { computed } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiCheckbox, DuiSelect } from '@delve/ui';
import { togglesOf } from '../../hud/shared.js';
import type { RollOptionToggleEntry } from '../../rules/elements/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';

/** Switches that rules put on the sheet (`toggles.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  locale: Pf2eLocale;
  /** Tab whose switches are shown. */
  placement?: string;
  /** Only the switches of one domain: the window of an elemental blast. */
  domain?: string;
}>();
const emit = defineEmits<{ drag: [ev: DragEvent, toggle: RollOptionToggleEntry] }>();

const toggles = computed(() =>
  togglesOf(props.actor).filter((entry) =>
    props.domain ? entry.domain === props.domain : entry.placement === props.placement,
  ),
);
const optionsOf = (entry: RollOptionToggleEntry) =>
  entry.suboptions.map((s) => ({ value: s.value, label: s.text[props.locale] }));
</script>

<template>
  <ul v-if="toggles.length > 0" class="toggles" data-testid="pf2e-toggles">
    <li
      v-for="entry in toggles"
      :key="entry.option"
      draggable="true"
      :data-testid="`pf2e-toggle-${entry.option}`"
      @dragstart="emit('drag', $event, entry)"
    >
      <span v-if="entry.alwaysActive" class="label">{{ entry.text[locale] }}</span>
      <DuiCheckbox
        v-else
        :model-value="entry.value"
        :label="entry.text[locale]"
        :disabled="!ctx.editable || !entry.enabled"
        @update:model-value="actOnSheet(ctx, `toggle-roll-option:${entry.option}`)"
      />
      <DuiSelect
        v-if="entry.suboptions.length > 0"
        class="choice"
        size="sm"
        inline
        :model-value="entry.selectedSuboption ?? entry.suboptions[0]!.value"
        :options="optionsOf(entry)"
        :disabled="!ctx.editable || !entry.enabled"
        @update:model-value="actOnSheet(ctx, `set-suboption:${entry.option}=${$event}`)"
      />
    </li>
  </ul>
</template>

<style scoped>
.toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 18px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.toggles li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
}

.label {
  font-size: 0.86rem;
}

.choice {
  min-width: 130px;
}
</style>
