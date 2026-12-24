/**
 * Scenes and actors of schema version 1 measured `rotation` from the north (0 = up). Version 2 uses the
 * Foundry standard: 0 = south, clockwise. The step keeps every saved picture: cones of light and vision
 * point where they pointed, and the art of a token stays at the same angle.
 */

/** Current version of `Scene` and `Actor` documents. */
export const FACING_SCHEMA_VERSION = 2;

type Raw = Record<string, unknown>;

const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const rec = (v: unknown): Raw => (isRaw(v) ? v : {});
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const degrees = (v: number): number => ((v % 360) + 360) % 360;
const isCone = (angle: unknown): boolean => num(angle, 360) < 360;

/** Documents imported from Foundry already had its rotation: version 1 only drew them turned around. */
const isFoundryImport = (doc: Raw): boolean => isRaw(rec(doc.flags).foundry);

function turnToken(token: Raw): Raw {
  const old = num(token.rotation, 0);
  const cone = isCone(rec(token.sight).angle) || isCone(rec(token.light).angle);
  const rotation = cone ? degrees(old + 180) : old;
  // Version 1 turned the art by `rotation` alone. Now a locked token ignores `rotation`, and
  // `texture.rotation` is added to both kinds.
  const art = degrees(old - (token.lockRotation === true ? 0 : rotation));
  const texture = rec(token.texture);
  return {
    ...token,
    rotation,
    ...(art !== num(texture.rotation, 0) ? { texture: { ...texture, rotation: art } } : {}),
  };
}

function turnLight(light: Raw): Raw {
  return isCone(rec(light.config).angle)
    ? { ...light, rotation: degrees(num(light.rotation, 0) + 180) }
    : light;
}

const mapList = (list: unknown, fn: (item: Raw) => Raw): unknown =>
  Array.isArray(list) ? list.map((item: unknown) => (isRaw(item) ? fn(item) : item)) : list;

export function migrateSceneFacing(scene: Raw): Raw {
  if (isFoundryImport(scene)) return scene;
  return {
    ...scene,
    tokens: mapList(scene.tokens, turnToken),
    lights: mapList(scene.lights, turnLight),
  };
}

export function migrateActorFacing(actor: Raw): Raw {
  if (!isRaw(actor.prototypeToken)) return actor;
  // Version 1 had no `displayBars`: bars were shown to owners. New prototypes start hidden, as in Foundry.
  const proto = { displayBars: 'owner', ...actor.prototypeToken };
  return { ...actor, prototypeToken: isFoundryImport(actor) ? proto : turnToken(proto) };
}
