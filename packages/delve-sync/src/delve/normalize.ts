import type {
  DelveAttribute,
  DelveBody,
  DelveCampaign,
  DelveCampaignParticipant,
  DelveCampaignSession,
  DelveEntity,
  DelveImageMeta,
  DelveMapLayer,
  DelveMapMarker,
  DelveQueueItem,
  DelveRole,
  DelveRoom,
  DelveRoomPlaylist,
  DelveRoomTrack,
  DelveSecrets,
  DelveVisibility,
  DelveWorldMember,
  DelveWorld,
} from './types.js';

/** Defensive readers: Delve data may come from older site versions or the Kanka importer. */
type Raw = Record<string, unknown>;

const str = (v: unknown, def = ''): string =>
  typeof v === 'string' ? v : v === null || v === undefined ? def : String(v);
const num = (v: unknown, def = 0): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : def;
};
const bool = (v: unknown): boolean => v === true;
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const obj = (v: unknown): Raw =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {};

const VISIBILITIES: readonly DelveVisibility[] = ['public', 'members', 'master', 'custom'];
const visibility = (v: unknown): DelveVisibility =>
  VISIBILITIES.includes(v as DelveVisibility) ? (v as DelveVisibility) : 'members';

export function normalizeRole(v: unknown): DelveRole | null {
  return v === 'owner' || v === 'master' || v === 'player' ? v : null;
}

export function normalizeWorld(id: string, d: Raw): DelveWorld {
  const s = obj(d.settings);
  return {
    id,
    name: str(d.name, 'Мир') || 'Мир',
    description: str(d.description),
    ownerId: str(d.ownerId),
    isPublic: bool(d.isPublic),
    system: str(d.system),
    imageId: strOrNull(d.imageId),
    aclVersion: num(d.aclVersion),
    settings: {
      disabledTypes: strArr(s.disabledTypes),
      customTypes: (Array.isArray(s.customTypes) ? s.customTypes : [])
        .map((c) => obj(c))
        .filter((c) => typeof c.key === 'string')
        .map((c) => ({
          key: str(c.key),
          label: str(c.label, str(c.key)),
          plural: str(c.plural, str(c.label)),
          icon: str(c.icon),
        })),
      defaultVisibility: visibility(s.defaultVisibility),
      mainCalendarId: strOrNull(s.mainCalendarId),
    },
    updatedAt: num(d.updatedAt),
  };
}

function attributes(v: unknown): DelveAttribute[] {
  return (Array.isArray(v) ? v : []).map((a) => {
    const r = obj(a);
    return {
      id: str(r.id),
      name: str(r.name),
      value: str(r.value),
      kind: str(r.kind, 'text'),
      isPinned: bool(r.isPinned),
      ...(r.isPrivate === true ? { isPrivate: true } : {}),
    };
  });
}

export function normalizeEntity(id: string, d: Raw): DelveEntity {
  return {
    id,
    type: str(d.type, 'note'),
    name: str(d.name, 'Без названия') || 'Без названия',
    kind: str(d.kind),
    parentId: strOrNull(d.parentId),
    imageId: strOrNull(d.imageId),
    headerImageId: strOrNull(d.headerImageId),
    tagIds: strArr(d.tagIds),
    aliases: strArr(d.aliases),
    fields: obj(d.fields),
    attributes: attributes(d.attributes),
    excerpt: str(d.excerpt),
    tooltip: str(d.tooltip),
    mentions: strArr(d.mentions),
    editorUids: strArr(d.editorUids),
    hasSecrets: bool(d.hasSecrets),
    bodyRev: num(d.bodyRev),
    isTemplate: bool(d.isTemplate),
    deleted: bool(d.deleted),
    visibility: visibility(d.visibility),
    allowedUids: strArr(d.allowedUids),
    createdBy: str(d.createdBy),
    createdAt: num(d.createdAt),
    updatedAt: num(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

export function normalizeBody(d: Raw): DelveBody {
  return {
    html: str(d.html),
    rev: num(d.rev),
    visibility: visibility(d.visibility),
    allowedUids: strArr(d.allowedUids),
    createdBy: str(d.createdBy),
    updatedAt: num(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

export function normalizeSecrets(d: Raw): DelveSecrets {
  return {
    html: str(d.html),
    attributes: attributes(d.attributes),
    gmNotes: str(d.gmNotes),
    rev: num(d.rev),
    updatedAt: num(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

function stamped(d: Raw) {
  return {
    visibility: visibility(d.visibility),
    allowedUids: strArr(d.allowedUids),
    createdBy: str(d.createdBy),
    createdAt: num(d.createdAt),
    updatedAt: num(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

export function normalizeMapLayer(id: string, d: Raw): DelveMapLayer {
  return {
    id,
    mapId: str(d.mapId),
    name: str(d.name, 'Слой'),
    imageId: strOrNull(d.imageId),
    order: num(d.order),
    kind: d.kind === 'base' ? 'base' : 'overlay',
    opacity: Math.max(0, Math.min(1, num(d.opacity, 1))),
    ...stamped(d),
  };
}

const SHAPES = ['marker', 'label', 'circle', 'polygon'] as const;

export function normalizeMapMarker(id: string, d: Raw): DelveMapMarker {
  return {
    id,
    mapId: str(d.mapId),
    groupId: strOrNull(d.groupId),
    entityId: strOrNull(d.entityId),
    name: str(d.name),
    lat: num(d.lat),
    lng: num(d.lng),
    shape: SHAPES.includes(d.shape as (typeof SHAPES)[number])
      ? (d.shape as DelveMapMarker['shape'])
      : 'marker',
    icon: str(d.icon, 'map-pin'),
    colour: str(d.colour, '#c9a227'),
    fontColour: str(d.fontColour, '#ffffff'),
    opacity: num(d.opacity, 1),
    size: num(d.size, 32),
    radius: num(d.radius),
    points: (Array.isArray(d.points) ? d.points : []).map((p) => ({
      lat: num(obj(p).lat),
      lng: num(obj(p).lng),
    })),
    html: str(d.html),
    isDraggable: bool(d.isDraggable),
    ...stamped(d),
  };
}

export function normalizeImageMeta(id: string, d: Raw): DelveImageMeta {
  return {
    id,
    name: str(d.name, id),
    mime: str(d.mime, 'image/webp'),
    width: num(d.width),
    height: num(d.height),
    size: num(d.size),
    chunkCount: Math.max(1, num(d.chunkCount, 1)),
    thumb: str(d.thumb),
    deleted: bool(d.deleted),
    visibility: visibility(d.visibility),
    allowedUids: strArr(d.allowedUids),
    createdBy: str(d.createdBy),
    updatedAt: num(d.updatedAt),
  };
}

export function normalizeCampaign(id: string, d: Raw): DelveCampaign {
  const chars: Record<string, string[]> = {};
  for (const [uid, ids] of Object.entries(obj(d.characters))) chars[uid] = strArr(ids);
  const status = d.status;
  return {
    id,
    name: str(d.name, 'Игра'),
    description: str(d.description),
    worldId: strOrNull(d.worldId),
    worldName: str(d.worldName),
    ownerId: str(d.ownerId),
    gmUids: strArr(d.gmUids),
    memberUids: strArr(d.memberUids),
    status:
      status === 'planning' || status === 'paused' || status === 'finished' ? status : 'active',
    schedule: str(d.schedule),
    nextSessionAt: typeof d.nextSessionAt === 'number' ? d.nextSessionAt : null,
    roomId: strOrNull(d.roomId),
    characters: chars,
    updatedAt: num(d.updatedAt),
  };
}

export function normalizeWorldMember(uid: string, d: Raw): DelveWorldMember | null {
  const role = normalizeRole(d.role);
  if (!role) return null;
  const legacy = strOrNull(d.characterId);
  const characterIds = strArr(d.characterIds);
  return {
    uid: str(d.uid, uid) || uid,
    role,
    displayName: str(d.displayName, 'Игрок') || 'Игрок',
    photoURL: strOrNull(d.photoURL),
    characterIds:
      legacy && !characterIds.includes(legacy) ? [...characterIds, legacy] : characterIds,
  };
}

export function normalizeParticipant(uid: string, d: Raw): DelveCampaignParticipant {
  return {
    uid: str(d.uid, uid) || uid,
    role: d.role === 'gm' ? 'gm' : 'player',
    displayName: str(d.displayName, 'Игрок'),
    photoURL: strOrNull(d.photoURL),
    characterId: strOrNull(d.characterId),
    characterName: str(d.characterName),
  };
}

export function normalizeCampaignSession(id: string, d: Raw): DelveCampaignSession {
  return {
    id,
    number: num(d.number),
    title: str(d.title),
    date: typeof d.date === 'number' ? d.date : null,
    status: d.status === 'planned' ? 'planned' : 'done',
    html: str(d.html),
    createdBy: str(d.createdBy),
    createdAt: num(d.createdAt),
    updatedAt: num(d.updatedAt),
  };
}

export function normalizeRoom(id: string, d: Raw): DelveRoom {
  return {
    id,
    name: str(d.name, 'Комната') || 'Комната',
    ownerId: str(d.ownerId),
    ownerName: str(d.ownerName),
    hostUids: strArr(d.hostUids),
    memberUids: strArr(d.memberUids),
    campaignId: strOrNull(d.campaignId),
    campaignName: str(d.campaignName),
    access: d.access === 'campaign' ? 'campaign' : 'link',
    controlMode: d.controlMode === 'everyone' ? 'everyone' : 'hosts',
    lastActiveAt: num(d.lastActiveAt),
    updatedAt: num(d.updatedAt),
  };
}

function queueItem(v: unknown): DelveQueueItem {
  const r = obj(v);
  const item: DelveQueueItem = {
    id: str(r.id),
    videoId: str(r.videoId),
    title: str(r.title, 'Видео'),
    duration: num(r.duration),
    addedBy: str(r.addedBy),
    addedByName: str(r.addedByName),
  };
  if (typeof r.start === 'number') item.start = r.start;
  if (typeof r.end === 'number') item.end = r.end;
  if (typeof r.rate === 'number') item.rate = r.rate;
  return item;
}

export function normalizeRoomTrack(id: string, d: Raw): DelveRoomTrack {
  const loop = d.loop;
  return {
    id,
    name: str(d.name),
    kind: d.kind === 'main' ? 'main' : 'layer',
    order: num(d.order),
    queue: (Array.isArray(d.queue) ? d.queue : []).map(queueItem),
    current: strOrNull(d.current),
    playing: bool(d.playing),
    position: num(d.position),
    at: num(d.at),
    volume: num(d.volume, 100),
    loop: loop === 'off' || loop === 'one' ? loop : 'all',
    shuffle: bool(d.shuffle),
    autoNext: d.autoNext !== false,
    rev: num(d.rev),
    playlistId: strOrNull(d.playlistId),
    updatedAt: num(d.updatedAt),
    updatedBy: str(d.updatedBy),
  };
}

export function normalizeRoomPlaylist(id: string, d: Raw): DelveRoomPlaylist {
  return {
    id,
    name: str(d.name, 'Плейлист'),
    items: (Array.isArray(d.items) ? d.items : []).map(queueItem),
    order: num(d.order),
  };
}
