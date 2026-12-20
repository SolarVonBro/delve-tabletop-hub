import type { ClientSessionController } from '@delve/networking';
import type { StorageAdapter, WorldDocument } from '@delve/shared';
import type { LanHostInfo } from '../desktop/lanJoin';

export type MenuSectionId = 'worlds' | 'systems' | 'modules' | 'settings' | 'account' | 'help';

export interface ActivePlayerSession {
  controller: ClientSessionController;
  roomCode: string;
  worldTitle: string;
  selectedCharacterId: string | null;
}

export type AppScreen =
  | {
      kind: 'menu';
      section: MenuSectionId;
    }
  | {
      kind: 'join';
      roomCode: string;
      lanHost: LanHostInfo | null;
      signalingUrl: string;
    }
  | {
      kind: 'game';
      /** Unique mount key so switching worlds guarantees full unmount/remount and clean disposal. */
      sessionKey: number;
      world: WorldDocument;
      storage: StorageAdapter;
      mode: 'host' | 'trial' | 'player';
      devDemo?: 'tavern' | 'citadel8k';
      playerSession?: ActivePlayerSession;
    };
