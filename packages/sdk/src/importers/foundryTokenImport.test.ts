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
    sight: { enabled: true, range: 60, visionMode: 'darkvision', color: '#aabbcc', attenuation: 0.4 },
    detectionModes: [
      { id: 'hearing', enabled: true, range: null },
      { id: 'unknownModuleMode', enabled: true, range: 10 },
    ],
    flags: { pf2e: { linkToActorSize: false, autoscale: false } },
    delta: {
      system: { attributes: { hp: { value: 3 } } },
      items: [{ _id: 'gone', _tombstone: true }, { _id: 'sword', name: 'Меч', type: 'weapon' }],
    },
  };

  it('keeps display, bars, ring, vision and system flags of a placed token', () => {
    const { scene } = importFoundryScene({ name: 'Сцена', width: 1000, height: 1000, tokens: [token] });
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
