// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { PluginManager } from '@delve/sdk';
import { createSystemPlugin } from '../bundleEntry.js';

describe('PF2e system bundle: compendium UUID resolver registration', () => {
  it('registers resolveUuid together with the existing browser methods', async () => {
    const manager = new PluginManager({ coreVersion: '1.5.0' });
    await manager.installPlugin(createSystemPlugin({ systemIdOverride: 'pf2e' }));
    await manager.enablePlugin('pf2e', 'world-1');
    const browser = manager.registry.getCompendiumBrowser();
    expect(browser?.id).toBe('pf2e-remaster-browser');
    expect(typeof browser?.resolveUuid).toBe('function');
    expect(typeof browser?.instantiateEntry).toBe('function');
    expect(typeof browser?.ensureLoaded).toBe('function');

    // Works before the browser UI is ever mounted (core fallback in tests).
    const resolved = await browser?.resolveUuid?.('Compendium.pf2e.spells-srd.Item.Fireball');
    expect(resolved).toMatchObject({
      status: 'ok',
      documentType: 'Item',
      matchedBy: 'name',
      packVerified: false,
    });
    await expect(browser?.resolveUuid?.('not-a-uuid')).resolves.toEqual({ status: 'invalid' });

    await manager.disablePlugin('pf2e', 'world-1');
    expect(manager.registry.getCompendiumBrowser()).toBeNull();
  });
});
