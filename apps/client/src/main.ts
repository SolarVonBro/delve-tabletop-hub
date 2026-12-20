import { createApp } from 'vue';
import App from './App.vue';
import './styles/tokens.css';
import { initDesktopRuntime } from './desktop/runtime';

async function boot(): Promise<void> {
  if (new URLSearchParams(window.location.search).get('perf') === 'stress') {
    // Load test (scripts/perf-harness.mjs): engine + 6-player session without the UI shell.
    const { runStressPage } = await import('./perf/stress');
    await runStressPage();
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
  createApp(App).mount('#app');
}

void boot();
