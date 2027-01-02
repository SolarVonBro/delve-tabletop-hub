import type {
  CoreDocumentType,
  ItemDocument,
  RerollKeep,
  RollMode,
  StructuredChatCardInput,
  StructuredRollCard,
  TokenDocument,
  UserRole,
} from '@delve/shared';
import type { ConnectionQuality } from './quality.js';

export const PROTOCOL_VERSION = 2;

export type TransportChannel = 'state' | 'ephemeral';

export type TransportKind = 'webrtc-p2p' | 'webrtc-turn' | 'lan-ws' | 'relay' | 'memory';

export const ASSET_PRIORITIES = {
  CRITICAL: 0, // Low-LOD map preview + visible viewport tiles
  HIGH: 1, // Active scene token portraits & dynamic ring art
  NORMAL: 2, // Remaining background map tiles
  LOW: 3, // Audio files & secondary preloaded scenes
} as const;

export type AssetPriority = (typeof ASSET_PRIORITIES)[keyof typeof ASSET_PRIORITIES];

export type AuthMethod = 'guest' | 'delve' | 'user';

export interface JoinUserOption {
  userId: string;
  name: string;
  role: UserRole;
  color: string;
  avatar: string | null;
  hasPassword: boolean;
  hasDelveAccount: boolean;
  online: boolean;
  characterId: string | null;
  characterName: string | null;
}

export interface WorldJoinInfo {
  protocolVersion: number;
  worldId: string;
  worldTitle: string;
  worldDescription: string;
  worldCover: string | null;
  systemId: string;
  allowGuests: boolean;
  hasRoomPassword: boolean;
  delveWorldId: string | null;
  users: JoinUserOption[];
}

export interface LobbyCharacterChoice {
  actorId: string;
  name: string;
  img: string | null;
  claimedByUserId: string | null;
}

/** Tokens a user has targeted (not stored: targets live as long as the user is at the table). */
export interface UserTargets {
  userId: string;
  color: string;
  sceneId: string;
  tokenIds: string[];
}

/** One line of text that rises over a token: lost or regained Hit Points, a gained or lost effect. */
export type TokenTextEntry =
  /** `share` is the part of the maximum Hit Points: the bigger, the larger the text. */
  | { kind: 'hp'; amount: number; share: number }
  /** Conditions come with their `slug`, so that everyone reads them in their own language. */
  | { kind: 'effect'; added: boolean; name: string; slug?: string; value?: number }
  /** What a region says over the token that is in it. */
  | { kind: 'text'; text: string; color: string };

export interface TokenTexts {
  sceneId: string;
  tokenId: string;
  entries: TokenTextEntry[];
}

/** Asks the one who plays a token where it goes from here: a region has stopped it. */
export interface RegionQuestion {
  id: string;
  kind: 'teleport' | 'changeLevel';
  sceneId: string;
  tokenId: string;
  /** Places to go; without a name the region keeps it to itself. */
  options: { id: string; label: string }[];
}

/** A message of a region to everybody in its scene, with the page of a journal to open. */
export interface RegionNotice {
  text: string;
  journalEntryId: string | null;
  journalPageId: string | null;
}

/** A picture the GM shows to everyone: a portrait, a handout. */
/** Files of the library by their hash: the large pictures of a map, and all the others on it. */
export interface ScenePictures {
  maps: string[];
  files: string[];
}

export interface SharedImage {
  src: string;
  title: string;
}

/** A document sheet the GM opens on every player's screen (`request: "showSheet"`). */
export interface SharedSheet {
  documentType: 'Actor' | 'JournalEntry';
  documentId: string;
  tab?: string;
}

export interface LobbyPlayerInfo {
  peerId: string;
  userId: string;
  name: string;
  role: UserRole;
  color: string;
  authMethod: AuthMethod;
  characterId: string | null;
  online: boolean;
  transportKind: TransportKind;
  rttMs: number;
  lastSeenAt: number;
  /** Measured by the host's pings (absent from older hosts). */
  quality?: ConnectionQuality;
}

export interface AssetManifestEntry {
  hash: string;
  size: number;
  mimeType: string;
  priority: AssetPriority;
  filename?: string;
  /** Optional public Delve / Firebase CDN URL so clients fetch directly without taxing host upload. */
  cdnUrl?: string;
}

export type WireDeltaOp =
  | {
      kind: 'doc.put';
      collection: CoreDocumentType;
      id: string;
      doc: Record<string, unknown>;
    }
  | {
      kind: 'doc.patch';
      collection: CoreDocumentType;
      id: string;
      diff: Record<string, unknown>;
    }
  | {
      kind: 'doc.delete';
      collection: CoreDocumentType;
      id: string;
    }
  | {
      kind: 'embedded.put';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      id: string;
      doc: Record<string, unknown>;
    }
  | {
      kind: 'embedded.patch';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      id: string;
      diff: Record<string, unknown>;
    }
  | {
      kind: 'embedded.delete';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      id: string;
    };

/** A bend in a token's path: its top-left corner, and its elevation from there on. */
export interface MoveWaypoint {
  x: number;
  y: number;
  /** The token's elevation before the move when absent. */
  elevation?: number;
}

export type CombatantAct = 'endTurn' | 'previousTurn' | 'delay' | 'join' | 'remove';

/** A creature in a trade: an actor, or the token that was dropped on (an unlinked one has things of its own). */
export interface TradeParty {
  actorId?: string;
  tokenId?: string;
}

/**
 * A thing that a player takes from a chest, a shop or a dead creature, or puts there. The host moves it:
 * one of the two is not the player's own.
 */
export interface ItemTransfer {
  from: TradeParty;
  to: TradeParty;
  /** An item, or a kind of coins as the game system names it. */
  itemId: string;
  quantity: number;
  containerId?: string;
  newStack?: boolean;
  /** Given for nothing to a merchant, who would pay for it otherwise. */
  isGift?: boolean;
}

/** What a user does in a trade; the host keeps the trade itself. */
export type TradeAct =
  | {
      kind: 'request';
      self: TradeParty;
      trader: TradeParty;
      /** Offered from the start. */
      itemId?: string;
      /** So many pieces of the item are a present: the other side only agrees or refuses. */
      gift?: number;
    }
  | { kind: 'answer'; tradeId: string; accepted: boolean }
  | {
      kind: 'update';
      tradeId: string;
      /** Pieces of every offered thing; what is not named is not offered. */
      marked?: Record<string, number>;
      accepted?: boolean;
      /** The offer of the other side that was on the screen (`TradeView.trader.revision`). */
      seen?: number;
    }
  | { kind: 'abort'; tradeId: string }
  /** After a lost connection: is this trade still going on? */
  | { kind: 'sync'; tradeId: string };

export type TradeNoteKey =
  | 'aborted'
  | 'busy'
  | 'changed'
  | 'engaged'
  | 'finished'
  | 'giftAccepted'
  | 'giftDeclined'
  | 'giftReceived'
  | 'impossible'
  | 'loggedOut'
  | 'noItems'
  | 'notTrading'
  | 'outOfReach'
  | 'requestDeclined'
  | 'requestExpired'
  | 'requestMissed'
  | 'unavailable';

/** A line for the user; the words are chosen on their side, in their language. */
export interface TradeNote {
  key: TradeNoteKey;
  params: Record<string, string>;
}

/** A thing of the other side, as this user may see it. */
export interface TradeGoodView {
  id: string;
  name: { ru: string; en: string };
  img: string;
  quantity: number;
  /** `false`: put away, so only its name is told, and only while it is offered. */
  shown: boolean;
}

export interface TradeView {
  tradeId: string;
  self: { party: TradeParty; marked: Record<string, number>; accepted: boolean };
  trader: {
    actorId: string;
    name: string;
    user: string;
    img: string;
    marked: Record<string, number>;
    accepted: boolean;
    /** Grows with every change of the offer. */
    revision: number;
    /** Absent when nothing has changed since the last message. */
    goods?: TradeGoodView[];
  };
}

export type TradeEvent =
  | {
      kind: 'ask';
      tradeId: string;
      /** Names of the creature that is asked, and of the one that asks with its user. */
      self: string;
      trader: string;
      user: string;
      gift?: TradeGoodView;
    }
  | { kind: 'view'; view: TradeView }
  | { kind: 'end'; tradeId: string; note: TradeNote | null };

export type ClientCommandAction =
  | {
      type: 'doc.create';
      collection: CoreDocumentType;
      data: Record<string, unknown>;
    }
  | {
      type: 'doc.update';
      collection: CoreDocumentType;
      id: string;
      patch: Record<string, unknown>;
      /**
       * Top-level fields whose patch value replaces the stored one instead of being deep-merged
       * (e.g. `system`, `items` from a character sheet, so removed keys and list entries go away).
       */
      replace?: string[];
    }
  | {
      type: 'doc.delete';
      collection: CoreDocumentType;
      id: string;
    }
  | {
      type: 'embedded.create';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      data: Record<string, unknown>;
    }
  | {
      type: 'embedded.update';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      id: string;
      patch: Record<string, unknown>;
    }
  | {
      type: 'embedded.delete';
      collection: CoreDocumentType;
      parentId: string;
      field: string;
      id: string;
    }
  | {
      type: 'token.move';
      sceneId: string;
      tokenId: string;
      x: number;
      y: number;
      elevation?: number;
      rotation?: number;
      /** Token positions between the start and (x, y); an empty list is a straight line. */
      waypoints?: MoveWaypoint[];
      /** How the token moves from now on (chosen during the drag), applied together with the move. */
      movementAction?: TokenDocument['movementAction'];
      /** Place in the stack of overlapping tokens, applied together with the move. */
      sort?: number;
    }
  | {
      /** Takes back a move of the same user while the token is still where it ended. */
      type: 'token.undoMove';
      /** `cmdId` of the move. */
      moveId: string;
    }
  | {
      /**
       * Changes a token of an actor the player owns (rotation, conditions, HP of an unlinked token,
       * variant, configuration). The host checks every field; positions go through `token.move`.
       */
      type: 'token.update';
      sceneId: string;
      tokenId: string;
      patch: Record<string, unknown>;
    }
  | {
      /** Parts of the scene the player has explored since the last such command. */
      type: 'fog.explore';
      sceneId: string;
      /** Size of the grid of cells; cells of a scene that has got another size are of no use. */
      cols: number;
      rows: number;
      /** The cells, run-length encoded (`encodeFogRleBase64`). */
      cells: string;
      /**
       * They add to exploration the host had when they were seen: if it has none now, the GM has reset
       * the fog meanwhile and they are dropped.
       */
      continues: boolean;
    }
  | {
      type: 'door.toggle';
      sceneId: string;
      wallId: string;
      state?: 'closed' | 'open' | 'locked';
    }
  | {
      type: 'chat.send';
      content: string;
      /** How the words are said; the speaker decides when omitted. */
      style?: 'ic' | 'ooc' | 'emote';
      flavor?: string;
      /** Item, spell or action card: traits, damage, area and buttons. */
      card?: Omit<StructuredChatCardInput, 'content'>;
      /** Item of the speaker that the text belongs to. */
      itemId?: string;
      /** The same item when the speaker does not have it any more: the spell of a used scroll. */
      item?: ItemDocument;
      /** The card goes into this message instead of a new one: another variant of the spell. */
      replaces?: string;
      rollMode?: RollMode;
      whisper?: string[];
      speaker?: {
        sceneId?: string | null;
        actorId?: string | null;
        tokenId?: string | null;
        alias?: string | null;
      };
    }
  | {
      type: 'chat.roll';
      formula: string;
      /** Further rolls of the same message: the other lines of a multi-line `/r`. */
      moreFormulas?: string[];
      flavor?: string;
      content?: string;
      /** Game-system sheet card: modifier breakdown, traits, DC and follow-up damage (`@delve/sdk`). */
      card?: StructuredRollCard;
      rollMode?: RollMode;
      whisper?: string[];
      speaker?: {
        sceneId?: string | null;
        actorId?: string | null;
        tokenId?: string | null;
        alias?: string | null;
      };
    }
  | {
      /** Asks what a check would look like (`CheckPreview` of `@delve/sdk`): the answer is in `cmd.ack`. */
      type: 'check.prepare';
      card: StructuredRollCard;
      speaker?: {
        sceneId?: string | null;
        actorId?: string | null;
        tokenId?: string | null;
        alias?: string | null;
      };
    }
  | {
      /** Shows a private message to everyone or takes a public one back: its author or the GM. */
      type: 'chat.reveal';
      messageId: string;
      visible: boolean;
    }
  | {
      /** A button of a card that changes creatures: the host does it, `cmd.ack` carries its answer. */
      type: 'chat.action';
      messageId: string;
      action: 'applyDamage' | 'undoDamage' | 'setInitiative' | 'reroll';
      rollIndex?: number;
      multiplier?: number;
      addend?: number;
      tokenIds?: string[];
      shieldBlock?: string | true;
      /** `reroll`: the point that pays for it, and which of the two results counts. */
      resource?: string;
      keep?: RerollKeep;
    }
  | {
      /** Hit points typed over a token: exactly that much damage, or healing when below zero. */
      type: 'token.damage';
      tokenId: string;
      amount: number;
    }
  | {
      /** What a player does with a combatant of their own; turns only change while it has the turn. */
      type: 'combat.act';
      combatId: string;
      combatantId: string;
      act: CombatantAct;
    }
  | {
      /** Tokens the player runs join an encounter. */
      type: 'combat.add';
      combatId: string;
      tokenIds: string[];
    }
  | {
      /** `cmd.ack` carries a `TradeNote` when it is refused; the rest comes as `trade.event`. */
      type: 'trade.act';
      act: TradeAct;
    }
  | {
      /** The answer to `region.question`; `null` = the token stays where it is. */
      type: 'region.answer';
      questionId: string;
      optionId: string | null;
    }
  | {
      /** `cmd.ack` carries the reason when the thing stays where it is. */
      type: 'item.transfer';
      transfer: ItemTransfer;
    }
  | {
      type: 'scene.activate';
      sceneId: string;
    }
  | {
      /** The user wants to look at another scene, as far as they may; the others stay where they are. */
      type: 'scene.view';
      sceneId: string;
    }
  | {
      type: 'world.pause';
      paused: boolean;
    }
  | {
      type: 'user.selectCharacter';
      actorId: string | null;
    };

export interface ClientCommand {
  cmdId: string;
  clientTime: number;
  action: ClientCommandAction;
}

export type StateWireMessage =
  | {
      /** Peer → host (pre-join): requests public lobby info for the Join Screen. */
      type: 'auth.hello';
      protocolVersion: number;
    }
  | ({
      /** Host → peer: public world metadata & selectable non-GM users (never secrets). */
      type: 'auth.worldInfo';
    } & WorldJoinInfo)
  | {
      type: 'auth.join';
      protocolVersion: number;
      displayName: string;
      authMethod: AuthMethod;
      /** Chosen world user when `authMethod === 'user'`. */
      targetUserId?: string;
      delveUid?: string;
      email?: string;
      passwordHash?: string;
      resumeUserId?: string;
      /** Secret from the last `auth.welcome`: only its holder may take `resumeUserId` back. */
      resumeToken?: string;
      lastSeq?: number;
      preferredRole?: UserRole;
    }
  | {
      /** Host → peer: prove the chosen user's password with HMAC(PBKDF2_verifier, nonce). */
      type: 'auth.userChallenge';
      worldId: string;
      userId: string;
      nonce: string;
    }
  | {
      /** Peer → host: one-time HMAC proof for `auth.userChallenge`. */
      type: 'auth.userProof';
      proof: string;
    }
  | {
      /** Host → peer: prove the claimed Delve account by writing `nonce` into your member record of the world. */
      type: 'auth.delveChallenge';
      delveWorldId: string;
      nonce: string;
    }
  | {
      /** Peer → host: the challenge was answered (`ok`) or could not be (join continues as a guest). */
      type: 'auth.delveProof';
      ok: boolean;
    }
  | {
      type: 'auth.welcome';
      protocolVersion: number;
      userId: string;
      role: UserRole;
      worldId: string;
      worldTitle: string;
      seq: number;
      resumed: boolean;
      players: LobbyPlayerInfo[];
      availableCharacters: LobbyCharacterChoice[];
      /** One-time secret for reconnecting as the same user (stored hashed on the host only). */
      resumeToken?: string;
      /** The Delve account the host verified for this peer (`null` = joined as a guest). */
      verifiedDelveUid?: string | null;
    }
  | {
      type: 'auth.error';
      code:
        | 'BAD_PASSWORD'
        | 'PROTOCOL_MISMATCH'
        | 'BANNED'
        | 'WORLD_FULL'
        | 'INVALID_NAME'
        | 'GUESTS_DISABLED'
        | 'USER_NOT_FOUND'
        | 'USER_IN_USE'
        | 'DELVE_AUTH_REQUIRED';
      message: string;
    }
  | {
      type: 'lobby.players';
      players: LobbyPlayerInfo[];
      availableCharacters?: LobbyCharacterChoice[];
    }
  | ({
      /** Everything a user targets now; the host stamps the user and hides what the recipient cannot see. */
      type: 'user.targets';
    } & UserTargets)
  | ({
      /** Host to clients: shown once over a token the recipient can see. */
      type: 'token.texts';
    } & TokenTexts)
  | ({
      /** Host to clients: opens the picture in a window. */
      type: 'image.show';
    } & SharedImage)
  | ({
      /** Host to clients: opens a document sheet on the player's screen. */
      type: 'sheet.show';
    } & SharedSheet)
  | {
      /** Host to one user: something has happened in their trade. */
      type: 'trade.event';
      event: TradeEvent;
    }
  | {
      /** Host to one user: which scene they look at; `null` = the active one. */
      type: 'scene.show';
      sceneId: string | null;
    }
  | ({
      /** Host to clients: load these files now, a scene with them is about to be shown. */
      type: 'scene.preload';
    } & ScenePictures)
  | {
      /** Host to one user; they answer with `region.answer`. */
      type: 'region.question';
      question: RegionQuestion;
    }
  | {
      type: 'region.notice';
      notice: RegionNotice;
    }
  | {
      type: 'snapshot';
      seq: number;
      worldId: string;
      collections: Partial<Record<CoreDocumentType, Record<string, unknown>[]>>;
    }
  | {
      type: 'delta.batch';
      fromSeq: number;
      toSeq: number;
      serverTime: number;
      ops: WireDeltaOp[];
      ackCmdIds?: string[];
    }
  | {
      type: 'cmd';
      command: ClientCommand;
    }
  | {
      type: 'cmd.ack';
      cmdId: string;
      seq: number;
      result?: unknown;
    }
  | {
      type: 'cmd.reject';
      cmdId: string;
      code:
        | 'FORBIDDEN'
        | 'NOT_FOUND'
        | 'VALIDATION_FAILED'
        | 'PAUSED'
        | 'COLLISION_BLOCKED'
        /** The door is locked. */
        | 'LOCKED'
        /** No creature of the player is close enough. */
        | 'OUT_OF_REACH'
        | 'INTERNAL_ERROR';
      message: string;
      correction?: WireDeltaOp;
    }
  | {
      type: 'sync.resume';
      lastSeq: number;
    }
  | {
      type: 'sync.resyncRequired';
      reason: 'BUFFER_EVICTED' | 'SEQ_AHEAD' | 'INITIAL';
      currentSeq: number;
    }
  | {
      type: 'asset.manifest';
      sceneId?: string;
      entries: AssetManifestEntry[];
    }
  | {
      type: 'asset.request';
      items: Array<{ hash: string; priority: AssetPriority }>;
    }
  | {
      type: 'asset.chunk';
      hash: string;
      index: number;
      totalChunks: number;
      totalBytes: number;
      mimeType: string;
      data: Uint8Array;
    }
  | {
      type: 'asset.error';
      hash: string;
      code: 'NOT_FOUND' | 'TOO_LARGE' | 'CANCELLED';
      message: string;
    }
  | {
      type: 'ping';
      t: number;
    }
  | {
      type: 'pong';
      t: number;
      serverTime: number;
    };

export type EphemeralWireMessage =
  | {
      /** A cursor stays where it was until its user moves it, looks at another scene or leaves. */
      type: 'cursor';
      userId: string;
      sceneId: string;
      x: number;
      y: number;
      color: string;
    }
  | {
      type: 'token.drag';
      userId: string;
      sceneId: string;
      tokenId: string;
      x: number;
      y: number;
      elevation: number;
    }
  | {
      type: 'ruler.preview';
      userId: string;
      sceneId: string;
      /** The way as it is drawn; empty when the ruler is put away. */
      waypoints: Array<{ x: number; y: number }>;
      color: string;
      label: string;
      /** The token that is dragged along the ruler: who does not see it does not see the ruler. */
      tokenId?: string | null;
    }
  | {
      type: 'ping.map';
      userId: string;
      sceneId: string;
      x: number;
      y: number;
      style: 'pulse' | 'alert' | 'pull';
      color: string;
      /** `pull`: how close the GM looks at the scene. */
      zoom?: number;
    }
  | {
      /** Somebody has opened, closed or locked a door: those who are close hear it. */
      type: 'door.sound';
      userId: string;
      sceneId: string;
      kind: 'open' | 'close' | 'lock' | 'unlock';
      /** The door; `null` for players who must not know of it. */
      wallId: string | null;
      /** Its set of sounds. */
      sound: string | null;
      /** How loud it is for the one who gets the message, when they do not know where the door is. */
      volume: number;
    };

export type DoorSoundMessage = Extract<EphemeralWireMessage, { type: 'door.sound' }>;

/** Where somebody's cursor is and what they measure. */
export type PresenceMessage = Extract<EphemeralWireMessage, { type: 'cursor' | 'ruler.preview' }>;
