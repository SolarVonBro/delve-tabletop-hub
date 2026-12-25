<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue';
import {
  heldKey,
  isModifierOnlyKey,
  normalizeKeyCombo,
  type HotkeyBinding,
  type HotkeyGroup,
  type HotkeyManager,
} from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiIconButton,
  DuiKbd,
  DuiTextField,
  pushToast,
  useI18n,
} from '@delve/ui';

const props = withDefaults(
  defineProps<{
    hotkeys: HotkeyManager;
    /** Names of the layers `Alt+1..9` selects, in order. */
    layerLabelKeys?: readonly string[];
  }>(),
  { layerLabelKeys: () => [] },
);

const { t } = useI18n();

const GROUP_ORDER: HotkeyGroup[] = ['general', 'canvas', 'layers', 'hotbar', 'combat', 'sidebar'];

const revision = shallowRef(0);
const off = props.hotkeys.onChange(() => {
  revision.value += 1;
});
onUnmounted(off);

const query = ref('');
const recordingId = ref<string | null>(null);

const bindings = computed<HotkeyBinding[]>(() => {
  void revision.value;
  return props.hotkeys.listBindings();
});

function actionLabel(actionId: string): string {
  const numbered = /^(layer|hotbar)\.(\d+)$/.exec(actionId);
  if (numbered) {
    const layerKey =
      numbered[1] === 'layer' ? props.layerLabelKeys[Number(numbered[2]) - 1] : undefined;
    return layerKey
      ? t('settings.controls.actions.layerNamed', { n: numbered[2]!, name: t(layerKey) })
      : t(`settings.controls.actions.${numbered[1]}`, { n: numbered[2]! });
  }
  if (actionId.startsWith('sidebar.')) {
    return t('settings.controls.actions.sidebar', {
      tab: t(`docs.tabs.${actionId.slice('sidebar.'.length)}`),
    });
  }
  return t(`settings.controls.actions.${actionId.replace(/\./g, '_')}`);
}

const conflicts = computed(() => {
  void revision.value;
  return props.hotkeys.findConflicts();
});

const conflictsById = computed(() => {
  const map = new Map<string, string[]>();
  for (const c of conflicts.value) {
    for (const id of c.actionIds) {
      map.set(
        id,
        c.actionIds.filter((other) => other !== id),
      );
    }
  }
  return map;
});

const groups = computed(() => {
  const q = query.value.trim().toLowerCase();
  const out: Array<{ id: HotkeyGroup; rows: HotkeyBinding[] }> = [];
  for (const group of GROUP_ORDER) {
    const rows = bindings.value.filter((b) => {
      if ((b.group ?? 'general') !== group) return false;
      if (!q) return true;
      return actionLabel(b.actionId).toLowerCase().includes(q) || b.combo.toLowerCase().includes(q);
    });
    if (rows.length > 0) out.push({ id: group, rows });
  }
  return out;
});

function startRecording(actionId: string): void {
  recordingId.value = recordingId.value === actionId ? null : actionId;
}

function onRecordKey(ev: KeyboardEvent, actionId: string): void {
  if (recordingId.value !== actionId) return;
  ev.preventDefault();
  ev.stopPropagation();
  if (ev.key === 'Escape') {
    recordingId.value = null;
    return;
  }
  const { hold } = bindings.value.find((b) => b.actionId === actionId) ?? {};
  if (!hold && isModifierOnlyKey(ev)) return;
  props.hotkeys.rebind(actionId, hold ? heldKey(ev) : normalizeKeyCombo(ev));
  recordingId.value = null;
}

function resetAll(): void {
  props.hotkeys.resetAll();
  pushToast({ tone: 'success', title: t('settings.controls.resetAllDone') });
}
</script>

<template>
  <div class="controls-panel">
    <div class="toolbar">
      <div class="search">
        <DuiTextField
          v-model="query"
          type="search"
          icon="search"
          clearable
          :placeholder="t('settings.controls.search')"
        />
      </div>
      <DuiBadge v-if="conflicts.length > 0" tone="warning" icon="triangle-alert">
        {{ t('settings.controls.conflictsCount', { count: conflicts.length }) }}
      </DuiBadge>
      <DuiButton variant="ghost" size="sm" icon="undo-2" @click="resetAll">
        {{ t('settings.controls.resetAll') }}
      </DuiButton>
    </div>
    <p class="hint">{{ t('settings.controls.hint') }}</p>

    <section v-for="group in groups" :key="group.id" class="group">
      <h3 class="group-title">{{ t(`settings.controls.groups.${group.id}`) }}</h3>
      <div
        v-for="row in group.rows"
        :key="row.actionId"
        class="row"
        :class="{ conflict: conflictsById.has(row.actionId) }"
        :data-action="row.actionId"
      >
        <div class="label">
          <span>{{ actionLabel(row.actionId) }}</span>
          <span v-if="conflictsById.has(row.actionId)" class="conflict-text">
            {{
              t('settings.controls.conflict', {
                actions: conflictsById
                  .get(row.actionId)!
                  .map((id) => actionLabel(id))
                  .join(', '),
              })
            }}
          </span>
        </div>
        <button
          type="button"
          class="combo"
          :class="{ recording: recordingId === row.actionId }"
          :aria-pressed="recordingId === row.actionId"
          data-testid="hotkey-combo"
          @click="startRecording(row.actionId)"
          @keydown="onRecordKey($event, row.actionId)"
          @blur="recordingId === row.actionId && (recordingId = null)"
        >
          <span v-if="recordingId === row.actionId" class="recording-text">
            {{ t('settings.controls.recording') }}
          </span>
          <DuiKbd v-else-if="row.combo" :combo="row.combo" />
          <span v-else class="unbound">{{ t('settings.controls.unbound') }}</span>
        </button>
        <DuiIconButton
          icon="x"
          size="sm"
          variant="ghost"
          :label="t('settings.controls.unbind')"
          :disabled="!row.combo"
          tooltip
          @click="hotkeys.unbind(row.actionId)"
        />
        <DuiIconButton
          icon="undo-2"
          size="sm"
          variant="ghost"
          :label="t('settings.common.reset')"
          :disabled="row.combo === hotkeys.defaultCombo(row.actionId)"
          tooltip
          @click="hotkeys.reset(row.actionId)"
        />
      </div>
    </section>
    <p v-if="groups.length === 0" class="hint">{{ t('settings.controls.noResults') }}</p>
  </div>
</template>

<style scoped>
.controls-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-3);
}

.toolbar {
  display: flex;
  align-items: center;
  gap: var(--dui-space-3);
}

.search {
  flex: 1;
  max-width: 24rem;
}

.toolbar > :last-child {
  margin-left: auto;
}

.hint {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.group-title {
  margin: var(--dui-space-2) 0 var(--dui-space-1);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dui-text-muted);
}

.row {
  display: grid;
  grid-template-columns: 1fr 11rem auto auto;
  align-items: center;
  gap: var(--dui-space-2);
  padding: var(--dui-space-1) var(--dui-space-2);
  border-radius: var(--dui-radius-md);
}

.row:hover {
  background: var(--dui-hover);
}

.row.conflict {
  background: var(--dui-warning-soft);
}

.label {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: var(--dui-text-sm);
}

.conflict-text {
  font-size: var(--dui-text-xs);
  color: var(--dui-warning);
}

.combo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: var(--dui-control-sm);
  padding: 0 var(--dui-space-2);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-md);
  background: var(--dui-bg);
  color: var(--dui-text);
  cursor: pointer;
  font: inherit;
}

.combo:hover {
  border-color: var(--dui-border-strong, var(--dui-border));
}

.combo.recording {
  border-color: var(--dui-accent);
  box-shadow: 0 0 0 2px var(--dui-accent-soft, transparent);
}

.recording-text,
.unbound {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-secondary);
}
</style>
