<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import type { PerformanceProfile } from '@delve/shared';
import {
  DuiBadge,
  DuiButton,
  DuiDivider,
  DuiField,
  DuiIcon,
  DuiNumberField,
  DuiProgressBar,
  DuiSegmented,
  DuiSelect,
  DuiSlider,
  DuiSwitch,
  DuiTextField,
  pushToast,
  useI18n,
  usePreferences,
  type SelectOption,
  type ThemePreference,
} from '@delve/ui';
import type { DesktopLanAdapter } from '../../desktop/lanServer';
import type { DesktopRuntime } from '../../desktop/runtime';
import { checkDesktopUpdate, type DesktopUpdate } from '../../desktop/updater';
import type { AppPreferencesController } from '../../state/appPreferences';
import {
  BUILT_IN_SIGNALING_URL,
  checkSignalingServer,
  effectiveSignalingUrl,
  type SignalingHealth,
} from '../../state/networkConfig';

const props = withDefaults(
  defineProps<{
    appPrefs: AppPreferencesController;
    desktop: DesktopRuntime | null;
    appVersion: string;
    /** Inside the in-game Settings window: no page header, developer tools live on their own tab. */
    embedded?: boolean;
  }>(),
  { embedded: false },
);

const emit = defineEmits<{
  launchDemo: [kind: 'tavern' | 'citadel8k'];
}>();

const { t } = useI18n();
const uiPrefs = usePreferences();

const adapters = shallowRef<DesktopLanAdapter[]>([]);
const customDataDir = ref(props.desktop?.info.dataDir ?? '');
const checkingUpdate = ref(false);
const updateChecked = ref(false);
const availableUpdate = shallowRef<DesktopUpdate | null>(null);
const updateProgress = ref<number | null>(null);

onMounted(async () => {
  if (props.desktop) {
    adapters.value = await props.desktop.lan.listAdapters().catch(() => []);
  }
});

const languageOptions = computed(() => [
  { value: 'ru', label: t('ui.language.ru') },
  { value: 'en', label: t('ui.language.en') },
]);

const themeOptions = computed(() => [
  { value: 'dark' as ThemePreference, label: t('app.settings.themeDark'), icon: 'moon' },
  { value: 'light' as ThemePreference, label: t('app.settings.themeLight'), icon: 'sun' },
  { value: 'system' as ThemePreference, label: t('app.settings.themeSystem'), icon: 'monitor' },
]);

const motionOptions = computed(() => [
  { value: 'system', label: t('app.settings.motionSystem') },
  { value: 'on', label: t('app.settings.motionOn') },
  { value: 'off', label: t('app.settings.motionOff') },
]);

const performanceOptions = computed(() => [
  { value: 'ultra' as PerformanceProfile, label: t('app.settings.performanceUltra') },
  { value: 'balanced' as PerformanceProfile, label: t('app.settings.performanceBalanced') },
  { value: 'eco' as PerformanceProfile, label: t('app.settings.performanceEco') },
]);

const adapterOptions = computed<SelectOption<string>[]>(() => [
  { value: '', label: t('app.settings.lanAdapterAll') },
  ...adapters.value.map((a) => ({
    value: a.ip,
    label: `${a.ip} (${a.name})`,
  })),
]);

const scalePct = computed({
  get: () => Math.round(uiPrefs.state.scale * 100),
  set: (v: number) => {
    uiPrefs.state.scale = v / 100;
  },
});

const performanceProfile = computed<PerformanceProfile>({
  get: () => props.appPrefs.state.performanceProfile,
  set: (v) => props.appPrefs.patch({ performanceProfile: v }),
});

const lanPort = computed<number>({
  get: () => props.appPrefs.state.lanPort,
  set: (v) => props.appPrefs.patch({ lanPort: v }),
});

const lanAdapter = computed<string>({
  get: () => props.appPrefs.state.lanAdapter,
  set: (v) => props.appPrefs.patch({ lanAdapter: v }),
});

const signalingDraft = ref(props.appPrefs.state.signalingServer);
const signalingCheck = shallowRef<SignalingHealth | null>(null);
const signalingChecking = ref(false);
const builtInHost = BUILT_IN_SIGNALING_URL.replace(/^wss?:\/\//, '');

function saveSignaling(): void {
  const next = signalingDraft.value.trim();
  if (next !== props.appPrefs.state.signalingServer) {
    props.appPrefs.patch({ signalingServer: next });
    signalingCheck.value = null;
  }
}

function resetSignaling(): void {
  signalingDraft.value = '';
  saveSignaling();
}

async function testSignaling(): Promise<void> {
  saveSignaling();
  const base = effectiveSignalingUrl(props.appPrefs.state.signalingServer);
  if (!base) return;
  signalingChecking.value = true;
  try {
    signalingCheck.value = await checkSignalingServer(base);
  } finally {
    signalingChecking.value = false;
  }
}

const developerMode = computed<boolean>({
  get: () => props.appPrefs.state.developerMode,
  set: (v) => props.appPrefs.patch({ developerMode: v }),
});

async function openDataDir(): Promise<void> {
  if (!props.desktop) return;
  try {
    await props.desktop.openDataDir();
  } catch (err) {
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  }
}

async function applyDataDir(path: string | null): Promise<void> {
  if (!props.desktop) return;
  try {
    const saved = await props.desktop.setDataDir(path);
    customDataDir.value = saved;
    pushToast({ tone: 'success', title: t('app.settings.dataDirSaved') });
  } catch (err) {
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  }
}

async function handleCheckUpdate(): Promise<void> {
  if (!props.desktop) return;
  checkingUpdate.value = true;
  updateChecked.value = false;
  try {
    availableUpdate.value = await checkDesktopUpdate();
    updateChecked.value = true;
  } catch (err) {
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  } finally {
    checkingUpdate.value = false;
  }
}

async function handleInstallUpdate(): Promise<void> {
  const upd = availableUpdate.value;
  if (!upd) return;
  updateProgress.value = 0;
  try {
    await upd.install((pct) => {
      updateProgress.value = pct;
    });
  } catch (err) {
    updateProgress.value = null;
    pushToast({ tone: 'danger', title: err instanceof Error ? err.message : String(err) });
  }
}

function openGallery(): void {
  const url = new URL(window.location.href);
  url.searchParams.set('ui', 'gallery');
  window.open(url.toString(), '_blank', 'noopener');
}
</script>

<template>
  <section class="section" :class="{ embedded }">
    <header v-if="!embedded" class="section-head">
      <h1 class="dui-title-lg section-title">{{ t('app.settings.title') }}</h1>
      <p class="section-sub">{{ t('app.settings.subtitle') }}</p>
    </header>

    <!-- Appearance & Language -->
    <div class="group-card">
      <h2 class="group-title">
        <DuiIcon name="palette" :size="18" />
        <span>{{ t('app.settings.appearanceHeading') }}</span>
      </h2>

      <DuiField :label="t('app.settings.language')" inline>
        <DuiSegmented
          v-model="uiPrefs.state.locale"
          :options="languageOptions"
          :label="t('app.settings.language')"
        />
      </DuiField>

      <DuiField :label="t('app.settings.theme')" inline>
        <DuiSegmented
          v-model="uiPrefs.state.theme"
          :options="themeOptions"
          :label="t('app.settings.theme')"
        />
      </DuiField>

      <DuiField :label="t('app.settings.scale')" inline>
        <div class="slider-wrap">
          <DuiSlider
            v-model="scalePct"
            :min="80"
            :max="150"
            :step="5"
            :format="(v: number) => `${v}%`"
          />
        </div>
      </DuiField>

      <DuiField :label="t('app.settings.reduceMotion')" inline>
        <DuiSegmented
          v-model="uiPrefs.state.reduceMotion"
          :options="motionOptions"
          :label="t('app.settings.reduceMotion')"
        />
      </DuiField>
    </div>

    <!-- Performance -->
    <div class="group-card">
      <h2 class="group-title">
        <DuiIcon name="zap" :size="18" />
        <span>{{ t('app.settings.performanceHeading') }}</span>
      </h2>

      <DuiField
        :label="t('app.settings.performanceLabel')"
        :hint="t('app.settings.performanceHint')"
        inline
      >
        <DuiSegmented
          v-model="performanceProfile"
          :options="performanceOptions"
          :label="t('app.settings.performanceLabel')"
        />
      </DuiField>
    </div>

    <!-- Storage & LAN -->
    <div class="group-card">
      <h2 class="group-title">
        <DuiIcon name="hard-drive" :size="18" />
        <span>{{ t('app.settings.storageHeading') }}</span>
      </h2>

      <template v-if="desktop">
        <DuiField :label="t('app.settings.dataDirLabel')" inline>
          <div class="dir-row">
            <DuiTextField
              v-model="customDataDir"
              :placeholder="t('app.settings.customDataDirPlaceholder')"
            />
            <DuiButton variant="secondary" icon="folder-open" @click="openDataDir">
              {{ t('app.settings.openDataDir') }}
            </DuiButton>
          </div>
          <div class="dir-actions">
            <DuiButton variant="secondary" size="sm" @click="applyDataDir(customDataDir)">
              {{ t('app.settings.applyDataDir') }}
            </DuiButton>
            <DuiButton variant="ghost" size="sm" @click="applyDataDir(null)">
              {{ t('app.settings.resetDataDir') }}
            </DuiButton>
          </div>
        </DuiField>

        <DuiDivider />

        <DuiField
          :label="t('app.settings.lanPortLabel')"
          :hint="t('app.settings.lanPortHint')"
          inline
        >
          <div class="port-wrap">
            <DuiNumberField v-model="lanPort" :min="1024" :max="65535" :step="1" />
          </div>
        </DuiField>

        <DuiField :label="t('app.settings.lanAdapterLabel')" inline>
          <DuiSelect v-model="lanAdapter" :options="adapterOptions" />
        </DuiField>
      </template>

      <p v-else class="note">{{ t('app.settings.desktopOnlyNote') }}</p>
    </div>

    <!-- Internet play -->
    <div class="group-card" data-testid="settings-internet">
      <h2 class="group-title">
        <DuiIcon name="globe" :size="18" />
        <span>{{ t('app.settings.internetHeading') }}</span>
      </h2>
      <DuiField :label="t('app.settings.signalingLabel')" :hint="t('app.settings.signalingHint')">
        <div class="dir-row">
          <DuiTextField
            v-model="signalingDraft"
            type="url"
            :placeholder="builtInHost || t('app.invite.signalingUrlPlaceholder')"
            data-testid="settings-signaling"
            @focusout="saveSignaling"
            @enter="saveSignaling"
          />
          <DuiButton
            variant="secondary"
            icon="refresh-cw"
            :loading="signalingChecking"
            :disabled="!signalingDraft.trim() && !builtInHost"
            @click="testSignaling"
          >
            {{ t('app.settings.signalingCheck') }}
          </DuiButton>
        </div>
        <div class="dir-actions">
          <span class="note">
            {{
              builtInHost
                ? t('app.settings.signalingBuiltIn', { host: builtInHost })
                : t('app.settings.signalingNone')
            }}
          </span>
          <DuiButton
            v-if="appPrefs.state.signalingServer"
            variant="ghost"
            size="sm"
            @click="resetSignaling"
          >
            {{ t('app.settings.signalingReset') }}
          </DuiButton>
        </div>
        <p
          v-if="signalingCheck"
          class="check-result"
          :class="{ ok: signalingCheck.ok }"
          role="status"
          data-testid="settings-signaling-result"
        >
          <DuiIcon :name="signalingCheck.ok ? 'circle-check' : 'circle-alert'" :size="14" />
          <span>
            {{
              signalingCheck.ok
                ? signalingCheck.turnConfigured
                  ? t('app.settings.signalingOkTurn', { ms: signalingCheck.latencyMs })
                  : t('app.settings.signalingOk', { ms: signalingCheck.latencyMs })
                : t('app.settings.signalingFail', { error: signalingCheck.error ?? '' })
            }}
          </span>
        </p>
      </DuiField>
    </div>

    <!-- Updates (desktop) -->
    <div v-if="desktop" class="group-card">
      <h2 class="group-title">
        <DuiIcon name="refresh-cw" :size="18" />
        <span>{{ t('app.settings.updatesHeading') }}</span>
      </h2>

      <div class="update-row">
        <span class="version-label">
          {{ t('app.settings.currentVersion', { version: appVersion }) }}
        </span>
        <DuiBadge v-if="updateChecked && !availableUpdate" tone="success" size="sm">
          {{ t('app.settings.upToDate') }}
        </DuiBadge>
        <DuiBadge v-if="availableUpdate" tone="accent" size="sm">
          {{ t('app.settings.updateAvailable', { version: availableUpdate.version }) }}
        </DuiBadge>
        <div class="update-actions">
          <DuiButton
            variant="secondary"
            size="sm"
            icon="refresh-cw"
            :loading="checkingUpdate"
            @click="handleCheckUpdate"
          >
            {{
              checkingUpdate ? t('app.settings.checkingUpdates') : t('app.settings.checkUpdates')
            }}
          </DuiButton>
          <DuiButton
            v-if="availableUpdate"
            variant="primary"
            size="sm"
            icon="download"
            :disabled="updateProgress !== null"
            @click="handleInstallUpdate"
          >
            {{
              updateProgress === null
                ? t('app.settings.installUpdate')
                : t('app.settings.downloadingUpdate', { pct: updateProgress })
            }}
          </DuiButton>
        </div>
      </div>
      <DuiProgressBar v-if="updateProgress !== null" :value="updateProgress" :max="100" />
    </div>

    <!-- Developer Tools (Technical demos moved out of main app chrome) -->
    <div v-if="!embedded" class="group-card">
      <h2 class="group-title">
        <DuiIcon name="bug" :size="18" />
        <span>{{ t('app.settings.developerHeading') }}</span>
      </h2>

      <DuiSwitch
        v-model="developerMode"
        :label="t('app.settings.developerMode')"
        :description="t('app.settings.developerModeHint')"
      />

      <div v-if="developerMode" class="dev-actions">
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
    </div>
  </section>
</template>

<style scoped>
.section {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-5);
  max-width: 56rem;
}

.section.embedded {
  gap: var(--dui-space-4);
  max-width: none;
}

.section-title {
  margin: 0 0 var(--dui-space-1);
}

.section-sub {
  margin: 0;
  color: var(--dui-text-secondary);
}

.group-card {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-4);
  padding: var(--dui-space-5);
  border-radius: var(--dui-radius-lg);
  background: var(--dui-panel);
  border: 1px solid var(--dui-border);
}

.group-title {
  margin: 0;
  display: flex;
  align-items: center;
  gap: var(--dui-space-2);
  font-size: var(--dui-text-lg);
  font-weight: var(--dui-weight-semibold);
  color: var(--dui-text);
}

.slider-wrap {
  max-width: 18rem;
}

.dir-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--dui-space-2);
}

.dir-actions {
  display: flex;
  gap: var(--dui-space-2);
  margin-top: var(--dui-space-2);
}

.port-wrap {
  max-width: 10rem;
}

.check-result {
  margin: var(--dui-space-2) 0 0;
  display: flex;
  align-items: center;
  gap: var(--dui-space-1-5);
  font-size: var(--dui-text-sm);
  color: var(--dui-danger);
}

.check-result.ok {
  color: var(--dui-success);
}

.note {
  margin: 0;
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.update-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--dui-space-3);
}

.version-label {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-secondary);
}

.update-actions {
  display: flex;
  gap: var(--dui-space-2);
  margin-left: auto;
}

.dev-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-2);
  padding-top: var(--dui-space-2);
  border-top: 1px solid var(--dui-divider);
}
</style>
