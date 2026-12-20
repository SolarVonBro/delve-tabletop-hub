import type {
  DelveAmbientLayer,
  DelveMusicRemoteSnapshot,
  DelveMusicTrack,
  PerformanceProfile,
} from '@delve/shared';
import { isDelveSyncError } from '../errors.js';
import type { DelveRepository } from '../delve/repository.js';
import type {
  DelveQueueItem,
  DelveRoom,
  DelveRoomPlaylist,
  DelveRoomTrack,
} from '../delve/types.js';

/**
 * Delve Music Room ↔ the VTT's built-in player. Only the host polls Firestore (one batched read of the
 * room's players per tick); players of the VTT session get the state through the regular P2P sync.
 * Controls (play / pause / seek / next / volume) are written exactly like the site's room controls,
 * so listeners on the site and in the VTT hear the same thing.
 */
export interface MusicRoomTarget {
  applyRemoteState(snapshot: DelveMusicRemoteSnapshot): boolean;
}

export interface MusicRoomTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface DelveMusicRoomBridgeOptions {
  readonly repo: DelveRepository;
  readonly roomId: string;
  readonly target: MusicRoomTarget;
  readonly now?: () => number;
  readonly timers?: MusicRoomTimers;
  readonly profile?: PerformanceProfile;
  /** `false` while the VTT window is hidden: polling slows down. */
  readonly isForeground?: () => boolean;
  readonly onError?: (err: unknown) => void;
}

/** Poll interval (ms) by performance profile: [foreground, background]. */
export const MUSIC_POLL_INTERVALS: Record<PerformanceProfile, readonly [number, number]> = {
  ultra: [3000, 15000],
  balanced: [4000, 20000],
  eco: [8000, 30000],
};

/** Track list / playlists are re-listed this often (they change rarely; the players change often). */
const RELIST_EVERY_MS = 60_000;

/** SVG icon names (the interface never shows emoji) cycled over the room's ambient layers. */
const LAYER_ICONS = [
  'music',
  'cloud-rain',
  'flame',
  'trees',
  'beer',
  'waves-horizontal',
  'wind',
  'swords',
];

export function itemsOfTrack(
  track: Pick<DelveRoomTrack, 'queue' | 'playlistId'>,
  playlists: readonly DelveRoomPlaylist[],
): DelveQueueItem[] {
  if (!track.playlistId) return track.queue;
  return playlists.find((p) => p.id === track.playlistId)?.items ?? [];
}

export function toMusicTrack(item: DelveQueueItem): DelveMusicTrack {
  return {
    id: item.id,
    videoId: item.videoId,
    title: item.title,
    ...(item.addedByName ? { artist: item.addedByName } : {}),
    durationSec: item.duration > 0 ? item.duration : 0,
    ...(item.start ? { startSec: item.start } : {}),
    ...(item.rate && item.rate !== 1 ? { rate: item.rate } : {}),
  };
}

/** Video second the track plays at local time `localNow` (server clock offset already applied). */
export function trackVideoPosition(
  track: DelveRoomTrack,
  item: DelveQueueItem | null,
  serverNow: number,
): number {
  const start = item?.start ?? 0;
  if (!track.playing) return start + track.position;
  const rate = item?.rate ?? 1;
  return start + track.position + (Math.max(0, serverNow - track.at) / 1000) * rate;
}

/** Converts the room's players into the local controller snapshot (main player + ambient layers). */
export function roomSnapshot(
  room: Pick<DelveRoom, 'id' | 'name'>,
  tracks: readonly DelveRoomTrack[],
  playlists: readonly DelveRoomPlaylist[],
  localNow: number,
  clockOffsetMs: number,
): DelveMusicRemoteSnapshot {
  const ordered = [...tracks].sort((a, b) => a.order - b.order);
  const main = ordered.find((t) => t.kind === 'main') ?? null;
  const serverNow = localNow + clockOffsetMs;
  let currentTrack: DelveMusicTrack | null = null;
  let queue: DelveMusicTrack[] = [];
  let positionSec = 0;
  let playing = false;
  if (main) {
    const items = itemsOfTrack(main, playlists);
    const idx = items.findIndex((i) => i.id === main.current);
    const item = idx >= 0 ? items[idx]! : null;
    currentTrack = item ? toMusicTrack(item) : null;
    queue = (idx >= 0 ? items.slice(idx + 1) : items).map(toMusicTrack);
    positionSec = trackVideoPosition(main, item, serverNow);
    playing = Boolean(item) && main.playing;
  }
  const layers: DelveAmbientLayer[] = ordered
    .filter((t) => t.kind === 'layer')
    .map((t, i) => ({
      id: t.id,
      name: t.name || `Слой ${i + 1}`,
      icon: LAYER_ICONS[(i + 1) % LAYER_ICONS.length]!,
      volume: Math.max(0, Math.min(1, t.volume / 100)),
      enabled: t.playing && Boolean(t.current),
    }));
  return {
    roomId: room.id,
    roomName: room.name,
    currentTrack,
    queue,
    playing,
    positionSec,
    atMs: localNow,
    volume: main ? Math.max(0, Math.min(1, main.volume / 100)) : 1,
    ...(layers.length ? { ambientLayers: layers } : {}),
  };
}

export class DelveMusicRoomBridge {
  private room: DelveRoom | null = null;
  private tracks: DelveRoomTrack[] = [];
  private playlists: DelveRoomPlaylist[] = [];
  private clockOffset = 0;
  private clockMeasured = false;
  private timer: unknown = null;
  private lastListAt = 0;
  private running = false;
  private failures = 0;
  private readonly now: () => number;
  private readonly timers: MusicRoomTimers;

  constructor(private readonly opts: DelveMusicRoomBridgeOptions) {
    this.now = opts.now ?? Date.now;
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    };
  }

  get roomName(): string {
    return this.room?.name ?? '';
  }

  /** Server clock − local clock (ms), measured from Firestore read times. */
  get serverClockOffset(): number {
    return this.clockOffset;
  }

  async start(): Promise<void> {
    this.running = true;
    await this.relist();
    this.publish();
    this.schedule();
  }

  stop(): void {
    this.running = false;
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  /** One polling tick (exposed for tests and for a manual «обновить»). */
  async poll(): Promise<void> {
    if (!this.room || this.now() - this.lastListAt > RELIST_EVERY_MS || this.tracks.length === 0) {
      await this.relist();
    } else {
      const { tracks, serverTime } = await this.opts.repo.readRoomTracks(
        this.opts.roomId,
        this.tracks.map((t) => t.id),
      );
      this.measureClock(serverTime);
      if (tracks.length !== this.tracks.length) {
        await this.relist();
      } else {
        const playlistChanged = tracks.some((t, i) => t.playlistId !== this.tracks[i]?.playlistId);
        this.tracks = tracks;
        if (playlistChanged)
          this.playlists = await this.opts.repo.listRoomPlaylists(this.opts.roomId);
      }
    }
    this.publish();
  }

  async play(): Promise<void> {
    const main = this.mainTrack();
    if (!main) return;
    if (!main.current) {
      const first = itemsOfTrack(main, this.playlists)[0];
      if (!first) return;
      await this.control(main, { current: first.id, position: 0, playing: true });
      return;
    }
    await this.control(main, { playing: true, position: main.position });
  }

  async pause(): Promise<void> {
    const main = this.mainTrack();
    if (!main || !main.playing) return;
    const item = this.currentItem(main);
    const pos = trackVideoPosition(main, item, this.now() + this.clockOffset) - (item?.start ?? 0);
    await this.control(main, { playing: false, position: Math.max(0, pos) });
  }

  /** `videoSec` — second of the video (as the player shows it). */
  async seek(videoSec: number): Promise<void> {
    const main = this.mainTrack();
    if (!main) return;
    const item = this.currentItem(main);
    await this.control(main, { position: Math.max(0, videoSec - (item?.start ?? 0)) });
  }

  async next(dir: 1 | -1 = 1): Promise<void> {
    const main = this.mainTrack();
    if (!main) return;
    const items = itemsOfTrack(main, this.playlists);
    if (!items.length) return;
    const i = items.findIndex((x) => x.id === main.current);
    let j = i < 0 ? (dir === 1 ? 0 : items.length - 1) : i + dir;
    if (j >= items.length || j < 0) {
      if (main.loop === 'off' && dir === 1) {
        await this.control(main, { current: null, position: 0, playing: false });
        return;
      }
      j = (j + items.length) % items.length;
    }
    await this.control(main, { current: items[j]!.id, position: 0, playing: true });
  }

  /** 0..1 for the main player, or a layer by id. */
  async setVolume(volume: number, trackId?: string): Promise<void> {
    const track = trackId ? this.tracks.find((t) => t.id === trackId) : this.mainTrack();
    if (!track) return;
    await this.control(track, { volume: Math.round(Math.max(0, Math.min(1, volume)) * 100) });
  }

  async setLayerPlaying(trackId: string, playing: boolean): Promise<void> {
    const track = this.tracks.find((t) => t.id === trackId && t.kind === 'layer');
    if (!track) return;
    if (playing && !track.current) {
      const first = itemsOfTrack(track, this.playlists)[0];
      if (!first) return;
      await this.control(track, { current: first.id, position: 0, playing: true });
      return;
    }
    await this.control(track, { playing });
  }

  // ---------------------------------------------------------------------------
  private async control(
    track: DelveRoomTrack,
    patch: { playing?: boolean; position?: number; current?: string | null; volume?: number },
  ): Promise<void> {
    const commitTime = await this.opts.repo.controlRoomTrack(this.opts.roomId, track.id, patch);
    // Optimistic local echo: the next poll confirms (or corrects) it.
    const serverAt = commitTime ?? this.now() + this.clockOffset;
    this.tracks = this.tracks.map((t) =>
      t.id === track.id
        ? {
            ...t,
            ...(patch.playing !== undefined ? { playing: patch.playing } : {}),
            ...(patch.position !== undefined ? { position: patch.position } : {}),
            ...(patch.current !== undefined ? { current: patch.current } : {}),
            ...(patch.volume !== undefined ? { volume: patch.volume } : {}),
            at:
              patch.playing !== undefined ||
              patch.position !== undefined ||
              patch.current !== undefined
                ? serverAt
                : t.at,
            rev: t.rev + 1,
          }
        : t,
    );
    this.publish();
  }

  private async relist(): Promise<void> {
    const before = this.now();
    const [room, tracks, playlists] = await Promise.all([
      this.opts.repo.getRoom(this.opts.roomId),
      this.opts.repo.listRoomTracks(this.opts.roomId),
      this.opts.repo.listRoomPlaylists(this.opts.roomId),
    ]);
    if (room) this.room = room;
    this.tracks = tracks;
    this.playlists = playlists;
    this.lastListAt = before;
    // A listing has no read time: estimate the clock from the freshest server-stamped control change.
    if (this.tracks.length) {
      const { serverTime } = await this.opts.repo.readRoomTracks(this.opts.roomId, [
        this.tracks[0]!.id,
      ]);
      this.measureClock(serverTime);
    }
  }

  private measureClock(serverTime: number | null): void {
    if (serverTime === null) return;
    const sample = serverTime - this.now();
    // Smooth the estimate: one slow response must not make the music jump.
    this.clockOffset = this.clockMeasured
      ? Math.round(this.clockOffset * 0.7 + sample * 0.3)
      : sample;
    this.clockMeasured = true;
  }

  private publish(): void {
    if (!this.room) return;
    this.opts.target.applyRemoteState(
      roomSnapshot(this.room, this.tracks, this.playlists, this.now(), this.clockOffset),
    );
  }

  private mainTrack(): DelveRoomTrack | null {
    return (
      [...this.tracks].sort((a, b) => a.order - b.order).find((t) => t.kind === 'main') ?? null
    );
  }

  private currentItem(track: DelveRoomTrack): DelveQueueItem | null {
    return itemsOfTrack(track, this.playlists).find((i) => i.id === track.current) ?? null;
  }

  private schedule(): void {
    if (!this.running) return;
    const [fg, bg] = MUSIC_POLL_INTERVALS[this.opts.profile ?? 'balanced'];
    const base = this.opts.isForeground && !this.opts.isForeground() ? bg : fg;
    const delay = this.failures ? Math.min(60_000, base * 2 ** Math.min(this.failures, 4)) : base;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      void this.poll()
        .then(() => {
          this.failures = 0;
        })
        .catch((err: unknown) => {
          this.failures++;
          if (!isDelveSyncError(err) || !err.retryable) this.opts.onError?.(err);
        })
        .finally(() => this.schedule());
    }, delay);
  }
}
