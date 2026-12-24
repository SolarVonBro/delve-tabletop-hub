import { describe, expect, it } from 'vitest';
import {
  DOCUMENT_MODELS,
  FACING_SCHEMA_VERSION,
  applyPrototypeTokenOverrides,
  createDocument,
  parsePrototypeTokenOverrides,
} from './index.js';

const cone = { angle: 90 };

function oldScene(extra: Record<string, unknown>): Record<string, unknown> {
  const scene = createDocument('Scene', { name: 'Old' }) as unknown as Record<string, unknown>;
  return { ...scene, schemaVersion: 1, ...extra };
}
const token = (id: string, data: Record<string, unknown>): Record<string, unknown> => ({
  id,
  name: id,
  ...data,
});
/** Angle at which the current renderer draws the art of a token. */
const artAngle = (t: { rotation: number; lockRotation: boolean; texture: { rotation: number } }) =>
  ((t.lockRotation ? 0 : t.rotation) + t.texture.rotation) % 360;

describe('facing migration (0 = north -> 0 = south)', () => {
  it('turns cones and keeps the art of every token at its angle', () => {
    const { document: scene, migrated } = DOCUMENT_MODELS.Scene.fromStorage(
      oldScene({
        tokens: [
          token('plain00000000001', { rotation: 45 }),
          token('cone000000000001', { rotation: 45, sight: cone }),
          token('light00000000001', { rotation: 270, light: cone }),
          token('locked0000000001', { rotation: 45, lockRotation: true }),
          token('lockcone00000001', { rotation: 45, lockRotation: true, sight: cone }),
        ],
        lights: [
          { id: 'lamp000000000001', rotation: 200, config: cone },
          { id: 'lamp000000000002', rotation: 200 },
        ],
      }),
    );
    expect(migrated).toBe(true);
    expect(scene.schemaVersion).toBe(FACING_SCHEMA_VERSION);
    expect(scene.tokens.map((t) => t.rotation)).toEqual([45, 225, 90, 45, 225]);
    expect(scene.tokens.map(artAngle)).toEqual([45, 45, 270, 45, 45]);
    expect(scene.lights.map((l) => l.rotation)).toEqual([20, 200]);
  });

  it('changes a document only once', () => {
    const first = DOCUMENT_MODELS.Scene.fromStorage(
      oldScene({ tokens: [token('cone000000000001', { rotation: 10, sight: cone })] }),
    ).document;
    const second = DOCUMENT_MODELS.Scene.fromStorage(first);
    expect(second.migrated).toBe(false);
    expect(second.document.tokens[0]?.rotation).toBe(190);
  });

  it('leaves Foundry imports as they are', () => {
    const { document: scene } = DOCUMENT_MODELS.Scene.fromStorage(
      oldScene({
        flags: { foundry: { sourceId: 'abc' } },
        tokens: [token('cone000000000001', { rotation: 10, sight: cone })],
      }),
    );
    expect(scene.tokens[0]?.rotation).toBe(10);
  });

  it('keeps the bars of old prototypes visible to owners', () => {
    const actor = createDocument('Actor', { name: 'Old', type: 'npc' });
    const { displayBars: _bars, rotation: _rotation, ...proto } = actor.prototypeToken;
    const { document } = DOCUMENT_MODELS.Actor.fromStorage({
      ...actor,
      schemaVersion: 1,
      prototypeToken: { ...proto, sight: { ...proto.sight, ...cone } },
    });
    expect(document.prototypeToken.displayBars).toBe('owner');
    expect(document.prototypeToken.rotation).toBe(180);
    expect(artAngle(document.prototypeToken)).toBe(0);
  });
});

describe('prototype token overrides', () => {
  const actor = createDocument('Actor', { name: 'New', type: 'npc' });

  it('new prototypes have the initial values of Foundry', () => {
    expect(actor.prototypeToken).toMatchObject({
      displayName: 'none',
      displayBars: 'none',
      disposition: 'hostile',
      sight: { enabled: false },
      ring: { enabled: false },
    });
  });

  it('applies the values of all types first, then those of the actor type', () => {
    const overrides = parsePrototypeTokenOverrides({
      base: { displayName: 'hover', displayBars: 'owner', turnMarker: { animation: 'pulse' } },
      npc: { displayName: 'always', sight: { enabled: true }, turnMarker: { mode: 'disabled' } },
      loot: { displayBars: 'always' },
    });
    const next = applyPrototypeTokenOverrides(actor.prototypeToken, 'npc', overrides);
    expect(next).toMatchObject({
      displayName: 'always',
      displayBars: 'owner',
      disposition: 'hostile',
      sight: { enabled: true, angle: 360 },
      turnMarker: { mode: 'disabled', animation: 'pulse' },
    });
    expect(actor.prototypeToken.displayName).toBe('none');
  });

  it('drops unknown and unset values when the setting is read', () => {
    expect(
      parsePrototypeTokenOverrides({
        base: { displayName: 'bogus', lockRotation: false, ring: { enabled: undefined }, hack: 1 },
        npc: { turnMarker: { src: '' } },
      }),
    ).toEqual({ base: { lockRotation: false } });
    expect(parsePrototypeTokenOverrides(null)).toEqual({});
  });
});
