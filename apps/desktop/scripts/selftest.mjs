#!/usr/bin/env node
/**
 * Builds the desktop app (debug, no installer) and runs its in-app self-test: the real webview against
 * the real Rust shell — SQLite storage contract, native tile slicing, FTS search on 15 000 documents and
 * a host ↔ player handshake over the LAN server (see apps/client/src/desktop/selftest.ts).
 *
 *   node scripts/selftest.mjs [--release] [--no-build]
 *
 * Uses a throwaway data folder; the user's worlds are never touched. Exit code 0 = all checks passed.
 */
/* global console, setTimeout, clearTimeout */
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const release = process.argv.includes('--release');
const profile = release ? 'release' : 'debug';

if (!process.argv.includes('--no-build')) {
  const args = ['scripts/tauri.mjs', 'build', '--no-bundle', ...(release ? [] : ['--debug'])];
  const built = spawnSync(process.execPath, args, { cwd: appDir, stdio: 'inherit' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const exe = join(
  appDir,
  'src-tauri',
  'target',
  profile,
  process.platform === 'win32' ? 'delve-tabletop-hub.exe' : 'delve-tabletop-hub',
);
if (!existsSync(exe)) {
  console.error(`Binary not found: ${exe}`);
  process.exit(1);
}

const reportPath = join(mkdtempSync(join(tmpdir(), 'delve-selftest-')), 'report.json');
const started = Date.now();
const child = spawn(exe, [], {
  env: { ...process.env, DELVE_SELFTEST: reportPath },
  stdio: 'inherit',
});
const timer = setTimeout(() => child.kill(), 180_000);
const code = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)));
clearTimeout(timer);

if (!existsSync(reportPath)) {
  console.error(`Self-test produced no report (exit ${code}).`);
  process.exit(1);
}
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
console.log(
  `\nDelve desktop self-test ${report.version ?? ''} (${report.platform ?? process.platform}), ${Date.now() - started} ms`,
);
for (const s of report.steps ?? []) {
  console.log(`${s.ok ? '✓' : '✗'} ${s.name} — ${s.ms} ms`);
  if (s.detail) console.log(`    ${JSON.stringify(s.detail)}`);
  if (s.error) console.log(`    ${s.error}`);
}
if (report.error) console.log(`✗ ${report.error}`);
process.exit(report.ok && code === 0 ? 0 : 1);
