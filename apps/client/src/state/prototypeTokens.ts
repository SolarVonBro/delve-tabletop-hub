import type { ActorDocument, DeepPartial, PrototypeToken, TokenDocument } from '@delve/shared';

/**
 * Everything a placed token takes from its prototype. Name, image, position and links to the scene are
 * chosen by the caller.
 */
export function tokenFieldsFromPrototype(proto: PrototypeToken): Partial<TokenDocument> {
  return structuredClone({
    displayName: proto.displayName,
    actorLink: proto.actorLink,
    sort: proto.sort ?? 0,
    width: proto.width,
    height: proto.height,
    depth: proto.depth ?? proto.width ?? 1,
    shape: proto.shape ?? 'ellipse1',
    rotation: proto.rotation ?? 0,
    lockRotation: proto.lockRotation ?? false,
    alpha: proto.alpha ?? 1,
    locked: proto.locked ?? false,
    disposition: proto.disposition,
    occludable: proto.occludable ?? { radius: 0 },
    texture: proto.texture,
    variants: proto.variants ?? [],
    activeVariantId: proto.activeVariantId ?? null,
    circularMask: proto.circularMask ?? false,
    selectionShape: proto.selectionShape ?? 'circle',
    ring: proto.ring,
    displayBars: proto.displayBars ?? 'owner',
    bar1: proto.bar1 ?? { attribute: 'attributes.hp' },
    bar2: proto.bar2 ?? { attribute: null },
    bars: proto.bars,
    movementAction: proto.movementAction ?? 'walk',
    turnMarker: proto.turnMarker,
    sight: proto.sight,
    detectionModes: proto.detectionModes,
    light: proto.light,
    auras: proto.auras,
    flags: proto.flags ?? {},
  });
}

/** A new actor with the prototype defaults of its game system (size, link, vision, disposition). */
export function withSystemPrototype(
  actor: ActorDocument,
  defaults: DeepPartial<PrototypeToken> | null | undefined,
): ActorDocument {
  if (!defaults) return actor;
  const proto = actor.prototypeToken;
  return {
    ...actor,
    prototypeToken: {
      ...proto,
      ...defaults,
      texture: { ...proto.texture, ...defaults.texture },
      sight: { ...proto.sight, ...defaults.sight },
      flags: { ...proto.flags, ...defaults.flags },
    } as PrototypeToken,
  };
}
