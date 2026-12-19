import { describe, expect, it, vi } from 'vitest';
import { PERFORMANCE_PRESET_CONFIGS, PreferenceManager } from './index.js';

describe('PreferenceManager & PerformanceProfile Presets', () => {
  it('enforces exact low-spec PC invariants across ultra, balanced, and eco presets', () => {
    const ultra = PERFORMANCE_PRESET_CONFIGS.ultra;
    const balanced = PERFORMANCE_PRESET_CONFIGS.balanced;
    const eco = PERFORMANCE_PRESET_CONFIGS.eco;

    expect(ultra.preferredRenderer).toBe('webgpu');
    expect(ultra.maxDpr).toBe(2.0);
    expect(ultra.videoTokensEnabled).toBe(true);
    expect(ultra.weatherEnabled).toBe(true);
    expect(ultra.dice3dMode).toBe('webgl-shadows');

    expect(balanced.maxDpr).toBe(1.5);
    expect(balanced.animatedLightFps).toBe(30);
    expect(balanced.dice3dMode).toBe('webgl-no-shadows');

    // Eco preset strictly protects low-spec integrated GPUs
    expect(eco.preferredRenderer).toBe('webgl');
    expect(eco.maxDpr).toBe(1.0);
    expect(eco.softShadows).toBe('hard');
    expect(eco.animatedLightFps).toBe(0);
    expect(eco.weatherEnabled).toBe(false);
    expect(eco.dice3dMode).toBe('2d');
    expect(eco.videoTokensEnabled).toBe(false);
    expect(eco.tileVramBudgetBytes).toBeLessThanOrEqual(2048 * 2048 * 4);
    expect(eco.antialias).toBe(false);
  });

  it('caps DPR, supports overrides, and notifies subscribers on profile switches', () => {
    const prefs = new PreferenceManager('balanced');
    const listener = vi.fn();
    const unsub = prefs.onChange(listener);

    expect(prefs.resolveResolution(2.5)).toBe(1.5);
    expect(prefs.resolveResolution(1.0)).toBe(1.0);

    prefs.setProfile('eco');
    expect(prefs.getProfile()).toBe('eco');
    expect(prefs.resolveResolution(2.0)).toBe(1.0);
    expect(listener).toHaveBeenCalledTimes(1);

    prefs.setOverrides({ maxDpr: 1.25 });
    expect(prefs.resolveResolution(2.0)).toBe(1.25);
    expect(listener).toHaveBeenCalledTimes(2);

    prefs.setProfile('ultra', true);
    expect(prefs.resolveResolution(3.0)).toBe(2.0);
    unsub();
    prefs.setProfile('balanced');
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
