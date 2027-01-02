import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DOOR_PICTURES,
  DOOR_SOUNDS,
  DOOR_SOUND_IDS,
  doorPicture,
  doorSoundFile,
} from './doorSounds';

const publicFile = (path: string) =>
  fileURLToPath(new URL(`../../public/${path}`, import.meta.url));

describe('sounds and pictures of doors', () => {
  it('has a file for everything a door may do', () => {
    const files = DOOR_SOUND_IDS.flatMap((id) => Object.values(DOOR_SOUNDS[id]));
    expect(files.filter((name) => !existsSync(publicFile(`sounds/doors/${name}.ogg`)))).toEqual([]);
    expect(DOOR_PICTURES.filter((name) => !existsSync(publicFile(doorPicture(name))))).toEqual([]);
  });

  it('keeps a door without sounds silent, but lets a locked one rattle', () => {
    expect(doorSoundFile(null, 'open')).toBeNull();
    expect(doorSoundFile(null, 'test')?.src).toBe('sounds/doors/key-test.ogg');
    expect(doorSoundFile('no such set', 'close')).toBeNull();
    expect(doorSoundFile('jail', 'close')?.src).toBe('sounds/doors/jail-close.ogg');
  });
});
