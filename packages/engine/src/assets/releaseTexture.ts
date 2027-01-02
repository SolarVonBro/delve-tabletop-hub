import type { Texture } from 'pixi.js';

/**
 * Destroys a texture of our own with its source. Pixi keeps the groups of textures it has drawn together for
 * good and warns when one of them goes: so the memory of the GPU is given back first, then they are let go.
 */
export function releaseTexture(texture: Texture): void {
  const { source } = texture;
  source.unload();
  source.removeAllListeners();
  source.style.removeAllListeners();
  texture.destroy(true);
}
