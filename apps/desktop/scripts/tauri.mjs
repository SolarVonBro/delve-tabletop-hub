#!/usr/bin/env node
/**
 * Runs the Tauri CLI (or `cargo`) for the desktop app with a ready toolchain:
 * - Windows without Visual Studio: loads the portable MSVC from DELVE_MSVC_DIR (scripts/portable-msvc.py);
 * - puts CARGO_HOME/bin on PATH when rustup was installed without touching PATH;
 * - release builds without an updater signing key (TAURI_SIGNING_PRIVATE_KEY or DELVE_UPDATER_KEY_FILE)
 *   skip the signed update bundles instead of failing (CI signs with the key from repository secrets).
 *
 *   node scripts/tauri.mjs dev | build [--debug] | cargo test | <any tauri CLI args>
 */
/* global console */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appDir = resolve(here, '..');
const crateDir = join(appDir, 'src-tauri');
const env = { ...process.env };
const isWin = process.platform === 'win32';
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';

function onPath(exe) {
  return (env[pathKey] ?? '')
    .split(delimiter)
    .some((dir) => dir && existsSync(join(dir, isWin ? `${exe}.exe` : exe)));
}

function prependPath(dir) {
  env[pathKey] = `${dir}${delimiter}${env[pathKey] ?? ''}`;
}

if (env.CARGO_HOME && !onPath('cargo')) prependPath(join(env.CARGO_HOME, 'bin'));

if (isWin && !onPath('cl') && env.DELVE_MSVC_DIR) {
  const file = join(env.DELVE_MSVC_DIR, 'env.json');
  if (!existsSync(file)) {
    console.error(`DELVE_MSVC_DIR: ${file} not found — run scripts/portable-msvc.py first.`);
    process.exit(1);
  }
  const vars = JSON.parse(readFileSync(file, 'utf8'));
  for (const [k, v] of Object.entries(vars)) {
    if (k === 'PATH_PREPEND') prependPath(v);
    else env[k] = v;
  }
}

const args = process.argv.slice(2);
let command;
let commandArgs;
let cwd = appDir;
if (args[0] === 'cargo') {
  command = 'cargo';
  commandArgs = args.slice(1);
  cwd = crateDir;
} else {
  // Run the CLI's JS entry with this Node (no shell: argument quoting stays exact on Windows).
  const cliPkg = createRequire(join(appDir, 'package.json')).resolve(
    '@tauri-apps/cli/package.json',
  );
  command = process.execPath;
  commandArgs = [join(dirname(cliPkg), 'tauri.js'), ...args];
  if (args[0] === 'build') {
    if (!env.TAURI_SIGNING_PRIVATE_KEY && env.DELVE_UPDATER_KEY_FILE) {
      env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(env.DELVE_UPDATER_KEY_FILE, 'utf8').trim();
      env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= '';
    }
    if (!env.TAURI_SIGNING_PRIVATE_KEY) {
      console.warn('No updater signing key: building installers without signed update bundles.');
      commandArgs = [
        ...commandArgs,
        '--config',
        JSON.stringify({ bundle: { createUpdaterArtifacts: false } }),
      ];
    }
  }
}

const result = spawnSync(command, commandArgs, { cwd, env, stdio: 'inherit' });
process.exit(result.status ?? 1);
