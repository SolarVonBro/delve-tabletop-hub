#!/usr/bin/env node
/**
 * Runs the Delve sync integration tests against the Firebase emulators with the Delve site's real
 * `firestore.rules`. Start the emulators first, from the site repository:
 *
 *   npx firebase emulators:start --only firestore,auth --project demo-dezremon
 *
 * Rules are read from DELVE_RULES_PATH or ../dezremon-wiki/firestore.rules (next to this repository).
 * Ports: DELVE_FIRESTORE_PORT (8080) and DELVE_AUTH_PORT (9099) on 127.0.0.1.
 */
import { spawnSync } from 'node:child_process';
import process from 'node:process';

const result = spawnSync('npx vitest run packages/delve-sync/src/integration', {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, DELVE_EMULATOR: '1' },
});
process.exit(result.status ?? 1);
