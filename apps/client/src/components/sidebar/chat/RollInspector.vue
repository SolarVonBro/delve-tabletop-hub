<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  cardOfMessage,
  type ChatMessageDocument,
  type RollInspection,
  type RollInspectionPart,
} from '@delve/shared';
import { DuiIcon, DuiTextField, useI18n, vTooltip } from '@delve/ui';
import { damageLook, type DamageKinds } from '../../../state/damageKinds';

/** What stood behind a roll: options, domains, dice and modifiers (`RollInspector` of `foundryvtt/pf2e`). */
const props = defineProps<{
  messageId: string;
  getMessages: () => readonly ChatMessageDocument[];
  getKinds: () => DamageKinds;
  /** What the rules may ask about dice or a modifier. */
  partOptions: (part: RollInspectionPart, domains: readonly string[]) => readonly string[];
}>();

const { t } = useI18n();

const card = computed(() => {
  const message = props.getMessages().find((msg) => msg.id === props.messageId);
  return message && cardOfMessage(message);
});
const inspect = computed(() => card.value?.['inspect'] as RollInspection | undefined);
const lines = (text: string | undefined): string[] => (text ? text.split('\n') : []);
const domains = computed(() => lines(inspect.value?.domains));

const search = ref('');
const found = computed(() => {
  const wanted = search.value.trim().toLowerCase();
  const matching = (text: string | undefined): string[] =>
    lines(text).filter((option) => option.toLowerCase().includes(wanted));
  return { options: matching(inspect.value?.options), postRoll: matching(inspect.value?.postRoll) };
});

const TYPES: readonly string[] = [
  'circumstance', 'status', 'item', 'ability', 'proficiency', 'potency', 'untyped',
];

interface ShownPart {
  readonly part: RollInspectionPart;
  readonly about: string;
  readonly critical: string;
}

/** Damage brings its dice and modifiers along; those of a check are on its card. */
const parts = computed<ShownPart[]>(() => {
  const own =
    inspect.value?.parts ??
    ((card.value?.['modifiers'] ?? []) as Record<string, unknown>[]).map((m): RollInspectionPart => {
      const value = Number(m['modifier'] ?? 0);
      return {
        kind: 'modifier',
        slug: String(m['slug'] ?? ''),
        label: String(m['label'] ?? ''),
        value: value < 0 ? String(value) : `+${value}`,
        type: String(m['type'] ?? 'untyped'),
        enabled: m['enabled'] !== false && m['suppressed'] !== true,
      };
    });
  return own.map((part) => ({
    part,
    about: [
      part.type && (TYPES.includes(part.type) ? t(`game.rollDialog.types.${part.type}`) : part.type),
      part.value,
      damageLook(props.getKinds(), part.damageType, part.category).title,
    ]
      .filter(Boolean)
      .join(' '),
    critical: part.critical === undefined ? '' : t(`docs.chat.inspect.critical.${part.critical}`),
  }));
});

const hint = (part: RollInspectionPart): string =>
  [t('docs.chat.inspect.partHint'), ...props.partOptions(part, domains.value)].join('\n');
</script>

<template>
  <p v-if="!inspect" class="gone">{{ t('docs.chat.messageGone') }}</p>
  <div v-else class="inspector" data-testid="roll-inspector">
    <section class="summary">
      <p>
        {{ t('docs.chat.inspect.type') }}
        <span class="type">{{ inspect.type }}</span>
      </p>
      <ul v-if="domains.length > 0" class="domains">
        <li v-for="domain in domains" :key="domain">{{ domain }}</li>
      </ul>
    </section>

    <section class="column">
      <h4>{{ t('docs.chat.inspect.options') }}</h4>
      <DuiTextField
        v-model="search"
        size="sm"
        icon="search"
        :placeholder="t('docs.chat.inspect.search')"
        :aria-label="t('docs.chat.inspect.search')"
      />
      <p v-if="search.trim()" class="count" aria-live="polite">
        {{ t('docs.chat.inspect.found', { count: found.options.length + found.postRoll.length }) }}
      </p>
      <div class="list" tabindex="0">
        <ul data-testid="inspector-options">
          <li v-for="option in found.options" :key="option">{{ option }}</li>
        </ul>
        <template v-if="found.postRoll.length > 0">
          <h5>{{ t('docs.chat.inspect.postRoll') }}</h5>
          <ul>
            <li v-for="option in found.postRoll" :key="option">{{ option }}</li>
          </ul>
        </template>
      </div>
    </section>

    <section class="column">
      <h4>{{ t(inspect.parts ? 'docs.chat.inspect.dice' : 'docs.chat.inspect.modifiers') }}</h4>
      <div class="list parts" tabindex="0" data-testid="inspector-parts">
        <p v-if="inspect.type === 'flat-check'" class="empty">{{ t('docs.chat.inspect.flatCheck') }}</p>
        <p v-else-if="parts.length === 0" class="empty">{{ t('docs.chat.inspect.none') }}</p>
        <div
          v-for="({ part, about, critical }, index) in parts"
          :key="index"
          class="part"
          :class="{ disabled: !part.enabled }"
        >
          <p class="name">
            {{ part.slug ? `${part.label} (${part.slug})` : part.label }}
            <span v-tooltip="{ text: hint(part), placement: 'left' }" class="hint" tabindex="0" role="note">
              <DuiIcon name="info" :size="13" />
            </span>
          </p>
          <p class="about">
            <span>{{ about }}</span>
            <span>{{ critical }}</span>
          </p>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.inspector {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
  height: 100%;
  padding: 10px 12px;
  font-size: var(--dui-text-sm);
}

p,
h4,
h5,
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.summary {
  grid-column: span 2;
}

.type,
.count,
.about {
  color: var(--dui-text-muted);
}

.domains {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  max-height: 76px;
  margin-top: 6px;
  overflow-y: auto;
}

.domains li {
  padding: 0 6px;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  font-size: var(--dui-text-xs);
  user-select: all;
}

.column {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}

.list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg);
}

.list li {
  overflow: hidden;
  padding: 2px 6px;
  text-overflow: ellipsis;
  white-space: nowrap;
  user-select: text;
}

.list li:nth-child(even),
.part:nth-child(even) {
  background: var(--dui-raised);
}

.list h5 {
  padding: 6px 6px 2px;
  border-bottom: 1px solid var(--dui-border);
}

.part {
  padding: 5px 6px;
}

.part.disabled {
  opacity: 0.6;
  outline: 1px dashed var(--dui-border-strong);
  outline-offset: -1px;
}

.name,
.about {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.name {
  font-weight: 600;
}

.hint {
  display: inline-flex;
  flex: none;
  color: var(--dui-text-muted);
  cursor: help;
}

.about {
  font-size: var(--dui-text-xs);
}

.empty,
.gone {
  padding: 12px;
  color: var(--dui-text-muted);
  text-align: center;
}
</style>
