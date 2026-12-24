<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ChatDamageReport } from '@delve/shared';
import { DuiIcon, DuiIconButton, useI18n } from '@delve/ui';

/**
 * What damage or healing did to a creature (`damage-taken.hbs` of `foundryvtt/pf2e`). Weaknesses and
 * resistances lie behind an icon: the host sends them only to those who may know them.
 */
const props = defineProps<{
  report: ChatDamageReport;
  undone: boolean;
  mayUndo: boolean;
}>();
const emit = defineEmits<{ undo: [] }>();
const { t } = useI18n();
const open = ref(false);

const name = computed(() => props.report.name || t('docs.chat.theTarget'));
/** The text around the name, which is written in bold. */
const pieces = computed(() => props.report.text.split('{actor}'));
const details = computed(() => props.report.details ?? []);
</script>

<template>
  <div class="damage-report" data-testid="chat-damage-report">
    <div v-if="report.breakdown?.length" class="breakdown">
      <span v-for="(line, index) in report.breakdown" :key="index">{{ line }}</span>
    </div>
    <p>
      <span class="statement" :class="{ undone }" data-testid="chat-damage-text">
        <template v-for="(piece, index) in pieces" :key="index">
          <strong v-if="index > 0">{{ name }}</strong>{{ piece }}
        </template>
      </span>
      <button
        v-if="details.length > 0"
        type="button"
        class="info"
        :aria-expanded="open"
        :aria-label="t('docs.chat.damageDetails')"
        :title="details.join('\n')"
        data-testid="chat-damage-info"
        @click="open = !open"
      >
        <DuiIcon name="info" :size="13" />
        <DuiIcon
          v-if="!report.detailsForAll"
          name="eye-off"
          :size="11"
          :title="t('sheets.chat.hiddenFromPlayers')"
        />
      </button>
      <DuiIconButton
        v-if="mayUndo && !undone"
        icon="undo-2"
        size="sm"
        class="undo"
        :label="t('docs.chat.undoDamage')"
        data-testid="chat-undo-damage"
        @click="emit('undo')"
      />
    </p>
    <ul v-if="open" class="details" data-testid="chat-damage-details">
      <li v-for="(line, index) in details" :key="index">{{ line }}</li>
    </ul>
    <section v-if="report.persistent?.length" :class="{ undone }">
      <h4>{{ t('docs.chat.persistentDamage') }}</h4>
      <ul>
        <li v-for="(line, index) in report.persistent" :key="index">{{ line }}</li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.damage-report {
  display: grid;
  gap: 5px;
  font-size: var(--dui-text-sm);
}

p {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 0;
}

.statement {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.undone {
  color: var(--dui-text-muted);
  text-decoration: line-through;
}

.info {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px;
  border: 0;
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
}

.info:hover,
.info[aria-expanded='true'] {
  color: var(--dui-accent);
}

.undo {
  margin: -3px 0;
}

ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.details {
  padding: 4px 7px;
  border-left: 2px solid var(--dui-border-strong);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}

h4 {
  margin: 0;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  font-weight: 600;
}

.breakdown {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.breakdown span {
  padding: 0 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  line-height: 18px;
}
</style>
