import { describe, expect, it } from 'vitest';
import { PluginManager } from '@delve/sdk';
import { CONDITION_SLUGS } from '../conditions/index.js';
import { PF2E_CONDITION_VISUALS, resolvePf2eIcon } from './index.js';
import { createPf2eSystemPlugin } from '../plugin/index.js';

describe('Phase 25 — Official foundryvtt/pf2e Color Icons & SDK Condition Visual Registry', () => {
  it('provides official color WebP visuals for all 42 PF2e Remaster conditions', () => {
    expect(PF2E_CONDITION_VISUALS).toHaveLength(CONDITION_SLUGS.length);
    expect(PF2E_CONDITION_VISUALS.length).toBe(42);
    const slugs = new Set(PF2E_CONDITION_VISUALS.map((c) => c.slug));
    for (const slug of CONDITION_SLUGS) {
      expect(slugs.has(slug)).toBe(true);
      const spec = PF2E_CONDITION_VISUALS.find((c) => c.slug === slug)!;
      expect(spec.img).toBe(`./systems/pf2e/icons/conditions/${slug}.webp`);
      expect(spec.labelRu.length).toBeGreaterThan(0);
      expect(spec.labelEn.length).toBeGreaterThan(0);
    }
  });

  it('explains a condition in both languages or in neither', () => {
    const explained = PF2E_CONDITION_VISUALS.filter((c) => c.descriptionRu || c.descriptionEn);
    expect(explained.length).toBeGreaterThan(30);
    for (const { descriptionRu, descriptionEn, labelEn } of explained) {
      expect(descriptionRu).toMatch(/[а-я]/);
      expect(descriptionEn).toMatch(/^[^а-яё]{5,}$/i);
      expect(descriptionEn).not.toBe(labelEn);
    }
  });

  it('resolves Foundry PF2e icon paths, skips Paizo iconics, and maps category fallbacks', () => {
    expect(resolvePf2eIcon('systems/pf2e/icons/spells/fireball.webp', 'spell')).toBe(
      './systems/pf2e/icons/spells/fireball.webp',
    );
    expect(resolvePf2eIcon('conditions/frightened.webp')).toBe(
      './systems/pf2e/icons/conditions/frightened.webp',
    );
    expect(resolvePf2eIcon('systems/pf2e/icons/iconics/valeros.webp', 'character')).toBe(
      './systems/pf2e/icons/default-icons/character.svg',
    );
    expect(resolvePf2eIcon('', 'weapon')).toBe('./systems/pf2e/icons/default-icons/weapon.webp');
    expect(resolvePf2eIcon(null, 'spell')).toBe('./systems/pf2e/icons/default-icons/spell.webp');
    expect(resolvePf2eIcon('https://example.com/custom.webp', 'weapon')).toBe(
      'https://example.com/custom.webp',
    );
  });

  it('registers condition visuals and the icon resolver strictly via @delve/sdk', async () => {
    const pm = new PluginManager({ coreVersion: '1.16.0' });
    const pf2e = createPf2eSystemPlugin();
    pm.installPlugin(pf2e, 'builtin');
    await pm.enablePlugin(pf2e.manifest.id);

    expect(pm.registry.getConditionVisuals()).toHaveLength(42);
    expect(pm.registry.getConditionVisual('frightened:2')?.img).toBe(
      './systems/pf2e/icons/conditions/frightened.webp',
    );
    expect(
      pm.registry.resolveEntityIcon('systems/pf2e/icons/equipment/weapons/longsword.webp'),
    ).toBe('./systems/pf2e/icons/equipment/weapons/longsword.webp');
    expect(pm.registry.resolveEntityIcon('', 'consumable')).toBe(
      './systems/pf2e/icons/default-icons/consumable.webp',
    );

    await pm.disablePlugin(pf2e.manifest.id);
    expect(pm.registry.getConditionVisuals()).toHaveLength(0);
  });

  it('gives the dead overlay a picture without listing it among the conditions', async () => {
    const pm = new PluginManager({ coreVersion: '1.16.0' });
    const pf2e = createPf2eSystemPlugin();
    pm.installPlugin(pf2e);
    await pm.enablePlugin(pf2e.manifest.id);
    expect(pm.registry.getConditionVisual('dead')?.img).toBe(
      './systems/pf2e/icons/conditions-2/dead.webp',
    );
    expect(pm.registry.getConditionVisuals().some((c) => c.slug === 'dead')).toBe(false);
  });
});
