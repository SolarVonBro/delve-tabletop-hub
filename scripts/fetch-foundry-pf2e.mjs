#!/usr/bin/env node
/**
 * Fetches the `foundryvtt/pf2e` compendium packs (and the OGL / ORC license texts) into
 * `.cache/foundry-pf2e` with a shallow sparse checkout, pinned for reproducible builds.
 *
 *   node scripts/fetch-foundry-pf2e.mjs [--ref <commit|branch|tag>]
 *
 * The ref defaults to FOUNDRY_PF2E_REF or the revision the compendium was last verified with.
 */
/* global process, console */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'https://github.com/foundryvtt/pf2e.git';
const VERIFIED_REF = '13bf3f3af04188c80ea20c5c9dd070c9b8f07455';

const argIdx = process.argv.indexOf('--ref');
const ref =
  (argIdx >= 0 ? process.argv[argIdx + 1] : null) ?? process.env.FOUNDRY_PF2E_REF ?? VERIFIED_REF;
const dir = path.join(ROOT, '.cache', 'foundry-pf2e');

const git = (...args) =>
  execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();

fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(path.join(dir, '.git'))) {
  git('init', '--quiet');
  git('remote', 'add', 'origin', REPO);
}
try {
  if (
    git('rev-parse', 'HEAD') === ref &&
    fs.existsSync(path.join(dir, 'packs', 'pf2e')) &&
    fs.existsSync(path.join(dir, 'static', 'icons'))
  ) {
    console.log(`[foundry-pf2e] already at ${ref.slice(0, 10)}`);
    process.exit(0);
  }
} catch {
  // empty repository: fetch below
}
git('sparse-checkout', 'set', 'packs/pf2e', 'static/licenses', 'static/icons');
git('fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', ref);
git('checkout', '--quiet', '--force', 'FETCH_HEAD');
console.log(
  `[foundry-pf2e] packs at ${git('rev-parse', '--short=10', 'HEAD')} -> ${path.relative(ROOT, dir)}`,
);
