/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Web API key of the Delve Firebase project (dezremon-wiki-6118). Never commit a real value. */
  readonly VITE_DELVE_FIREBASE_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
