#!/usr/bin/env node
/**
 * Fetches the `foundryvtt/pf2e` compendium packs (plus icons, English system strings and OGL/ORC
 * license texts) into `.cache/foundry-pf2e` AND the open community Russian translation module
 * `StompingRhino/pf2ru-translation` (Babele packs + `ru.json` + ORC/OGL licenses) into
 * `.cache/pf2ru-translation` with shallow sparse checkouts pinned for reproducible builds.
 *
 *   node scripts/fetch-foundry-pf2e.mjs [--ref <commit|branch|tag>] [--ru-ref <commit>] [--no-ru]
 *
 * Refs default to FOUNDRY_PF2E_REF / PF2E_RU_REF or the revisions last verified with the build.
 */
/* global process, console */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PF2E_REPO = 'https://github.com/foundryvtt/pf2e.git';
const PF2E_VERIFIED_REF = '13bf3f3af04188c80ea20c5c9dd070c9b8f07455';

const RU_REPO = 'https://github.com/StompingRhino/pf2ru-translation.git';
const RU_VERIFIED_REF = '7f37e34a98c87fa3556e4ddfd65627bcd5a99405';

function readArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] ?? null : null;
}

function syncSparseRepo({ label, repo, ref, dir, sparsePaths, checkPaths }) {
  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }).trim();

  const gitQuiet = (...args) =>
    execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, '.git'))) {
    git('init', '--quiet');
    git('remote', 'add', 'origin', repo);
  }
  try {
    if (
      gitQuiet('rev-parse', 'HEAD') === ref &&
      checkPaths.every((p) => fs.existsSync(path.join(dir, p)))
    ) {
      console.log(`[${label}] already at ${ref.slice(0, 10)}`);
      return;
    }
  } catch {
    // empty repository: fetch below
  }
  git('sparse-checkout', 'set', ...sparsePaths);
  git('fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', ref);
  git('checkout', '--quiet', '--force', 'FETCH_HEAD');
  console.log(
    `[${label}] ready at ${git('rev-parse', '--short=10', 'HEAD')} -> ${path.relative(ROOT, dir)}`,
  );
}

const pf2eRef = readArg('--ref') ?? process.env.FOUNDRY_PF2E_REF ?? PF2E_VERIFIED_REF;
syncSparseRepo({
  label: 'foundry-pf2e',
  repo: PF2E_REPO,
  ref: pf2eRef,
  dir: path.join(ROOT, '.cache', 'foundry-pf2e'),
  sparsePaths: ['packs/pf2e', 'static/licenses', 'static/icons', 'static/lang'],
  checkPaths: ['packs/pf2e', 'static/icons', 'static/lang/en.json'],
});

const skipRu = process.argv.includes('--no-ru') || process.env.PF2E_SKIP_RU_FETCH === '1';
if (!skipRu) {
  const ruRef = readArg('--ru-ref') ?? process.env.PF2E_RU_REF ?? RU_VERIFIED_REF;
  try {
    syncSparseRepo({
      label: 'pf2ru-translation',
      repo: RU_REPO,
      ref: ruRef,
      dir: path.join(ROOT, '.cache', 'pf2ru-translation'),
      sparsePaths: ['generated/data/community/pf2e/packs', 'generated/lang', 'licenses'],
      checkPaths: ['generated/data/community/pf2e/packs', 'generated/lang/ru.json'],
    });
  } catch (err) {
    console.warn(
      `[pf2ru-translation] optional RU dictionary fetch skipped (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}
