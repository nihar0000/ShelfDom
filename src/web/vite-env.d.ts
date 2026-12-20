/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Sentry browser DSN (§7.5); unset disables error reporting. */
  readonly VITE_SENTRY_DSN?: string;
}
