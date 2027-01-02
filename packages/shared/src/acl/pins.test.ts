import { describe, expect, it } from 'vitest';
import {
  createDocument,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  type JournalEntryDocument,
  type NoteDocument,
} from '../documents/index.js';
import { filterDocumentForUser, PIN_PICTURE_FLAG } from './filter.js';

const { NONE, LIMITED, OBSERVER } = OWNERSHIP_LEVELS;
const ann = { id: 'ann', role: USER_ROLES.PLAYER };

const entryWith = (entry: number, page: number): JournalEntryDocument =>
  createDocument('JournalEntry', {
    id: 'inn',
    name: 'Inn',
    ownership: { default: entry },
    pages: [
      createDocument('JournalPage', {
        id: 'cellar',
        name: 'Cellar',
        type: 'image',
        src: 'cellar.webp',
        ownership: { default: page },
      }),
    ],
  });

const pinFor = (entry: JournalEntryDocument | null, pin: Partial<NoteDocument>) => {
  const scene = createDocument('Scene', { active: true, notes: [createDocument('Note', pin)] });
  const journalsById = new Map(entry ? [[entry.id, entry]] : []);
  return filterDocumentForUser('Scene', scene, ann, { journalsById })?.notes[0];
};

describe('map pins of a player', () => {
  it('follow the access to the entry, or to the page they lead to', () => {
    expect(pinFor(entryWith(LIMITED, NONE), { entryId: 'inn' })).toBeDefined();
    expect(pinFor(entryWith(NONE, LIMITED), { entryId: 'inn' })).toBeUndefined();
    expect(pinFor(entryWith(OBSERVER, NONE), { entryId: 'inn', pageId: 'cellar' })).toBeUndefined();
    expect(pinFor(entryWith(NONE, LIMITED), { entryId: 'inn', pageId: 'cellar' })).toBeDefined();
    expect(pinFor(null, { entryId: null })).toBeDefined();
    expect(pinFor(null, { entryId: 'inn' })).toBeUndefined();
  });

  it('bring the name and the picture of a page that stays closed', () => {
    const pin = { entryId: 'inn', pageId: 'cellar' };
    const limited = pinFor(entryWith(NONE, LIMITED), pin);
    expect(limited?.text).toBe('Cellar');
    expect(limited?.flags[PIN_PICTURE_FLAG]).toEqual({ src: 'cellar.webp', title: 'Cellar' });
    const open = pinFor(entryWith(NONE, OBSERVER), pin);
    expect(open?.text).toBe('');
    expect(open?.flags).toEqual({});
  });

  it('open a page that is granted without its entry', () => {
    const forAnn = (page: number) =>
      filterDocumentForUser('JournalEntry', entryWith(NONE, page), ann);
    expect(forAnn(LIMITED)).toBeNull();
    expect(forAnn(OBSERVER)?.pages).toHaveLength(1);
  });
});
