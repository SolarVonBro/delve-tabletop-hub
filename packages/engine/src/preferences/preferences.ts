import { EventBus, type PerformanceProfile, type Unsubscribe } from '@delve/shared';

export type PreferredRenderer = 'webgpu' | 'webgl';
export type SoftShadowsMode = 'multi-pass' | 'gradient' | 'hard';
export type AnimationQualityMode = 'full' | 'simplified' | 'minimal';
export type Dice3dMode = 'webgl-shadows' | 'webgl-no-shadows' | '2d';

export interface PerformancePresetConfig {
  profile: PerformanceProfile;
  preferredRenderer: PreferredRenderer;
  maxDpr: number;
  softShadows: SoftShadowsMode;
  animatedLightFps: number;
  weatherEnabled: boolean;
  dice3dMode: Dice3dMode;
  vfxQuality: AnimationQualityMode;
  videoTokensEnabled: boolean;
  /** Maximum tile texture cache VRAM budget in bytes. */
  tileVramBudgetBytes: number;
  /** Minimum LOD bias (0 = sharpest full LOD, 1 = slightly coarser on eco). */
  lodBias: number;
  /** Maximum raw single-image texture side before tiling is enforced. */
  maxUntiledTexturePx: number;
  antialias: boolean;
}

export const PERFORMANCE_PRESET_CONFIGS: Readonly<
  Record<PerformanceProfile, PerformancePresetConfig>
> = {
  ultra: {
    profile: 'ultra',
    preferredRenderer: 'webgpu',
    maxDpr: 2.0,
    softShadows: 'multi-pass',
    animatedLightFps: 60,
    weatherEnabled: true,
    dice3dMode: 'webgl-shadows',
    vfxQuality: 'full',
    videoTokensEnabled: true,
    tileVramBudgetBytes: 128 * 1024 * 1024, // 128 MB VRAM budget
    lodBias: 0,
    maxUntiledTexturePx: 2048,
    antialias: true,
  },
  balanced: {
    profile: 'balanced',
    preferredRenderer: 'webgpu',
    maxDpr: 2.0,
    softShadows: 'gradient',
    animatedLightFps: 30,
    weatherEnabled: true,
    dice3dMode: 'webgl-no-shadows',
    vfxQuality: 'simplified',
    videoTokensEnabled: true,
    tileVramBudgetBytes: 64 * 1024 * 1024, // 64 MB VRAM budget
    lodBias: 0,
    maxUntiledTexturePx: 2048,
    antialias: true,
  },
  eco: {
    profile: 'eco',
    preferredRenderer: 'webgl',
    maxDpr: 1.0,
    softShadows: 'hard',
    animatedLightFps: 0,
    weatherEnabled: false,
    dice3dMode: '2d',
    vfxQuality: 'minimal',
    videoTokensEnabled: false,
    // Strictly <= 2048px x 2048px x 4 bytes = 16 MB VRAM cache budget for Intel UHD 620 / 4-8 GB RAM
    tileVramBudgetBytes: 16 * 1024 * 1024,
    lodBias: 0.5,
    maxUntiledTexturePx: 2048,
    antialias: false,
  },
};

export interface PreferenceChangeEvent {
  previous: PerformancePresetConfig;
  current: PerformancePresetConfig;
}

type PreferenceEvents = {
  'preferences:changed': PreferenceChangeEvent;
};

/**
 * Manages active PerformanceProfile ('ultra' | 'balanced' | 'eco') and per-setting overrides.
 * Every visual feature in @delve/engine queries PreferenceManager to respect low-spec PC invariants.
 */
export class PreferenceManager {
  private profile: PerformanceProfile;
  private overrides: Partial<Omit<PerformancePresetConfig, 'profile'>> = {};
  private readonly bus = new EventBus<PreferenceEvents>();

  constructor(initialProfile: PerformanceProfile = 'balanced') {
    this.profile = initialProfile;
  }

  getProfile(): PerformanceProfile {
    return this.profile;
  }

  getConfig(): PerformancePresetConfig {
    return {
      ...PERFORMANCE_PRESET_CONFIGS[this.profile],
      ...this.overrides,
      profile: this.profile,
    };
  }

  /**
   * Computes effective Device Pixel Ratio capped by the active preset.
   */
  resolveResolution(devicePixelRatio: number = 1): number {
    const safeDpr =
      Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.min(safeDpr, this.getConfig().maxDpr);
  }

  setProfile(nextProfile: PerformanceProfile, clearOverrides = true): PerformancePresetConfig {
    const previous = this.getConfig();
    this.profile = nextProfile;
    if (clearOverrides) {
      this.overrides = {};
    }
    const current = this.getConfig();
    if (
      previous.profile !== current.profile ||
      JSON.stringify(previous) !== JSON.stringify(current)
    ) {
      this.bus.emit('preferences:changed', { previous, current });
    }
    return current;
  }

  setOverrides(patch: Partial<Omit<PerformancePresetConfig, 'profile'>>): PerformancePresetConfig {
    const previous = this.getConfig();
    this.overrides = { ...this.overrides, ...patch };
    const current = this.getConfig();
    this.bus.emit('preferences:changed', { previous, current });
    return current;
  }

  onChange(listener: (event: PreferenceChangeEvent) => void): Unsubscribe {
    return this.bus.on('preferences:changed', listener);
  }
}
