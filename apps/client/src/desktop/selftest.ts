import { USER_ROLES, createDocument, runStorageConformance } from '@delve/shared';
import { sliceImageAssetToPyramid } from '@delve/engine';
import { ClientStateEngine, HostStateEngine, LanWebSocketPeerLink } from '@delve/networking';
import type { DesktopRuntime } from './runtime.js';

interface StepResult {
  name: string;
  ok: boolean;
  ms: number;
  detail?: unknown;
  error?: string;
}

/**
 * End-to-end self-test of the packaged desktop app (`DELVE_SELFTEST=<report.json>`, see
 * apps/desktop/scripts/selftest.mjs): the real webview talks to the real Rust shell — SQLite storage
 * contract, native tile slicing through the engine, FTS search on 15 000 documents, and a full host ↔ player
 * handshake over the LAN WebSocket server. Writes a JSON report and exits with its status.
 */
export async function runDesktopSelftest(rt: DesktopRuntime): Promise<void> {
  const steps: StepResult[] = [];
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      steps.push({ name, ok: true, ms: Math.round(performance.now() - t0), detail });
    } catch (err) {
      steps.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - t0),
        error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err),
      });
    }
  };
  const storage = rt.storage;
  const status = document.createElement('pre');
  status.textContent = 'Delve self-test…';
  document.body.appendChild(status);

  await step('storage contract (SQLite WAL + FTS5)', async () => {
    const results = await runStorageConformance(storage, 'sqlite');
    const failed = results.filter((r) => !r.ok);
    if (failed.length) throw new Error(JSON.stringify(failed));
    return results.map((r) => `${r.name}: ${r.ms} ms`);
  });

  let tileHash = '';
  await step('native tile pyramid (Rust + WebP) through the engine', async () => {
    const canvas = new OffscreenCanvas(1300, 700);
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 1300, 700);
    grad.addColorStop(0, '#1c1c1e');
    grad.addColorStop(1, '#c9b07a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1300, 700);
    const png = new Uint8Array(
      await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
    );
    const t0 = performance.now();
    const manifest = await sliceImageAssetToPyramid(png, 'image/png', storage, {
      baseHash: 'selftest',
      profile: 'eco',
    });
    const sliceMs = Math.round(performance.now() - t0);
    const keys = Object.keys(manifest.tileHashes);
    if (manifest.spec.totalTiles !== 9 || keys.length !== 9) {
      throw new Error(`expected 9 tiles, got ${keys.length} (spec ${manifest.spec.totalTiles})`);
    }
    tileHash = manifest.tileHashes['0/2/1']!;
    const tile = await storage.getAsset(tileHash);
    if (!tile || tile.meta.mimeType !== 'image/webp') throw new Error('tile asset missing');
    const bitmap = await createImageBitmap(
      new Blob([tile.data.slice().buffer], { type: 'image/webp' }),
    );
    const size = [bitmap.width, bitmap.height];
    bitmap.close();
    if (size[0] !== 276 || size[1] !== 188) throw new Error(`edge tile size ${size.join('×')}`);
    return { sliceMs, tiles: keys.length, edgeTile: size };
  });

  await step('FTS5 search over 15 000 documents', async () => {
    const words = [
      'огненный',
      'ледяной',
      'шар',
      'стрела',
      'щит',
      'гоблин',
      'дракон',
      'зелье',
      'свиток',
      'клинок',
    ];
    const docs = Array.from({ length: 15_000 }, (_, i) =>
      createDocument('JournalEntry', {
        id: `fts-${i}`,
        // «огненный шар …» and «шар огненный …» (tokens match in any order): 300 of 15 000.
        name: `${words[i % 10]} ${words[Math.floor(i / 10) % 10]} №${i}`,
      }),
    );
    const t0 = performance.now();
    await storage.putDocumentsBatch('selftest-fts', 'JournalEntry', docs);
    const insertMs = Math.round(performance.now() - t0);
    const times: number[] = [];
    let hits = 0;
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      const found = await storage.listDocuments('selftest-fts', 'JournalEntry', {
        search: 'огненный шар',
        limit: 50,
      });
      times.push(performance.now() - t);
      hits = found.length;
    }
    times.sort((a, b) => a - b);
    const p50 = Math.round(times[10]! * 10) / 10;
    const total = await storage.countDocuments('selftest-fts', 'JournalEntry', {
      search: 'огненный шар',
    });
    await storage.deleteWorld('selftest-fts');
    if (hits !== 50 || total !== 300) throw new Error(`hits ${hits}, total ${total}`);
    return { insertMs, searchP50Ms: p50, searchMaxMs: Math.round(times[19]! * 10) / 10, total };
  });

  await step('LAN server: host ↔ player handshake, assets and client over HTTP', async () => {
    const world = createDocument('World', { title: 'Самопроверка LAN' });
    const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    const host = new HostStateEngine({ world, gmUser: gm, batchWindowMs: 0 });
    const info = await rt.lan.start({
      loopbackOnly: true,
      port: 0,
      onPeer: (link) => host.attachPeer(link),
    });
    try {
      await rt.lan.setPublicInfo({ roomCode: 'DLV-TEST', worldTitle: world.title });
      const base = `http://127.0.0.1:${info.port}`;
      const lanInfo = (await (await fetch(`${base}/delve-lan.json`)).json()) as Record<
        string,
        unknown
      >;
      if (lanInfo.app !== 'delve-tabletop-hub' || lanInfo.roomCode !== 'DLV-TEST') {
        throw new Error(`bad /delve-lan.json: ${JSON.stringify(lanInfo)}`);
      }
      const assetRes = await fetch(`${base}/assets/${tileHash}`);
      if (assetRes.status !== 200 || assetRes.headers.get('content-type') !== 'image/webp') {
        throw new Error(
          `asset over HTTP: ${assetRes.status} ${assetRes.headers.get('content-type')}`,
        );
      }
      // The whole client must load from the LAN server, not just its page: its build files live under
      // `/assets/` too, next to the world's content-addressed files.
      const page = await (await fetch(`${base}/`)).text();
      const files = [...page.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g)].map(
        (m) => m[1]!,
      );
      for (const file of files) {
        const res = await fetch(`${base}/${file}`);
        const type = res.headers.get('content-type') ?? '';
        if (res.status !== 200 || !/javascript|css/.test(type)) {
          throw new Error(`client file ${file} over HTTP: ${res.status} ${type}`);
        }
      }
      const servesClient = page.includes('id="app"') && files.some((f) => f.endsWith('.js'));
      if (!servesClient) throw new Error('the LAN server does not serve the web client');

      const link = new LanWebSocketPeerLink({
        peerId: 'selftest-player',
        url: `ws://127.0.0.1:${info.port}/ws`,
      });
      await link.connect();
      const player = new ClientStateEngine({
        auth: { displayName: 'Игрок LAN', authMethod: 'guest' },
        pingIntervalMs: 0,
      });
      const t0 = performance.now();
      const welcome = await player.connect(link);
      const handshakeMs = Math.round(performance.now() - t0);
      if (welcome.worldTitle !== 'Самопроверка LAN') throw new Error('wrong world in welcome');
      const players = host.getLobbyPlayers().map((p) => p.name);
      link.close('done');
      return { port: info.port, handshakeMs, players, servesClient, clientFiles: files.length };
    } finally {
      await rt.lan.stop();
    }
  });

  const ok = steps.every((s) => s.ok);
  const report = {
    ok,
    version: rt.info.version,
    platform: rt.info.platform,
    cpuThreads: rt.info.cpuThreads,
    userAgent: navigator.userAgent,
    steps,
  };
  status.textContent = JSON.stringify(report, null, 2);
  await rt.ipc.invoke('selftest_finish', { report, ok });
}
