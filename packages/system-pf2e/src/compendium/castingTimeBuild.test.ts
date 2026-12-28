import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../../../../scripts/build-pf2e-casting-times.mjs', import.meta.url),
);

function row(id: string): unknown[] {
  return [id, id, 'spell', id, '', 1, 'common', '', 0, 0, 1, '', 0, -1, 'ru=1|sc=spell'];
}

function spell(id: string, time?: string): Record<string, unknown> {
  return {
    id,
    slug: id,
    documentType: 'Item',
    category: 'spell',
    nameRu: '',
    nameEn: id,
    descRu: '',
    descEn: '',
    level: 1,
    rarity: 'common',
    traits: [],
    source: 'Test',
    rules: [],
    system: time === undefined ? {} : { time },
  };
}

function writeFixture(dir: string, indexRows: unknown[][], segmentEntries: unknown[]) {
  mkdirSync(join(dir, 'compendium'), { recursive: true });
  writeFileSync(
    join(dir, 'compendium.json'),
    JSON.stringify({
      format: 'delve-pf2e-compendium',
      schemaVersion: 3,
      version: 'fixture-v1',
      builtAt: '2026-01-01T00:00:00.000Z',
      counts: { spell: indexRows.length },
      sources: ['Test'],
      segments: [
        { file: 'compendium/spell-000.json', category: 'spell', count: indexRows.length, bytes: 0 },
      ],
      rows: indexRows,
    }),
    'utf8',
  );
  writeFileSync(
    join(dir, 'compendium', 'spell-000.json'),
    JSON.stringify({
      format: 'delve-pf2e-compendium-segment',
      schemaVersion: 3,
      entries: segmentEntries,
    }),
    'utf8',
  );
}

function runScript(cwd: string, dirArg: string) {
  return spawnSync(process.execPath, [SCRIPT, '--dir', dirArg], {
    cwd,
    encoding: 'utf8',
  });
}

describe('build-pf2e-casting-times standalone script', () => {
  it('writes a complete schema-2 sidecar in an isolated temp directory without a local cache', () => {
    const root = mkdtempSync(join(tmpdir(), 'delve-casting-times-'));
    try {
      const fixture = join(root, 'pack');
      writeFixture(
        fixture,
        [row('spell-a'), row('spell-b'), row('spell-c')],
        [spell('spell-a', '1'), spell('spell-b', '1 to 3'), spell('spell-c')],
      );
      const result = runScript(root, './pack');
      expect(result.status, result.stderr).toBe(0);
      const output = JSON.parse(readFileSync(join(fixture, 'casting-times.json'), 'utf8')) as {
        format: string;
        schemaVersion: number;
        sourceVersion: string;
        sourceEntries: number;
        values: string[];
        entries: Record<string, number>;
        absent: string[];
      };
      expect(output.format).toBe('delve-pf2e-casting-times');
      expect(output.schemaVersion).toBe(2);
      expect(output.sourceVersion).toBe('fixture-v1');
      expect(output.sourceEntries).toBe(3);
      expect(output.values).toEqual(['1', '1-to-3']);
      expect(output.entries).toEqual({ 'spell-a': 0, 'spell-b': 1 });
      expect(output.absent).toEqual(['spell-c']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('refuses to write a sidecar for duplicate source ids or missing segment data', () => {
    const root = mkdtempSync(join(tmpdir(), 'delve-casting-times-'));
    try {
      const duplicateIds = join(root, 'duplicate-ids');
      writeFixture(duplicateIds, [row('spell-a'), row('spell-a')], [spell('spell-a', '1')]);
      const duplicateIndex = runScript(root, './duplicate-ids');
      expect(duplicateIndex.status).toBe(1);
      expect(existsSync(join(duplicateIds, 'casting-times.json'))).toBe(false);

      const duplicateEntries = join(root, 'duplicate-entries');
      writeFixture(
        duplicateEntries,
        [row('spell-a')],
        [spell('spell-a', '1'), spell('spell-a', '2')],
      );
      const duplicateSegment = runScript(root, './duplicate-entries');
      expect(duplicateSegment.status).toBe(1);
      expect(existsSync(join(duplicateEntries, 'casting-times.json'))).toBe(false);

      const missingSegment = join(root, 'missing-segment');
      writeFixture(missingSegment, [row('spell-a')], [spell('spell-other', '1')]);
      const missing = runScript(root, './missing-segment');
      expect(missing.status).toBe(1);
      expect(existsSync(join(missingSegment, 'casting-times.json'))).toBe(false);

      const noCache = join(root, 'empty');
      mkdirSync(noCache, { recursive: true });
      const empty = runScript(root, './empty');
      expect(empty.status).toBe(1);
      expect(existsSync(join(noCache, 'casting-times.json'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
