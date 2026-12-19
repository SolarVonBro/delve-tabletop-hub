import { DELVE_FIREBASE_AUTH_DOMAIN, DELVE_FIREBASE_PROJECT_ID } from '@delve/delve-sync';
import type * as FirebaseAppModule from 'firebase/app';
import type * as FirebaseAuthModule from 'firebase/auth';

/**
 * Google sign-in for Delve through the Firebase JS SDK popup.
 *
 * Google's OAuth client of the Delve project accepts only the Firebase handler
 * (`https://<authDomain>/__/auth/handler`) as a redirect URI, so a plain `createAuthUri` redirect back to the
 * VTT page is rejected (`redirect_uri_mismatch`). The SDK speaks the handler's popup protocol; we use it only
 * for this one step, keep nothing in its storage (in-memory persistence) and hand the refresh token over to
 * our REST `DelveAuthClient`. The SDK is loaded lazily — it never touches the main bundle or idle CPU.
 */
export interface GoogleSignInResult {
  refreshToken: string;
  email: string | null;
  displayName: string | null;
  photoUrl: string | null;
}

type FirebaseApp = typeof FirebaseAppModule;
type FirebaseAuth = typeof FirebaseAuthModule;

let sdk: Promise<[FirebaseApp, FirebaseAuth]> | null = null;

/** Starts downloading the SDK chunk (call when the sign-in screen opens, so the click opens the popup at once). */
export function preloadGoogleSignIn(): void {
  sdk ??= Promise.all([import('firebase/app'), import('firebase/auth')]);
  sdk.catch(() => {
    sdk = null;
  });
}

const APP_NAME = 'delve-google-signin';

export async function signInWithGooglePopup(apiKey: string): Promise<GoogleSignInResult> {
  preloadGoogleSignIn();
  const [appMod, authMod] = await sdk!;
  const app =
    appMod.getApps().find((a) => a.name === APP_NAME) ??
    appMod.initializeApp(
      { apiKey, authDomain: DELVE_FIREBASE_AUTH_DOMAIN, projectId: DELVE_FIREBASE_PROJECT_ID },
      APP_NAME,
    );
  let auth: ReturnType<FirebaseAuth['getAuth']>;
  try {
    auth = authMod.initializeAuth(app, {
      persistence: authMod.inMemoryPersistence,
      popupRedirectResolver: authMod.browserPopupRedirectResolver,
    });
  } catch {
    auth = authMod.getAuth(app); // already initialized by an earlier sign-in
  }
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await authMod.signInWithPopup(auth, provider);
    const u = cred.user;
    return {
      refreshToken: u.refreshToken,
      email: u.email,
      displayName: u.displayName,
      photoUrl: u.photoURL,
    };
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    if (code === 'auth/popup-blocked')
      throw new Error('Браузер заблокировал окно входа Google — разрешите всплывающие окна.', {
        cause: err,
      });
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request')
      throw new Error('Окно входа Google закрыто.', { cause: err });
    if (code === 'auth/unauthorized-domain')
      throw new Error(
        `Домен ${location.hostname} не разрешён для входа в Delve (Firebase Auth → Authorized domains).`,
        { cause: err },
      );
    throw err;
  } finally {
    // The REST client owns the session from here; the SDK keeps no copy.
    await authMod.signOut(auth).catch(() => undefined);
  }
}
