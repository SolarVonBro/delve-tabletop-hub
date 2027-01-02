import { CryptoRandomSource, type RandomSource } from '../../dice/index.js';
import {
  createDocument,
  type AmbientSoundDocument,
  type PlaylistDocument,
  type PlaylistSoundDocument,
  type SceneDocument,
  type SoundEffect,
} from '../../documents/index.js';
import { cloneDefault } from '../../schema/index.js';

export type AudioChannel = PlaylistDocument['channel'];

export interface AudioChannelState {
  volume: number;
  muted: boolean;
}

/** Somebody on the scene who hears: a token, or the pointer of the GM. */
export interface SoundListener {
  readonly x: number;
  readonly y: number;
  readonly elevation: number;
}

export interface SoundscapeOptions {
  /** Pixels per unit of the scene (e.g. 100 px / 5 ft = 20 px/ft). */
  readonly pixelsPerDistanceUnit: number;
  readonly darkness: number;
  /** Whether a wall stands between the sound and the listener. */
  readonly isBlocked: (sound: AmbientSoundDocument, listener: SoundListener) => boolean;
}

/** A file to play, and how. */
export interface HeardSound {
  readonly path: string;
  /** The sound of the scene that is heard the loudest of those with this file. */
  readonly soundId: string;
  /** 0..1 */
  readonly volume: number;
  /** It is heard through a wall. */
  readonly muffled: boolean;
  readonly effect: SoundEffect;
}

/** Whether a sound plays at all: switched on, with a radius, and in its range of darkness. */
export function isSoundOn(
  sound: Pick<AmbientSoundDocument, 'hidden' | 'radius' | 'darkness'>,
  darkness: number,
): boolean {
  return (
    !sound.hidden &&
    sound.radius > 0 &&
    darkness >= sound.darkness.min &&
    darkness <= sound.darkness.max
  );
}

/** How loud a sound is (0..1) for the nearest of those who listen; it fades with the distance. */
export function volumeAt(
  source: { readonly x: number; readonly y: number },
  listeners: ReadonlyArray<{ readonly x: number; readonly y: number }>,
  radius: number,
  pixelsPerDistanceUnit: number,
): number {
  const nearest = Math.min(...listeners.map(({ x, y }) => Math.hypot(x - source.x, y - source.y)));
  return easedVolume(nearest / (radius * Math.max(0.01, pixelsPerDistanceUnit)));
}

/** What is left of a sound at this distance from it, as a share of its radius. */
const easedVolume = (share: number): number =>
  share >= 1 ? 0 : (Math.cos(Math.PI * share) + 1) / 2;

/**
 * What the listeners hear of the sounds of a scene (`SoundsLayer#_syncPositions` of Foundry): each sound as
 * the one of them hears it best, and a file that several sounds share only once, the loudest. A sound that
 * walls hold back does not go past them; another one does, but muffled.
 */
export function hearSoundscape(
  sounds: readonly AmbientSoundDocument[],
  listeners: readonly SoundListener[],
  options: SoundscapeOptions,
): HeardSound[] {
  const pxPerUnit = Math.max(0.01, options.pixelsPerDistanceUnit);
  const loudest = new Map<string, HeardSound>();
  for (const sound of sounds) {
    if (!sound.path || !isSoundOn(sound, options.darkness)) continue;
    for (const listener of listeners) {
      if (Math.abs(listener.elevation - sound.elevation) > sound.radius) continue;
      const share =
        Math.hypot(listener.x - sound.x, listener.y - sound.y) / (sound.radius * pxPerUnit);
      if (share > 1) continue;
      const volume = sound.volume * (sound.easing ? easedVolume(share) : 1);
      if (volume <= (loudest.get(sound.path)?.volume ?? 0)) continue;
      const blocked = share > 0 && options.isBlocked(sound, listener);
      if (blocked && sound.walls) continue;
      const { base, muffled } = sound.effects;
      loudest.set(sound.path, {
        path: sound.path,
        soundId: sound.id,
        volume,
        muffled: blocked,
        effect: blocked && muffled.type !== 'none' ? muffled : base,
      });
    }
  }
  return [...loudest.values()];
}

export type SceneMusic = Pick<SceneDocument, 'playlistId' | 'playlistSoundId'>;

function start(sound: PlaylistSoundDocument): void {
  sound.playing = true;
  sound.startedAt = Date.now();
}

/** A track as everybody at the table hears it, whether they may see its playlist or not. */
export interface PlayingTrack {
  id: string;
  playlistId: string;
  path: string;
  /** Before the mixer of the listener. */
  volume: number;
  channel: AudioChannel;
  repeat: boolean;
  fadeMs: number;
  startedAt: number;
}

export function tracksPlaying(playlists: readonly PlaylistDocument[]): PlayingTrack[] {
  return playlists.flatMap(({ id: playlistId, channel, fade, sounds }) =>
    sounds
      .filter(({ playing, path }) => playing && path !== '')
      .map((sound) => ({
        id: sound.id,
        playlistId,
        path: sound.path,
        volume: sound.volume,
        channel,
        repeat: sound.repeat,
        fadeMs: sound.fade ?? fade,
        startedAt: sound.startedAt ?? 0,
      })),
  );
}

/**
 * Classic VTT Audio Playlist engine (music / environment / interface channels, fade-in/out, sequential/shuffle/simultaneous).
 */
export class AudioPlaylistController {
  private readonly rng: RandomSource;
  private readonly playlists = new Map<string, PlaylistDocument>();
  private masterVolume = 0.85;
  private masterMuted = false;
  private readonly channels: Record<AudioChannel, AudioChannelState> = {
    music: { volume: 0.75, muted: false },
    environment: { volume: 0.7, muted: false },
    interface: { volume: 0.8, muted: false },
  };

  constructor(options?: { rng?: RandomSource }) {
    this.rng = options?.rng ?? new CryptoRandomSource();
  }

  loadPlaylist(doc: PlaylistDocument): void {
    this.playlists.set(doc.id, cloneDefault(doc));
  }

  createPlaylist(input: {
    id?: string;
    name: string;
    channel?: AudioChannel;
    mode?: PlaylistDocument['mode'];
    fade?: number;
    delveMusicRoomId?: string | null;
    sounds?: Array<Partial<PlaylistSoundDocument> & { name: string; path: string }>;
  }): PlaylistDocument {
    const doc = createDocument(
      'Playlist',
      {
        name: input.name,
        channel: input.channel ?? 'music',
        mode: input.mode ?? 'sequential',
        fade: input.fade ?? 500,
        delveMusicRoomId: input.delveMusicRoomId ?? null,
        sounds: (input.sounds ?? []).map((s, idx) =>
          createDocument('PlaylistSound', {
            name: s.name,
            path: s.path,
            volume: s.volume ?? 0.6,
            repeat: s.repeat ?? false,
            fade: s.fade ?? null,
            sort: idx * 10,
          }),
        ),
      },
      input.id ? { id: input.id } : undefined,
    );
    this.playlists.set(doc.id, doc);
    return cloneDefault(doc);
  }

  getPlaylist(id: string): PlaylistDocument | null {
    const p = this.playlists.get(id);
    return p ? cloneDefault(p) : null;
  }

  listPlaylists(): PlaylistDocument[] {
    return Array.from(this.playlists.values())
      .map((p) => cloneDefault(p))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ru'));
  }

  deletePlaylist(id: string): boolean {
    return this.playlists.delete(id);
  }

  updatePlaylist(
    id: string,
    patch: Partial<
      Pick<PlaylistDocument, 'name' | 'channel' | 'mode' | 'folder' | 'ownership' | 'sounds'>
    >,
  ): PlaylistDocument | null {
    const pl = this.playlists.get(id);
    if (!pl) return null;
    if (patch.name !== undefined) pl.name = patch.name;
    if (patch.channel !== undefined) pl.channel = patch.channel;
    if (patch.mode !== undefined) pl.mode = patch.mode;
    if (patch.folder !== undefined) pl.folder = patch.folder;
    if (patch.ownership !== undefined) pl.ownership = cloneDefault(patch.ownership);
    if (patch.sounds !== undefined) pl.sounds = cloneDefault(patch.sounds);
    pl.updatedAt = Date.now();
    return cloneDefault(pl);
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
  }

  setMasterMuted(muted: boolean): void {
    this.masterMuted = muted;
  }

  setChannelVolume(channel: AudioChannel, vol: number): void {
    this.channels[channel].volume = Math.max(0, Math.min(1, vol));
  }

  setChannelMuted(channel: AudioChannel, muted: boolean): void {
    this.channels[channel].muted = muted;
  }

  getMixerState(): {
    masterVolume: number;
    masterMuted: boolean;
    channels: Record<AudioChannel, AudioChannelState>;
  } {
    return {
      masterVolume: this.masterVolume,
      masterMuted: this.masterMuted,
      channels: {
        music: { ...this.channels.music },
        environment: { ...this.channels.environment },
        interface: { ...this.channels.interface },
      },
    };
  }

  getEffectiveVolume(channel: AudioChannel, soundVolume: number): number {
    if (this.masterMuted || this.channels[channel].muted) return 0;
    return Math.max(
      0,
      Math.min(1, this.masterVolume * this.channels[channel].volume * soundVolume),
    );
  }

  playPlaylist(playlistId: string): PlaylistDocument {
    const pl = this.requirePlaylist(playlistId);
    if (pl.mode === 'disabled' || pl.sounds.length === 0) return cloneDefault(pl);

    pl.playing = true;
    if (pl.mode === 'simultaneous') {
      for (const s of pl.sounds) start(s);
    } else {
      for (const s of pl.sounds) s.playing = false;
      const idx = pl.mode === 'shuffle' ? this.rng.nextInt(0, pl.sounds.length - 1) : 0;
      start(pl.sounds[idx]!);
    }
    pl.updatedAt = Date.now();
    return cloneDefault(pl);
  }

  stopPlaylist(playlistId: string): PlaylistDocument {
    const pl = this.requirePlaylist(playlistId);
    pl.playing = false;
    for (const s of pl.sounds) s.playing = false;
    pl.updatedAt = Date.now();
    return cloneDefault(pl);
  }

  playSound(playlistId: string, soundId: string): PlaylistDocument {
    const pl = this.requirePlaylist(playlistId);
    const target = pl.sounds.find((s) => s.id === soundId);
    if (!target) throw new Error(`Sound ${soundId} not found in playlist ${playlistId}`);
    if (pl.mode !== 'simultaneous') {
      for (const s of pl.sounds) s.playing = false;
    }
    start(target);
    pl.playing = true;
    pl.updatedAt = Date.now();
    return cloneDefault(pl);
  }

  stopSound(playlistId: string, soundId: string): PlaylistDocument {
    const pl = this.requirePlaylist(playlistId);
    const target = pl.sounds.find((s) => s.id === soundId);
    if (target) target.playing = false;
    pl.playing = pl.sounds.some((s) => s.playing);
    pl.updatedAt = Date.now();
    return cloneDefault(pl);
  }

  nextTrack(playlistId: string): PlaylistSoundDocument | null {
    const pl = this.requirePlaylist(playlistId);
    if (pl.sounds.length === 0 || pl.mode === 'disabled' || pl.mode === 'simultaneous') {
      return null;
    }
    const curIdx = pl.sounds.findIndex((s) => s.playing);
    if (curIdx >= 0) pl.sounds[curIdx]!.playing = false;

    let nextIdx: number;
    if (pl.mode === 'shuffle' && pl.sounds.length > 1) {
      do {
        nextIdx = this.rng.nextInt(0, pl.sounds.length - 1);
      } while (nextIdx === curIdx);
    } else {
      nextIdx = (curIdx + 1) % pl.sounds.length;
    }
    const nextSound = pl.sounds[nextIdx]!;
    start(nextSound);
    pl.playing = true;
    pl.updatedAt = Date.now();
    return cloneDefault(nextSound);
  }

  /** A track has come to its end: the next one begins, or it falls silent, as the mode of the list says. */
  trackEnded(playlistId: string, soundId: string): void {
    const pl = this.playlists.get(playlistId);
    if (!pl?.sounds.some((s) => s.id === soundId && s.playing)) return;
    if (pl.mode === 'sequential' || pl.mode === 'shuffle') this.nextTrack(playlistId);
    else this.stopSound(playlistId, soundId);
  }

  /**
   * Another scene is active, or the active one has other music (`Playlists#_onChangeScene`): the old music
   * stops and the new one begins. What both have in common plays on.
   */
  changeSceneMusic(before: SceneMusic | null, after: SceneMusic | null): boolean {
    const [old, next] = [this.musicOf(before), this.musicOf(after)];
    if (old.list === next.list && old.sound === next.sound) return false;
    if (old.list && old.sound) this.stopSound(old.list, old.sound);
    else if (old.list) this.stopPlaylist(old.list);
    if (next.list && next.sound) this.playSound(next.list, next.sound);
    else if (next.list) this.playPlaylist(next.list);
    return true;
  }

  /** The playlist of a scene and its track, as far as they still exist. */
  private musicOf(scene: SceneMusic | null): { list: string | null; sound: string | null } {
    const list = this.playlists.get(scene?.playlistId ?? '');
    const sound = list?.sounds.find(({ id }) => id === scene?.playlistSoundId);
    return { list: list?.id ?? null, sound: sound?.id ?? null };
  }

  private requirePlaylist(id: string): PlaylistDocument {
    const p = this.playlists.get(id);
    if (!p) throw new Error(`Playlist ${id} not found`);
    return p;
  }
}

export interface DelveMusicTrack {
  id: string;
  videoId: string;
  title: string;
  artist?: string;
  /** 0 = unknown length (Delve rooms add videos before YouTube reports their duration). */
  durationSec: number;
  /** Play from this second of the video. */
  startSec?: number;
  /** Playback rate (0.25…2). */
  rate?: number;
}

export interface DelveAmbientLayer {
  id: string;
  name: string;
  icon: string;
  volume: number;
  enabled: boolean;
}

export interface DelveMusicRoomState {
  roomId: string | null;
  roomName: string;
  connected: boolean;
  currentTrack: DelveMusicTrack | null;
  playing: boolean;
  positionSec: number;
  updatedAt: number;
  queue: DelveMusicTrack[];
  ambientLayers: DelveAmbientLayer[];
  /** Main music volume 0..1. */
  volume?: number;
  /** State mirrored from a live Delve room (the room is the source of truth). */
  live?: boolean;
}

/** Snapshot of a live Delve room, already converted to the local clock. */
export interface DelveMusicRemoteSnapshot {
  roomId: string;
  roomName: string;
  currentTrack: DelveMusicTrack | null;
  queue: DelveMusicTrack[];
  playing: boolean;
  /** Seconds into the current track, valid at local time `atMs`. */
  positionSec: number;
  atMs: number;
  volume?: number;
  /** Room layer players; omitted = keep the local ambient layers. */
  ambientLayers?: DelveAmbientLayer[];
}

const DEFAULT_AMBIENT_LAYERS: DelveAmbientLayer[] = [
  { id: 'tavern', name: 'Гул таверны', icon: 'beer', volume: 0.45, enabled: false },
  { id: 'rain', name: 'Дождь и гроза', icon: 'cloud-rain', volume: 0.5, enabled: false },
  { id: 'hearth', name: 'Треск камина', icon: 'flame', volume: 0.55, enabled: false },
  { id: 'forest', name: 'Ночной лес', icon: 'trees', volume: 0.4, enabled: false },
];

/**
 * Native controller for Delve Music Rooms (synchronized YouTube player + queue + parallel ambient layers)
 * embedded directly in the VTT Audio sidebar — ready to bind to live Firestore `rooms` in Phase 13.
 */
export class DelveMusicRoomController {
  private state: DelveMusicRoomState = {
    roomId: null,
    roomName: '',
    connected: false,
    currentTrack: null,
    playing: false,
    positionSec: 0,
    updatedAt: Date.now(),
    queue: [],
    ambientLayers: DEFAULT_AMBIENT_LAYERS.map((l) => ({ ...l })),
  };

  private readonly listeners = new Set<(state: DelveMusicRoomState) => void>();

  onChange(handler: (state: DelveMusicRoomState) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  getState(): DelveMusicRoomState {
    return cloneDefault(this.state);
  }

  bindRoom(
    roomId: string,
    roomName: string,
    initialTracks: DelveMusicTrack[] = [],
  ): DelveMusicRoomState {
    this.state.roomId = roomId;
    this.state.roomName = roomName;
    this.state.connected = true;
    this.state.currentTrack = initialTracks[0] ?? null;
    this.state.queue = initialTracks.slice(1);
    this.state.playing = false;
    this.state.positionSec = 0;
    this.state.updatedAt = Date.now();
    this.emit();
    return this.getState();
  }

  /**
   * Mirrors the state of a live Delve room (host polling). Emits only when something a player would
   * notice changed, so a quiet room costs no re-render.
   */
  applyRemoteState(snapshot: DelveMusicRemoteSnapshot): boolean {
    const next: DelveMusicRoomState = {
      roomId: snapshot.roomId,
      roomName: snapshot.roomName,
      connected: true,
      currentTrack: snapshot.currentTrack ? { ...snapshot.currentTrack } : null,
      playing: snapshot.playing && snapshot.currentTrack !== null,
      positionSec: Math.max(0, snapshot.positionSec),
      updatedAt: snapshot.atMs,
      queue: snapshot.queue.map((t) => ({ ...t })),
      ambientLayers: snapshot.ambientLayers
        ? snapshot.ambientLayers.map((l) => ({ ...l }))
        : this.state.ambientLayers.map((l) => ({ ...l })),
      volume: snapshot.volume ?? this.state.volume ?? 1,
      live: true,
    };
    const prevPos = this.getSyncedPositionSec(snapshot.atMs);
    const drift = Math.abs(prevPos - next.positionSec);
    const same =
      this.state.roomId === next.roomId &&
      this.state.connected &&
      this.state.playing === next.playing &&
      this.state.currentTrack?.id === next.currentTrack?.id &&
      this.state.currentTrack?.videoId === next.currentTrack?.videoId &&
      this.state.volume === next.volume &&
      this.state.roomName === next.roomName &&
      JSON.stringify(this.state.queue) === JSON.stringify(next.queue) &&
      JSON.stringify(this.state.ambientLayers) === JSON.stringify(next.ambientLayers) &&
      drift < 1.5;
    if (same) return false;
    this.state = next;
    this.emit();
    return true;
  }

  unbindRoom(): void {
    this.state.live = false;
    this.state.roomId = null;
    this.state.roomName = '';
    this.state.connected = false;
    this.state.currentTrack = null;
    this.state.playing = false;
    this.state.queue = [];
    this.state.positionSec = 0;
    this.state.updatedAt = Date.now();
    this.emit();
  }

  enqueueTrack(track: DelveMusicTrack): void {
    if (!this.state.currentTrack) {
      this.state.currentTrack = { ...track };
      this.state.positionSec = 0;
    } else {
      this.state.queue.push({ ...track });
    }
    this.state.updatedAt = Date.now();
    this.emit();
  }

  removeFromQueue(trackId: string): void {
    this.state.queue = this.state.queue.filter((t) => t.id !== trackId);
    this.state.updatedAt = Date.now();
    this.emit();
  }

  togglePlayPause(nowMs = Date.now()): boolean {
    if (!this.state.currentTrack) return false;
    if (this.state.playing) {
      this.state.positionSec = this.getSyncedPositionSec(nowMs);
      this.state.playing = false;
    } else {
      this.state.playing = true;
    }
    this.state.updatedAt = nowMs;
    this.emit();
    return this.state.playing;
  }

  seek(positionSec: number, nowMs = Date.now()): void {
    const maxSec = this.state.currentTrack?.durationSec ?? 0;
    this.state.positionSec = Math.max(0, Math.min(maxSec || positionSec, positionSec));
    this.state.updatedAt = nowMs;
    this.emit();
  }

  skipNext(nowMs = Date.now()): DelveMusicTrack | null {
    const next = this.state.queue.shift() ?? null;
    this.state.currentTrack = next;
    this.state.positionSec = 0;
    this.state.playing = next !== null;
    this.state.updatedAt = nowMs;
    this.emit();
    return next ? { ...next } : null;
  }

  /**
   * Computes exact synchronized YouTube playback position accounting for wall-clock elapsed time.
   */
  getSyncedPositionSec(nowMs = Date.now()): number {
    const track = this.state.currentTrack;
    if (!track) return 0;
    if (!this.state.playing) return this.state.positionSec;
    const elapsedSec = Math.max(0, (nowMs - this.state.updatedAt) / 1000) * (track.rate ?? 1);
    const pos = this.state.positionSec + elapsedSec;
    return track.durationSec > 0 ? Math.min(track.durationSec, pos) : pos;
  }

  toggleAmbientLayer(layerId: string, enabled?: boolean): void {
    const layer = this.state.ambientLayers.find((l) => l.id === layerId);
    if (!layer) return;
    layer.enabled = enabled ?? !layer.enabled;
    this.state.updatedAt = Date.now();
    this.emit();
  }

  setAmbientLayerVolume(layerId: string, volume: number): void {
    const layer = this.state.ambientLayers.find((l) => l.id === layerId);
    if (!layer) return;
    layer.volume = Math.max(0, Math.min(1, volume));
    this.state.updatedAt = Date.now();
    this.emit();
  }

  private emit(): void {
    const snap = this.getState();
    for (const cb of this.listeners) cb(snap);
  }
}
