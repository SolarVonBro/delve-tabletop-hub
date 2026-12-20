import { shallowReactive } from 'vue';
import { heraldicPortraitDataUrl } from '@delve/shared';
import { isAssetSrc, resolveEngineAssetUrl } from '@delve/engine';

const heraldry = new Map<string, string>();
const resolved = shallowReactive(new Map<string, string | null>());

/**
 * Display URL of an image source: `asset:<hash>` references of the world library resolve to
 * object URLs (reactively, once loaded); other sources pass through.
 */
export function displaySrc(src: string | null | undefined): string {
  if (!src) return '';
  if (!isAssetSrc(src)) return src;
  if (resolved.has(src)) return resolved.get(src) ?? '';
  resolved.set(src, null);
  void resolveEngineAssetUrl(src).then(
    (url) => resolved.set(src, url),
    () => undefined,
  );
  return '';
}

/** Heraldic portrait (silhouette, tinctures, initials) for documents without an image. */
export function heraldicPortrait(seed: string, name: string): string {
  const key = `${seed}\u0000${name}`;
  let url = heraldry.get(key);
  if (!url) {
    url = heraldicPortraitDataUrl({ seed, name, size: 96 });
    heraldry.set(key, url);
  }
  return url;
}

/** Image to show for an actor / token: its own picture or a heraldic portrait. */
export function portraitFor(id: string, name: string, img?: string | null): string {
  return displaySrc(img) || heraldicPortrait(id, name);
}
