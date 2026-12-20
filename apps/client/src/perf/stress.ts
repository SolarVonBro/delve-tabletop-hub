import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type AmbientLightDocument,
  type PerformanceProfile,
  type SceneDocument,
  type WallDocument,
} from '@delve/shared';
import { VttCanvasEngine, createBenchmark8kScene, createWallFromPreset } from '@delve/engine';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';

/**
 * Load-test page (`?perf=stress`), driven by scripts/perf-harness.mjs over the Chrome DevTools Protocol:
 * the real canvas engine with the Phase 14 stress scene (8K map, 100 tokens, 500 walls, 40 lights) and a
 * host session with 6 players moving their tokens through the real delta sync. The harness measures CPU,
 * frames and memory from the outside; this page only builds the scene and exposes small hooks.
 */
export interface StressPerfApi {
  ready: Promise<StressInfo>;
  diag(): ReturnType<VttCanvasEngine['getDiagnostics']>;
  heroScreenPoint(index: number): { x: number; y: number };
  frameStats(
    ms: number,
  ): Promise<{ frames: number; fps: number; p50: number; p95: number; max: number }>;
  startPlayers(hz: number): void;
  stopPlayers(): Promise<PlayerStats>;
}

export interface StressInfo {
  loadMs: number;
  renderer: string;
  profile: PerformanceProfile;
  tokens: number;
  walls: number;
  lights: number;
  players: number;
  sceneSize: string;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
}

export interface PlayerStats {
  movesSent: number;
  movesApplied: number;
  hostSeq: number;
  avgHostApplyMs: number;
  maxHostApplyMs: number;
  avgMoveRoundTripMs: number;
}

function extraWalls(count: number, size: number): WallDocument[] {
  // Rooms of 4 walls each on a regular grid, plus doors: a dungeon-like wall density over the whole map.
  const walls: WallDocument[] = [];
  const cell = 640;
  for (let i = 0; walls.length < count; i++) {
    const col = i % 12;
    const row = Math.floor(i / 12);
    const x = 200 + col * cell;
    const y = 200 + row * cell;
    if (x + cell > size || y + cell > size) break;
    const m = 120;
    const sides: Array<[number, number, number, number]> = [
      [x + m, y + m, x + cell - m, y + m],
      [x + cell - m, y + m, x + cell - m, y + cell - m],
      [x + cell - m, y + cell - m, x + m, y + cell - m],
      [x + m, y + cell - m, x + m, y + m],
    ];
    sides.forEach((c, k) => {
      if (walls.length < count)
        walls.push(createWallFromPreset(k === 2 && i % 3 === 0 ? 'door' : 'normal', c));
    });
  }
  return walls;
}

function extraLights(count: number, size: number): AmbientLightDocument[] {
  return Array.from({ length: count }, (_, i) =>
    createDocument('AmbientLight', {
      x: 300 + ((i * 977) % (size - 600)),
      y: 300 + ((i * 613) % (size - 600)),
      config: {
        bright: 15 + (i % 3) * 5,
        dim: 35 + (i % 4) * 5,
        color: i % 2 ? '#ffb05c' : '#9ec5ff',
        alpha: 0.45,
        animation:
          i % 3 === 0
            ? { type: 'torch', speed: 5, intensity: 4, reverse: false }
            : { type: 'none', speed: 5, intensity: 5, reverse: false },
      },
    }),
  );
}

export async function runStressPage(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const profile = (params.get('profile') ?? 'eco') as PerformanceProfile;
  const tokenCount = Number(params.get('tokens') ?? 100);
  const wallCount = Number(params.get('walls') ?? 500);
  const lightCount = Number(params.get('lights') ?? 40);
  const playerCount = Number(params.get('players') ?? 6);

  document.body.style.margin = '0';
  document.body.style.background = '#1c1c1e';
  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;inset:0;';
  document.body.appendChild(container);

  let resolveReady!: (info: StressInfo) => void;
  let rejectReady!: (err: unknown) => void;
  const ready = new Promise<StressInfo>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });

  let engine: VttCanvasEngine | null = null;
  let host: HostStateEngine | null = null;
  const players: Array<{
    client: ClientStateEngine;
    tokenId: string;
    step: number;
    x: number;
    y: number;
  }> = [];
  let sceneId = '';
  let gridSize = 100;
  let timer: number | null = null;
  const applyTimes: number[] = [];
  const roundTrips: number[] = [];
  let movesSent = 0;
  let movesApplied = 0;

  const api: StressPerfApi = {
    ready,
    diag: () => engine!.getDiagnostics(),
    heroScreenPoint: (index) => {
      // Centers the camera on the hero (as a GM would before dragging it) and returns its screen point.
      const t = engine!.tokens
        .getVisibleTokensSorted()
        .map((v) => v.document)
        .filter((tok) => tok.disposition === 'friendly')[index]!;
      const cx = t.x + (t.width * gridSize) / 2;
      const cy = t.y + (t.height * gridSize) / 2;
      engine!.camera.setPosition(cx, cy, 0.8);
      engine!.scheduler.markDirty();
      return engine!.camera.worldToScreen(cx, cy);
    },
    frameStats: (ms) =>
      new Promise((resolve) => {
        const deltas: number[] = [];
        const end = performance.now() + ms;
        let last = performance.now();
        const tick = (now: number) => {
          deltas.push(now - last);
          last = now;
          if (now < end) requestAnimationFrame(tick);
          else {
            const sorted = [...deltas].sort((a, b) => a - b);
            const q = (p: number) =>
              Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]! * 10) /
              10;
            resolve({
              frames: deltas.length,
              fps: Math.round((deltas.length / ms) * 1000 * 10) / 10,
              p50: q(0.5),
              p95: q(0.95),
              max: q(1),
            });
          }
        };
        requestAnimationFrame(tick);
      }),
    startPlayers: (hz) => {
      if (timer !== null) return;
      timer = window.setInterval(() => {
        for (const p of players) {
          p.step += 1;
          // Each player walks a small square around its start (one grid step per tick).
          const dir = Math.floor(p.step / 4) % 4;
          const dx = [100, 0, -100, 0][dir]!;
          const dy = [0, 100, 0, -100][dir]!;
          const sent = performance.now();
          movesSent += 1;
          void p.client
            .moveTokenOptimistic(sceneId, p.tokenId, (p.x += dx), (p.y += dy))
            .then(() => roundTrips.push(performance.now() - sent))
            .catch(() => undefined);
        }
      }, 1000 / hz);
    },
    stopPlayers: async () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      await new Promise((r) => setTimeout(r, 300));
      const avg = (a: number[]) =>
        a.length ? Math.round((a.reduce((s, v) => s + v, 0) / a.length) * 100) / 100 : 0;
      const stats: PlayerStats = {
        movesSent,
        movesApplied,
        hostSeq: host!.getSeq(),
        avgHostApplyMs: avg(applyTimes),
        maxHostApplyMs: Math.round(Math.max(0, ...applyTimes) * 100) / 100,
        avgMoveRoundTripMs: avg(roundTrips),
      };
      applyTimes.length = 0;
      roundTrips.length = 0;
      movesSent = 0;
      movesApplied = 0;
      return stats;
    },
  };
  (window as unknown as { __delvePerf: StressPerfApi }).__delvePerf = api;

  try {
    const t0 = performance.now();
    const storage = new MemoryStorageAdapter();
    await storage.open();
    engine = new VttCanvasEngine({ container, initialProfile: profile, isGm: true, storage });
    const renderer = await engine.init();

    const bundle = createBenchmark8kScene(tokenCount);
    const scene = bundle.scene;
    scene.walls = [...scene.walls, ...extraWalls(wallCount - scene.walls.length, scene.width)];
    scene.lights = [...scene.lights, ...extraLights(lightCount - scene.lights.length, scene.width)];
    sceneId = scene.id;
    gridSize = scene.grid.size;

    // Player characters: the first heroes get actors their players own (host ACL for token moves).
    const heroes = scene.tokens.filter((t) => t.disposition === 'friendly').slice(0, playerCount);
    const actors = heroes.map((t) =>
      createDocument('Actor', {
        name: t.name,
        type: 'character',
        ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
      }),
    );
    heroes.forEach((t, i) => {
      t.actorId = actors[i]!.id;
    });

    engine.loadScene(scene, { resourcesByTokenId: bundle.resourcesByTokenId });
    // The heroes' corner of the map: the 6 player tokens stay in view.
    engine.camera.setPosition(2000, 1400, 0.5);

    const world = createDocument('World', { title: 'Нагрузочный тест', activeSceneId: scene.id });
    const gm = createDocument('User', { name: 'Мастер', role: USER_ROLES.GM });
    host = new HostStateEngine({ world, gmUser: gm, batchWindowMs: 16 });
    for (const a of actors) host.upsertDocument('Actor', a, { broadcast: false });
    host.upsertDocument('Scene', scene, { broadcast: false });

    // Host-side: every accepted player move is drawn on the GM's canvas (vision/fog recomputed in the worker).
    host.onMutation(({ collection, id, doc }) => {
      if (collection !== 'Scene' || id !== sceneId || !doc) return;
      const t = performance.now();
      const tokens = (doc as SceneDocument).tokens;
      for (const p of players) {
        const tok = tokens.find((x) => x.id === p.tokenId);
        const cur = engine!.tokens.getToken(p.tokenId);
        if (tok && cur && (cur.x !== tok.x || cur.y !== tok.y)) {
          engine!.tokens.moveToken(tok.id, tok.x, tok.y, {
            animate: true,
            durationMs: 150,
            freeMove: true,
          });
          movesApplied += 1;
        }
      }
      applyTimes.push(performance.now() - t);
    });

    for (let i = 0; i < heroes.length; i++) {
      const pair = createMemoryTransportPair(`perf_player_${i}`, {
        oneWayLatencyMs: 10 + (i % 3) * 10,
      });
      host.attachPeer(pair.hostLink);
      const client = new ClientStateEngine({
        auth: { displayName: `Игрок ${i + 1}`, authMethod: 'guest' },
        pingIntervalMs: 0,
      });
      await client.connect(pair.clientLink);
      await client.selectCharacter(actors[i]!.id);
      players.push({ client, tokenId: heroes[i]!.id, step: 0, x: heroes[i]!.x, y: heroes[i]!.y });
    }
    await new Promise((r) => setTimeout(r, 200));

    const nav = navigator as Navigator & { deviceMemory?: number };
    resolveReady({
      loadMs: Math.round(performance.now() - t0),
      renderer,
      profile,
      tokens: scene.tokens.length,
      walls: scene.walls.length,
      lights: scene.lights.length,
      players: players.length,
      sceneSize: `${scene.width}×${scene.height}`,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemoryGb: nav.deviceMemory ?? null,
    });
  } catch (err) {
    rejectReady(err instanceof Error ? `${err.message}\n${err.stack}` : String(err));
  }
}
