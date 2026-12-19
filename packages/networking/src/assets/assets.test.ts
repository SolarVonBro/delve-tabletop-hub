import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter, USER_ROLES, createDocument } from '@delve/shared';
import { ASSET_PRIORITIES } from '../protocol/index.js';
import { ClientStateEngine, HostStateEngine } from '../sync/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientAssetManager, HostAssetServer } from './index.js';

function makeDeterministicBytes(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  let x = seed | 1;
  for (let i = 0; i < size; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = x & 0xff;
  }
  return out;
}

describe('@delve/networking — SHA-256 Chunked Asset Transfer & Cache', () => {
  it('streams prioritized 64 KB chunks (CRITICAL preview before LOW audio), deduplicates cached assets (0 bytes), and bypasses host for CDN URLs', async () => {
    const hostStorage = new MemoryStorageAdapter();
    const clientStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    await clientStorage.open();

    const world = createDocument('World', { title: 'Ассет-тест' });
    const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
    const host = new HostStateEngine({ world, gmUser: gm, storage: hostStorage, batchWindowMs: 0 });
    const hostAssets = new HostAssetServer({
      host,
      storage: hostStorage,
      chunkSize: 64 * 1024,
      maxChunksPerTick: 2,
      pumpDelayMs: 1,
    });

    const pair = createMemoryTransportPair('peer_asset');
    host.attachPeer(pair.hostLink);

    const client = new ClientStateEngine({
      auth: { displayName: 'Игрок', authMethod: 'guest' },
    });

    const cdnBytes = makeDeterministicBytes(90 * 1024, 999);
    const clientAssets = new ClientAssetManager({
      client,
      storage: clientStorage,
      fetchImpl: async () => new Response(cdnBytes, { status: 200 }),
    });

    await client.connect(pair.clientLink);

    // Register 4 tiered assets on host:
    // - LOW audio (260 KB = 5 chunks)
    // - CRITICAL map low-LOD preview (80 KB = 2 chunks)
    // - HIGH token portrait (40 KB = 1 chunk)
    // - NORMAL CDN map background (90 KB, fetched directly from CDN)
    const audioBytes = makeDeterministicBytes(260 * 1024, 10);
    const previewBytes = makeDeterministicBytes(80 * 1024, 20);
    const portraitBytes = makeDeterministicBytes(40 * 1024, 30);

    const audioEntry = await hostAssets.registerAsset(audioBytes, {
      mimeType: 'audio/ogg',
      priority: ASSET_PRIORITIES.LOW,
      filename: 'tavern-ambient.ogg',
    });
    const previewEntry = await hostAssets.registerAsset(previewBytes, {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.CRITICAL,
      filename: 'tavern-4k-lod0.webp',
    });
    const portraitEntry = await hostAssets.registerAsset(portraitBytes, {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.HIGH,
      filename: 'elara-portrait.webp',
    });
    const cdnEntry = await hostAssets.registerAsset(cdnBytes, {
      mimeType: 'image/webp',
      priority: ASSET_PRIORITIES.NORMAL,
      filename: 'delve-cdn-banner.webp',
      cdnUrl: 'https://cdn.delve.app/assets/banner.webp',
    });

    // Host sends manifest in deliberately scrambled order (LOW first!)
    hostAssets.sendManifest('peer_asset', [audioEntry, cdnEntry, portraitEntry, previewEntry]);

    const [gotPreview, gotPortrait, gotAudio, gotCdn] = await Promise.all([
      clientAssets.waitForAsset(previewEntry.hash),
      clientAssets.waitForAsset(portraitEntry.hash),
      clientAssets.waitForAsset(audioEntry.hash),
      clientAssets.waitForAsset(cdnEntry.hash),
    ]);

    expect(gotPreview).toEqual(previewBytes);
    expect(gotPortrait).toEqual(portraitBytes);
    expect(gotAudio).toEqual(audioBytes);
    expect(gotCdn).toEqual(cdnBytes);

    // CRITICAL preview and HIGH portrait must finish over P2P strictly BEFORE LOW audio!
    const order = clientAssets.getCompletionOrder();
    expect(order.indexOf(previewEntry.hash)).toBeLessThan(order.indexOf(audioEntry.hash));
    expect(order.indexOf(portraitEntry.hash)).toBeLessThan(order.indexOf(audioEntry.hash));

    // CDN asset never taxed host upload bandwidth!
    const statsAfterFirst = clientAssets.getProgress();
    expect(statsAfterFirst.cdnHits).toBe(1);
    expect(statsAfterFirst.p2pHits).toBe(3);
    expect(statsAfterFirst.bytesFromCdn).toBe(cdnBytes.byteLength);
    expect(statsAfterFirst.bytesFromHost).toBe(
      previewBytes.byteLength + portraitBytes.byteLength + audioBytes.byteLength,
    );

    // Second session / scene reload: ALL 4 assets are now in local OPFS/IndexedDB cache -> 0 bytes sent!
    const hostBytesBeforeReload = hostAssets.getStats().bytesServed;
    await clientAssets.processManifest([audioEntry, cdnEntry, portraitEntry, previewEntry]);
    expect(hostAssets.getStats().bytesServed).toBe(hostBytesBeforeReload);
    expect(clientAssets.getProgress().cacheHits).toBe(4);

    clientAssets.dispose();
    hostAssets.dispose();
    client.dispose();
    host.dispose();
  });
});
