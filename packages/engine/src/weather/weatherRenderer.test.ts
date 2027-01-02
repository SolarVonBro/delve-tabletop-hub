import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { RegionEngine } from '../regions/index.js';
import {
  isPointUnderWeatherCover,
  WEATHER_PRESETS,
  WeatherLayerRenderer,
} from './weatherRenderer.js';

describe('WeatherLayerRenderer (Phase 30)', () => {
  const viewport = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };

  it('activates for all 5 presets in balanced/ultra and auto-disables in eco', () => {
    const renderer = new WeatherLayerRenderer();
    expect(renderer.isActive('balanced')).toBe(false);
    expect(renderer.isActive('ultra')).toBe(false);

    for (const preset of WEATHER_PRESETS) {
      renderer.setConfig(preset, 0.7);
      if (preset === 'none') {
        expect(renderer.isActive('balanced')).toBe(false);
        expect(renderer.isActive('ultra')).toBe(false);
        expect(renderer.isActive('eco')).toBe(false);
        continue;
      }

      expect(renderer.isActive('balanced')).toBe(true);
      expect(renderer.isActive('ultra')).toBe(true);
      // Hard low-spec PC invariant: weather MUST be disabled in eco profile
      expect(renderer.isActive('eco')).toBe(false);

      expect(renderer.step(32, 'balanced')).toBe(true);
      renderer.render({ visibleBounds: viewport, profile: 'balanced' });
      const statsBalanced = renderer.getLastStats();
      expect(statsBalanced.drawnCount).toBeGreaterThan(0);

      // Ultra renders a denser particle pool than balanced
      renderer.render({ visibleBounds: viewport, profile: 'ultra' });
      const statsUltra = renderer.getLastStats();
      expect(statsUltra.drawnCount).toBeGreaterThanOrEqual(statsBalanced.drawnCount);

      // Switching to eco clears rendering completely (0 drawn particles, hidden view)
      expect(renderer.step(32, 'eco')).toBe(false);
      renderer.render({ visibleBounds: viewport, profile: 'eco' });
      expect(renderer.getLastStats().drawnCount).toBe(0);
      expect(renderer.view.visible).toBe(false);
    }

    renderer.destroy();
  });

  it('keeps the rain out of open roofs and suppressWeather regions', () => {
    const tile = createDocument('Tile', {
      x: 0,
      y: 0,
      width: 500,
      height: 1000,
      elevation: 10,
      restrictions: { light: false, weather: true },
    });
    const closed = { tile, visible: true, effectiveAlpha: 1, occluded: false, holes: null };
    const roofTile = { ...closed, occluded: true };

    const suppressRegion = createDocument('Region', {
      name: 'Indoor Hall',
      shapes: [
        { type: 'rectangle', x: 500, y: 0, width: 250, height: 1000, rotation: 0, hole: false },
      ],
      behaviors: [{ id: 'beh-suppress-1', type: 'suppressWeather', disabled: false }],
    });

    const regionEngine = new RegionEngine([suppressRegion]);

    // Under roof tile
    expect(isPointUnderWeatherCover({ x: 200, y: 400 }, 0, [roofTile], regionEngine)).toBe(true);
    // Inside suppressWeather region
    expect(isPointUnderWeatherCover({ x: 600, y: 400 }, 0, [roofTile], regionEngine)).toBe(true);
    // Open outdoors
    expect(isPointUnderWeatherCover({ x: 900, y: 400 }, 0, [roofTile], regionEngine)).toBe(false);
    // Above the roof tile (viewer on rooftop elevation 20) -> NOT covered by roof below!
    expect(isPointUnderWeatherCover({ x: 200, y: 400 }, 20, [roofTile], regionEngine)).toBe(false);

    // It rains on a closed roof, and through an opening the floor below stays dry
    expect(isPointUnderWeatherCover({ x: 200, y: 400 }, 0, [closed], regionEngine)).toBe(false);
    const torn = { ...closed, holes: { circles: [{ x: 200, y: 400, radius: 60 }], outlines: [] } };
    expect(isPointUnderWeatherCover({ x: 210, y: 410 }, 0, [torn], regionEngine)).toBe(true);
    expect(isPointUnderWeatherCover({ x: 300, y: 400 }, 0, [torn], regionEngine)).toBe(false);
    const thin = { ...roofTile, tile: { ...tile, restrictions: { light: true, weather: false } } };
    expect(isPointUnderWeatherCover({ x: 200, y: 400 }, 0, [thin], regionEngine)).toBe(false);

    const renderer = new WeatherLayerRenderer();
    renderer.setConfig('rain', 0.8);
    renderer.step(16, 'balanced');
    renderer.render({
      visibleBounds: viewport,
      profile: 'balanced',
      isPointSuppressed: (pt) => isPointUnderWeatherCover(pt, 0, [roofTile], regionEngine),
    });

    const stats = renderer.getLastStats();
    expect(stats.suppressedCount).toBeGreaterThan(0);
    expect(stats.drawnCount).toBeGreaterThan(0);
    expect(stats.drawnCount + stats.suppressedCount).toBe(stats.activeCount);

    renderer.destroy();
  });

  it('scales particle density cleanly with intensity and resets to zero when set to none', () => {
    const renderer = new WeatherLayerRenderer();
    renderer.setConfig('embers', 0.2);
    renderer.render({ visibleBounds: viewport, profile: 'balanced' });
    const lowCount = renderer.getLastStats().drawnCount;

    renderer.setConfig('embers', 1.0);
    renderer.render({ visibleBounds: viewport, profile: 'balanced' });
    const highCount = renderer.getLastStats().drawnCount;

    expect(highCount).toBeGreaterThan(lowCount);

    renderer.setConfig('none');
    expect(renderer.isActive('balanced')).toBe(false);
    expect(renderer.getLastStats().activeCount).toBe(0);
    expect(renderer.view.visible).toBe(false);

    renderer.destroy();
  });
});
