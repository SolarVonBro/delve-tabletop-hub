import {
  createDocument,
  type DelveSyncMetadata,
  type NoteDocument,
  type NoteIcon,
  type OwnershipConfig,
  type SceneDocument,
  type TileDocument,
} from '@delve/shared';
import type { DelveEntity, DelveMapLayer, DelveMapMarker } from '../delve/types.js';

/**
 * Delve interactive maps (`map` articles + `mapLayers` + `mapMarkers`) ↔ VTT scenes.
 * The map image and its overlay layers are imported Delve → VTT (walls and lights live only in the VTT);
 * pins become map notes and stay two-way (rename / move in the VTT updates the Delve marker).
 *
 * Delve uses Leaflet `CRS.Simple` over the image: `lat` = y from the BOTTOM edge, `lng` = x from the left.
 */
export interface MapGeometry {
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly sceneWidth: number;
  readonly sceneHeight: number;
}

export interface ImageRef {
  readonly src: string;
  readonly assetHash: string | null;
}

const positive = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

export function mapImageIdOf(entity: DelveEntity): string | null {
  const f = entity.fields.mapImageId;
  return typeof f === 'string' && f ? f : entity.imageId;
}

/** Coordinate space of the Delve map (`fields.mapWidth/mapHeight`, else the image size, else 4000×3000). */
export function mapGeometryFor(
  entity: DelveEntity,
  imageSize?: { width: number; height: number } | null,
): MapGeometry {
  const w =
    positive(entity.fields.mapWidth) ??
    positive(entity.fields.width) ??
    positive(imageSize?.width) ??
    4000;
  const h =
    positive(entity.fields.mapHeight) ??
    positive(entity.fields.height) ??
    positive(imageSize?.height) ??
    3000;
  return {
    mapWidth: w,
    mapHeight: h,
    sceneWidth: Math.max(100, Math.round(w)),
    sceneHeight: Math.max(100, Math.round(h)),
  };
}

/** Pin position on the scene (pixels from the top-left corner). */
export function markerToScenePoint(
  lat: number,
  lng: number,
  geom: MapGeometry,
): { x: number; y: number } {
  const sx = geom.sceneWidth / geom.mapWidth;
  const sy = geom.sceneHeight / geom.mapHeight;
  return { x: lng * sx, y: (geom.mapHeight - lat) * sy };
}

export function scenePointToMarker(
  x: number,
  y: number,
  geom: MapGeometry,
): { lat: number; lng: number } {
  const sx = geom.sceneWidth / geom.mapWidth;
  const sy = geom.sceneHeight / geom.mapHeight;
  return { lat: geom.mapHeight - y / sy, lng: x / sx };
}

/** Anchor of a marker: the point itself, a circle's centre or a polygon's vertex centroid. */
export function markerAnchor(m: DelveMapMarker): { lat: number; lng: number } {
  if (m.shape === 'polygon' && m.points.length > 0) {
    const lat = m.points.reduce((s, p) => s + p.lat, 0) / m.points.length;
    const lng = m.points.reduce((s, p) => s + p.lng, 0) / m.points.length;
    return { lat, lng };
  }
  return { lat: m.lat, lng: m.lng };
}

/** Two-way part of a pin. Coordinates are rounded so float noise never looks like an edit. */
export interface MarkerPayload {
  name: string;
  lat: number;
  lng: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export function markerPayloadFromDelve(m: DelveMapMarker): MarkerPayload {
  const a = markerAnchor(m);
  return { name: m.name, lat: round1(a.lat), lng: round1(a.lng) };
}

export function projectNote(note: NoteDocument, geom: MapGeometry): MarkerPayload {
  const p = scenePointToMarker(note.x, note.y, geom);
  return { name: note.text, lat: round1(p.lat), lng: round1(p.lng) };
}

/** Only point-like pins are editable from the VTT; areas (circles, polygons) are mirrored read-only. */
export const isMovableMarker = (m: DelveMapMarker): boolean =>
  m.shape === 'marker' || m.shape === 'label';

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const hexOr = (v: string, fallback: string | null): string | null => (HEX.test(v) ? v : fallback);

/** Icons of Delve (by their Lucide names) and the pins nearest to them. */
const PIN_BY_MARKER_ICON: Readonly<Record<string, NoteIcon>> = {
  anchor: 'anchor',
  beer: 'tankard',
  'book-open': 'book',
  building2: 'city',
  castle: 'castle',
  church: 'temple',
  coins: 'coins',
  flame: 'fire',
  gem: 'coins',
  home: 'house',
  landmark: 'temple',
  library: 'book',
  mountain: 'mountain',
  'paw-print': 'pawprint',
  scroll: 'book',
  ship: 'anchor',
  skull: 'skull',
  store: 'hanging-sign',
  sword: 'sword',
  swords: 'sword',
  tent: 'village',
  'tree-pine': 'oak',
  'triangle-alert': 'trap',
  utensils: 'tankard',
  waves: 'waterfall',
};

export function noteFromMarker(
  existing: NoteDocument | null,
  m: DelveMapMarker,
  payload: MarkerPayload,
  geom: MapGeometry,
  entryId: string | null,
): NoteDocument {
  const pos = markerToScenePoint(payload.lat, payload.lng, geom);
  const base = existing ?? createDocument('Note', {});
  return {
    ...base,
    x: pos.x,
    y: pos.y,
    text: payload.name,
    icon: PIN_BY_MARKER_ICON[m.icon] ?? 'map-pin',
    iconSize: Math.max(12, Math.min(128, Math.round(m.size || 32))),
    iconTint: hexOr(m.colour, base.iconTint),
    textColor: hexOr(m.fontColour, base.textColor) ?? '#e6e4e0',
    entryId: entryId ?? base.entryId,
    hidden: m.visibility === 'master',
    delveMarkerId: m.id,
    flags: {
      ...base.flags,
      delve: { markerId: m.id, shape: m.shape, groupId: m.groupId, entityId: m.entityId },
    },
  };
}

export interface SceneApplyMeta {
  readonly localId: string;
  readonly delveWorldId: string;
  readonly geom: MapGeometry;
  readonly background: ImageRef | null;
  readonly layerImage: (imageId: string) => ImageRef | null;
  readonly ownership: OwnershipConfig;
  readonly sync: DelveSyncMetadata;
  readonly now: number;
}

/** Map article + layers → scene (gridless world map); local walls, lights and tokens are preserved. */
export function applyMapToScene(
  existing: SceneDocument | null,
  entity: DelveEntity,
  layers: readonly DelveMapLayer[],
  meta: SceneApplyMeta,
): SceneDocument {
  const base =
    existing ??
    createDocument(
      'Scene',
      {
        name: entity.name.slice(0, 160) || 'Карта',
        grid: { type: 'gridless' },
        tokenVision: false,
        fogExploration: false,
      },
      { id: meta.localId, now: meta.now },
    );
  const overlayTiles: TileDocument[] = [];
  for (const layer of layers) {
    if (layer.kind !== 'overlay' || !layer.imageId) continue;
    const ref = meta.layerImage(layer.imageId);
    const tileId = `delve-layer-${layer.id}`;
    const prev = base.tiles.find((t) => t.id === tileId) ?? null;
    const tile = prev ?? createDocument('Tile', {}, { id: tileId });
    overlayTiles.push({
      ...tile,
      texture: {
        ...tile.texture,
        src: ref?.src ?? tile.texture.src,
        assetHash: ref?.assetHash ?? tile.texture.assetHash,
      },
      x: 0,
      y: 0,
      width: meta.geom.sceneWidth,
      height: meta.geom.sceneHeight,
      sort: layer.order,
      alpha: layer.opacity,
      hidden: layer.visibility === 'master',
      locked: true,
      flags: { ...tile.flags, delve: { layerId: layer.id, name: layer.name } },
    });
  }
  const localTiles = base.tiles.filter((t) => !t.id.startsWith('delve-layer-'));
  return {
    ...base,
    name: entity.name.slice(0, 160) || base.name,
    width: meta.geom.sceneWidth,
    height: meta.geom.sceneHeight,
    background: {
      ...base.background,
      src: meta.background?.src ?? base.background.src,
      assetHash: meta.background?.assetHash ?? base.background.assetHash,
    },
    tiles: [...localTiles, ...overlayTiles],
    ownership: meta.ownership,
    flags: {
      ...base.flags,
      delve: {
        entityId: entity.id,
        worldId: meta.delveWorldId,
        mapWidth: meta.geom.mapWidth,
        mapHeight: meta.geom.mapHeight,
      },
    },
    delveSync: meta.sync,
    updatedAt: meta.now,
  };
}

export function geometryOfScene(scene: SceneDocument): MapGeometry | null {
  const f = (scene.flags.delve ?? {}) as Record<string, unknown>;
  const w = positive(f.mapWidth);
  const h = positive(f.mapHeight);
  if (!w || !h) return null;
  return { mapWidth: w, mapHeight: h, sceneWidth: scene.width, sceneHeight: scene.height };
}
