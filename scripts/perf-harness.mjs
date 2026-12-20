#!/usr/bin/env node
/* global console, setTimeout, clearTimeout, WebSocket, URL, performance */
/**
 * Load test of the built web client (`npm run build` first) in headless Chrome/Edge driven over the
 * Chrome DevTools Protocol — real input events, real renderer, real workers:
 *
 *   node scripts/perf-harness.mjs [--profile eco] [--cpu 4] [--gpu software|hardware] [--heap 512]
 *                                 [--out report.json]
 *
 * Scene (apps/client/src/perf/stress.ts): 8192×8192 tiled map, 100 tokens, 500 walls, 40 lights, 6 players
 * moving tokens through host-authoritative delta sync. Weak-PC simulation: CPU throttling (`--cpu`), a
 * software GPU (SwiftShader, slower than any integrated GPU) and a capped JS heap (`--heap` MB, as on a
 * 4 GB machine). Measures CPU of all browser processes (SystemInfo.getProcessInfo), main-thread busy time,
 * renders and frame times per phase: idle → pan → zoom → token drag → 6 players → idle.
 */
import { spawn } from 'node:child_process';
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import process from 'node:process';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((s) => {
      const [k, ...v] = s.trim().split(/\s+/);
      return [k, v.join(' ') || 'true'];
    }),
);
const profile = args.profile ?? 'eco';
const cpuRate = Number(args.cpu ?? 4);
const gpu = args.gpu ?? 'software';
const heapMb = Number(args.heap ?? 512);
// `--cpuprofile players`: sample the main thread during the phases whose name contains this text.
const cpuProfilePhase = args.cpuprofile ?? null;
const dist = resolve(args.dist ?? 'apps/client/dist');
if (!existsSync(join(dist, 'index.html'))) {
  console.error('apps/client/dist not found: run `npm run build` first.');
  process.exit(1);
}

// --- static server for the built client ---------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let file = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
  if (!file.startsWith(dist + sep) && file !== dist) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const appUrl = `http://127.0.0.1:${server.address().port}/?perf=stress&profile=${profile}`;

// --- browser ------------------------------------------------------------------------------------
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const browserPath = candidates.find((p) => existsSync(p));
if (!browserPath) {
  console.error('No Chrome/Edge found: set CHROME_PATH.');
  process.exit(1);
}
const userDir = mkdtempSync(join(tmpdir(), 'delve-perf-'));
const flags = [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${userDir}`,
  '--window-size=1366,768',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-background-timer-throttling',
  `--js-flags=--max-old-space-size=${heapMb}`,
  ...(gpu === 'software'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist']),
  'about:blank',
];
const browser = spawn(browserPath, flags, { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolveWs, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('browser did not start')), 30_000);
  browser.stderr.on('data', (d) => {
    buf += d.toString();
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) {
      clearTimeout(t);
      resolveWs(m[1]);
    }
  });
});

function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: ok, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else ok(msg.result);
    }
  };
  const opened = new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  return {
    opened,
    send: (method, params = {}, sessionId) =>
      new Promise((ok, reject) => {
        id += 1;
        pending.set(id, { resolve: ok, reject });
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      }),
    close: () => ws.close(),
  };
}

const conn = cdp(wsUrl);
await conn.opened;
const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true });
const page = (method, params) => conn.send(method, params, sessionId);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = async (expression) => {
  const res = await page('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails));
  return res.result.value;
};

await page('Performance.enable', { timeDomain: 'timeTicks' });
await page('Emulation.setCPUThrottlingRate', { rate: cpuRate });
await page('Emulation.setDeviceMetricsOverride', {
  width: 1366,
  height: 768,
  deviceScaleFactor: 1,
  mobile: false,
});
// Baseline: the same headless browser on an empty page (its own overhead, plus the cost of the
// DevTools CPU throttler itself), so the app's idle cost can be told apart.
async function processCpuSecondsEarly() {
  const { processInfo } = await conn.send('SystemInfo.getProcessInfo');
  return processInfo.reduce((sum, p) => sum + p.cpuTime, 0);
}
const base0 = await processCpuSecondsEarly();
const baseT0 = performance.now();
await new Promise((r) => setTimeout(r, 8000));
const baselineCpuPct =
  Math.round(
    (((await processCpuSecondsEarly()) - base0) / ((performance.now() - baseT0) / 1000)) * 1000,
  ) / 10;
console.log(JSON.stringify({ baseline: 'about:blank', cpuAllProcessesPct: baselineCpuPct }));
await page('Page.navigate', { url: appUrl });
const info = await evaluate(
  `new Promise((ok, err) => { const t0 = Date.now(); (function wait() {
     if (window.__delvePerf) window.__delvePerf.ready.then(ok, err);
     else if (Date.now() - t0 > 60000) err('perf page did not load'); else setTimeout(wait, 50); })(); })`,
);

async function processCpuSeconds() {
  const { processInfo } = await conn.send('SystemInfo.getProcessInfo');
  return processInfo.reduce((s, p) => s + p.cpuTime, 0);
}
async function pageMetrics() {
  const { metrics } = await page('Performance.getMetrics');
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
}

const phases = [];
async function topFunctions(profileData, limit = 25) {
  const dt =
    (profileData.endTime - profileData.startTime) / Math.max(1, profileData.samples.length);
  const self = new Map();
  for (const n of profileData.nodes) {
    const f = n.callFrame;
    const key = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (n.hitCount ?? 0) * dt);
  }
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  if (process.env.DELVE_PERF_INCLUSIVE) {
    // Inclusive time per function name (who triggers the expensive work).
    const byId = new Map(profileData.nodes.map((n) => [n.id, n]));
    const memo = new Map();
    const incl = (n) => {
      if (memo.has(n.id)) return memo.get(n.id);
      let t = (n.hitCount ?? 0) * dt;
      for (const c of n.children ?? []) t += incl(byId.get(c));
      memo.set(n.id, t);
      return t;
    };
    const underEmit = new Map();
    for (const n of profileData.nodes) {
      if (n.callFrame.functionName !== 'emit') continue;
      for (const c of n.children ?? []) {
        const child = byId.get(c);
        const f = child.callFrame;
        const key = `${f.functionName || '(anonymous)'}:${f.lineNumber + 1}`;
        underEmit.set(key, (underEmit.get(key) ?? 0) + incl(child));
      }
    }
    console.log(
      [...underEmit.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([fn, us]) => `  emit-> ${((us / total) * 100).toFixed(1).padStart(5)}%  ${fn}`)
        .join('\n'),
    );
    const parentOf = new Map();
    for (const n of profileData.nodes) for (const c of n.children ?? []) parentOf.set(c, n);
    const callers = new Map();
    for (const n of profileData.nodes) {
      if (
        !['stroke', 'fill', 'clear', 'moveTo', 'lineTo', 'circle', 'rect', 'poly'].includes(
          n.callFrame.functionName,
        )
      )
        continue;
      // Walk up to the first frame outside Pixi's Graphics API.
      let p = parentOf.get(n.id);
      while (
        p &&
        [
          'stroke',
          'fill',
          'clear',
          'moveTo',
          'lineTo',
          'circle',
          'rect',
          'poly',
          '_callContextMethod',
        ].includes(p.callFrame.functionName)
      )
        p = parentOf.get(p.id);
      const key = p
        ? `${p.callFrame.functionName || '(anonymous)'}:${p.callFrame.lineNumber + 1}`
        : '?';
      callers.set(key, (callers.get(key) ?? 0) + incl(n));
    }
    console.log(
      [...callers.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([fn, us]) => `  draw<- ${((us / total) * 100).toFixed(1).padStart(5)}%  ${fn}`)
        .join('\n'),
    );
    const agg = new Map();
    for (const n of profileData.nodes) {
      const name = n.callFrame.functionName;
      if (!name) continue;
      agg.set(name, (agg.get(name) ?? 0) + incl(n));
    }
    console.log(
      [...agg.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 45)
        .map(([fn, us]) => `  incl ${((us / total) * 100).toFixed(1).padStart(5)}%  ${fn}`)
        .join('\n'),
    );
  }
  return [...self.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(
      ([fn, us]) =>
        `${((us / total) * 100).toFixed(1).padStart(5)}%  ${(us / 1000).toFixed(0).padStart(6)} ms  ${fn}`,
    );
}

async function phase(name, fn) {
  const profiling = cpuProfilePhase && name.includes(cpuProfilePhase);
  if (profiling) {
    await page('Profiler.enable');
    await page('Profiler.setSamplingInterval', { interval: 200 });
    await page('Profiler.start');
  }
  const cpu0 = await processCpuSeconds();
  const m0 = await pageMetrics();
  const d0 = await evaluate('window.__delvePerf.diag()');
  const t0 = performance.now();
  const extra = await fn();
  const wall = (performance.now() - t0) / 1000;
  const cpu1 = await processCpuSeconds();
  const m1 = await pageMetrics();
  const d1 = await evaluate('window.__delvePerf.diag()');
  const result = {
    name,
    seconds: Math.round(wall * 10) / 10,
    // Share of one CPU core used by all browser processes (renderer, GPU, workers, network).
    cpuAllProcessesPct: Math.round(((cpu1 - cpu0) / wall) * 1000) / 10,
    mainThreadBusyPct: Math.round(((m1.TaskDuration - m0.TaskDuration) / wall) * 1000) / 10,
    renders: d1.totalRenders - d0.totalRenders,
    rendersPerSecond: Math.round(((d1.totalRenders - d0.totalRenders) / wall) * 10) / 10,
    jsHeapMb: Math.round((m1.JSHeapUsedSize / 1048576) * 10) / 10,
    vramMb: Math.round((d1.vramBytes / 1048576) * 10) / 10,
    visibilityComputeMs: Math.round(d1.visibilityComputeMs * 100) / 100,
    ...extra,
  };
  phases.push(result);
  console.log(JSON.stringify(result));
  if (profiling) {
    const { profile: data } = await page('Profiler.stop');
    console.log(`CPU profile (${name}), top self time:\n${(await topFunctions(data)).join('\n')}`);
  }
  return result;
}

const mouse = (type, x, y, button = 'none', extra = {}) =>
  page('Input.dispatchMouseEvent', { type, x, y, button, ...extra });

await sleep(3000); // let initial tile streaming and vision settle

await phase('idle', async () => {
  await sleep(10_000);
  return {};
});

await phase('pan (middle-button drag)', async () => {
  const stats = evaluate('window.__delvePerf.frameStats(6000)');
  await mouse('mousePressed', 683, 384, 'middle', { buttons: 4, clickCount: 1 });
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    const a = ((Date.now() - t0) / 6000) * Math.PI * 4;
    await mouse('mouseMoved', 683 + Math.cos(a) * 300, 384 + Math.sin(a) * 200, 'middle', {
      buttons: 4,
    });
    await sleep(16);
  }
  await mouse('mouseReleased', 683, 384, 'middle', { buttons: 0, clickCount: 1 });
  return { frames: await stats };
});

await phase('zoom (wheel)', async () => {
  const stats = evaluate('window.__delvePerf.frameStats(4000)');
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < 4000) {
    await mouse('mouseWheel', 683, 384, 'none', { deltaX: 0, deltaY: i++ % 20 < 10 ? -120 : 120 });
    await sleep(50);
  }
  return { frames: await stats };
});

await phase('token drag with vision (8 cells)', async () => {
  const p = await evaluate('window.__delvePerf.heroScreenPoint(0)');
  const stats = evaluate('window.__delvePerf.frameStats(3000)');
  await mouse('mouseMoved', p.x, p.y);
  await mouse('mousePressed', p.x, p.y, 'left', { buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 60; i++) {
    await mouse('mouseMoved', p.x + i * 4, p.y + i * 2, 'left', { buttons: 1 });
    await sleep(25);
  }
  await mouse('mouseReleased', p.x + 240, p.y + 120, 'left', { buttons: 0, clickCount: 1 });
  return { frames: await stats };
});

await phase('6 players moving tokens (4 moves/s each)', async () => {
  await evaluate('window.__delvePerf.startPlayers(4)');
  const frames = await evaluate('window.__delvePerf.frameStats(10000)');
  const network = await evaluate('window.__delvePerf.stopPlayers()');
  return { frames, network };
});

await sleep(2000);
await phase('idle after load', async () => {
  await sleep(10_000);
  return {};
});

const report = {
  date: new Date().toISOString(),
  browser: (await conn.send('Browser.getVersion')).product,
  gpu,
  cpuThrottling: cpuRate,
  jsHeapLimitMb: heapMb,
  baselineCpuPct,
  info,
  phases,
};
if (args.out) writeFileSync(args.out, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ summary: report.info, browser: report.browser }));

conn.close();
browser.kill();
server.close();
await sleep(500);
try {
  rmSync(userDir, { recursive: true, force: true });
} catch {
  // the browser may still hold files for a moment
}
