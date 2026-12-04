/**
 * The reconnect policy of the live channel: which HTTP answers mean what,
 * and how long to wait after a connection ended a given way.
 *
 * Pure and separate so it is testable without a socket or a clock. The
 * distinction it protects is the one a person sees: "the session is dead"
 * is an error worth a banner, and "the route is not there yet" is not.
 */

import type { StreamOutcome } from './realtime-contract.js'

/** How long to wait before asking a server that refused the session again. */
export const REFUSED_RETRY_MS = 30_000
/** The reconnect backoff doubles per failure, up to this. */
export const MAX_BACKOFF_MS = 30_000

/**
 * A non-2xx answer from the stream endpoint.
 *
 * 401/403 — the SESSION is the problem; waiting will not fix it. Anything
 * else (a route not deployed yet, a 5xx) is the server's bad day.
 */
export function classifyRefusal(status: number): 'refused' | 'unavailable' {
  return status === 401 || status === 403 ? 'refused' : 'unavailable'
}

/**
 * The backoff to use after a connection ended with `outcome`.
 *
 * Only a connection that actually came up earns a fresh backoff. A server
 * that keeps answering "not found" is retried on the growing backoff,
 * not hammered at the base rate.
 */
export function backoffAfter(outcome: StreamOutcome, baseMs: number, previousMs: number): number {
  if (outcome === 'connected') return baseMs
  return Math.min(previousMs * 2, MAX_BACKOFF_MS)
}

/** How long to sleep before the next connection attempt. */
export function waitBeforeRetry(outcome: StreamOutcome, backoffMs: number): number {
  return outcome === 'refused' ? REFUSED_RETRY_MS : backoffMs
}
