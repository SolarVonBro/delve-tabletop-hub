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
      padding: 0,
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

  it('takes over what regions do; scripts come switched off', () => {
    const place = 'Scene.scene0000000001.Region.region0000000002';
    const behaviors = [
      { type: 'teleportToken', system: { destination: place, choice: true } },
      { type: 'teleportToken', system: { destinations: [place, place], placement: 'center' } },
      { type: 'adjustDarknessLevel', system: { mode: 2, modifier: 0.5 } },
      {
        type: 'displayScrollingText',
        system: { text: 'Бум', color: '#ff0000', visibility: 1, events: ['tokenMoveIn', 'x'] },
      },
      { type: 'executeMacro', system: { uuid: 'Macro.macro00000000001', events: ['tokenExit'] } },
      { type: 'executeScript', system: { source: 'alert(1)' } },
      { type: 'toggleBehavior', system: { enable: [`${place}.RegionBehavior.trap`] } },
      { type: 'modifyMovementCost', system: { difficulties: { walk: 3, swim: null, warp: 2 } } },
      { type: 'environment', system: { environmentTypes: ['forest'], mode: 'add' } },
      { type: 'module.trap', system: { dc: 20 } },
    ];
    const { scene } = importFoundryScene({
      name: 'Сцена',
      width: 1000,
      height: 1000,
      regions: [{ shapes: [{ type: 'circle', x: 0, y: 0, radius: 10 }], behaviors }],
    });
    const destination = { sceneId: 'scene0000000001', regionId: 'region0000000002' };
    expect(scene.regions[0]!.behaviors).toMatchObject([
      { type: 'teleport', destinations: [destination], choice: true, placement: 'random' },
      { type: 'teleport', destinations: [destination, destination], placement: 'center' },
      { type: 'darkness', mode: 'darken', modifier: 0.5 },
      {
        type: 'scrollingText',
        text: 'Бум',
        color: '#ff0000',
        visibility: 'observer',
        events: ['tokenMoveIn'],
      },
      {
        type: 'executeMacro',
        macroId: 'macro00000000001',
        events: ['tokenExit'],
        disabled: true,
        approved: null,
      },
      { type: 'executeScript', source: 'alert(1)', disabled: true, trusted: false },
      { type: 'toggleBehavior', enable: ['trap'] },
      { type: 'movementCost', difficulties: { walk: 3, swim: null } },
      {
        type: 'custom',
        handlerId: 'environment',
        isPublic: true,
        config: { environmentTypes: ['forest'], mode: 'add' },
      },
      { type: 'custom', handlerId: 'module.trap', isPublic: false, config: { dc: 20 } },
    ]);
  });
});

describe('the map of a Foundry scene', () => {
  const scene = (raw: Record<string, unknown>) =>
    importFoundryScene({
      name: 'Сцена',
      width: 1000,
      height: 800,
      padding: 0.25,
      grid: { size: 100, distance: 5, units: 'ft', type: 1, style: 'roundPoints', thickness: 3 },
      ...raw,
    }).scene;

  it('has everything at its place without the padding around it', () => {
    // Three cells of padding at the left and two above
    const { tokens, walls, lights, drawings, regions, grid } = scene({
      tokens: [{ x: 300, y: 200 }],
      walls: [{ c: [300, 200, 1300, 1000] }],
      lights: [{ x: 350, y: 250 }],
      drawings: [{ x: 400, y: 300, shape: { type: 'p', points: [0, 0, 50, 50] } }],
      regions: [{ shapes: [{ type: 'polygon', points: [300, 200, 400, 200, 400, 300] }] }],
    });
    expect(tokens[0]).toMatchObject({ x: 0, y: 0 });
    expect(walls[0]!.c).toEqual([0, 0, 1000, 800]);
    expect(lights[0]).toMatchObject({ x: 50, y: 50 });
    expect(drawings[0]).toMatchObject({ x: 100, y: 100, shape: { points: [0, 0, 50, 50] } });
    expect(regions[0]!.shapes[0]).toMatchObject({ points: [0, 0, 100, 0, 100, 100] });
    expect(grid).toMatchObject({ offsetX: 0, offsetY: 0, style: 'roundPoints', thickness: 3 });
  });

  it('keeps the grid where the offset of the background has put it', () => {
    const { tokens, grid, background } = scene({
      background: { src: 'map.webp', offsetX: 30, offsetY: -20 },
      tokens: [{ x: 300, y: 200 }],
    });
    expect(grid).toMatchObject({ offsetX: 30, offsetY: 80 });
    expect(tokens[0]).toMatchObject({ x: 30, y: -20 });
    expect(background).toMatchObject({ offsetX: 0, offsetY: 0 });
  });

  it('brings where to begin, the notes, the music, the weather and the rules', () => {
    const given = scene({
      initial: { x: 800, y: 600, scale: 0.7 },
      journal: 'journaljournal01',
      journalEntryPage: 'pagepagepagepag1',
      playlist: 'playlistplaylis1',
      playlistSound: 'soundsoundsound1',
      weather: 'blizzard',
      ownership: { default: 2, someuser: 3 },
      flags: { pf2e: { hearingRange: 30, rulesBasedVision: false } },
    });
    expect(given).toMatchObject({
      initialView: { x: 500, y: 400, scale: 0.7 },
      journalId: 'journaljournal01',
      journalPageId: 'pagepagepagepag1',
      playlistId: 'playlistplaylis1',
      playlistSoundId: 'soundsoundsound1',
      weather: 'blizzard',
      ownership: { default: 2, users: {} },
    });
    expect(given.flags.pf2e).toEqual({ hearingRange: 30, rulesBasedVision: false });
    const bare = scene({ initial: { x: null, y: null, scale: 0.5 } });
    expect(bare).toMatchObject({ initialView: { x: null }, ownership: { default: 0 } });
  });
});
