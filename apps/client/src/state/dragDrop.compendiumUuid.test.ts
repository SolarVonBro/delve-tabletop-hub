import { describe, expect, it } from 'vitest';
import {
  DELVE_DRAG_MIME,
  dragPayloadToHotbarBinding,
  readDragPayload,
  writeDragPayload,
} from './dragDrop';

function eventWith(raw: string, mime = DELVE_DRAG_MIME) {
  const data: Record<string, string> = { [mime]: raw };
  return {
    dataTransfer: {
      getData: (type: string) => data[type] ?? '',
      setData: (type: string, value: string) => {
        data[type] = value;
      },
      effectAllowed: '',
    },
  } as unknown as DragEvent;
}

describe('Delve drag protocol: CompendiumUuid and direct entries', () => {
  it('reads an unresolved compendium UUID with the full UUID kept and without trusting a stale id', () => {
    const raw = JSON.stringify({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      name: 'Блок щитом',
      conditionValue: 2,
      id: 'last-segment-forged',
      documentType: 'Actor',
      slug: 'forged',
      fromCompendium: true,
    });
    const payload = readDragPayload(eventWith(raw));
    expect(payload).toMatchObject({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      name: 'Блок щитом',
      conditionValue: 2,
    });
    // The internal marker is never taken from the DOM payload.
    expect(payload?.fromCompendium).toBeUndefined();
  });

  it('falls back to the UUID as the protocol id when a CompendiumUuid payload has no id', () => {
    const raw = JSON.stringify({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      name: 'Fireball',
    });
    expect(readDragPayload(eventWith(raw))).toEqual({
      kind: 'CompendiumUuid',
      id: 'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      uuid: 'Compendium.pf2e.spells-srd.Item.abcdefghijklmnop',
      name: 'Fireball',
      img: null,
    });
  });

  it('accepts the text/plain fallback and rejects an empty CompendiumUuid', () => {
    const raw = JSON.stringify({
      kind: 'CompendiumUuid',
      uuid: 'Compendium.pf2e.feats-srd.Item.Shield Block',
      name: 'Shield Block',
    });
    expect(readDragPayload(eventWith(raw, 'text/plain'))?.uuid).toBe(
      'Compendium.pf2e.feats-srd.Item.Shield Block',
    );
    expect(
      readDragPayload(eventWith(JSON.stringify({ kind: 'CompendiumUuid', uuid: '' }))),
    ).toBeNull();
  });

  it('does not bind an unresolved UUID directly to the hotbar and keeps direct CompendiumEntry binding', () => {
    expect(
      dragPayloadToHotbarBinding({
        kind: 'CompendiumUuid',
        id: 'Compendium.pf2e.spells-srd.Item.Fireball',
        uuid: 'Compendium.pf2e.spells-srd.Item.Fireball',
        name: 'Fireball',
      }),
    ).toBeNull();
    expect(
      dragPayloadToHotbarBinding({
        kind: 'EmbeddedItem',
        id: 'sword1',
        uuid: 'Actor.hero1.Item.sword1',
        name: 'Sword',
        documentType: 'Item',
      }),
    ).toBeNull();
    expect(
      dragPayloadToHotbarBinding({
        kind: 'CompendiumEntry',
        id: 'core-spell-fireball',
        name: 'Fireball',
        documentType: 'Item',
        itemType: 'spell',
      }),
    ).toMatchObject({ kind: 'item', targetId: 'core-spell-fireball' });
    expect(
      dragPayloadToHotbarBinding({
        kind: 'CompendiumEntry',
        id: 'fvtt-goblin',
        name: 'Goblin',
        documentType: 'Actor',
      }),
    ).toMatchObject({ kind: 'actor', targetId: 'fvtt-goblin' });
  });

  it('round-trips a direct CompendiumEntry write untouched', () => {
    const dtEvent = eventWith('{}');
    const payload = {
      kind: 'CompendiumEntry' as const,
      id: 'fvtt-feat-shield-block',
      name: 'Shield Block',
      documentType: 'Item',
      itemType: 'feat',
      slug: 'shield-block',
      packId: 'pf2e-remaster',
    };
    writeDragPayload(dtEvent, payload);
    expect(readDragPayload(dtEvent)).toMatchObject(payload);
  });
});
