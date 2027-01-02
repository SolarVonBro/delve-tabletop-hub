import { VisibilityEngine } from './visibilityPolygon.js';
import type { VisibilityWorkerRequest, VisibilityWorkerResponse } from './workerProtocol.js';

const engine = new VisibilityEngine();

function handleRequest(req: VisibilityWorkerRequest): {
  response: VisibilityWorkerResponse;
  transfer: Transferable[];
} {
  try {
    switch (req.type) {
      case 'syncWalls': {
        engine.syncWalls(req.walls, req.unitPx);
        return {
          response: { id: req.id, type: 'syncWalls:ok', wallCount: engine.wallCount },
          transfer: [],
        };
      }
      case 'patchWalls': {
        const res = engine.patchWalls(req.upserts, req.removedIds);
        return {
          response: {
            id: req.id,
            type: 'patchWalls:ok',
            invalidatedLightIds: res.invalidatedLightIds,
          },
          transfer: [],
        };
      }
      case 'computeLights': {
        const { polygons, computeTimeMs } = engine.computeLightPolygons(req.lights);
        // Copy Float32Arrays only when transferring so worker's static cache stays intact
        const cloned = polygons.map((p) => ({
          ...p,
          polygon: new Float32Array(p.polygon),
        }));
        const transfer = cloned.map((p) => p.polygon.buffer);
        return {
          response: { id: req.id, type: 'computeLights:ok', polygons: cloned, computeTimeMs },
          transfer,
        };
      }
      case 'computeVisionBatch': {
        const t0 = performance.now();
        const results = req.requests.map((item) => {
          const computed = engine.computeVision(item.request, item.tokenId);
          return {
            tokenId: item.tokenId,
            result: {
              ...computed,
              points: new Float32Array(computed.points),
            },
          };
        });
        const computeTimeMs = performance.now() - t0;
        const transfer = results.map((r) => r.result.points.buffer);
        return {
          response: { id: req.id, type: 'computeVisionBatch:ok', results, computeTimeMs },
          transfer,
        };
      }
      case 'checkMovement': {
        const move = engine.checkMovement(req.from, req.to, req.elevation);
        return {
          response: {
            id: req.id,
            type: 'checkMovement:ok',
            blocked: move.blocked,
            resolvedPoint: move.resolvedPoint,
            hitWallId: move.hitWallId,
          },
          transfer: [],
        };
      }
    }
  } catch (err) {
    return {
      response: {
        id: req.id,
        type: 'error',
        message: err instanceof Error ? err.message : String(err),
      },
      transfer: [],
    };
  }
}

const workerScope = globalThis as unknown as {
  onmessage: ((ev: MessageEvent<VisibilityWorkerRequest>) => void) | null;
  postMessage: (msg: VisibilityWorkerResponse, transfer?: Transferable[]) => void;
};

if (typeof workerScope.postMessage === 'function') {
  workerScope.onmessage = (ev: MessageEvent<VisibilityWorkerRequest>) => {
    const { response, transfer } = handleRequest(ev.data);
    workerScope.postMessage(response, transfer);
  };
}
