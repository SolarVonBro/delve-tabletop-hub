import { describe, expect, it } from 'vitest';
import { importFoundryActor, importFoundryScene } from './foundryImporter.js';

describe('Foundry token import', () => {
  const token = {
    _id: 'tok1',
    name: 'Гоблин',
    actorId: 'act1',
    x: 100,
    y: 200,
    displayName: 50,
    displayBars: 20,
    bar1: { attribute: 'attributes.hp' },
    bar2: { attribute: 'attributes.shield' },
    lockRotation: true,
    alpha: 0.5,
    sort: 7,
    width: 2,
    height: 2,
    movementAction: 'fly',
    texture: { src: 'https://example.com/goblin.webp', anchorX: 0.3, offsetY: 12, fit: 'cover' },
    ring: {
      enabled: true,
      subject: { texture: 'https://example.com/subject.webp', scale: 1.2 },
      colors: { ring: '#ff0000', background: null },
      effects: 3,
    },
    turnMarker: { mode: 0, animation: 'pulse' },
    sight: {
      enabled: true,
      range: 60,
      visionMode: 'darkvision',
      color: '#aabbcc',
      attenuation: 0.4,
    },
    detectionModes: [
      { id: 'hearing', enabled: true, range: null },
      { id: 'unknownModuleMode', enabled: true, range: 10 },
    ],
    flags: { pf2e: { linkToActorSize: false, autoscale: false } },
    delta: {
      system: { attributes: { hp: { value: 3 } } },
      items: [
        { _id: 'gone', _tombstone: true },
        { _id: 'sword', name: 'Меч', type: 'weapon' },
      ],
    },
  };

  it('keeps display, bars, ring, vision and system flags of a placed token', () => {
    const { scene } = importFoundryScene({
      name: 'Сцена',
      width: 1000,
      height: 1000,
      tokens: [token],
    });
    const tok = scene.tokens[0]!;
    expect(tok).toMatchObject({
      displayName: 'always',
      displayBars: 'ownerHover',
      bar1: { attribute: 'attributes.hp' },
      bar2: { attribute: 'attributes.shield.hp' },
      lockRotation: true,
      alpha: 0.5,
      sort: 7,
      depth: 2,
      movementAction: 'fly',
      texture: { anchorX: 0.3, anchorY: 0.5, offsetY: 12, fit: 'cover' },
      ring: {
        enabled: true,
        subjectSrc: 'https://example.com/subject.webp',
        subjectScale: 1.2,
        ringColor: '#ff0000',
        backgroundColor: '#1c1c1e',
        effects: 3,
      },
      turnMarker: { mode: 'disabled', animation: 'pulse' },
      sight: { visionMode: 'darkvision', color: '#aabbcc', attenuation: 0.4 },
      detectionModes: [{ id: 'hearing', enabled: true, range: null }],
      flags: { pf2e: { linkToActorSize: false, autoscale: false } },
    });
    expect(tok.delta).toMatchObject({
      system: { attributes: { hp: { value: 3 } } },
      deletedItemIds: ['gone'],
      items: [{ id: 'sword', name: 'Меч' }],
    });
  });

  it('gives a prototype token the same fields and the defaults for missing ones', () => {
    const { delta: _delta, ...proto } = token;
    const actor = importFoundryActor({ name: 'Гоблин', type: 'npc', prototypeToken: proto });
    expect(actor.prototypeToken).toMatchObject({
      displayName: 'always',
      ring: { enabled: true, effects: 3 },
      sight: { visionMode: 'darkvision' },
    });
    const bare = importFoundryActor({ name: 'Орк', type: 'npc', img: 'orc.webp' });
    expect(bare.prototypeToken).toMatchObject({
      displayName: 'hover',
      displayBars: 'owner',
      bar1: { attribute: 'attributes.hp' },
      texture: { src: 'orc.webp' },
      turnMarker: { mode: 'default' },
    });
  });
});

describe('regions of a Foundry scene', () => {
  it('keeps the shapes, the visibility and the limits of v14', () => {
    const { scene } = importFoundryScene({
      name: 'Сцена',
      width: 1000,
      height: 1000,
      grid: { size: 100, distance: 5, units: 'ft', type: 1 },
      regions: [
        {
          _id: 'regionregion0001',
          name: 'Огонь',
          color: '#ff0000',
          visibility: 2,
          highlightMode: 'coverage',
          displayMeasurements: true,
          restriction: { enabled: true, type: 'move', priority: 0 },
          attachment: { token: 'tokentokentoken1' },
          shapes: [
            { type: 'circle', x: 100, y: 200, radius: 300 },
            { type: 'cone', x: 0, y: 0, radius: 300, angle: 90, rotation: 45 },
            { type: 'line', x: 0, y: 0, length: 600, width: 100, rotation: 90 },
            { type: 'ring', x: 0, y: 0, radius: 200, innerWidth: 50, outerWidth: 50 },
            {
              type: 'emanation',
              base: { type: 'token', x: 100, y: 100, width: 2, height: 2 },
              radius: 100,
            },
            { type: 'unknown' },
          ],
        },
        { name: 'Скрытый', visibility: 1, shapes: [{ type: 'circle', x: 0, y: 0, radius: 10 }] },
        { name: 'Обычный', visibility: 4, shapes: [{ type: 'circle', x: 0, y: 0, radius: 10 }] },
      ],
    });
    const [fire, hidden, plain] = scene.regions;
    expect(fire).toMatchObject({
      visibility: 'always',
      highlightMode: 'coverage',
      displayMeasurements: true,
      restriction: { enabled: true, type: 'move' },
      attachment: { token: 'tokentokentoken1' },
    });
    expect(fire!.shapes.map(({ type }) => type)).toEqual([
      'circle',
      'cone',
      'line',
      'ring',
      'emanation',
    ]);
    expect(fire!.shapes[1]).toMatchObject({ radius: 300, angle: 90, rotation: 45 });
    expect(fire!.shapes[4]).toMatchObject({ base: { x: 100, y: 100, width: 200, height: 200 } });
    expect([hidden!.visibility, plain!.visibility]).toEqual(['gm', 'layerUnlocked']);
  });
});
