<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SystemToolContext } from '@delve/sdk';
import {
  DuiBadge,
  DuiButton,
  DuiIcon,
  DuiSwitch,
  DuiTextField,
  useI18n,
} from '@delve/ui';
import {
  importFoundryPf2eActor,
  importPathbuilder2eJson,
  type Pf2eImportResult,
} from '../../tools/importers.js';

const props = defineProps<{
  ctx: SystemToolContext;
}>();

const { t } = useI18n();

const sourceMode = ref<'pathbuilder' | 'foundry'>('pathbuilder');
const pathbuilderId = ref('');
const rawJson = ref('');
const fetchError = ref('');
const fetching = ref(false);
const spawnOnScene = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

const PB_ID_PLACEHOLDER = '123456';
const JSON_PLACEHOLDER = '{ "build": { "name": "...", "level": 1, ... } }';

const parsedState = computed<{
  result: Pf2eImportResult | null;
  error: string;
}>(() => {
  const trimmed = rawJson.value.trim();
  if (!trimmed) return { result: null, error: '' };
  try {
    const result =
      sourceMode.value === 'pathbuilder'
        ? importPathbuilder2eJson(trimmed)
        : importFoundryPf2eActor(trimmed);
    return { result, error: '' };
  } catch (err) {
    return {
      result: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

const previewSummary = computed(() => {
  const res = parsedState.value.result;
  if (!res) return null;
  const actor = res.actor;
  const sys = (actor.system ?? {}) as Record<string, unknown>;
  const details = (sys.details as Record<string, unknown> | undefined) ?? {};
  const attrs = (sys.attributes as Record<string, unknown> | undefined) ?? {};
  const derived =
    (sys.derived as Record<string, unknown> | undefined) ??
    (sys._derived as Record<string, unknown> | undefined) ??
    {};
  const level = Number(details.level ?? 1);
  const attrHp = (attrs.hp as Record<string, unknown> | undefined) ?? {};
  const hpMax = Number(derived.maxHp ?? derived.hpMax ?? attrHp.max ?? attrHp.value ?? 0);
  const rawAc = derived.ac ?? attrs.ac;
  const ac =
    typeof rawAc === 'object' && rawAc !== null
      ? Number(
          (rawAc as Record<string, unknown>).totalModifier ??
            (rawAc as Record<string, unknown>).value ??
            10,
        )
      : Number(rawAc ?? 10);

  let feats = 0;
  let spells = 0;
  let equipment = 0;
  let rules = 0;
  for (const item of actor.items) {
    if (item.type === 'feat') feats += 1;
    else if (item.type === 'spell') spells += 1;
    else if (['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'book', 'backpack'].includes(item.type)) {
      equipment += 1;
    }
    const itemRules = (item.system as Record<string, unknown>).rules;
    if (Array.isArray(itemRules)) rules += itemRules.length;
  }

  return {
    name: actor.name,
    type: actor.type,
    level: Number.isFinite(level) ? level : 1,
    hpMax: Number.isFinite(hpMax) ? hpMax : 0,
    ac: Number.isFinite(ac) ? ac : 10,
    totalItems: actor.items.length,
    feats,
    spells,
    equipment,
    rules,
    warnings: res.warnings,
  };
});

async function fetchPathbuilderById(): Promise<void> {
  const cleanId = pathbuilderId.value.trim().replace(/[^0-9]/g, '');
  if (!cleanId) {
    fetchError.value = t('pf2e.tools.importer.invalidIdError');
    return;
  }
  fetchError.value = '';
  fetching.value = true;
  try {
    const response = await fetch(`https://pathbuilder2e.com/json.php?id=${encodeURIComponent(cleanId)}`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed.success === false) {
      throw new Error(t('pf2e.tools.importer.notFoundById'));
    }
    rawJson.value = JSON.stringify(parsed, null, 2);
  } catch {
    fetchError.value = t('pf2e.tools.importer.fetchCorsHint');
  } finally {
    fetching.value = false;
  }
}

function triggerFilePick(): void {
  fileInputRef.value?.click();
}

async function handleFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  rawJson.value = await file.text();
  input.value = '';
}

function confirmImport(): void {
  const res = parsedState.value.result;
  if (!res) return;
  const created = props.ctx.createActor(res.actor, {
    openSheet: true,
    spawnOnScene: spawnOnScene.value,
  });
  props.ctx.notify?.(
    t('pf2e.tools.importer.importedToast', { name: created.name }),
    'success',
  );
  props.ctx.close();
}
</script>

<template>
  <div class="pf2e-imp" data-testid="pf2e-import-window">
    <!-- Source Mode Switch -->
    <div class="imp-mode-bar">
      <button
        type="button"
        class="imp-mode-btn"
        :class="{ active: sourceMode === 'pathbuilder' }"
        data-testid="pf2e-imp-mode-pb"
        @click="sourceMode = 'pathbuilder'"
      >
        <DuiIcon name="upload" :size="15" />
        {{ t('pf2e.tools.importer.modePathbuilder') }}
      </button>
      <button
        type="button"
        class="imp-mode-btn"
        :class="{ active: sourceMode === 'foundry' }"
        data-testid="pf2e-imp-mode-foundry"
        @click="sourceMode = 'foundry'"
      >
        <DuiIcon name="file-text" :size="15" />
        {{ t('pf2e.tools.importer.modeFoundry') }}
      </button>
    </div>

    <!-- Pathbuilder ID Fetch Bar -->
    <div v-if="sourceMode === 'pathbuilder'" class="imp-id-row">
      <DuiTextField
        v-model="pathbuilderId"
        :label="t('pf2e.tools.importer.pathbuilderIdLabel')"
        :placeholder="PB_ID_PLACEHOLDER"
        size="sm"
        data-testid="pf2e-imp-pb-id"
      />
      <DuiButton
        variant="secondary"
        size="sm"
        icon="globe"
        :loading="fetching"
        data-testid="pf2e-imp-pb-fetch"
        @click="fetchPathbuilderById"
      >
        {{ t('pf2e.tools.importer.fetchByIdBtn') }}
      </DuiButton>
    </div>
    <p v-if="fetchError" class="imp-error">{{ fetchError }}</p>

    <!-- File Upload + JSON Paste Area -->
    <div class="imp-json-head">
      <span class="imp-label">{{ t('pf2e.tools.importer.jsonLabel') }}</span>
      <div class="imp-json-actions">
        <input
          ref="fileInputRef"
          type="file"
          accept=".json,application/json"
          class="imp-file-hidden"
          @change="handleFileSelected"
        />
        <DuiButton variant="secondary" size="sm" icon="upload" @click="triggerFilePick">
          {{ t('pf2e.tools.importer.uploadFileBtn') }}
        </DuiButton>
        <DuiButton
          v-if="rawJson.trim()"
          variant="ghost"
          size="sm"
          icon="x"
          @click="rawJson = ''"
        >
          {{ t('pf2e.tools.importer.clearBtn') }}
        </DuiButton>
      </div>
    </div>

    <textarea
      v-model="rawJson"
      class="imp-textarea"
      :placeholder="JSON_PLACEHOLDER"
      rows="7"
      data-testid="pf2e-imp-json"
    />

    <!-- Error / Live Preview Card -->
    <div v-if="parsedState.error" class="imp-error-card" data-testid="pf2e-imp-error">
      <DuiIcon name="circle-alert" :size="15" />
      <span>{{ parsedState.error }}</span>
    </div>

    <div v-else-if="previewSummary" class="imp-preview" data-testid="pf2e-imp-preview">
      <div class="imp-preview-head">
        <div class="imp-preview-title">
          <strong>{{ previewSummary.name }}</strong>
          <DuiBadge tone="accent" size="sm">{{ previewSummary.type }}</DuiBadge>
          <DuiBadge tone="neutral" size="sm">
            {{ t('pf2e.common.lv') }} {{ previewSummary.level }}
          </DuiBadge>
        </div>
        <DuiIcon name="check" :size="16" />
      </div>

      <div class="imp-stats-grid">
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statHp') }}</span>
          <span class="imp-stat-v">{{ previewSummary.hpMax }}</span>
        </div>
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statAc') }}</span>
          <span class="imp-stat-v">{{ previewSummary.ac }}</span>
        </div>
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statFeats') }}</span>
          <span class="imp-stat-v">{{ previewSummary.feats }}</span>
        </div>
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statSpells') }}</span>
          <span class="imp-stat-v">{{ previewSummary.spells }}</span>
        </div>
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statItems') }}</span>
          <span class="imp-stat-v">{{ previewSummary.equipment }}</span>
        </div>
        <div class="imp-stat">
          <span class="imp-stat-k">{{ t('pf2e.tools.importer.statRules') }}</span>
          <span class="imp-stat-v">{{ previewSummary.rules }}</span>
        </div>
      </div>

      <ul v-if="previewSummary.warnings.length > 0" class="imp-warnings">
        <li v-for="(w, idx) in previewSummary.warnings" :key="idx">{{ w }}</li>
      </ul>
    </div>

    <p v-else class="imp-hint">
      {{
        sourceMode === 'pathbuilder'
          ? t('pf2e.tools.importer.pathbuilderHint')
          : t('pf2e.tools.importer.foundryHint')
      }}
    </p>

    <!-- Footer -->
    <div class="imp-footer">
      <DuiSwitch
        v-if="ctx.isGm"
        v-model="spawnOnScene"
        :label="t('pf2e.tools.importer.spawnTokenToggle')"
      />
      <div class="imp-footer-btns">
        <DuiButton variant="ghost" size="sm" @click="ctx.close()">
          {{ t('pf2e.tools.common.cancel') }}
        </DuiButton>
        <DuiButton
          variant="primary"
          size="sm"
          icon="download"
          :disabled="!parsedState.result"
          data-testid="pf2e-imp-confirm"
          @click="confirmImport"
        >
          {{ t('pf2e.tools.importer.importBtn') }}
        </DuiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pf2e-imp {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%;
  min-height: 0;
  padding: 12px;
  background: var(--dui-bg);
  color: var(--dui-text);
  overflow-y: auto;
}

.imp-mode-bar {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.imp-mode-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
  font-weight: 600;
  cursor: pointer;
}

.imp-mode-btn.active {
  background: var(--dui-accent-soft);
  color: var(--dui-accent);
  border-color: var(--dui-accent);
}

.imp-id-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  align-items: end;
}

.imp-json-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.imp-label {
  font-size: var(--dui-text-xs);
  font-weight: 600;
  color: var(--dui-text-muted);
}

.imp-json-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.imp-file-hidden {
  display: none;
}

.imp-textarea {
  width: 100%;
  min-height: 130px;
  resize: vertical;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-border);
  background: var(--dui-panel);
  color: var(--dui-text);
  font-family: var(--dui-font-mono);
  font-size: 12px;
}

.imp-error,
.imp-error-card {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 8px 10px;
  border-radius: var(--dui-radius-sm);
  border: 1px solid var(--dui-danger);
  background: var(--dui-panel);
  color: var(--dui-danger);
  font-size: var(--dui-text-xs);
}

.imp-preview {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--dui-radius-md);
  border: 1px solid var(--dui-border-brass);
  background: var(--dui-panel);
}

.imp-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--dui-success);
}

.imp-preview-title {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
}

.imp-stats-grid {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}

.imp-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 4px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-bg);
  border: 1px solid var(--dui-border);
}

.imp-stat-k {
  font-size: 10px;
  color: var(--dui-text-muted);
}

.imp-stat-v {
  font-size: var(--dui-text-sm);
  font-weight: 700;
  color: var(--dui-accent);
}

.imp-warnings {
  margin: 0;
  padding-left: 18px;
  font-size: 11px;
  color: var(--dui-warning);
}

.imp-hint {
  margin: 0;
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.imp-footer {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dui-border);
}

.imp-footer-btns {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}
</style>
