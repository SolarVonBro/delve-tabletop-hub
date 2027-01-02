import { describe, expect, it } from 'vitest';
import { createDocument } from '@delve/shared';
import { SceneViews } from './sceneViews';

const scene = (initialView = {}) =>
  createDocument('Scene', { id: 'hall', grid: { size: 100 }, initialView });
const hero = createDocument('Token', { x: 400, y: 200, width: 1, height: 1 });

describe('where the camera begins on a scene', () => {
  it('shows all of it, unless the scene has its own view', () => {
    const views = new SceneViews();
    expect(views.of(scene())).toBeUndefined();
    expect(views.of(scene({ x: 50, y: 60, scale: 2 }))).toEqual({ x: 50, y: 60, scale: 2 });
  });

  it('begins with the token of the player', () => {
    const views = new SceneViews();
    expect(views.of(scene(), hero)).toEqual({ x: 450, y: 250, scale: 1 });
    expect(views.of(scene({ x: 0, y: 0, scale: 0.5 }), hero)).toMatchObject({ x: 450, scale: 0.5 });
  });

  it('comes back to where one has been', () => {
    const views = new SceneViews();
    views.leave('hall', { x: 7, y: 8, scale: 0.9 });
    expect(views.of(scene({ x: 50, y: 60, scale: 2 }), hero)).toEqual({ x: 7, y: 8, scale: 0.9 });
  });
});
