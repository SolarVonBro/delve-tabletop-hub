/**
 * The subset of the Delve Platform data model (Firestore project `dezremon-wiki-6118`, see the Delve
 * site's `docs/SCHEMA.md`) that Delve Tabletop Hub reads and writes. Timestamps are epoch milliseconds.
 */
export type DelveRole = 'owner' | 'master' | 'player';
export type DelveVisibility = 'public' | 'members' | 'master' | 'custom';

export interface DelveVisible {
  visibility: DelveVisibility;
  allowedUids: string[];
  createdBy: string;
}

export interface DelveStamped {
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  updatedBy: string;
}

/** Who is syncing and with which rights (mirrors the site's `Access`). */
export interface DelveAccess {
  readonly wid: string;
  readonly uid: string;
  readonly role: DelveRole | null;
}

export const isDelveMasterRole = (role: DelveRole | null | undefined): boolean =>
  role === 'owner' || role === 'master';

export interface DelveWorldSettings {
  disabledTypes: string[];
  customTypes: Array<{ key: string; label: string; plural: string; icon: string }>;
  defaultVisibility: DelveVisibility;
  mainCalendarId: string | null;
}

export interface DelveWorld {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  isPublic: boolean;
  system: string;
  imageId: string | null;
  aclVersion: number;
  settings: DelveWorldSettings;
  updatedAt: number;
}

export interface DelveWorldSummary extends DelveWorld {
  role: DelveRole;
}

export interface DelveAttribute {
  id: string;
  name: string;
  value: string;
  kind: string;
  isPinned: boolean;
  isPrivate?: boolean;
}

export interface DelveEntity extends DelveVisible, DelveStamped {
  id: string;
  type: string;
  name: string;
  kind: string;
  parentId: string | null;
  imageId: string | null;
  headerImageId: string | null;
  tagIds: string[];
  aliases: string[];
  fields: Record<string, unknown>;
  attributes: DelveAttribute[];
  excerpt: string;
  tooltip: string;
  mentions: string[];
  editorUids: string[];
  hasSecrets: boolean;
  bodyRev: number;
  isTemplate: boolean;
  deleted: boolean;
}

/** `bodies/{eid}`: readable HTML (secret blocks removed). */
export interface DelveBody extends DelveVisible {
  html: string;
  rev: number;
  updatedAt: number;
  updatedBy: string;
}

/** `secrets/{eid}`: master-only full HTML, private attributes and GM notes. */
export interface DelveSecrets {
  html: string;
  attributes: DelveAttribute[];
  gmNotes: string;
  rev: number;
  updatedAt: number;
  updatedBy: string;
}

export interface DelveMapLayer extends DelveVisible, DelveStamped {
  id: string;
  mapId: string;
  name: string;
  imageId: string | null;
  order: number;
  kind: 'overlay' | 'base';
  opacity: number;
}

export interface DelveLatLng {
  lat: number;
  lng: number;
}

export interface DelveMapMarker extends DelveVisible, DelveStamped {
  id: string;
  mapId: string;
  groupId: string | null;
  entityId: string | null;
  name: string;
  /** Leaflet `CRS.Simple`: y measured from the BOTTOM edge of the map image, in map pixels. */
  lat: number;
  /** x from the left edge, in map pixels. */
  lng: number;
  shape: 'marker' | 'label' | 'circle' | 'polygon';
  icon: string;
  colour: string;
  fontColour: string;
  opacity: number;
  size: number;
  radius: number;
  points: DelveLatLng[];
  html: string;
  isDraggable: boolean;
}

export interface DelveImageMeta extends DelveVisible {
  id: string;
  name: string;
  mime: string;
  width: number;
  height: number;
  size: number;
  chunkCount: number;
  thumb: string;
  deleted: boolean;
  updatedAt: number;
}

export interface DelveCalendarDate {
  year: number;
  month: number;
  day: number;
}

export interface DelveCampaign {
  id: string;
  name: string;
  description: string;
  worldId: string | null;
  worldName: string;
  ownerId: string;
  gmUids: string[];
  memberUids: string[];
  status: 'planning' | 'active' | 'paused' | 'finished';
  schedule: string;
  nextSessionAt: number | null;
  roomId: string | null;
  characters: Record<string, string[]>;
  updatedAt: number;
}

/** `worlds/{wid}/members/{uid}`: a member of a Delve world and the characters they play there. */
export interface DelveWorldMember {
  uid: string;
  role: DelveRole;
  displayName: string;
  photoURL: string | null;
  characterIds: string[];
}

export interface DelveCampaignParticipant {
  uid: string;
  role: 'gm' | 'player';
  displayName: string;
  photoURL: string | null;
  characterId: string | null;
  characterName: string;
}

export interface DelveCampaignSession {
  id: string;
  number: number;
  title: string;
  date: number | null;
  status: 'planned' | 'done';
  html: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface DelveRoom {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  hostUids: string[];
  memberUids: string[];
  campaignId: string | null;
  campaignName: string;
  access: 'link' | 'campaign';
  controlMode: 'hosts' | 'everyone';
  lastActiveAt: number;
  updatedAt: number;
}

export interface DelveQueueItem {
  id: string;
  videoId: string;
  title: string;
  /** Seconds, 0 = unknown. */
  duration: number;
  addedBy: string;
  addedByName: string;
  /** Play from this second of the video. */
  start?: number;
  /** > 0: stop at this second; < 0: that many seconds before the end. */
  end?: number;
  /** Playback rate (0.25…2). */
  rate?: number;
}

export type DelveLoopMode = 'off' | 'one' | 'all';

/** `rooms/{rid}/tracks/{tid}`: one synchronized YouTube player (main music or an ambient layer). */
export interface DelveRoomTrack {
  id: string;
  name: string;
  kind: 'main' | 'layer';
  order: number;
  queue: DelveQueueItem[];
  current: string | null;
  playing: boolean;
  /** Video seconds since the current item's `start`, valid at server time `at`. */
  position: number;
  /** Server time (epoch ms) of the last control change. */
  at: number;
  /** 0..100. */
  volume: number;
  loop: DelveLoopMode;
  shuffle: boolean;
  autoNext: boolean;
  rev: number;
  playlistId: string | null;
  updatedAt: number;
  updatedBy: string;
}

export interface DelveRoomPlaylist {
  id: string;
  name: string;
  items: DelveQueueItem[];
  order: number;
}

/** Entity types never mirrored as VTT journals (they map to other VTT features or are metadata). */
export const DELVE_NON_JOURNAL_TYPES: ReadonlySet<string> = new Set([
  'attribute_template',
  'calendar',
  'tag',
  'dice_roll',
  'map',
  'character',
]);

/** Russian folder labels for built-in Delve entity types. */
export const DELVE_TYPE_LABELS: Readonly<Record<string, string>> = {
  character: 'Персонажи',
  location: 'Локации',
  family: 'Семьи',
  organisation: 'Организации',
  item: 'Предметы',
  note: 'Заметки',
  event: 'События',
  race: 'Расы',
  creature: 'Существа',
  quest: 'Квесты',
  journal: 'Журналы',
  ability: 'Способности',
  map: 'Карты',
  timeline: 'Хронологии',
  conversation: 'Разговоры',
  calendar: 'Календари',
};
