import type { SceneDocument, TokenDocument } from '@delve/shared';

export interface SceneView {
  x: number;
  y: number;
  scale: number;
}

const middleOf = (token: TokenDocument, gridSize: number) => ({
  x: token.x + (token.width * gridSize) / 2,
  y: token.y + (token.height * gridSize) / 2,
});

/** Where the camera begins on a scene. What was seen last is kept until the page is closed, as in Foundry. */
export class SceneViews {
  private readonly last = new Map<string, SceneView>();

  /** The view of a scene that is being left. */
  leave(sceneId: string, { x, y, scale }: SceneView): void {
    this.last.set(sceneId, { x, y, scale });
  }

  /**
   * The last view, else the token of this player, else the initial view of the scene. `undefined`: the
   * whole scene is shown.
   */
  of(scene: SceneDocument, own?: TokenDocument): SceneView | undefined {
    const last = this.last.get(scene.id);
    if (last) return last;
    const { x, y, scale } = scene.initialView;
    const initial = x !== null && y !== null;
    if (own) return { ...middleOf(own, scene.grid.size), scale: initial ? scale : 1 };
    return initial ? { x, y, scale } : undefined;
  }
}
