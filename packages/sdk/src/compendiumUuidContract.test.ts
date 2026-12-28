import { describe, expect, it } from 'vitest';
import type {
  CompendiumUuidCandidate,
  CompendiumUuidResolution,
  SystemCompendiumBrowserRegistration,
} from './contracts/index.js';
import { ExtensionRegistry } from './runtime/extensionRegistry.js';

describe('SDK compendium UUID resolver contract', () => {
  it('keeps resolveUuid optional for systems that do not implement it', () => {
    const registry = new ExtensionRegistry();
    const registration: SystemCompendiumBrowserRegistration = {
      id: 'legacy-browser',
      label: 'Legacy',
      component: {},
      instantiateEntry: async () => null,
    };
    const dispose = registry.registerCompendiumBrowser('legacy-system', registration);
    const current = registry.getCompendiumBrowser();
    expect(current).toBe(registration);
    expect(current?.resolveUuid).toBeUndefined();
    dispose();
    expect(registry.getCompendiumBrowser()).toBeNull();
  });

  it('registers an optional resolveUuid returning the discriminated union', async () => {
    const registry = new ExtensionRegistry();
    const candidate: CompendiumUuidCandidate = {
      entryId: 'fvtt-entry',
      documentType: 'Item',
      name: 'Shield Block',
      category: 'feat',
      source: 'Pathfinder Player Core',
    };
    const results: CompendiumUuidResolution[] = [
      {
        status: 'ok',
        entryId: 'fvtt-entry',
        documentType: 'Item',
        matchedBy: 'name',
        packVerified: false,
      },
      { status: 'ambiguous', candidates: [candidate] },
      { status: 'missing' },
      { status: 'unsupported' },
      { status: 'invalid' },
      { status: 'unavailable' },
    ];
    const registration: SystemCompendiumBrowserRegistration = {
      id: 'modern-browser',
      label: 'Modern',
      component: {},
      resolveUuid: async (uuid: string) =>
        uuid === 'Compendium.pf2e.feats-srd.Item.Shield Block' ? results[0]! : results[2]!,
    };
    const dispose = registry.registerCompendiumBrowser('modern-system', registration);
    const registered = registry.getCompendiumBrowser();
    await expect(
      registered?.resolveUuid?.('Compendium.pf2e.feats-srd.Item.Shield Block'),
    ).resolves.toEqual(results[0]);
    await expect(registered?.resolveUuid?.('missing')).resolves.toEqual({ status: 'missing' });
    expect(results).toHaveLength(6);
    dispose();
  });
});
