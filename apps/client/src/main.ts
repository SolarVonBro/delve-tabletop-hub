import '@delve/ui/styles.css';
import { createDelveUi, registerDelveFonts } from '@delve/ui';
import { createApp } from 'vue';
import App from './App.vue';
import { initDesktopRuntime } from './desktop/runtime';
import { appMessagesEn, appMessagesRu } from './i18n/appMessages';
import { phase17MessagesEn, phase17MessagesRu } from './i18n/phase17Messages';
import { phase18MessagesEn, phase18MessagesRu } from './i18n/phase18Messages';
import { phase19MessagesEn, phase19MessagesRu } from './i18n/phase19Messages';
import { phase20MessagesEn, phase20MessagesRu } from './i18n/phase20Messages';
import { phase21MessagesEn, phase21MessagesRu } from './i18n/phase21Messages';
import { phase22MessagesEn, phase22MessagesRu } from './i18n/phase22Messages';
import { hudMessagesEn, hudMessagesRu } from './i18n/hudMessages';
import { hudSidebarMessagesEn, hudSidebarMessagesRu } from './i18n/hudSidebarMessages';
import { itemMessagesEn, itemMessagesRu } from './i18n/itemMessages';
import { tradeMessagesEn, tradeMessagesRu } from './i18n/tradeMessages';
import { canvasToolMessagesEn, canvasToolMessagesRu } from './i18n/canvasToolMessages';
import { regionMessagesEn, regionMessagesRu } from './i18n/regionMessages';

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  if (params.get('perf') === 'stress') {
    // Load test (scripts/perf-harness.mjs): engine + 6-player session without the UI shell.
    const { runStressPage } = await import('./perf/stress');
    await runStressPage();
    return;
  }
  registerDelveFonts();
  if (params.get('ui') === 'gallery') {
    // Design-system showcase: every component in both themes and languages (phase 15).
    const { mountGallery } = await import('./gallery/mountGallery');
    mountGallery('#app');
    return;
  }
  // Desktop shell: native storage / LAN server are ready before the UI mounts (no-op in browsers).
  const desktop = await initDesktopRuntime().catch((err: unknown) => {
    console.error('Delve desktop runtime failed, falling back to browser mode', err);
    return null;
  });
  if (desktop?.info.selftest) {
    const { runDesktopSelftest } = await import('./desktop/selftest');
    await runDesktopSelftest(desktop);
    return;
  }
  const ui = createDelveUi();
  ui.i18n.registerMessages('ru', appMessagesRu);
  ui.i18n.registerMessages('en', appMessagesEn);
  ui.i18n.registerMessages('ru', phase17MessagesRu);
  ui.i18n.registerMessages('en', phase17MessagesEn);
  ui.i18n.registerMessages('ru', phase18MessagesRu);
  ui.i18n.registerMessages('en', phase18MessagesEn);
  ui.i18n.registerMessages('ru', phase19MessagesRu);
  ui.i18n.registerMessages('en', phase19MessagesEn);
  ui.i18n.registerMessages('ru', phase20MessagesRu);
  ui.i18n.registerMessages('en', phase20MessagesEn);
  ui.i18n.registerMessages('ru', phase21MessagesRu);
  ui.i18n.registerMessages('en', phase21MessagesEn);
  ui.i18n.registerMessages('ru', phase22MessagesRu);
  ui.i18n.registerMessages('en', phase22MessagesEn);
  ui.i18n.registerMessages('ru', hudMessagesRu);
  ui.i18n.registerMessages('en', hudMessagesEn);
  ui.i18n.registerMessages('ru', hudSidebarMessagesRu);
  ui.i18n.registerMessages('en', hudSidebarMessagesEn);
  ui.i18n.registerMessages('ru', itemMessagesRu);
  ui.i18n.registerMessages('en', itemMessagesEn);
  ui.i18n.registerMessages('ru', tradeMessagesRu);
  ui.i18n.registerMessages('ru', canvasToolMessagesRu);
  ui.i18n.registerMessages('ru', regionMessagesRu);
  ui.i18n.registerMessages('en', tradeMessagesEn);
  ui.i18n.registerMessages('en', canvasToolMessagesEn);
  ui.i18n.registerMessages('en', regionMessagesEn);
  createApp(App).use(ui).mount('#app');
}

void boot();
