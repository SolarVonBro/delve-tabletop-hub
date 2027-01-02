<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import type { RegionBehaviorDocument, RegionDocument } from '@delve/shared';
import { behaviorKinds, kindOf, newBehavior, type RegionTools } from '../../state/regionBehaviors';
import RegionBehaviorFields from './RegionBehaviorFields.vue';

/** The Behaviors tab of a region: what it does, and the parameters of each behavior. */
const props = defineProps<{
  region: RegionDocument;
  sceneId: string;
  regions: readonly RegionDocument[];
  tools: RegionTools;
}>();
const emit = defineEmits<{
  change: [behaviors: RegionBehaviorDocument[], coalesceKey?: string];
}>();
const { t, locale } = useI18n();

const kinds = computed(() => behaviorKinds(props.tools.handlers(), t, locale.value));
const next = ref('teleport');
const opened = ref<ReadonlySet<string>>(new Set());

const shown = computed(() =>
  props.region.behaviors.map((behavior) => {
    const kind = kinds.value.find((it) => it.kind === kindOf(behavior));
    const type = kind?.label ?? (behavior.type === 'custom' ? behavior.handlerId : behavior.type);
    return { behavior, type, icon: kind?.icon ?? 'shapes', name: behavior.name || type };
  }),
);

function toggle(id: string): void {
  const now = new Set(opened.value);
  if (!now.delete(id)) now.add(id);
  opened.value = now;
}
function add(): void {
  const created = newBehavior(next.value, props.tools.handlers(), props.tools.mayAllowScripts());
  opened.value = new Set([...opened.value, created.id]);
  emit('change', [...props.region.behaviors, created]);
}
function patch(id: string, change: Partial<RegionBehaviorDocument>, key?: string): void {
  emit(
    'change',
    props.region.behaviors.map((behavior) =>
      behavior.id === id ? ({ ...behavior, ...change } as RegionBehaviorDocument) : behavior,
    ),
    key && `reg:${id}:${key}`,
  );
}
const remove = (id: string): void =>
  emit(
    'change',
    props.region.behaviors.filter((behavior) => behavior.id !== id),
  );
</script>

<template>
  <div class="cfg-stack">
    <div class="beh-add">
      <DuiSelect
        v-model="next"
        :options="kinds.map(({ kind, label, icon }) => ({ value: kind, label, icon }))"
        :label="t('game.regions.behaviors.type')"
        size="sm"
        data-testid="new-behavior"
      />
      <DuiButton variant="secondary" icon="plus" size="sm" data-testid="add-behavior" @click="add">
        {{ t('game.regions.behaviors.add') }}
      </DuiButton>
    </div>
    <p v-if="shown.length === 0" class="cfg-hint">{{ t('game.regions.behaviors.none') }}</p>
    <section
      v-for="{ behavior, type, icon, name } in shown"
      :key="behavior.id"
      class="beh"
      :class="{ off: behavior.disabled }"
      :data-behavior="kindOf(behavior)"
    >
      <header>
        <button
          type="button"
          class="beh__open"
          :aria-expanded="opened.has(behavior.id)"
          :aria-label="t('game.regions.behaviors.open', { name })"
          @click="toggle(behavior.id)"
        >
          <DuiIcon :name="opened.has(behavior.id) ? 'chevron-down' : 'chevron-right'" :size="14" />
          <DuiIcon :name="icon" :size="16" />
          <span class="beh__name">{{ name }}</span>
          <span v-if="behavior.name" class="beh__type">{{ type }}</span>
        </button>
        <DuiSwitch
          :model-value="!behavior.disabled"
          :label="t('game.regions.behaviors.enabled')"
          @update:model-value="patch(behavior.id, { disabled: !$event })"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('game.regions.behaviors.remove')"
          @click="remove(behavior.id)"
        />
      </header>
      <div v-if="opened.has(behavior.id)" class="beh__body">
        <p v-if="behavior.type !== 'custom'" class="cfg-hint">
          {{ t(`game.regions.hints.${behavior.type}`) }}
        </p>
        <RegionBehaviorFields
          :behavior="behavior"
          :region="region"
          :scene-id="sceneId"
          :regions="regions"
          :tools="tools"
          @patch="(change, key) => patch(behavior.id, change, key)"
        />
        <DuiTextField
          :model-value="behavior.name"
          :label="t('game.regions.behaviors.name')"
          :placeholder="type"
          size="sm"
          @update:model-value="patch(behavior.id, { name: $event }, 'name')"
        />
      </div>
    </section>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.beh-add {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: var(--dui-space-2);
}
.beh {
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-raised);
}
.beh header {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-1) var(--dui-space-2);
}
.beh header > .beh__open {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--dui-space-2);
  min-width: 0;
  padding: var(--dui-space-1) 0;
  border: 0;
  background: none;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.beh.off .beh__name {
  color: var(--dui-text-muted);
}
.beh__name {
  overflow: hidden;
  font-weight: var(--dui-weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.beh__type {
  flex: none;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
.beh__body > p {
  margin: 0;
}
.beh__body {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
  padding: var(--dui-space-2) var(--dui-space-3) var(--dui-space-3);
  border-top: 1px solid var(--dui-border);
}
</style>
