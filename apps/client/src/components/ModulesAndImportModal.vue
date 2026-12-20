<script setup lang="ts">
import { DuiIcon } from '@delve/ui';
import { ref } from 'vue';
import type { InstalledPluginRecord, PluginErrorRecord } from '@delve/sdk';

export interface ImportSummaryReport {
  title: string;
  kind: 'uvtt' | 'foundry' | 'backup';
  details: string;
  durationMs: number;
  warnings: string[];
}

export interface ActiveSystemSummary {
  actorTypeCount: number;
  itemTypeCount: number;
  gridDistanceRule: string | null;
  settingsCount: number;
}

defineProps<{
  open: boolean;
  coreVersion: string;
  plugins: InstalledPluginRecord[];
  pluginErrors: PluginErrorRecord[];
  activeToolCount: number;
  systemSummary: ActiveSystemSummary;
  lastImportReport: ImportSummaryReport | null;
  statusMessage: string;
  errorMessage: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'togglePlugin', payload: { id: string; enable: boolean }): void;
  (e: 'uninstallPlugin', id: string): void;
  (e: 'installSamplePlugin'): void;
  (e: 'installZipPlugin', file: File): void;
  (e: 'importUvttFile', file: File): void;
  (e: 'importSampleUvtt'): void;
  (e: 'importFoundryFile', file: File): void;
  (e: 'exportWorldBackup'): void;
  (e: 'importWorldBackup', file: File): void;
}>();

const activeTab = ref<'modules' | 'import' | 'backup'>('modules');

function onPluginZipPicked(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit('installZipPlugin', file);
  input.value = '';
}

function onUvttFilePicked(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit('importUvttFile', file);
  input.value = '';
}

function onFoundryFilePicked(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit('importFoundryFile', file);
  input.value = '';
}

function onBackupZipPicked(ev: Event): void {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) emit('importWorldBackup', file);
  input.value = '';
}
</script>

<template>
  <div v-if="open" class="sdk-modal-backdrop" @click.self="emit('close')">
    <div class="sdk-modal" role="dialog" aria-modal="true" aria-label="Модули, Импорт и Бэкап">
      <header class="sdk-modal-header">
        <div>
          <h2>Модули, Импорт и Бэкап</h2>
          <p class="subtitle">
            Delve SDK v{{ coreVersion }} · Включение без перезапуска · Universal VTT & Foundry VTT
          </p>
        </div>
        <button class="close-btn" aria-label="Закрыть" @click="emit('close')">
          <DuiIcon name="x" :size="18" />
        </button>
      </header>

      <nav class="sdk-tabs">
        <button
          class="sdk-tab"
          :class="{ active: activeTab === 'modules' }"
          @click="activeTab = 'modules'"
        >
          Модули и Системы ({{ plugins.length }})
        </button>
        <button
          class="sdk-tab"
          :class="{ active: activeTab === 'import' }"
          @click="activeTab = 'import'"
        >
          Импорт (.dd2vtt / Foundry)
        </button>
        <button
          class="sdk-tab"
          :class="{ active: activeTab === 'backup' }"
          @click="activeTab = 'backup'"
        >
          Бэкап мира (ZIP)
        </button>
      </nav>

      <div v-if="errorMessage" class="alert alert-error">{{ errorMessage }}</div>
      <div v-if="statusMessage" class="alert alert-ok">{{ statusMessage }}</div>

      <!-- TAB 1: MODULES & GAME SYSTEMS -->
      <section v-if="activeTab === 'modules'" class="sdk-body">
        <div class="action-bar">
          <button class="btn primary" @click="emit('installSamplePlugin')">
            + Установить тестовый модуль
          </button>
          <label class="btn file-btn">
            Установить из .zip
            <input type="file" accept=".zip" @change="onPluginZipPicked" />
          </label>
          <span class="meta-pill">Активных инструментов SDK: {{ activeToolCount }}</span>
          <span v-if="systemSummary.actorTypeCount > 0" class="meta-pill">
            Система: {{ systemSummary.actorTypeCount }} акт. · {{ systemSummary.itemTypeCount }}
            предм.
            <template v-if="systemSummary.gridDistanceRule">
              · сетка {{ systemSummary.gridDistanceRule }}
            </template>
          </span>
        </div>

        <div v-if="pluginErrors.length > 0" class="error-isolation-box">
          <strong>Изоляция ошибок модулей ({{ pluginErrors.length }})</strong>
          <div
            v-for="err in pluginErrors.slice(-3)"
            :key="`${err.pluginId}-${err.timestamp}`"
            class="error-row"
          >
            <span>
              <code>{{ err.pluginId }}</code> ({{ err.phase }}): {{ err.message }}
            </span>
            <button
              class="btn small"
              @click="emit('togglePlugin', { id: err.pluginId, enable: false })"
            >
              Отключить модуль
            </button>
          </div>
        </div>

        <div v-if="plugins.length === 0" class="empty-state">
          Установленных модулей пока нет. Нажмите «+ Установить тестовый модуль» или загрузите
          локальный <code>.zip</code> с манифестом <code>plugin.json</code>.
        </div>

        <div v-else class="plugin-list">
          <article
            v-for="rec in plugins"
            :key="rec.manifest.id"
            class="plugin-card"
            :class="{ active: rec.active }"
          >
            <div class="plugin-info">
              <div class="plugin-title-row">
                <strong>{{ rec.manifest.name }}</strong>
                <span class="badge">{{ rec.manifest.kind }}</span>
                <span class="badge">v{{ rec.manifest.version }}</span>
                <span class="badge muted">{{ rec.source }}</span>
              </div>
              <p class="plugin-desc">
                {{ rec.manifest.description || 'Без описания' }}
              </p>
              <div class="plugin-meta">
                <span
                  >ID: <code>{{ rec.manifest.id }}</code></span
                >
                <span>Автор: {{ rec.manifest.author }}</span>
                <span v-if="rec.manifest.permissions.length > 0">
                  Права: {{ rec.manifest.permissions.join(', ') }}
                </span>
              </div>
              <div v-if="rec.lastError" class="plugin-error-inline">
                Ошибка ({{ rec.lastError.phase }}): {{ rec.lastError.message }}
              </div>
            </div>

            <div class="plugin-actions">
              <button
                class="btn"
                :class="{ primary: !rec.active }"
                @click="emit('togglePlugin', { id: rec.manifest.id, enable: !rec.active })"
              >
                {{ rec.active ? 'Выключить' : 'Включить' }}
              </button>
              <button class="btn danger" @click="emit('uninstallPlugin', rec.manifest.id)">
                Удалить
              </button>
            </div>
          </article>
        </div>
      </section>

      <!-- TAB 2: UNIVERSAL VTT & FOUNDRY IMPORTERS -->
      <section v-if="activeTab === 'import'" class="sdk-body">
        <div class="import-grid">
          <div class="import-card">
            <h3>Universal VTT (.dd2vtt / .uvtt)</h3>
            <p>
              Импорт карт из Dungeondraft, Dungeon Alchemist и Arkenforge в 1 клик: фон (SHA-256
              ассет), сетка, стены, террейн, двери/порталы, источники света и темнота.
            </p>
            <div class="card-actions">
              <label class="btn primary file-btn">
                Выбрать .dd2vtt / .uvtt
                <input type="file" accept=".dd2vtt,.uvtt,.json" @change="onUvttFilePicked" />
              </label>
              <button class="btn" @click="emit('importSampleUvtt')">
                Демо-импорт .dd2vtt (Подземелье)
              </button>
            </div>
          </div>

          <div class="import-card">
            <h3>Foundry VTT JSON (v10–v13)</h3>
            <p>
              Импорт сцен (включая <code>wall-height</code>, Levels, Regions и отрицательный свет),
              акторов, журналов (с изоляцией <code>&lt;section class="secret"&gt;</code>), таблиц
              бросков и плейлистов с конвертацией <code>@Compendium</code> → <code>@UUID</code>.
            </p>
            <div class="card-actions">
              <label class="btn primary file-btn">
                Импортировать JSON из Foundry
                <input type="file" accept=".json" @change="onFoundryFilePicked" />
              </label>
            </div>
          </div>
        </div>

        <div v-if="lastImportReport" class="report-card">
          <div class="report-header">
            <strong>{{ lastImportReport.title }}</strong>
            <span class="badge">{{ lastImportReport.durationMs }} мс</span>
          </div>
          <p class="report-details">{{ lastImportReport.details }}</p>
          <ul v-if="lastImportReport.warnings.length > 0" class="report-warnings">
            <li v-for="(w, idx) in lastImportReport.warnings" :key="idx">{{ w }}</li>
          </ul>
        </div>
      </section>

      <!-- TAB 3: PORTABLE WORLD BACKUP ZIP -->
      <section v-if="activeTab === 'backup'" class="sdk-body">
        <div class="import-card">
          <h3>Портативный бэкап мира (.delveworld.zip)</h3>
          <p>
            Полный экспорт документов мира (сцены, журналы, таблицы, колоды, макросы, плейлисты) и
            всех бинарных ассетов с проверкой контрольных сумм SHA-256 и CRC-32 в один переносимый
            ZIP-файл.
          </p>
          <div class="card-actions">
            <button class="btn primary" @click="emit('exportWorldBackup')">
              Скачать .delveworld.zip
            </button>
            <label class="btn file-btn">
              Восстановить из .delveworld.zip
              <input type="file" accept=".zip" @change="onBackupZipPicked" />
            </label>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.sdk-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 950;
  background: rgba(12, 12, 14, 0.72);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}

.sdk-modal {
  width: min(760px, 96vw);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  background: var(--delve-surface);
  border: 1px solid var(--delve-border);
  border-radius: 12px;
  color: var(--delve-text);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.55);
  overflow: hidden;
}

.sdk-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
}

.sdk-modal-header h2 {
  margin: 0;
  font-size: 1.05rem;
  color: var(--delve-accent);
}

.subtitle {
  margin: 0.2rem 0 0;
  font-size: 0.78rem;
  color: var(--delve-text-muted);
}

.close-btn {
  background: transparent;
  border: 1px solid var(--delve-border);
  color: var(--delve-text);
  border-radius: 6px;
  padding: 0.25rem 0.55rem;
  cursor: pointer;
}

.sdk-tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.55rem 1.25rem 0;
  border-bottom: 1px solid var(--delve-border);
  background: var(--delve-bg);
}

.sdk-tab {
  background: transparent;
  border: 1px solid transparent;
  border-bottom: none;
  color: var(--delve-text-muted);
  padding: 0.5rem 0.85rem;
  border-radius: 8px 8px 0 0;
  font-size: 0.82rem;
  cursor: pointer;
}

.sdk-tab.active {
  background: var(--delve-surface);
  border-color: var(--delve-border);
  color: var(--delve-accent);
  font-weight: 600;
}

.sdk-body {
  padding: 1rem 1.25rem 1.25rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.alert {
  margin: 0.75rem 1.25rem 0;
  padding: 0.55rem 0.85rem;
  border-radius: 8px;
  font-size: 0.8rem;
}

.alert-error {
  background: rgba(212, 82, 82, 0.16);
  border: 1px solid rgba(212, 82, 82, 0.5);
  color: #f4b2b2;
}

.alert-ok {
  background: rgba(112, 186, 128, 0.16);
  border: 1px solid rgba(112, 186, 128, 0.45);
  color: #c2ebd0;
}

.action-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.55rem;
}

.meta-pill {
  margin-left: auto;
  font-size: 0.75rem;
  color: var(--delve-text-muted);
  background: var(--delve-bg);
  border: 1px solid var(--delve-border);
  border-radius: 999px;
  padding: 0.25rem 0.65rem;
}

.btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.42rem 0.78rem;
  border-radius: 7px;
  border: 1px solid var(--delve-border);
  background: var(--delve-surface-elevated);
  color: var(--delve-text);
  font-size: 0.8rem;
  cursor: pointer;
}

.btn.primary {
  border-color: var(--delve-accent);
  background: rgba(201, 176, 122, 0.16);
  color: var(--delve-accent);
  font-weight: 600;
}

.btn.danger {
  border-color: rgba(212, 82, 82, 0.45);
  color: #e49494;
}

.btn.small {
  padding: 0.22rem 0.5rem;
  font-size: 0.74rem;
}

.file-btn {
  position: relative;
  overflow: hidden;
}

.file-btn input[type='file'] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.error-isolation-box {
  padding: 0.7rem 0.85rem;
  border-radius: 8px;
  border: 1px solid rgba(212, 82, 82, 0.45);
  background: rgba(212, 82, 82, 0.1);
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  font-size: 0.78rem;
}

.error-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.empty-state {
  padding: 1.5rem;
  border: 1px dashed var(--delve-border);
  border-radius: 10px;
  text-align: center;
  font-size: 0.84rem;
  color: var(--delve-text-muted);
}

.plugin-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.plugin-card {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.85rem;
  padding: 0.8rem 0.95rem;
  border-radius: 10px;
  border: 1px solid var(--delve-border);
  background: var(--delve-bg);
}

.plugin-card.active {
  border-color: var(--delve-accent);
  box-shadow: inset 0 0 0 1px rgba(201, 176, 122, 0.3);
}

.plugin-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.badge {
  font-size: 0.7rem;
  padding: 0.1rem 0.42rem;
  border-radius: 999px;
  background: rgba(201, 176, 122, 0.16);
  color: var(--delve-accent);
  border: 1px solid rgba(201, 176, 122, 0.35);
}

.badge.muted {
  background: var(--delve-surface-elevated);
  color: var(--delve-text-muted);
  border-color: var(--delve-border);
}

.plugin-desc {
  margin: 0.3rem 0;
  font-size: 0.8rem;
  color: var(--delve-text-muted);
}

.plugin-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  font-size: 0.73rem;
  color: var(--delve-text-muted);
}

.plugin-error-inline {
  margin-top: 0.35rem;
  font-size: 0.75rem;
  color: #f4b2b2;
}

.plugin-actions {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  flex-shrink: 0;
}

.import-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 0.85rem;
}

.import-card {
  padding: 0.95rem 1rem;
  border-radius: 10px;
  border: 1px solid var(--delve-border);
  background: var(--delve-bg);
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.import-card h3 {
  margin: 0;
  font-size: 0.9rem;
  color: var(--delve-accent);
}

.import-card p {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.45;
  color: var(--delve-text-muted);
}

.card-actions {
  margin-top: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding-top: 0.35rem;
}

.report-card {
  padding: 0.8rem 0.95rem;
  border-radius: 10px;
  border: 1px solid var(--delve-accent);
  background: rgba(201, 176, 122, 0.08);
}

.report-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}

.report-details {
  margin: 0.35rem 0 0;
  font-size: 0.8rem;
}

.report-warnings {
  margin: 0.45rem 0 0;
  padding-left: 1.15rem;
  font-size: 0.76rem;
  color: var(--delve-text-muted);
}
</style>
