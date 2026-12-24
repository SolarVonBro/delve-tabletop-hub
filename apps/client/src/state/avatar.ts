import type { ActorDocument } from '@delve/shared';

/** Persistent HUD portrait framing (`pf2e-hud` avatar editor). Stored in `actor.flags.delve.avatar`. */
export interface AvatarData {
  src: string;
  /** Image height relative to the viewport height. */
  scale: number;
  /** Offset of the image, in viewport heights per unit of scale. Null = fit and centre. */
  position: { x: number; y: number } | null;
  color: { enabled: boolean; value: string };
}

/** Viewport width / height of the HUD portrait frame. */
export const AVATAR_RATIO = 0.8624338624338624;
export const AVATAR_SCALE_RANGE = { min: 0.1, max: 10 } as const;

export function readAvatar(actor: ActorDocument | null | undefined): AvatarData | null {
  const raw = actor?.flags?.delve?.avatar as Partial<AvatarData> | null | undefined;
  if (!raw || typeof raw !== 'object' || typeof raw.src !== 'string' || !raw.src) return null;
  const pos = raw.position;
  const validPos = pos && Number.isFinite(pos.x) && Number.isFinite(pos.y);
  const color = raw.color;
  return {
    src: raw.src,
    scale: clampScale(typeof raw.scale === 'number' ? raw.scale : 1),
    position: validPos ? { x: pos.x, y: pos.y } : null,
    color: {
      enabled: color?.enabled === true,
      value: /^#[0-9a-f]{6}$/i.test(color?.value ?? '') ? color!.value : '#000000',
    },
  };
}

/** New `flags` of the actor with the avatar set, or removed when `avatar` is null. */
export function avatarFlags(actor: ActorDocument, avatar: AvatarData | null): ActorDocument['flags'] {
  const delve: Record<string, unknown> = { ...(actor.flags?.delve ?? {}) };
  if (avatar) delve.avatar = avatar;
  else delete delve.avatar;
  return { ...actor.flags, delve };
}

export function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(AVATAR_SCALE_RANGE.max, Math.max(AVATAR_SCALE_RANGE.min, value));
}

/** Scale and position that show the whole image, centred. */
export function containAvatar(imageRatio: number): { scale: number; position: { x: number; y: number } } {
  const ratio = imageRatio > 0 && Number.isFinite(imageRatio) ? imageRatio : 1;
  const scale = ratio >= AVATAR_RATIO ? AVATAR_RATIO / ratio : 1;
  return {
    scale,
    position: { x: (AVATAR_RATIO - scale * ratio) / 2 / scale, y: (1 - scale) / 2 / scale },
  };
}

/** Percent-based style, so the same framing works in the editor and in the smaller HUD portrait. */
export function avatarImageStyle(avatar: AvatarData, imageRatio: number): Record<string, string> {
  const fit = avatar.position ? null : containAvatar(imageRatio);
  const scale = fit?.scale ?? avatar.scale;
  const pos = fit?.position ?? avatar.position!;
  return {
    height: `${scale * 100}%`,
    left: `${((scale * pos.x) / AVATAR_RATIO) * 100}%`,
    top: `${scale * pos.y * 100}%`,
  };
}
