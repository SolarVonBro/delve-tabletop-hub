import type { Point } from '../math/index.js';

export const PROCEDURAL_EFFECT_TYPES = [
  'fire',
  'lightning',
  'ice',
  'slash',
  'pierce',
  'bludgeon',
  'arrow',
  'heal',
  'shield',
  'fear',
  'darkness',
  'necromancy',
] as const;

export type ProceduralEffectType = (typeof PROCEDURAL_EFFECT_TYPES)[number];

export type EffectTrajectoryMode = 'projectile' | 'beam' | 'burst' | 'cone' | 'impact';

export interface ProceduralEffectPalette {
  primary: number;
  secondary: number;
  core: number;
  defaultMode: EffectTrajectoryMode;
  defaultDurationMs: number;
  defaultRadiusPx: number;
}

export const EFFECT_PALETTES: Record<ProceduralEffectType, ProceduralEffectPalette> = {
  fire: {
    primary: 0xff6a28,
    secondary: 0xffb347,
    core: 0xfff0b3,
    defaultMode: 'projectile',
    defaultDurationMs: 520,
    defaultRadiusPx: 140,
  },
  lightning: {
    primary: 0x5cc8ff,
    secondary: 0xa6e1ff,
    core: 0xffffff,
    defaultMode: 'beam',
    defaultDurationMs: 380,
    defaultRadiusPx: 90,
  },
  ice: {
    primary: 0x70d6ff,
    secondary: 0xc2f0ff,
    core: 0xf4fbff,
    defaultMode: 'cone',
    defaultDurationMs: 500,
    defaultRadiusPx: 150,
  },
  slash: {
    primary: 0xe6e4e0,
    secondary: 0xc9b07a,
    core: 0xffffff,
    defaultMode: 'impact',
    defaultDurationMs: 280,
    defaultRadiusPx: 68,
  },
  pierce: {
    primary: 0xd9d9e0,
    secondary: 0xc9b07a,
    core: 0xffffff,
    defaultMode: 'beam',
    defaultDurationMs: 240,
    defaultRadiusPx: 55,
  },
  bludgeon: {
    primary: 0xd9a057,
    secondary: 0x8f6b3e,
    core: 0xf2dec0,
    defaultMode: 'burst',
    defaultDurationMs: 340,
    defaultRadiusPx: 75,
  },
  arrow: {
    primary: 0xc9b07a,
    secondary: 0x8a6d3b,
    core: 0xf5ecd6,
    defaultMode: 'projectile',
    defaultDurationMs: 320,
    defaultRadiusPx: 30,
  },
  heal: {
    primary: 0x52c77a,
    secondary: 0xc9b07a,
    core: 0xd9ffe5,
    defaultMode: 'impact',
    defaultDurationMs: 620,
    defaultRadiusPx: 72,
  },
  shield: {
    primary: 0x6ba8ff,
    secondary: 0xc9b07a,
    core: 0xe6f2ff,
    defaultMode: 'impact',
    defaultDurationMs: 580,
    defaultRadiusPx: 70,
  },
  fear: {
    primary: 0x9b5de5,
    secondary: 0x48227a,
    core: 0xe5ccff,
    defaultMode: 'burst',
    defaultDurationMs: 600,
    defaultRadiusPx: 140,
  },
  darkness: {
    primary: 0x2b1d3d,
    secondary: 0x6e44a3,
    core: 0x100b18,
    defaultMode: 'burst',
    defaultDurationMs: 650,
    defaultRadiusPx: 160,
  },
  necromancy: {
    primary: 0x52d681,
    secondary: 0x2c6e49,
    core: 0xd8ffd9,
    defaultMode: 'beam',
    defaultDurationMs: 560,
    defaultRadiusPx: 85,
  },
};

export interface EffectSpec {
  id: string;
  effect: ProceduralEffectType;
  mode: EffectTrajectoryMode;
  from: Point;
  to?: Point;
  radiusPx: number;
  coneAngleDeg: number;
  colorOverride?: number;
  assetUrl?: string;
  durationMs: number;
  delayMs: number;
  startedAt: number;
  seed: number;
  onComplete?: () => void;
}

export interface CustomEffectAssetEntry {
  key: string;
  url: string;
  format: 'webm' | 'webp' | 'png';
  fallbackEffect: ProceduralEffectType;
  mode?: EffectTrajectoryMode;
}

/**
 * Registry for optional user-supplied WebM/WebP effect packs (including JB2A path imports).
 * Falls back cleanly to zero-weight built-in procedural effects when an asset pack is not installed
 * or when running in low-spec `eco` profile.
 */
export class AssetEffectPackRegistry {
  private readonly entries = new Map<string, CustomEffectAssetEntry>();

  register(entry: CustomEffectAssetEntry): void {
    this.entries.set(entry.key.toLowerCase(), entry);
  }

  resolve(key: string): CustomEffectAssetEntry | null {
    return this.entries.get(key.toLowerCase()) ?? null;
  }

  list(): CustomEffectAssetEntry[] {
    return Array.from(this.entries.values());
  }

  /**
   * Imports a JB2A-compatible manifest mapping canonical keys (e.g. `jb2a.fireball.explosion.orange`)
   * to local/CDN `.webm`/`.webp` URLs with automatic procedural fallback inference.
   */
  importJb2aManifest(manifest: Record<string, string>): number {
    let imported = 0;
    for (const [key, url] of Object.entries(manifest)) {
      const lower = key.toLowerCase();
      const format: 'webm' | 'webp' | 'png' = url.endsWith('.webp')
        ? 'webp'
        : url.endsWith('.png')
          ? 'png'
          : 'webm';
      let fallbackEffect: ProceduralEffectType = 'fire';
      if (lower.includes('lightning') || lower.includes('electric')) fallbackEffect = 'lightning';
      else if (lower.includes('ice') || lower.includes('frost') || lower.includes('cold'))
        fallbackEffect = 'ice';
      else if (lower.includes('sword') || lower.includes('slash') || lower.includes('scimitar'))
        fallbackEffect = 'slash';
      else if (lower.includes('dagger') || lower.includes('spear') || lower.includes('pierce'))
        fallbackEffect = 'pierce';
      else if (lower.includes('hammer') || lower.includes('mace') || lower.includes('bludgeon'))
        fallbackEffect = 'bludgeon';
      else if (lower.includes('arrow') || lower.includes('bolt')) fallbackEffect = 'arrow';
      else if (lower.includes('heal') || lower.includes('cure')) fallbackEffect = 'heal';
      else if (lower.includes('shield') || lower.includes('ward')) fallbackEffect = 'shield';
      else if (lower.includes('fear') || lower.includes('psychic')) fallbackEffect = 'fear';
      else if (lower.includes('darkness') || lower.includes('shadow')) fallbackEffect = 'darkness';
      else if (lower.includes('necro') || lower.includes('toll')) fallbackEffect = 'necromancy';

      this.register({ key: lower, url, format, fallbackEffect });
      imported += 1;
    }
    return imported;
  }

  clear(): void {
    this.entries.clear();
  }
}
