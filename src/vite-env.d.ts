/// <reference types="vite/client" />

/** App version from `package.json`, injected at build time by `define` in `vite.config.ts`. */
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  /** Absolute API base URL, or `relative` for same-origin /api (Caddy proxy in Docker). */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
