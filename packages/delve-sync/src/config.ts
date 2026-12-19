/**
 * Delve Platform connection settings.
 *
 * The Firebase *web* API key of the Delve project is a public client identifier (access is enforced by
 * `firestore.rules`), but this repository never commits keys: the client passes it in at runtime
 * (`VITE_DELVE_FIREBASE_API_KEY` in `apps/client`, or the Tauri config in Phase 14).
 */
export const DELVE_FIREBASE_PROJECT_ID = 'dezremon-wiki-6118';
/**
 * Firebase Auth handler domain of the Delve project. Google's OAuth client of the project accepts only this
 * handler as `redirect_uri`, so Google sign-in goes through it (Firebase JS SDK popup), not through a
 * `createAuthUri` redirect back to the VTT page.
 */
export const DELVE_FIREBASE_AUTH_DOMAIN = 'dezremon-wiki-6118.firebaseapp.com';
export const DELVE_SITE_URL = 'https://solarvonbro.github.io/dezremon-wiki/';

export interface DelveFirebaseConfig {
  readonly apiKey: string;
  readonly projectId: string;
  /** Public Delve site used to build deep links (`#/w/{wid}/e/{eid}`). */
  readonly siteUrl: string;
}

export interface DelveFirebaseConfigInput {
  apiKey?: string | null;
  projectId?: string | null;
  siteUrl?: string | null;
}

/** Returns a usable config or `null` when no API key was provided (Delve sync stays disabled). */
export function createDelveFirebaseConfig(
  input: DelveFirebaseConfigInput = {},
): DelveFirebaseConfig | null {
  const apiKey = (input.apiKey ?? '').trim();
  if (!apiKey) return null;
  const projectId = (input.projectId ?? '').trim() || DELVE_FIREBASE_PROJECT_ID;
  let siteUrl = (input.siteUrl ?? '').trim() || DELVE_SITE_URL;
  if (!siteUrl.endsWith('/')) siteUrl += '/';
  return { apiKey, projectId, siteUrl };
}

const WORLD_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

/** Extracts a Delve world id from a raw id or a Delve URL (`…#/w/<wid>/…` or `…#/join/<wid>/<code>`). */
export function parseDelveWorldId(input: string | null | undefined): string {
  const s = String(input ?? '').trim();
  if (!s) return '';
  const m = s.match(/#\/(?:w|join)\/([A-Za-z0-9_-]{6,64})/);
  if (m) return m[1]!;
  return WORLD_ID_RE.test(s) ? s : '';
}

export function delveArticleUrl(siteUrl: string, worldId: string, entityId: string): string {
  return `${siteUrl}#/w/${encodeURIComponent(worldId)}/e/${encodeURIComponent(entityId)}`;
}

export function delveRoomUrl(siteUrl: string, roomId: string): string {
  return `${siteUrl}#/r/${encodeURIComponent(roomId)}`;
}

export function delveCampaignUrl(siteUrl: string, worldId: string, campaignId: string): string {
  return `${siteUrl}#/w/${encodeURIComponent(worldId)}/campaigns/${encodeURIComponent(campaignId)}`;
}
