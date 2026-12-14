import { NetworkError } from '@/api/client'

/**
 * Why `/unavailable` was shown (`?reason=`): `network` = the API can't be reached (offline, proxy 502/503/504),
 * `server` = any other failure (a 500, an unexpected response). The page maps it to a fixed text, so neither a
 * server response nor a crafted link decides what the user reads.
 */
export type UnavailableReason = 'network' | 'server'

const MESSAGES: Record<UnavailableReason, string> = {
  network: new NetworkError().message,
  server: 'Zenmo ran into a problem loading your session. Try again in a moment.',
}

/** The text for a `?reason=` value; anything unknown reads as `network`. */
export function unavailableMessage(reason: unknown): string {
  return reason === 'server' ? MESSAGES.server : MESSAGES.network
}
