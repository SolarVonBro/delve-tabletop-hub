<script setup lang="ts">
import { computed } from 'vue';
import { DuiButton, DuiIcon, DuiSwitch, useI18n } from '@delve/ui';
import type { AppPreferencesController } from '../../state/appPreferences';
import type { GameSettingsHost } from './settingsHost';

const props = defineProps<{
  host: GameSettingsHost;
  appPrefs: AppPreferencesController;
}>();

const emit = defineEmits<{
  launchDemo: [kind: 'tavern' | 'citadel8k'];
}>();

const { t, n, d } = useI18n();

const developerMode = computed<boolean>({
  get: () => props.appPrefs.state.developerMode,
  set: (v) => props.appPrefs.patch({ developerMode: v }),
});

function mib(bytes: number): string {
  return n(bytes / (1024 * 1024), { maximumFractionDigits: 1 });
}

const metrics = computed(() => {
  const m = props.host.diagnostics;
  if (!m) return [];
  return [
    {
      key: 'fps',
      label: t('settings.developer.fps'),
      value: n(m.fps, { maximumFractionDigits: 1 }),
    },
    {
      key: 'idle',
      label: t('settings.developer.idle'),
      value: m.isIdle ? t('settings.developer.idleYes') : t('settings.developer.idleNo'),
    },
    {
      key: 'frame',
      label: t('settings.developer.frameMs'),
      value: n(m.lastFrameDurationMs, { maximumFractionDigits: 2 }),
    },
    { key: 'leases', label: t('settings.developer.animations'), value: n(m.activeLeases) },
    { key: 'renderer', label: t('settings.developer.renderer'), value: m.rendererType },
    { key: 'profile', label: t('settings.developer.profile'), value: m.profile },
    { key: 'draw', label: t('settings.developer.drawCalls'), value: n(m.drawCalls) },
    { key: 'tokens', label: t('settings.developer.tokens'), value: n(m.tokenCount) },
    {
      key: 'tiles',
      label: t('settings.developer.tiles'),
      value: `${n(m.visibleTiles)} / ${n(m.cachedTiles)}`,
    },
    {
      key: 'vram',
      label: t('settings.developer.vram'),
      value: `${mib(m.vramBytes)} / ${mib(m.vramBudgetBytes)}`,
    },
  ];
});

function openGallery(): void {
  const url = new URL(window.location.href);
  url.searchParams.set('ui', 'gallery');
  window.open(url.toString(), '_blank', 'noopener');
}
</script>

<template>
  <div class="dev-panel">
    <DuiSwitch
      v-model="developerMode"
      :label="t('app.settings.developerMode')"
      :description="t('app.settings.developerModeHint')"
    />

    <section class="card">
      <h3 class="card-title">
        <DuiIcon name="zap" :size="16" />
        <span>{{ t('settings.developer.metricsHeading') }}</span>
      </h3>
      <p class="hint">{{ t('settings.developer.metricsHint') }}</p>
      <dl v-if="metrics.length > 0" class="metrics" data-testid="dev-metrics">
        <div v-for="m in metrics" :key="m.key" class="metric">
          <dt>{{ m.label }}</dt>
          <dd>{{ m.value }}</dd>
        </div>
      </dl>
      <p v-else class="hint">{{ t('settings.developer.noMetrics') }}</p>
    </section>

    <section class="card">
      <h3 class="card-title">
        <DuiIcon name="bug" :size="16" />
        <span>{{ t('settings.developer.errorsHeading') }}</span>
      </h3>
      <ul v-if="host.pluginErrors.length > 0" class="errors">
        <li v-for="(e, i) in host.pluginErrors" :key="i" class="error">
          <span class="err-meta">{{
            `${d(e.timestamp, { timeStyle: 'medium' })} · ${e.pluginId} · ${e.phase}`
          }}</span>
          <code class="err-msg">{{ e.message }}</code>
        </li>
      </ul>
      <p v-else class="hint">{{ t('settings.developer.noErrors') }}</p>
    </section>

    <section v-if="developerMode && host.isGm" class="card">
      <h3 class="card-title">
        <DuiIcon name="layers" :size="16" />
        <span>{{ t('settings.developer.demosHeading') }}</span>
      </h3>
      <p class="hint">{{ t('settings.developer.demosHint') }}</p>
      <div class="dev-actions">
        <DuiButton
          variant="secondary"
          size="sm"
          icon="layers"
          @click="emit('launchDemo', 'tavern')"
        >
          {{ t('app.settings.openTavernDemo') }}
        </DuiButton>
        <DuiButton
          variant="secondary"
          size="sm"
          icon="castle"
          @click="emit('launchDemo', 'citadel8k')"
        >
          {{ t('app.settings.openCitadelDemo') }}
        </DuiButton>
        <DuiButton variant="ghost" size="sm" icon="external-link" @click="openGallery">
          {{ t('app.settings.openUiGallery') }}
        </DuiButton>
      </div>
    </section>
  </div>
</template>

<style scoped>
.dev-panel {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  padding: var(--dui-space-4);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-bg);
}

.card-title {
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  margin: 0;
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-semibold);
}

.hint {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--dui-space-2);
  margin: 0;
}

.metric {
  display: flex;
  flex-direction: column;
  padding: var(--dui-space-2);
  border-radius: var(--dui-radius-md);
  background: var(--dui-panel);
}

.metric dt {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-secondary);
}

.metric dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  font-weight: var(--dui-weight-semibold);
}

.errors {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 14rem;
  overflow: auto;
}

.error {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.err-meta {
  font-size: var(--dui-text-xs);
  color: var(--dui-text-muted);
}

.err-msg {
  font-size: var(--dui-text-xs);
  color: var(--dui-danger);
  white-space: pre-wrap;
  word-break: break-word;
}

.dev-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
}
</style>
