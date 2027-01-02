import { describe, expect, it } from 'vitest';
import { SeededRandomSource } from '../../dice/index.js';
import { AudioPlaylistController, tracksPlaying } from './audioController.js';

function jukebox() {
  const audio = new AudioPlaylistController({ rng: new SeededRandomSource(5) });
  const inn = audio.createPlaylist({
    name: 'Inn',
    sounds: [
      { name: 'Lute', path: 'lute.ogg' },
      { name: 'Drum', path: 'drum.ogg', volume: 0.4 },
    ],
  });
  const wood = audio.createPlaylist({
    name: 'Wood',
    mode: 'simultaneous',
    fade: 900,
    sounds: [
      { name: 'Wind', path: 'wind.ogg', repeat: true },
      { name: 'Nothing', path: '' },
    ],
  });
  const heard = () => tracksPlaying(audio.listPlaylists()).map(({ path }) => path);
  return { audio, inn, wood, heard };
}

describe('tracks that play', () => {
  it('go one after another, and begin anew after the last', () => {
    const { audio, inn, heard } = jukebox();
    audio.playPlaylist(inn.id);
    expect(heard()).toEqual(['lute.ogg']);
    audio.trackEnded(inn.id, inn.sounds[0]!.id);
    expect(heard()).toEqual(['drum.ogg']);
    // Told twice, it goes on only once
    audio.trackEnded(inn.id, inn.sounds[0]!.id);
    expect(heard()).toEqual(['drum.ogg']);
    audio.trackEnded(inn.id, inn.sounds[1]!.id);
    expect(heard()).toEqual(['lute.ogg']);
  });

  it('tell everybody how to play them, and leave out what has no file', () => {
    const { audio, wood } = jukebox();
    const before = Date.now();
    audio.playPlaylist(wood.id);
    const [track, ...others] = tracksPlaying(audio.listPlaylists());
    expect(others).toEqual([]);
    expect(track).toMatchObject({
      path: 'wind.ogg',
      playlistId: wood.id,
      channel: 'music',
      repeat: true,
      fadeMs: 900,
    });
    expect(track!.startedAt).toBeGreaterThanOrEqual(before);
    audio.trackEnded(wood.id, wood.sounds[0]!.id);
    expect(tracksPlaying(audio.listPlaylists())).toEqual([]);
  });

  it('change with the active scene, and what both scenes have plays on', () => {
    const { audio, inn, wood, heard } = jukebox();
    const [lute, drum] = inn.sounds.map(({ id }) => id);
    const hall = { playlistId: inn.id, playlistSoundId: null };
    const stage = { playlistId: inn.id, playlistSoundId: drum! };
    const grove = { playlistId: wood.id, playlistSoundId: null };
    const quiet = { playlistId: null, playlistSoundId: null };

    expect(audio.changeSceneMusic(quiet, hall)).toBe(true);
    expect(heard()).toEqual(['lute.ogg']);
    const { startedAt } = audio.getPlaylist(inn.id)!.sounds.find(({ id }) => id === lute)!;
    expect(audio.changeSceneMusic(hall, { ...hall })).toBe(false);
    expect(audio.getPlaylist(inn.id)!.sounds[0]!.startedAt).toBe(startedAt);
    audio.changeSceneMusic(hall, stage);
    expect(heard()).toEqual(['drum.ogg']);
    audio.changeSceneMusic(stage, grove);
    expect(heard()).toEqual(['wind.ogg']);
    // A playlist that is gone counts as none
    audio.changeSceneMusic(grove, { playlistId: 'gone', playlistSoundId: 'gone' });
    expect(heard()).toEqual([]);
  });
});
