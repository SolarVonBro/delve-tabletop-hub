import { describe, expect, it } from 'vitest';
import {
  CORE_DOCUMENT_TYPES,
  MemoryStorageAdapter,
  runStorageConformance,
  type CoreDocumentType,
  type DocumentQuery,
} from '@delve/shared';
import { sliceImageAssetToPyramid } from '@delve/engine';
import { DesktopStorageAdapter } from './desktopStorage';
import { DesktopLanServer, type DesktopLanPeerLink } from './lanServer';
import type { DesktopIpc, IpcArgs } from './ipc';

type Rec = Record<string, unknown>;
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/**
 * Stand-in for the Rust commands (apps/desktop/src-tauri/src/commands.rs) with the same wire formats:
 * JSON documents, raw asset bodies with `x-*` headers, packed `asset_get` responses. The real shell runs
 * the same contract in its packaged self-test.
 */
function fakeShell() {
  const mem = new MemoryStorageAdapter();
  void mem.open();
  const calls: string[] = [];
  const ipc: DesktopIpc = {
    async invoke<T>(
      cmd: string,
      rawArgs?: IpcArgs,
      options?: { headers?: Record<string, string> },
    ) {
      calls.push(cmd);
      const a = (
        rawArgs instanceof Uint8Array || rawArgs instanceof ArrayBuffer ? {} : clone(rawArgs ?? {})
      ) as Rec;
      const h = (k: string) => decodeURIComponent(options?.headers?.[k] ?? '');
      const world = a.world as string;
      const col = a.collection as CoreDocumentType;
      const q = (a.query ?? undefined) as DocumentQuery | undefined;
      const out = async (): Promise<unknown> => {
        switch (cmd) {
          case 'storage_get':
            return mem.getDocument(world, col, a.id as string);
          case 'storage_put':
            return mem.putDocumentsBatch(world, col, a.docs as never[]);
          case 'storage_delete':
            return mem.deleteDocument(world, col, a.id as string);
          case 'storage_list':
            return mem.listDocuments(world, col, q);
          case 'storage_count':
            return mem.countDocuments(world, col, q);
          case 'storage_list_worlds':
            return mem.listWorlds();
          case 'storage_delete_world':
            return mem.deleteWorld(world);
          case 'storage_clear':
            return mem.clear();
          case 'storage_apply':
            return mem.transaction(world, async (tx) => {
              if (a.replaceWorld) await mem.deleteWorld(world);
              for (const op of a.ops as Rec[]) {
                if (op.op === 'put') await tx.putDocument(op.collection as never, op.doc as never);
                else await tx.deleteDocument(op.collection as never, op.id as string);
              }
            });
          case 'storage_export': {
            const res: Rec = {};
            for (const c of CORE_DOCUMENT_TYPES) {
              const docs = await mem.listDocuments(world, c);
              if (docs.length) res[c] = docs;
            }
            return res;
          }
          case 'storage_stats':
            return { ...(await mem.getStorageStats()), backend: 'sqlite' };
          case 'asset_put':
            return mem.putAsset(new Uint8Array(rawArgs as Uint8Array), {
              mimeType: h('x-mime'),
              filename: h('x-filename') || undefined,
              hash: h('x-hash') || undefined,
            });
          case 'asset_get': {
            const found = await mem.getAsset(a.hash as string);
            if (!found) return new ArrayBuffer(0);
            const meta = new TextEncoder().encode(JSON.stringify(found.meta));
            const packed = new Uint8Array(4 + meta.length + found.data.length);
            new DataView(packed.buffer).setUint32(0, meta.length, true);
            packed.set(meta, 4);
            packed.set(found.data, 4 + meta.length);
            return packed.buffer;
          }
          case 'asset_has':
            return mem.hasAsset(a.hash as string);
          case 'asset_delete':
            return mem.deleteAsset(a.hash as string);
          case 'asset_list':
            return mem.listAssets();
          case 'tiles_slice':
            return {
              width: 1300,
              height: 700,
              tileHashes: { '0/0/0': h('x-base-hash'), profile: h('x-profile') },
            };
          default:
            throw new Error(`unexpected command ${cmd}`);
        }
      };
      const result = await out();
      return (result instanceof ArrayBuffer ? result : clone(result)) as T;
    },
    channel: async () => ({}),
    listen: async () => () => undefined,
  };
  return { ipc, calls, mem };
}

describe('desktop storage adapter (IPC to the Rust SQLite shell)', () => {
  it('passes the shared storage contract over the IPC wire format', async () => {
    const { ipc } = fakeShell();
    const adapter = new DesktopStorageAdapter(ipc);
    await adapter.open();
    const results = await runStorageConformance(adapter, 'sqlite');
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  it('commits a transaction in a single atomic command and nothing on failure', async () => {
    const { ipc, calls } = fakeShell();
    const adapter = new DesktopStorageAdapter(ipc);
    await adapter.open();
    calls.length = 0;
    await expect(
      adapter.transaction('w', async (tx) => {
        await tx.putDocument('Actor', { id: 'a', name: 'X' } as never);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(calls).toEqual([]);
    await adapter.transaction('w', async (tx) => {
      await tx.putDocument('Actor', { id: 'a', name: 'X' } as never);
      await tx.putDocument('Actor', { id: 'b', name: 'Y' } as never);
    });
    expect(calls).toEqual(['storage_apply']);
  });

  it('lets the engine slice map tiles natively, passing the performance profile', async () => {
    const { ipc } = fakeShell();
    const adapter = new DesktopStorageAdapter(ipc);
    await adapter.open();
    const manifest = await sliceImageAssetToPyramid(
      new Uint8Array([1, 2, 3]),
      'image/png',
      adapter,
      {
        baseHash: 'карта',
        profile: 'eco',
      },
    );
    expect(manifest.spec.totalTiles).toBe(9);
    expect(manifest.tileHashes).toMatchObject({ '0/0/0': 'карта', profile: 'eco' });
  });
});

describe('desktop LAN server bridge', () => {
  function lanShell() {
    const sent: Array<{ peer: string; frames: number[][] }> = [];
    let push: (msg: ArrayBuffer) => void = () => undefined;
    const pending: Array<() => void> = [];
    const ipc: DesktopIpc = {
      async invoke<T>(cmd: string, args?: IpcArgs, options?: { headers?: Record<string, string> }) {
        if (cmd === 'lan_start')
          return { port: 30120, addresses: ['192.168.1.5'], urls: [], loopbackOnly: false } as T;
        if (cmd === 'lan_send') {
          const body = args as Uint8Array;
          const frames: number[][] = [];
          const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
          for (let off = 0; off < body.byteLength;) {
            const len = view.getUint32(off, true);
            frames.push(Array.from(body.subarray(off + 4, off + 4 + len)));
            off += 4 + len;
          }
          sent.push({ peer: options!.headers!['x-peer']!, frames });
          await new Promise<void>((resolve) => pending.push(resolve));
          return true as T;
        }
        return undefined as T;
      },
      channel: async <T>(onMessage: (m: T) => void) => {
        push = onMessage as unknown as (msg: ArrayBuffer) => void;
        return { id: 1 };
      },
      listen: async () => () => undefined,
    };
    const packet = (kind: number, peer: string, payload: number[]) => {
      const id = new TextEncoder().encode(peer);
      return new Uint8Array([kind, id.length, ...id, ...payload]).buffer;
    };
    return {
      ipc,
      sent,
      pending,
      emit: (kind: number, peer: string, payload: number[] = []) =>
        push(packet(kind, peer, payload)),
    };
  }

  it('turns LAN sockets into peer links with ordered, batched sends', async () => {
    const shell = lanShell();
    const server = new DesktopLanServer(shell.ipc);
    const links: DesktopLanPeerLink[] = [];
    await server.start({ onPeer: (l) => links.push(l) });
    shell.emit(0, 'lan-1', [...new TextEncoder().encode('192.168.1.7:5000')]);
    expect(links).toHaveLength(1);
    const link = links[0]!;
    expect(link.remoteAddress).toBe('192.168.1.7:5000');

    const received: Array<[string, number[]]> = [];
    link.onFrame((channel, data) => received.push([channel, Array.from(data)]));
    shell.emit(1, 'lan-1', [0x00, 7, 8]);
    shell.emit(1, 'lan-1', [0x01, 9]);
    expect(received).toEqual([
      ['state', [7, 8]],
      ['ephemeral', [9]],
    ]);

    link.send('state', new Uint8Array([1]));
    link.send('state', new Uint8Array([2]));
    link.send('ephemeral', new Uint8Array([3]));
    expect(shell.sent).toEqual([{ peer: 'lan-1', frames: [[0, 1]] }]);
    shell.pending.shift()!();
    await new Promise((r) => setTimeout(r, 0));
    expect(shell.sent[1]).toEqual({
      peer: 'lan-1',
      frames: [
        [0, 2],
        [1, 3],
      ],
    });

    const states: string[] = [];
    link.onStateChange((s) => states.push(s));
    shell.emit(2, 'lan-1', [...new TextEncoder().encode('bye')]);
    expect(states).toEqual(['disconnected']);
    expect(link.send('state', new Uint8Array([4]))).toBe(false);
  });
});
