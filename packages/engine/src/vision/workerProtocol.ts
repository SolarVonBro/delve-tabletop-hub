import type { WallDocument } from '@delve/shared';
import type { Point } from '../math/index.js';
import type {
  ComputedLightPolygon,
  LightSourceInput,
  VisibilityPolygonRequest,
  VisibilityPolygonResult,
} from './visibilityPolygon.js';

export type VisibilityWorkerRequest =
  | {
      id: number;
      type: 'syncWalls';
      walls: WallDocument[];
      /** Pixels in a unit of the scene. */
      unitPx: number;
    }
  | {
      id: number;
      type: 'patchWalls';
      upserts: WallDocument[];
      removedIds: string[];
    }
  | {
      id: number;
      type: 'computeLights';
      lights: LightSourceInput[];
    }
  | {
      id: number;
      type: 'computeVisionBatch';
      requests: Array<{ tokenId: string; request: VisibilityPolygonRequest }>;
    }
  | {
      id: number;
      type: 'checkMovement';
      from: Point;
      to: Point;
      elevation: number;
    };

export type VisibilityWorkerResponse =
  | {
      id: number;
      type: 'syncWalls:ok';
      wallCount: number;
    }
  | {
      id: number;
      type: 'patchWalls:ok';
      invalidatedLightIds: string[];
    }
  | {
      id: number;
      type: 'computeLights:ok';
      polygons: ComputedLightPolygon[];
      computeTimeMs: number;
    }
  | {
      id: number;
      type: 'computeVisionBatch:ok';
      results: Array<{ tokenId: string; result: VisibilityPolygonResult }>;
      computeTimeMs: number;
    }
  | {
      id: number;
      type: 'checkMovement:ok';
      blocked: boolean;
      resolvedPoint: Point;
      hitWallId: string | null;
    }
  | {
      id: number;
      type: 'error';
      message: string;
    };
