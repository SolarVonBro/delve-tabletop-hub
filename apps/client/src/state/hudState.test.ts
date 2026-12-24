import { describe, expect, it } from 'vitest';
import { computeHealthEstimate } from '@delve/engine';
import { createDocument } from '@delve/shared';
import {
  AVATAR_RATIO,
  avatarFlags,
  avatarImageStyle,
  containAvatar,
  readAvatar,
  type AvatarData,
} from './avatar';
import {
  defaultHealthStatus,
  exportHealthStatus,
  healthStatusRows,
  healthStatusTiers,
  importHealthStatus,
  normalizeHealthEntries,
  parseHealthStatus,
} from './healthStatus';
import {
  HUD_SETTINGS,
  addFavorite,
  formatHudDistance,
  loadHudWorldData,
  readHudSettings,
  saveHudWorldData,
  tokenHudEnabled,
} from './hudSettings';

describe('Health Status', () => {
  const custom = healthStatusTiers({
    enabled: true,
    dead: 'Dead',
    full: 'Fine',
    entries: [
      { label: 'Critical', marker: 1 },
      { label: 'Hurt', marker: 40 },
      { label: 'Scratched', marker: 80 },
    ],
  });
  const label = (hp: number): string => computeHealthEstimate(hp, 1000, 'en', custom).label;

  it('picks the highest marker the HP percent reaches (pf2e-hud getEntryFromHealthData)', () => {
    expect(label(0)).toBe('Dead');
    expect(label(1)).toBe('Critical');
    expect(label(399)).toBe('Critical');
    expect(label(400)).toBe('Hurt');
    expect(label(799)).toBe('Hurt');
    expect(label(800)).toBe('Scratched');
    expect(label(999)).toBe('Scratched');
    expect(label(1000)).toBe('Fine');
  });

  it('gives the same labels as the built-in tiers by default', () => {
    for (const locale of ['ru', 'en'] as const) {
      const tiers = healthStatusTiers(defaultHealthStatus(locale));
      for (let hp = 0; hp <= 200; hp++) {
        expect(computeHealthEstimate(hp, 200, locale, tiers).label).toBe(
          computeHealthEstimate(hp, 200, locale).label,
        );
      }
    }
  });

  it('normalizes, exports and imports, and refuses data without a 1 % entry', () => {
    const entries = normalizeHealthEntries([
      { label: 'b', marker: 50 },
      { label: 'dup', marker: 50 },
      { label: 'a', marker: 1 },
      { label: 'x', marker: 100 },
    ]);
    expect(entries.map((e) => e.marker)).toEqual([1, 50]);
    const data = { ...defaultHealthStatus('en'), entries };
    expect(importHealthStatus(exportHealthStatus(data))).toEqual({
      dead: data.dead,
      full: data.full,
      entries,
    });
    expect(importHealthStatus('{"dead":"d","full":"f","entries":[{"label":"a","marker":30}]}')).toBeNull();
    expect(importHealthStatus('not json')).toBeNull();
    expect(parseHealthStatus({ entries: 'broken' }, 'ru')).toEqual(defaultHealthStatus('ru'));
  });

  it('keeps edited markers between their neighbours', () => {
    const rows = healthStatusRows([
      { label: 'a', marker: 1 },
      { label: 'b', marker: 50 },
      { label: 'c', marker: 51 },
    ]);
    expect(rows.map((r) => [r.marker, r.min, r.max, r.add])).toEqual([
      [51, 51, 99, 75],
      [50, 2, 50, null],
      [1, 1, 49, 25],
    ]);
  });
});

describe('avatar framing', () => {
  it('fits wide, tall and square images inside the frame, centred', () => {
    for (const ratio of [0.4, AVATAR_RATIO, 1, 2.5]) {
      const { scale, position } = containAvatar(ratio);
      const width = scale * ratio;
      expect(scale).toBeLessThanOrEqual(1 + 1e-9);
      expect(width).toBeLessThanOrEqual(AVATAR_RATIO + 1e-9);
      expect(scale * position.x * 2 + width).toBeCloseTo(AVATAR_RATIO);
      expect(scale * position.y * 2 + scale).toBeCloseTo(1);
    }
  });

  it('stores the avatar in actor flags without touching other flags', () => {
    const actor = createDocument('Actor', { name: 'A', type: 'npc', flags: { delve: { keep: 1 }, x: { y: 2 } } });
    const avatar: AvatarData = {
      src: 'a.png',
      scale: 2,
      position: { x: -0.1, y: 0.2 },
      color: { enabled: true, value: '#112233' },
    };
    const saved = { ...actor, flags: avatarFlags(actor, avatar) };
    expect(readAvatar(saved)).toEqual(avatar);
    expect(saved.flags.x).toEqual({ y: 2 });
    expect(avatarImageStyle(avatar, 1).height).toBe('200%');
    expect(avatarFlags(saved, null)).toEqual(actor.flags);
    expect(readAvatar({ ...actor, flags: { delve: { avatar: { src: 5 } } } })).toBeNull();
  });
});

describe('HUD settings', () => {
  it('uses the approved defaults and ignores invalid stored values', () => {
    const s = readHudSettings(() => undefined);
    expect(s).toMatchObject({
      tokenActivation: 'first',
      tokenMode: 'exploded',
      persistentSelection: 'manual',
      useModifiers: true,
      shiftEffect: false,
    });
    const bad = readHudSettings((k) => (k === 'hud.tooltipDelay' ? 99999 : 'nonsense'));
    expect(bad.tokenActivation).toBe('first');
    expect(bad.tooltipDelay).toBe(2000);
    expect(new Set(HUD_SETTINGS.map((d) => d.key)).size).toBe(HUD_SETTINGS.length);
  });

  it('turns the Token HUD off while the Persistent HUD follows the selection', () => {
    const base = readHudSettings(() => undefined);
    expect(tokenHudEnabled(base)).toBe(true);
    expect(tokenHudEnabled({ ...base, persistentSelection: 'select' })).toBe(false);
    expect(tokenHudEnabled({ ...base, persistentSelection: 'select', persistentDisplay: 'disabled' })).toBe(true);
    expect(tokenHudEnabled({ ...base, tokenActivation: 'disabled' })).toBe(false);
  });

  it('keeps persistent actor data per world', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    saveHudWorldData('w1', { savedActorId: 'a', savedTokenId: null, favorites: ['a'], journalId: 'j' }, storage);
    expect(loadHudWorldData('w1', storage).savedActorId).toBe('a');
    expect(loadHudWorldData('w2', storage)).toEqual({
      savedActorId: null,
      savedTokenId: null,
      favorites: [],
      journalId: null,
    });
    expect(addFavorite(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(addFavorite(['1', '2', '3', '4', '5', '6', '7', '8'], '9')).toHaveLength(8);
  });

  it('converts feet only', () => {
    expect(formatHudDistance(30, 'ft', 'idiot')).toEqual({ value: '30', unit: 'feet' });
    expect(formatHudDistance(30, 'фт', 'smart')).toEqual({ value: '9.0', unit: 'meter' });
    expect(formatHudDistance(30, 'ft', 'weird')).toEqual({ value: '6', unit: 'square' });
    expect(formatHudDistance(3, 'mi', 'smart')).toEqual({ value: '3', unit: null });
    expect(formatHudDistance(3, 'ft', 'never')).toBeNull();
  });
});
