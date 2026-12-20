import { reactive } from 'vue';
import {
  DELVE_FIREBASE_PROJECT_ID,
  DelveAuthClient,
  DelveRepository,
  FirestoreRestClient,
  type DelveCampaign,
  type DelveRoom,
  type DelveUser,
  type DelveWorldSummary,
} from '@delve/delve-sync';
import { LocalStorageKeyValueStore } from '../delve/delveClient';
import { preloadGoogleSignIn, signInWithGooglePopup } from '../delve/googleSignIn';

export interface DelveAccountState {
  configured: boolean;
  user: DelveUser | null;
  busy: boolean;
  error: string;
  worlds: DelveWorldSummary[];
  campaigns: DelveCampaign[];
  rooms: DelveRoom[];
}

export interface DelveRosterCandidate {
  uid: string;
  name: string;
  isMaster: boolean;
}

const humanize = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * App-level Delve Platform account session used in the Main Menu, World Creation Wizard,
 * and Player Join Screen (without needing an active world open).
 */
export class DelveAccountService {
  readonly state: DelveAccountState;
  private readonly store = new LocalStorageKeyValueStore();
  private readonly auth: DelveAuthClient | null;
  private readonly repo: DelveRepository | null;
  private initialized = false;

  constructor(private readonly apiKey: string | undefined) {
    this.state = reactive<DelveAccountState>({
      configured: Boolean(apiKey),
      user: null,
      busy: false,
      error: '',
      worlds: [],
      campaigns: [],
      rooms: [],
    });

    if (apiKey) {
      this.auth = new DelveAuthClient({ apiKey, store: this.store });
      const fs = new FirestoreRestClient({
        projectId: DELVE_FIREBASE_PROJECT_ID,
        getIdToken: (force) => this.auth!.getIdToken(force),
      });
      this.repo = new DelveRepository(fs, () => this.auth!.currentUser?.uid ?? null);
      this.auth.onChange((user) => {
        this.state.user = user;
      });
    } else {
      this.auth = null;
      this.repo = null;
    }
  }

  get uid(): string | null {
    return this.state.user?.uid ?? null;
  }

  preloadGoogle(): void {
    if (this.auth && !this.state.user) preloadGoogleSignIn();
  }

  async init(): Promise<void> {
    if (this.initialized || !this.auth) return;
    this.initialized = true;
    await this.run(async () => {
      const user = await this.auth!.restoreSession();
      this.state.user = user;
      if (user) await this.refreshLists();
    });
  }

  async refreshLists(): Promise<void> {
    if (!this.repo || !this.auth?.currentUser) return;
    const [worlds, campaigns, rooms] = await Promise.all([
      this.repo.listMyWorlds(),
      this.repo.listMyCampaigns().catch(() => []),
      this.repo.listMyRooms().catch(() => []),
    ]);
    this.state.worlds = worlds;
    this.state.campaigns = campaigns;
    this.state.rooms = rooms;
  }

  async signInWithEmail(email: string, password: string): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      await this.auth!.signInWithEmail(email, password);
      await this.refreshLists();
    });
  }

  async sendPasswordReset(email: string): Promise<void> {
    if (!this.auth) return;
    await this.run(async () => {
      await this.auth!.sendPasswordReset(email);
    });
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.auth || !this.apiKey) return;
    const apiKey = this.apiKey;
    await this.run(async () => {
      const g = await signInWithGooglePopup(apiKey);
      await this.auth!.signInWithRefreshToken(g.refreshToken, {
        email: g.email,
        displayName: g.displayName,
        photoUrl: g.photoUrl,
        providerId: 'google.com',
      });
      await this.refreshLists();
    });
  }

  async signInWithConnectionKey(key: string): Promise<string | null> {
    if (!this.auth) return null;
    let worldId: string | null = null;
    await this.run(async () => {
      const res = await this.auth!.signInWithConnectionKey(key);
      worldId = res.worldId;
      await this.refreshLists();
    });
    return worldId;
  }

  async signOut(): Promise<void> {
    await this.auth?.signOut();
    this.state.user = null;
    this.state.worlds = [];
    this.state.campaigns = [];
    this.state.rooms = [];
    this.state.error = '';
  }

  /** Lists non-self players of a Delve campaign or world for importing into the World Wizard. */
  async fetchRosterCandidates(
    delveWorldId: string,
    campaignId?: string | null,
  ): Promise<DelveRosterCandidate[]> {
    if (!this.repo) return [];
    const selfUid = this.uid;
    if (campaignId) {
      const participants = await this.repo.listCampaignParticipants(campaignId);
      return participants
        .filter((p) => p.uid !== selfUid)
        .map((p) => ({
          uid: p.uid,
          name: p.displayName || p.uid.slice(0, 8),
          isMaster: p.role === 'gm',
        }));
    }
    const members = await this.repo.listWorldMembers(delveWorldId);
    return members
      .filter((m) => m.uid !== selfUid)
      .map((m) => ({
        uid: m.uid,
        name: m.displayName || m.uid.slice(0, 8),
        isMaster: m.role === 'owner' || m.role === 'master',
      }));
  }

  /** Player Join Screen: answers the host's Delve identity challenge. */
  async proveVttIdentity(delveWorldId: string, nonce: string): Promise<void> {
    if (!this.repo || !this.state.user) {
      throw new Error('DELVE_AUTH_REQUIRED');
    }
    await this.repo.writeVttProof(delveWorldId, nonce);
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    this.state.busy = true;
    this.state.error = '';
    try {
      await fn();
    } catch (err) {
      this.state.error = humanize(err);
    } finally {
      this.state.busy = false;
    }
  }
}
