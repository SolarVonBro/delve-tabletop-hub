import { describe, expect, it } from 'vitest';
import { promptChecks, promptDc } from './checkPrompt.js';

describe('request for a check', () => {
  it('counts the DC of every kind', () => {
    const dc = (value: Parameters<typeof promptDc>[0]['dc'], pwol = false) =>
      promptDc({ dc: value, adjustment: null }, pwol);
    expect(dc({ by: 'static', value: 17 })).toBe(17);
    expect(dc({ by: 'static', value: null })).toBeNull();
    expect(dc({ by: 'simple', rank: 3 })).toBe(30);
    expect(dc({ by: 'simple', rank: 3 }, true)).toBe(25);
    expect(dc({ by: 'level', level: 5 })).toBe(20);
    expect(dc({ by: 'level', level: 5 }, true)).toBe(15);
    expect(promptDc({ dc: { by: 'level', level: 5 }, adjustment: 'very-hard' })).toBe(25);
  });

  it('writes a link for every statistic', () => {
    const dc = { by: 'static', value: 20 } as const;
    expect(
      promptChecks({
        dc,
        adjustment: 'easy',
        checks: {
          kind: 'skills',
          types: ['perception'],
          lores: ['Dragon Hunting', 'sailing-lore'],
          actions: ['Seek'],
          traits: ['concentrate'],
          secret: true,
        },
      }),
    ).toEqual([
      '@Check[perception|dc:18|traits:concentrate,action:seek,secret]',
      '@Check[dragon-hunting-lore|dc:18|traits:concentrate,action:seek,secret]',
      '@Check[sailing-lore|dc:18|traits:concentrate,action:seek,secret]',
    ]);
    expect(
      promptChecks({ dc, adjustment: null, checks: { kind: 'saves', types: ['will'], basic: true } }),
    ).toEqual(['@Check[will|dc:20|basic]']);
    expect(promptChecks({ dc, adjustment: null, checks: { kind: 'saves', types: [], basic: true } })).toEqual([]);
  });
});
