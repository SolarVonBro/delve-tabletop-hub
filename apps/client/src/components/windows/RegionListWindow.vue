<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  DuiButton,
  DuiIcon,
  DuiIconButton,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  openContextMenu,
  useI18n,
  vTooltip,
} from '@delve/ui';
import { copyRegions, type RegionDocument } from '@delve/shared';
import {
  behaviorKinds,
  heightRange,
  kindOf,
  withValue,
  type RegionTools,
} from '../../state/regionBehaviors';
import type { SceneEditorContext } from './editorContext';
import SystemFields from './SystemFields.vue';

/** "Region Legend" of Foundry: every region of the scene, also those the map does not show. */
const props = defineProps<{ editor: SceneEditorContext; tools: RegionTools; windowId: string }>();
const { t, locale } = useI18n();
const engine = props.editor.engine;

const scene = computed(() => {
  void props.editor.revision.value;
  return props.editor.getCurrentScene();
});
const regions = computed(() => scene.value?.regions ?? []);
const selected = computed(() => {
  void props.editor.revision.value;
  return new Set(
    engine.getSelectedObjects().flatMap((ref) => (ref.kind === 'region' ? [ref.id] : [])),
  );
});

// --- The whole scene, by the rules of the system
const sceneFields = computed(() => {
  const known = props.tools.sceneFields();
  return known && { ...known, fields: known.fields.filter(({ withRegions }) => withRegions) };
});
const sceneValues = computed(
  () => (sceneFields.value && scene.value?.flags[sceneFields.value.scope]) || {},
);
function setSceneField(key: string, value: unknown): void {
  const current = scene.value;
  const scope = sceneFields.value?.scope;
  if (!current || !scope) return;
  engine.updateSceneConfig({
    flags: { ...current.flags, [scope]: withValue(sceneValues.value, key, value) },
  });
  props.editor.commitSceneChange(t('game.regions.list.sceneHeading'));
}

// --- What is shown
const search = ref('');
const wanted = ref('');
const onlyFloor = ref(false);
const kinds = computed(() => behaviorKinds(props.tools.handlers(), t, locale.value));
const kindOptions = computed(() => [
  { value: '', label: t('game.regions.list.anyBehavior') },
  ...kinds.value.map(({ kind, label, icon }) => ({ value: kind, label, icon })),
]);
const floor = computed(() => {
  void props.editor.revision.value;
  return engine.levels.getActiveLevel();
});
const shown = computed(() => {
  const words = search.value.trim().toLocaleLowerCase();
  const level = onlyFloor.value ? floor.value : null;
  return regions.value.filter(
    ({ name, behaviors, elevation: { bottom, top } }) =>
      name.toLocaleLowerCase().includes(words) &&
      (!wanted.value || behaviors.some((behavior) => kindOf(behavior) === wanted.value)) &&
      (!level || ((bottom ?? -Infinity) < level.top && (top ?? Infinity) > level.bottom)),
  );
});
const behaviorNames = (region: RegionDocument): string =>
  region.behaviors
    .map((it) => it.name || (kinds.value.find(({ kind }) => kind === kindOf(it))?.label ?? ''))
    .join(', ');

// --- What can be done with them
function select(event: MouseEvent, id: string): void {
  engine.setActiveLayer('regions');
  const now = new Set(event.shiftKey ? selected.value : []);
  if (!now.delete(id)) now.add(id);
  engine.selectObjects([...now].map((one) => ({ kind: 'region', id: one })));
  props.editor.touch?.();
}
function show(id: string): void {
  engine.selectObject({ kind: 'region', id });
  engine.panToRegion(id);
  props.editor.touch?.();
}
function setLocked(ids: readonly string[], locked: boolean): void {
  for (const id of ids) engine.updateRegion(id, { locked });
  props.editor.commitSceneChange(t('game.history.objectEdit'));
}
function duplicate(region: RegionDocument): void {
  const [copy] = copyRegions([region]);
  if (!copy) return;
  engine.addRegion({ ...copy, name: `${region.name} (2)` });
  engine.selectObject({ kind: 'region', id: copy.id });
  props.editor.commitSceneChange('add:region');
}
function remove(ids: readonly string[]): void {
  for (const id of ids) engine.deleteRegion(id);
  props.editor.commitSceneChange('delete:region');
}
/** Without a shape: what is drawn while it is selected becomes a part of it. */
function create(): void {
  const made = engine.addRegion({
    name: t('game.regions.list.newName', { n: regions.value.length + 1 }),
    elevation: { bottom: floor.value?.bottom ?? null, top: null },
  });
  engine.setActiveLayer('regions');
  engine.selectObject({ kind: 'region', id: made.id });
  props.editor.commitSceneChange('add:region');
  props.tools.openRegion(made.id);
}
function openMenu(event: MouseEvent, region: RegionDocument): void {
  const { id } = region;
  const ids = selected.value.has(id) ? [...selected.value] : [id];
  openContextMenu(event, [
    {
      id: 'configure',
      label: t('game.regions.list.configure'),
      icon: 'settings',
      onSelect: () => props.tools.openRegion(id),
    },
    {
      id: 'show',
      label: t('game.regions.list.show'),
      icon: 'map-pin',
      disabled: region.shapes.length === 0,
      onSelect: () => show(id),
    },
    {
      id: 'duplicate',
      label: t('game.regions.list.duplicate'),
      icon: 'copy',
      onSelect: () => duplicate(region),
    },
    {
      id: 'lock',
      label: t(region.locked ? 'game.regions.list.unlock' : 'game.regions.list.lock'),
      icon: region.locked ? 'lock-open' : 'lock',
      onSelect: () => setLocked(ids, !region.locked),
    },
    { separator: true },
    {
      id: 'remove',
      label: t('game.regions.list.remove'),
      icon: 'trash-2',
      danger: true,
      onSelect: () => remove(ids),
    },
  ]);
}

// --- Their order
const held = ref<string | null>(null);
const over = ref<string | null>(null);
function drop(target: string): void {
  const id = held.value;
  held.value = null;
  over.value = null;
  if (!id || id === target) return;
  const list = regions.value.filter((region) => region.id !== id);
  const from = regions.value.findIndex((region) => region.id === id);
  const to = regions.value.findIndex((region) => region.id === target);
  const moved = regions.value[from];
  if (!moved || to < 0) return;
  list.splice(to, 0, moved);
  engine.setRegions(list);
  props.editor.commitSceneChange(t('game.regions.list.historyOrder'));
}
</script>

<template>
  <div class="cfg-win" data-testid="region-list">
    <section v-if="sceneFields && sceneFields.fields.length > 0" class="cfg-card">
      <span class="heading">{{ t('game.regions.list.sceneHeading') }}</span>
      <SystemFields :fields="sceneFields.fields" :values="sceneValues" @change="setSceneField" />
    </section>

    <div class="cfg-section-head">
      <span class="heading">{{ t('game.regions.list.regionsHeading') }}</span>
      <DuiButton
        variant="secondary"
        size="sm"
        icon="plus"
        data-testid="create-region"
        @click="create"
      >
        {{ t('game.regions.list.create') }}
      </DuiButton>
    </div>
    <div class="cfg-grid-2">
      <DuiTextField
        v-model="search"
        :placeholder="t('game.regions.list.search')"
        :aria-label="t('game.regions.list.search')"
        size="sm"
        data-testid="region-search"
      />
      <DuiSelect v-model="wanted" :options="kindOptions" size="sm" data-testid="region-filter" />
    </div>
    <DuiSwitch v-if="floor" v-model="onlyFloor" :label="t('game.regions.list.thisFloor')" />

    <p v-if="shown.length === 0" class="cfg-hint">
      {{ t(regions.length === 0 ? 'game.regions.list.empty' : 'game.regions.list.nothingFound') }}
    </p>
    <ul v-else class="list">
      <li
        v-for="region in shown"
        :key="region.id"
        :class="{ selected: selected.has(region.id), over: over === region.id }"
        :data-region="region.id"
        @contextmenu.prevent="openMenu($event, region)"
        @dragover.prevent="over = region.id"
        @drop.prevent.stop="drop(region.id)"
      >
        <span
          v-tooltip="t('game.regions.list.drag')"
          class="grip"
          draggable="true"
          @dragstart="held = region.id"
          @dragend="((held = null), (over = null))"
        >
          <DuiIcon name="grip-vertical" :size="14" />
        </span>
        <button
          type="button"
          class="name"
          @click="select($event, region.id)"
          @dblclick="tools.openRegion(region.id)"
        >
          <span class="swatch" :style="{ background: region.color }" />
          <span class="words">
            <span>{{ region.name }}</span>
            <small>
              {{ t('game.regions.list.height', { range: heightRange(region.elevation) }) }}
              <template v-if="region.behaviors.length > 0"> · {{ behaviorNames(region) }}</template>
            </small>
          </span>
        </button>
        <DuiIconButton
          :icon="region.locked ? 'lock' : 'lock-open'"
          size="sm"
          :pressed="region.locked"
          :label="t(region.locked ? 'game.regions.list.unlock' : 'game.regions.list.lock')"
          @click="setLocked([region.id], !region.locked)"
        />
        <DuiIconButton
          icon="settings"
          size="sm"
          :label="t('game.regions.list.configure')"
          @click="tools.openRegion(region.id)"
        />
        <DuiIconButton
          icon="trash-2"
          size="sm"
          :label="t('game.regions.list.remove')"
          @click="remove([region.id])"
        />
      </li>
    </ul>
    <p v-if="regions.length > 1" class="cfg-hint">{{ t('game.regions.list.orderHint') }}</p>
  </div>
</template>

<style scoped src="./configWindow.css"></style>
<style scoped>
.heading {
  color: var(--dui-text-secondary);
  font-weight: var(--dui-weight-semibold);
}
.list {
  display: grid;
  gap: var(--dui-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.list li {
  display: flex;
  align-items: center;
  gap: var(--dui-space-1);
  padding: var(--dui-space-1);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-raised);
}
.list li.selected {
  border-color: var(--dui-accent);
  background: var(--dui-accent-soft);
}
.list li.over {
  border-top-color: var(--dui-accent);
}
.grip {
  display: inline-flex;
  color: var(--dui-text-muted);
  cursor: grab;
}
.name {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--dui-space-2);
  min-width: 0;
  padding: var(--dui-space-1);
  border: 0;
  background: none;
  color: var(--dui-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.swatch {
  flex: none;
  width: 14px;
  height: 14px;
  border: 1px solid var(--dui-border-strong);
  border-radius: 3px;
}
.words {
  display: grid;
  min-width: 0;
}
.words > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.words small {
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
</style>
