import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { AuraManager, type AuraTransitionEvent } from '../auras/index.js';
import {
  DICE_3D_THEMES,
  DICE_3D_TYPES,
  DICE_THEME_PRESETS,
  Dice3dTrayController,
  getPolyhedronMesh,
} from '../dice3d/index.js';
import type { GridConfig } from '../grid/index.js';
import {
  DynamicRingController,
  RING_EFFECT_FLAGS,
  RING_STYLE_PRESETS,
  generateRingPreviewSvg,
} from '../rings/index.js';
import { WallBvh, createWallFromPreset } from '../walls/index.js';
import { EffectSequencer, PROCEDURAL_EFFECT_TYPES } from './index.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

const GRID_100: GridConfig = {
  type: 'square',
  size: 100,
  distance: 5,
  units: 'фт',
  color: '#c9b07a',
  alpha: 0.2,
  offsetX: 0,
  offsetY: 0,
  thickness: 1,
  style: 'solidLines',
  diagonals: '5-10-5',
};

describe('Phase 7 — Dynamic Token Rings, Visual/Mechanical Auras, 12 VFX + Sequencer, Sleepable 3D Dice', () => {
  it('manages Dynamic Token Rings (presets, pop-out, SVG preview, damage/heal/turn flashes, 0% idle)', () => {
    const rings = new DynamicRingController();
    const token = createDocument('Token', {
      name: 'Элара',
      ring: {
        enabled: true,
        ringColor: RING_STYLE_PRESETS.ornate.ringColor,
        backgroundColor: RING_STYLE_PRESETS.ornate.backgroundColor,
        subjectScale: 1.24,
        effects: RING_STYLE_PRESETS.ornate.effects,
      },
    });

    expect(rings.hasActiveAnimations(0, 'balanced')).toBe(false);
    rings.setActiveTurnToken(token.id, 100);
    expect(rings.hasActiveAnimations(200, 'balanced')).toBe(true);

    rings.triggerFlash(token.id, 'damage', { nowMs: 1000, durationMs: 500 });
    const mid = rings.evaluate(token, 1200, 'balanced', 0xc9b07a);
    expect(mid.enabled).toBe(true);
    expect(mid.popOut).toBe(true);
    expect(mid.flashColor).toBe(0xe05252);
    expect(mid.flashAlpha).toBeGreaterThan(0.5);
    expect(mid.isActiveTurn).toBe(true);

    // Eco mode caps transient flash cleanly and finishes back to 0% idle
    expect(rings.hasActiveAnimations(1250, 'eco')).toBe(false);
    expect(rings.hasActiveAnimations(1600, 'balanced')).toBe(false);

    // Multi-segment troop turn marker activates all segment tokens simultaneously
    const segA = createDocument('Token', { name: 'Troop A' }, { id: 'troop-seg-a' });
    const segB = createDocument('Token', { name: 'Troop B' }, { id: 'troop-seg-b' });
    const other = createDocument('Token', { name: 'Other' }, { id: 'other-tok' });
    rings.setActiveTurnTokens([segA.id, segB.id], 2000);
    expect(rings.getActiveTurnTokenIds()).toEqual([segA.id, segB.id]);
    expect(rings.evaluate(segA, 2100, 'balanced', 0xc9b07a).isActiveTurn).toBe(true);
    expect(rings.evaluate(segB, 2100, 'balanced', 0xc9b07a).isActiveTurn).toBe(true);
    expect(rings.evaluate(other, 2100, 'balanced', 0xc9b07a).isActiveTurn).toBe(false);

    const svgUri = generateRingPreviewSvg({
      style: 'runic',
      ringColor: '#7fb3ff',
      backgroundColor: '#151b26',
      initials: 'ЭЛ',
      popOut: true,
    });
    expect(svgUri.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(svgUri)).toContain('ЭЛ');
  });

  it('keeps Visual and Mechanical Auras 100% synced with 3D elevation, WallBvh occlusion, and enter/exit events', () => {
    const auraMgr = new AuraManager();
    const transitions: AuraTransitionEvent[] = [];
    auraMgr.onTransition((ev) => transitions.push(ev));

    const bvh = new WallBvh();
    // Solid wall at x = 450 separating x=200 from x=500
    const wall = createWallFromPreset('normal', [450, 0, 450, 800], {
      elevation: { bottom: 0, top: 15 },
    });
    bvh.rebuild([wall]);

    const paladin = createDocument('Token', {
      name: 'Паладин',
      x: 100,
      y: 200,
      width: 2, // Large 2x2 token (100..300)
      height: 2,
      elevation: 0,
      auras: [
        {
          id: 'aura_courage',
          name: 'Аура храбрости',
          radius: 15, // 15 ft = 300 px from edge
          color: '#c9b07a',
          opacity: 0.25,
          borderStyle: 'runes',
          visibility: 'hover',
          wallsBlock: true,
          systemSlug: 'courage',
        },
      ],
    });
    const allyNear = createDocument('Token', {
      name: 'Союзник рядом',
      x: 350,
      y: 200,
      elevation: 0,
    });
    const allyBehindWall = createDocument('Token', {
      name: 'За стеной',
      x: 500,
      y: 200,
      elevation: 0,
    });
    const allyHighFloor = createDocument('Token', {
      name: 'На крыше (+25фт)',
      x: 350,
      y: 200,
      elevation: 25,
    });

    const eval1 = auraMgr.evaluate({
      tokens: [paladin, allyNear, allyBehindWall, allyHighFloor],
      grid: GRID_100,
      wallBvh: bvh,
      viewerIsGm: false,
      hoveredTokenId: null,
    });

    expect(eval1).toHaveLength(1);
    expect(eval1[0]!.visibleToViewer).toBe(false); // visibility = 'hover'
    // Only allyNear is inside 15 ft edge-to-edge AND not blocked by wall AND within elevation!
    expect(eval1[0]!.affectedTokenIds).toEqual([allyNear.id]);
    expect(transitions).toHaveLength(1);
    expect(transitions[0]!.kind).toBe('enter');

    // Hovering paladin reveals the aura visually, and moving allyNear far away fires `exit`
    const eval2 = auraMgr.evaluate({
      tokens: [paladin, { ...allyNear, x: 900 }, allyBehindWall, allyHighFloor],
      grid: GRID_100,
      wallBvh: bvh,
      viewerIsGm: false,
      hoveredTokenId: paladin.id,
    });
    expect(eval2[0]!.visibleToViewer).toBe(true);
    expect(eval2[0]!.affectedTokenIds).toEqual([]);
    expect(transitions[1]?.kind).toBe('exit');
  });

  it('runs all 12 procedural VFX, chains Fireball projectile -> burst -> Ring flash, and imports JB2A packs', () => {
    expect(PROCEDURAL_EFFECT_TYPES).toHaveLength(12);

    const sequencer = new EffectSequencer({ profile: 'ultra' });
    const imported = sequencer.packs.importJb2aManifest({
      'jb2a.fireball.explosion.orange': '/packs/jb2a/fireball.webm',
      'jb2a.lightning_bolt.narrow.blue': '/packs/jb2a/lightning.webp',
    });
    expect(imported).toBe(2);
    expect(sequencer.packs.resolve('jb2a.fireball.explosion.orange')?.fallbackEffect).toBe('fire');

    const rings = new DynamicRingController();
    let impactTriggered = false;

    sequencer
      .sequence()
      .effect('fire', { mode: 'projectile' })
      .atLocation({ x: 100, y: 100 })
      .stretchTo({ x: 500, y: 300 })
      .duration(300)
      .thenEffect('fire', {
        mode: 'burst',
        radiusPx: 140,
        assetKey: 'jb2a.fireball.explosion.orange',
      })
      .atLocation({ x: 500, y: 300 })
      .duration(400)
      .onComplete(() => {
        impactTriggered = true;
        rings.triggerFlash('tok_target', 'damage', { nowMs: 710 });
      })
      .play(0);

    expect(sequencer.hasActiveEffects(100)).toBe(true);
    const frame1 = sequencer.evaluate(150);
    expect(frame1).toHaveLength(1);
    expect(frame1[0]!.spec.mode).toBe('projectile');
    expect(frame1[0]!.progress).toBeCloseTo(0.5, 2);

    const frame2 = sequencer.evaluate(450);
    expect(frame2).toHaveLength(1);
    expect(frame2[0]!.spec.mode).toBe('burst');
    expect(frame2[0]!.spec.assetUrl).toBe('/packs/jb2a/fireball.webm');

    // After 700 ms both stages complete, damage flash fired, and sequencer returns to 0% idle!
    expect(sequencer.evaluate(710)).toHaveLength(0);
    expect(impactTriggered).toBe(true);
    expect(sequencer.hasActiveEffects(710)).toBe(false);
    expect(rings.hasActiveAnimations(800, 'ultra')).toBe(true);

    // Eco profile ignores heavy WebM assets and compresses duration <= 180 ms
    sequencer.setProfile('eco');
    const ecoSpecs = sequencer
      .sequence()
      .effect('fire', { assetKey: 'jb2a.fireball.explosion.orange' })
      .atLocation({ x: 0, y: 0 })
      .duration(600)
      .play(0);
    expect(ecoSpecs[0]!.assetUrl).toBeUndefined();
    expect(ecoSpecs[0]!.durationMs).toBeLessThanOrEqual(180);
  });

  it('does not infinitely recurse when EffectSequencer onComplete re-enters hasActiveEffects/evaluate (Phase 23 fireball freeze fix)', () => {
    const sequencer = new EffectSequencer({ profile: 'balanced' });
    let completeCount = 0;

    sequencer
      .sequence()
      .effect('fire', { mode: 'burst', radiusPx: 140 })
      .atLocation({ x: 300, y: 300 })
      .duration(250)
      .onComplete(() => {
        completeCount += 1;
        // Re-entrancy that previously triggered Maximum call stack size exceeded via syncAnimationLeases()
        expect(sequencer.hasActiveEffects(500)).toBe(false);
        expect(sequencer.evaluate(500)).toEqual([]);
      })
      .play(0);

    expect(sequencer.hasActiveEffects(100)).toBe(true);
    expect(sequencer.hasActiveEffects(500)).toBe(false);
    expect(completeCount).toBe(1);
    expect(sequencer.getActiveCount()).toBe(0);
  });

  it('simulates all 8 polyhedra & 6 themes, guarantees exact cryptographic host result landing, sleeps to 0% GPU, and passes weak-PC FPS budget', () => {
    // Verify all 8 polyhedron meshes and 6 themes
    expect(DICE_3D_TYPES).toEqual(['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'dF']);
    expect(DICE_3D_THEMES).toHaveLength(6);
    expect(Object.keys(DICE_THEME_PRESETS)).toHaveLength(6);

    const expectedFaceCounts: Record<(typeof DICE_3D_TYPES)[number], number> = {
      d4: 4,
      d6: 6,
      d8: 8,
      d10: 10,
      d12: 12,
      d20: 20,
      d100: 10,
      dF: 6,
    };
    for (const type of DICE_3D_TYPES) {
      expect(getPolyhedronMesh(type).faces).toHaveLength(expectedFaceCounts[type]);
    }

    // Sleep lifecycle + guaranteed cryptographic result convergence for EVERY die type!
    let settledCount = 0;
    let bounceCount = 0;
    const tray = new Dice3dTrayController({
      profile: 'balanced',
      holdAfterSettleMs: 200,
      onBounce: () => {
        bounceCount += 1;
      },
      onSettle: (res) => {
        settledCount = res.length;
      },
    });

    expect(tray.isSleeping()).toBe(true);
    expect(tray.getRenderMode()).toBe('3d');

    const targets = [
      { type: 'd4' as const, targetValue: 3 },
      { type: 'd6' as const, targetValue: 5 },
      { type: 'd8' as const, targetValue: 7 },
      { type: 'd10' as const, targetValue: 9 },
      { type: 'd12' as const, targetValue: 11 },
      { type: 'd20' as const, targetValue: 20 },
      { type: 'd100' as const, targetValue: 70 },
      { type: 'dF' as const, targetValue: -1 },
    ];

    tray.roll(targets, 12345);
    expect(tray.isSleeping()).toBe(false);

    // Benchmark 120 frames (2 full seconds @ 60 FPS) combining 3D dice + VFX + Rings
    const sequencer = new EffectSequencer({ profile: 'balanced' });
    const rings = new DynamicRingController();
    const heroToken = createDocument('Token', {
      name: 'Герой',
      ring: { enabled: true, effects: RING_EFFECT_FLAGS.ENABLED | RING_EFFECT_FLAGS.POP_OUT },
    });
    sequencer
      .sequence()
      .effect('fire', { mode: 'projectile' })
      .atLocation({ x: 100, y: 100 })
      .stretchTo({ x: 600, y: 400 })
      .thenEffect('fire', { mode: 'burst' })
      .atLocation({ x: 600, y: 400 })
      .play(0);
    rings.triggerFlash(heroToken.id, 'damage', { nowMs: 0 });

    const benchStart = performance.now();
    let nowMs = 0;
    let verifiedLanded = false;
    for (let f = 0; f < 150; f++) {
      nowMs += 16.67;
      tray.step(1 / 60, nowMs);
      sequencer.evaluate(nowMs);
      rings.evaluate(heroToken, nowMs, 'balanced', 0xc9b07a);

      // Once settled (before sleep clears tray), verify EVERY die landed on its EXACT host value!
      if (!verifiedLanded && tray.getDice().length > 0 && tray.getDice().every((d) => d.settled)) {
        for (const die of tray.getDice()) {
          expect(tray.getTopFaceValue(die)).toBe(die.targetValue);
        }
        verifiedLanded = true;
      }
    }
    const benchMs = performance.now() - benchStart;

    expect(verifiedLanded).toBe(true);
    expect(settledCount).toBe(8);
    expect(bounceCount).toBeGreaterThan(0);
    expect(tray.isSleeping()).toBe(true); // Back to 0% GPU idle!
    // 150 active combat frames of 8 3D dice + VFX + Rings must run well below 1 ms/frame avg (< 150 ms total)
    expect(benchMs).toBeLessThan(150 * PERF_SLACK);

    // Eco profile automatically uses fast 2D mode
    tray.setProfile('eco');
    expect(tray.getRenderMode()).toBe('2d');
  });
});
