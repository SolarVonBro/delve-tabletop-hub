import { DelveSyncError } from '../errors.js';
import { parseDelveWorldId } from '../config.js';
import type { FetchLike } from '../firestore/restClient.js';

/**
 * Single sign-on with the Delve Platform: the same Firebase Auth accounts as the Delve site
 * (Google or e-mail/password), implemented over the Identity Toolkit + Secure Token REST APIs —
 * no Firebase SDK, so it runs unchanged in the browser client and in the Tauri WebView.
 */
export interface DelveUser {
  readonly uid: string;
  readonly email: string;
  readonly displayName: string;
  readonly photoUrl: string | null;
  readonly providerId: 'password' | 'google.com' | 'refresh-token';
}

export interface DelveAuthSession {
  readonly user: DelveUser;
  readonly idToken: string;
  readonly refreshToken: string;
  /** Epoch ms; the token is refreshed shortly before this moment. */
  readonly expiresAt: number;
}

/** Persistence for the session (localStorage in the browser, the OS keychain in Tauri). */
export interface KeyValueStore {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  remove(key: string): void | Promise<void>;
}

export class MemoryKeyValueStore implements KeyValueStore {
  private readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  remove(key: string): void {
    this.map.delete(key);
  }
}

export interface DelveAuthClientOptions {
  readonly apiKey: string;
  readonly fetch?: FetchLike;
  readonly store?: KeyValueStore;
  readonly now?: () => number;
  /** Override for tests / emulators (`http://127.0.0.1:9099/identitytoolkit.googleapis.com`). */
  readonly identityBaseUrl?: string;
  readonly secureTokenBaseUrl?: string;
}

const SESSION_KEY = 'delve-sync.auth.session.v1';
/** Refresh this long before the ID token expires. */
const REFRESH_MARGIN_MS = 60_000;

export const CONNECTION_KEY_PREFIX = 'dwf1:';

export interface ParsedConnectionKey {
  readonly worldId: string;
  readonly worldName: string;
  readonly refreshToken: string;
  readonly siteUrl: string | null;
}

function decodeBase64Utf8(b64: string): string {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(norm);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Parses a `dwf1:` connection key (World settings → Foundry VTT on the Delve site). Lets owners of the
 * legacy Foundry module move to Delve Tabletop Hub without typing a password.
 */
export function parseConnectionKey(raw: string): ParsedConnectionKey | null {
  const s = String(raw ?? '').trim();
  if (!s.startsWith(CONNECTION_KEY_PREFIX)) return null;
  try {
    const obj = JSON.parse(
      decodeBase64Utf8(s.slice(CONNECTION_KEY_PREFIX.length).trim()),
    ) as Record<string, unknown>;
    const worldId = parseDelveWorldId(String(obj.wid ?? obj.worldId ?? ''));
    const refreshToken = typeof obj.rt === 'string' ? obj.rt.trim() : '';
    if (!worldId || !refreshToken) return null;
    return {
      worldId,
      worldName: typeof obj.wname === 'string' ? obj.wname.trim() : '',
      refreshToken,
      siteUrl: typeof obj.site === 'string' ? obj.site.trim() : null,
    };
  } catch {
    return null;
  }
}

export function humanizeAuthError(code: string): string {
  const c = code.toUpperCase();
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(c))
    return 'Неверный email или пароль Delve.';
  if (/INVALID_EMAIL/.test(c)) return 'Некорректный email.';
  if (/USER_DISABLED/.test(c)) return 'Аккаунт Delve отключён.';
  if (/TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_NOT_FOUND|INVALID_ID_TOKEN/.test(c)) {
    return 'Сессия Delve устарела — войдите заново.';
  }
  if (/TOO_MANY_ATTEMPTS/.test(c))
    return 'Слишком много попыток входа. Попробуйте через пару минут.';
  if (/OPERATION_NOT_ALLOWED/.test(c)) return 'Этот способ входа отключён в проекте Delve.';
  if (/INVALID_IDP_RESPONSE|INVALID_CREDENTIAL_OR_PROVIDER_ID/.test(c))
    return 'Google не подтвердил вход. Попробуйте ещё раз.';
  return `Ошибка входа Delve: ${code}`;
}

export interface GoogleAuthStart {
  /** Open this URL in a popup / system browser. */
  readonly authUri: string;
  /** Pass back to `completeGoogleSignIn` together with the final redirect URL. */
  readonly sessionId: string;
}

export class DelveAuthClient {
  private session: DelveAuthSession | null = null;
  private refreshing: Promise<DelveAuthSession> | null = null;
  private readonly listeners = new Set<(user: DelveUser | null) => void>();
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly identityBase: string;
  private readonly tokenBase: string;

  constructor(private readonly opts: DelveAuthClientOptions) {
    if (!opts.apiKey)
      throw new DelveSyncError('not-configured', 'Delve Firebase API key is not configured');
    const f = opts.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!f)
      throw new DelveSyncError('not-configured', 'fetch() is not available in this environment');
    this.fetchImpl = f;
    this.now = opts.now ?? Date.now;
    this.identityBase = (opts.identityBaseUrl ?? 'https://identitytoolkit.googleapis.com').replace(
      /\/$/,
      '',
    );
    this.tokenBase = (opts.secureTokenBaseUrl ?? 'https://securetoken.googleapis.com').replace(
      /\/$/,
      '',
    );
  }

  get currentUser(): DelveUser | null {
    return this.session?.user ?? null;
  }

  get isSignedIn(): boolean {
    return this.session !== null;
  }

  onChange(handler: (user: DelveUser | null) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  /** Restores a persisted session (refreshing the token if it expired while the app was closed). */
  async restoreSession(): Promise<DelveUser | null> {
    const raw = await this.opts.store?.get(SESSION_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as DelveAuthSession;
      if (!parsed?.user?.uid || !parsed.refreshToken) throw new Error('corrupt');
      this.session = parsed;
      if (parsed.expiresAt - REFRESH_MARGIN_MS <= this.now()) await this.refresh();
      this.emit();
      return this.currentUser;
    } catch (err) {
      // Offline at startup: keep the stored session, the token is refreshed once the network returns.
      if (err instanceof DelveSyncError && err.code === 'offline' && this.session) {
        this.emit();
        return this.currentUser;
      }
      this.session = null;
      await this.opts.store?.remove(SESSION_KEY);
      return null;
    }
  }

  async signInWithEmail(email: string, password: string): Promise<DelveUser> {
    const j = await this.identityCall<{
      idToken: string;
      refreshToken: string;
      localId: string;
      email?: string;
      displayName?: string;
      profilePicture?: string;
      expiresIn?: string;
    }>('accounts:signInWithPassword', { email: email.trim(), password, returnSecureToken: true });
    return this.setSession({
      user: {
        uid: j.localId,
        email: j.email ?? email.trim(),
        displayName: j.displayName || j.email || email.trim(),
        photoUrl: j.profilePicture ?? null,
        providerId: 'password',
      },
      idToken: j.idToken,
      refreshToken: j.refreshToken,
      expiresAt: this.now() + (Number(j.expiresIn) || 3600) * 1000,
    });
  }

  async sendPasswordReset(email: string): Promise<void> {
    await this.identityCall('accounts:sendOobCode', {
      requestType: 'PASSWORD_RESET',
      email: email.trim(),
    });
  }

  /**
   * Step 1 of a redirect-based Google sign-in: returns the Google consent URL. `continueUri` must be an
   * authorized domain of the Delve Firebase project **and** a registered redirect URI of the project's
   * Google OAuth client — today only `https://<authDomain>/__/auth/handler` is, so the browser client signs
   * in through the Firebase SDK popup + `signInWithRefreshToken` instead (kept for a desktop loopback flow).
   */
  async startGoogleSignIn(continueUri: string): Promise<GoogleAuthStart> {
    const j = await this.identityCall<{ authUri?: string; sessionId?: string }>(
      'accounts:createAuthUri',
      {
        providerId: 'google.com',
        continueUri,
        authFlowType: 'CODE_FLOW',
        customParameter: { prompt: 'select_account' },
      },
    );
    if (!j.authUri || !j.sessionId)
      throw new DelveSyncError('invalid', humanizeAuthError('INVALID_IDP_RESPONSE'));
    return { authUri: j.authUri, sessionId: j.sessionId };
  }

  /** Step 2 of Google sign-in: the full URL Google redirected to + the session id from step 1. */
  async completeGoogleSignIn(redirectUrl: string, sessionId: string): Promise<DelveUser> {
    return this.signInWithIdp({
      requestUri: redirectUrl,
      sessionId,
      returnSecureToken: true,
      returnIdpCredential: true,
    });
  }

  /** Google sign-in with a credential obtained elsewhere (Google Identity Services, native dialog). */
  async signInWithGoogleCredential(
    credential: { idToken?: string; accessToken?: string },
    requestUri: string,
  ): Promise<DelveUser> {
    const params = new URLSearchParams({ providerId: 'google.com' });
    if (credential.idToken) params.set('id_token', credential.idToken);
    if (credential.accessToken) params.set('access_token', credential.accessToken);
    return this.signInWithIdp({
      postBody: params.toString(),
      requestUri,
      returnSecureToken: true,
      returnIdpCredential: true,
    });
  }

  /** Signs in from a legacy `dwf1:` Foundry connection key; returns the world it was issued for. */
  async signInWithConnectionKey(
    key: string,
  ): Promise<{ user: DelveUser; worldId: string; worldName: string }> {
    const parsed = parseConnectionKey(key);
    if (!parsed)
      throw new DelveSyncError('invalid', 'Ключ подключения не распознан (ожидается «dwf1:…»).');
    const refreshed = await this.exchangeRefreshToken(parsed.refreshToken);
    const user = await this.setSession({
      user: {
        uid: refreshed.uid,
        email: '',
        displayName: parsed.worldName || 'Delve',
        photoUrl: null,
        providerId: 'refresh-token',
      },
      idToken: refreshed.idToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
    });
    return { user, worldId: parsed.worldId, worldName: parsed.worldName };
  }

  /**
   * Adopts a session obtained elsewhere (Google sign-in through the Firebase SDK popup): the refresh token is
   * exchanged here and from then on this client owns the tokens, exactly like after an e-mail sign-in.
   */
  async signInWithRefreshToken(
    refreshToken: string,
    profile: {
      email?: string | null;
      displayName?: string | null;
      photoUrl?: string | null;
      providerId?: DelveUser['providerId'];
    } = {},
  ): Promise<DelveUser> {
    if (!refreshToken) throw new DelveSyncError('invalid', 'Пустой токен входа.');
    const refreshed = await this.exchangeRefreshToken(refreshToken);
    return this.setSession({
      user: {
        uid: refreshed.uid,
        email: profile.email ?? '',
        displayName: profile.displayName || profile.email || 'Delve',
        photoUrl: profile.photoUrl ?? null,
        providerId: profile.providerId ?? 'google.com',
      },
      idToken: refreshed.idToken,
      refreshToken: refreshed.refreshToken,
      expiresAt: refreshed.expiresAt,
    });
  }

  /** Current ID token, transparently refreshed (concurrent callers share one refresh request). */
  async getIdToken(forceRefresh = false): Promise<string | null> {
    if (!this.session) return null;
    if (forceRefresh || this.session.expiresAt - REFRESH_MARGIN_MS <= this.now()) {
      const s = await this.refresh();
      return s.idToken;
    }
    return this.session.idToken;
  }

  async signOut(): Promise<void> {
    this.session = null;
    await this.opts.store?.remove(SESSION_KEY);
    this.emit();
  }

  private async refresh(): Promise<DelveAuthSession> {
    if (!this.session) throw new DelveSyncError('unauthenticated', 'Нет активной сессии Delve');
    if (!this.refreshing) {
      const current = this.session;
      this.refreshing = this.exchangeRefreshToken(current.refreshToken)
        .then(async (r) => {
          const next: DelveAuthSession = {
            user: current.user,
            idToken: r.idToken,
            refreshToken: r.refreshToken,
            expiresAt: r.expiresAt,
          };
          this.session = next;
          await this.opts.store?.set(SESSION_KEY, JSON.stringify(next));
          return next;
        })
        .catch(async (err: unknown) => {
          if (err instanceof DelveSyncError && err.code === 'unauthenticated') await this.signOut();
          throw err;
        })
        .finally(() => {
          this.refreshing = null;
        });
    }
    return this.refreshing;
  }

  private async exchangeRefreshToken(
    refreshToken: string,
  ): Promise<{ idToken: string; refreshToken: string; uid: string; expiresAt: number }> {
    const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken });
    const res = await this.send(
      `${this.tokenBase}/v1/token?key=${encodeURIComponent(this.opts.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
    );
    const j = (await res.json().catch(() => null)) as {
      id_token?: string;
      refresh_token?: string;
      user_id?: string;
      expires_in?: string;
      error?: { message?: string };
    } | null;
    if (!res.ok || !j?.id_token || !j.user_id) {
      const code = j?.error?.message ?? `HTTP ${res.status}`;
      throw new DelveSyncError(
        res.status >= 500 ? 'unavailable' : 'unauthenticated',
        humanizeAuthError(code),
        res.status,
      );
    }
    return {
      idToken: j.id_token,
      refreshToken: j.refresh_token ?? refreshToken,
      uid: j.user_id,
      expiresAt: this.now() + (Number(j.expires_in) || 3600) * 1000,
    };
  }

  private async signInWithIdp(body: Record<string, unknown>): Promise<DelveUser> {
    const j = await this.identityCall<{
      idToken: string;
      refreshToken: string;
      localId: string;
      email?: string;
      displayName?: string;
      fullName?: string;
      photoUrl?: string;
      expiresIn?: string;
    }>('accounts:signInWithIdp', body);
    return this.setSession({
      user: {
        uid: j.localId,
        email: j.email ?? '',
        displayName: j.displayName || j.fullName || j.email || 'Delve',
        photoUrl: j.photoUrl ?? null,
        providerId: 'google.com',
      },
      idToken: j.idToken,
      refreshToken: j.refreshToken,
      expiresAt: this.now() + (Number(j.expiresIn) || 3600) * 1000,
    });
  }

  private async setSession(session: DelveAuthSession): Promise<DelveUser> {
    this.session = session;
    await this.opts.store?.set(SESSION_KEY, JSON.stringify(session));
    this.emit();
    return session.user;
  }

  private async identityCall<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const res = await this.send(
      `${this.identityBase}/v1/${method}?key=${encodeURIComponent(this.opts.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    const j = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok || !j) {
      const code = j?.error?.message ?? `HTTP ${res.status}`;
      throw new DelveSyncError(
        res.status >= 500 ? 'unavailable' : 'unauthenticated',
        humanizeAuthError(code),
        res.status,
      );
    }
    return j;
  }

  private async send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchImpl(url, init);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DelveSyncError('offline', `Нет связи с Delve: ${msg}`);
    }
  }

  private emit(): void {
    const user = this.currentUser;
    for (const cb of this.listeners) cb(user);
  }
}
