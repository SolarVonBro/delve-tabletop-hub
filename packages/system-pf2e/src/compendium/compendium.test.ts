import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GlobalSearchIndex, type ActorDocument } from '@delve/shared';
import { PluginManager } from '@delve/sdk';
import {
  PF2E_CORE_COMPENDIUM_ENTRIES,
  Pf2eBilingualCompendium,
  ingestDelveWikiItems,
  ingestDelveWikiNpcs,
  ingestDelveWikiSpells,
  ingestFoundryPf2ePack,
  type DelveWikiItemRow,
  type DelveWikiNpcRow,
  type DelveWikiSpellRow,
} from './index.js';
import {
  preparePf2eActor,
  type HazardDerivedData,
  type NpcDerivedData,
  type VehicleDerivedData,
} from '../actors/index.js';
import { createPf2eSystemPlugin } from '../plugin/index.js';

// Wall-clock budgets hold on a dev machine; shared CI runners are slower and noisy.
const PERF_SLACK = process.env.CI ? 4 : 1;

describe('Phase 12 — Bilingual PF2e Remaster Compendium (RU + EN)', () => {
  it('supports instant simultaneous RU & EN search, ё/е normalization, and on-the-fly locale toggle', () => {
    const comp = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);
    expect(comp.size).toBe(PF2E_CORE_COMPENDIUM_ENTRIES.length);

    // Russian query -> Fireball
    const ruFireball = comp.search({ text: 'Огненный шар' });
    expect(ruFireball.entries[0]?.slug).toBe('fireball');
    expect(ruFireball.durationMs).toBeLessThan(15 * PERF_SLACK);

    // English query -> same Fireball
    const enFireball = comp.search({ text: 'Fireball' });
    expect(enFireball.entries[0]?.slug).toBe('fireball');

    // Russian ё/е normalization ("весельная" finds "Вёсельная лодка")
    const boat = comp.search({ text: 'весельная' });
    expect(boat.entries[0]?.slug).toBe('rowboat');

    // On-the-fly RU <-> EN display toggle without reloading
    const fb = enFireball.entries[0]!;
    expect(comp.getLocale()).toBe('ru');
    expect(comp.getDisplayName(fb)).toBe('Огненный шар');
    comp.setLocale('en');
    expect(comp.getDisplayName(fb)).toBe('Fireball');
    expect(comp.getDisplayDescription(fb)).toContain('20-ft burst');
  });

  it('supports multi-facet filtering by category, level range, tradition, traits, and source', () => {
    const comp = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);

    const divineSpells = comp.search({
      categories: ['spell'],
      tradition: 'divine',
    });
    expect(divineSpells.entries.map((e) => e.slug).sort()).toEqual(['fear', 'heal']);

    const fireArcane = comp.search({
      categories: ['spell'],
      tradition: 'arcane',
      traits: ['fire'],
      minLevel: 3,
      maxLevel: 3,
    });
    expect(fireArcane.entries.map((e) => e.slug)).toEqual(['fireball']);

    const lowLevelMonsters = comp.search({
      categories: ['npc'],
      minLevel: -1,
      maxLevel: 0,
      source: 'Monster Core',
    });
    expect(lowLevelMonsters.entries.map((e) => e.slug).sort()).toEqual([
      'goblin-warrior',
      'orc-brute',
    ]);
  });

  it('instantiates Items (with rules[] & runes) and Actors (NPC, Hazard, Vehicle) as they are stored', () => {
    const comp = new Pf2eBilingualCompendium(PF2E_CORE_COMPENDIUM_ENTRIES);

    // Item instantiation in RU and EN
    const toughness = comp.getBySlug('toughness', 'feat')!;
    const itemRu = comp.instantiateDocument(toughness, 'ru');
    expect(itemRu.name).toBe('Живучесть');
    expect((itemRu.system.rules as unknown[]).length).toBe(1);

    const itemEn = comp.instantiateDocument(toughness, 'en');
    expect(itemEn.name).toBe('Toughness');

    const owlbearEntry = comp.getBySlug('owlbear', 'npc')!;
    const owlbearDoc = comp.instantiateDocument(owlbearEntry, 'ru') as ActorDocument;
    expect(owlbearDoc.type).toBe('npc');
    const npcDerived = preparePf2eActor(owlbearDoc).system.derived as NpcDerivedData;
    expect(npcDerived.ac.totalModifier).toBe(21);
    expect(npcDerived.maxHp).toBe(70);
    expect(npcDerived.strikes.length).toBe(1);
    expect(npcDerived.strikes[0]?.attackModifier).toBe(14);

    // Nothing derived is stored: it would stand above what the GM changes later
    expect([owlbearDoc, ...owlbearDoc.items].some((doc) => 'derived' in doc.system)).toBe(false);
    const items = owlbearDoc.items.map((it) => ({ ...it, name: `My ${it.name}` }));
    expect(preparePf2eActor({ ...owlbearDoc, items }).items.map((it) => it.name)).toEqual(
      items.map((it) => it.name),
    );

    // Hazard & Vehicle instantiation
    const derived = (slug: string, category: 'hazard' | 'vehicle'): unknown =>
      preparePf2eActor(
        comp.instantiateDocument(comp.getBySlug(slug, category)!, 'ru') as ActorDocument,
      ).system.derived;
    const hazard = derived('scythe-blades', 'hazard') as HazardDerivedData;
    expect(hazard).toMatchObject({ isComplex: true, hardness: 11 });
    expect((derived('rowboat', 'vehicle') as VehicleDerivedData).brokenThreshold).toBe(12);
  });

  it('ingests raw Foundry VTT PF2e packs while preserving rules[] and applying optional RU translations', () => {
    const rawFoundryPack = [
      {
        _id: 'fvtt-feat-001',
        name: 'Incredible Initiative',
        type: 'feat',
        img: 'icons/sundries/flags/banner-green.webp',
        system: {
          slug: 'incredible-initiative-fvtt',
          level: { value: 1 },
          traits: { value: ['general'], rarity: 'common' },
          description: { value: '<p>You react more quickly than others can.</p>' },
          publication: { title: 'Pathfinder Player Core' },
          rules: [
            {
              key: 'FlatModifier',
              selector: 'initiative',
              type: 'circumstance',
              value: 2,
            },
          ],
        },
      },
    ];

    const entries = ingestFoundryPf2ePack(rawFoundryPack, {
      'incredible-initiative-fvtt': {
        nameRu: 'Невероятная инициатива (Foundry)',
        descRu: 'Вы реагируете быстрее остальных (+2 обст. к инициативе).',
      },
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]?.nameRu).toBe('Невероятная инициатива (Foundry)');
    expect(entries[0]?.nameEn).toBe('Incredible Initiative');
    expect(entries[0]?.rules).toHaveLength(1);
    expect(entries[0]?.source).toBe('Pathfinder Player Core');
  });

  it('registers bilingual PF2e compendium packs via @delve/sdk PluginManager and indexes them into GlobalSearchIndex', async () => {
    const pm = new PluginManager({ coreVersion: '1.0.0' });
    const plugin = createPf2eSystemPlugin();
    pm.installPlugin(plugin);
    await pm.enablePlugin(plugin.manifest.id);

    const packs = pm.registry.getCompendiumPacks();
    expect(packs.length).toBe(2);
    const packIds = packs.map((p) => p.pack.id).sort();
    expect(packIds).toEqual(['pf2e-remaster-actors', 'pf2e-remaster-items']);

    const globalIndex = new GlobalSearchIndex();
    for (const reg of packs) {
      globalIndex.registerPack(reg.pack);
      for (const entry of reg.entries) {
        globalIndex.upsert(entry);
      }
    }

    // Dual-language Ctrl+K Global Search works seamlessly for both RU and EN
    const ruHits = globalIndex.search('Огненный шар');
    expect(ruHits[0]?.entry.id).toBe('core-spell-fireball');
    const enHits = globalIndex.search('Owlbear');
    expect(enHits[0]?.entry.id).toBe('core-npc-owlbear');

    await pm.disablePlugin(plugin.manifest.id);
    expect(pm.registry.getCompendiumPacks()).toHaveLength(0);
  });

  it('ingests the full local Delve Wiki PF2e dataset (8,800+ RU/EN records) and searches in < 15 ms', () => {
    const wikiDir = 'D:/work/dezremon-wiki/public/data/pf2e';
    const itemsPath = `${wikiDir}/items-index.json`;
    const spellsPath = `${wikiDir}/spells-index.json`;
    const npcsPath = `${wikiDir}/npc-references.json`;

    if (!fs.existsSync(itemsPath) || !fs.existsSync(spellsPath) || !fs.existsSync(npcsPath)) {
      return;
    }

    const rawItems = JSON.parse(fs.readFileSync(itemsPath, 'utf8')) as DelveWikiItemRow[];
    const rawSpells = JSON.parse(fs.readFileSync(spellsPath, 'utf8')) as DelveWikiSpellRow[];
    const rawNpcs = JSON.parse(fs.readFileSync(npcsPath, 'utf8')) as {
      npcs?: DelveWikiNpcRow[];
    };

    const comp = new Pf2eBilingualCompendium([
      ...ingestDelveWikiItems(rawItems),
      ...ingestDelveWikiSpells(rawSpells),
      ...ingestDelveWikiNpcs(rawNpcs.npcs ?? []),
    ]);

    expect(comp.size).toBeGreaterThan(8000);

    // Median latency over 7 runs after a JIT warm-up (robust under parallel test-worker CPU load)
    const medianMs = (q: Parameters<typeof comp.search>[0]): number => {
      comp.search(q);
      const samples: number[] = [];
      for (let i = 0; i < 7; i++) samples.push(comp.search(q).durationMs);
      samples.sort((a, b) => a - b);
      return samples[3]!;
    };

    const resEn = comp.search({ text: 'Fireball', categories: ['spell'] });
    expect(resEn.entries.length).toBeGreaterThan(0);
    expect(resEn.entries[0]?.nameEn.toLowerCase()).toContain('fireball');
    expect(medianMs({ text: 'Fireball', categories: ['spell'] })).toBeLessThan(15 * PERF_SLACK);

    const resRu = comp.search({ text: 'Огненный шар' });
    expect(resRu.entries.length).toBeGreaterThan(0);
    expect(medianMs({ text: 'Огненный шар' })).toBeLessThan(15 * PERF_SLACK);

    const npcRes = comp.search({ text: 'goblin', categories: ['npc'] });
    expect(npcRes.entries.length).toBeGreaterThan(0);
    expect(medianMs({ text: 'goblin', categories: ['npc'] })).toBeLessThan(15 * PERF_SLACK);
  });
});
