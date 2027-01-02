import { describe, expect, it } from 'vitest';
import {
  createDocument,
  OWNERSHIP_LEVELS,
  PIN_PICTURE_FLAG,
  USER_ROLES,
  type JournalEntryDocument,
} from '@delve/shared';
import { findPin, pinTarget } from './mapPins';

const ann = { id: 'ann', role: USER_ROLES.PLAYER };
const gm = { id: 'gm', role: USER_ROLES.GM };
const { LIMITED, OBSERVER } = OWNERSHIP_LEVELS;

const entry = (level: 0 | 1 | 2 | 3): JournalEntryDocument =>
  createDocument('JournalEntry', {
    id: 'inn',
    ownership: { default: level, users: {} },
    pages: [
      createDocument('JournalPage', { id: 'bar', type: 'text', name: 'Bar' }),
      createDocument('JournalPage', { id: 'map', type: 'image', name: 'Map', src: 'map.webp' }),
    ],
  });
const pin = (pageId: string | null = null, flags = {}) =>
  createDocument('Note', { entryId: 'inn', pageId, flags });

describe('what a double click on a pin opens', () => {
  it('the entry, or its page, for those who may read it', () => {
    expect(pinTarget(pin(), ann, entry(OBSERVER))).toEqual({
      kind: 'entry',
      entryId: 'inn',
      pageId: null,
    });
    expect(pinTarget(pin('bar'), ann, entry(OBSERVER))).toMatchObject({ pageId: 'bar' });
    expect(pinTarget(pin('bar'), ann, entry(LIMITED))).toBeNull();
    expect(pinTarget(pin('bar'), gm, entry(LIMITED))).not.toBeNull();
    expect(pinTarget(pin(), ann, null)).toBeNull();
  });

  it('a page with a picture shows the picture, even to those who only know of it', () => {
    const picture = { src: 'map.webp', title: 'Map' };
    expect(pinTarget(pin('map'), ann, entry(OBSERVER))).toEqual({ kind: 'picture', picture });
    const sent = pin('map', { [PIN_PICTURE_FLAG]: picture });
    expect(pinTarget(sent, ann, null)).toEqual({ kind: 'picture', picture });
  });

  it('finds the pin of an entry or of one of its pages', () => {
    const notes = [pin('bar'), pin('map')];
    expect(findPin(notes, 'inn')).toBe(notes[0]);
    expect(findPin(notes, 'inn', 'map')).toBe(notes[1]);
    expect(findPin(notes, 'inn', 'gone')).toBeUndefined();
  });
});
