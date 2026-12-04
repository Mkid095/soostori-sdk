/**
 * The realtime sync contract — what a live sync connection IS.
 *
 * One definition of the states and the event shape, so the web, desktop
 * and mobile apps agree instead of each inventing their own. The server
 * pushes each shop's sync events over Server-Sent Events
 * (`/api/v1/realtime/stream`): one `event: sync` frame per event, an
 * `id:` line carrying the resume position, and a `: hb` keepalive.
 * Client-to-server mutations stay on the REST endpoints — this is the
 * read side.
 *
 * The transports differ per platform; all implement this contract:
 *   - Web / Electron renderer: `EventSourceRealtimeClient`
 *   - Desktop main / Node:     `SseRealtimeStream` (a streaming fetch)
 *   - Android:                 an OkHttp read of the same stream
 *
 * THE POSITION
 * Where a client has read to is the feed's cursor — base64url of
 * `{ t, seen }` — carried on each frame's `id:` line. On reconnect it is
 * handed back (`Last-Event-ID` on fetch, `?from=` on a first open). An
 * unreadable position starts live-from-now: the backlog is the pull
 * endpoint's job, and the stream only owes what is new.
 */

/** The six states a live sync connection moves through. */
export type RealtimeConnectionState =
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'reconnecting'
  | 'offline'
  | 'error'

/** One live event, exactly as the stream's `data:` line carries it. */
export interface RealtimeSyncEvent {
  /** The row's id, unwrapped: stable across reconnects. */
  id: string
  shopId: string
  deviceId: string
  entity: string
  entityId: string
  /** 'create' is the safe default: an update applied as a creation is
   *  dropped because the row exists, which is better than the reverse. */
  operation: string
  payload: unknown
  idempotencyKey: string
  /** The event's own version — the client's "newer data wins" rule. */
  version: number
  /** When the action happened, per the device that made it. */
  clientCreatedAt: string
  /** When the server received it. The stream orders on this pair. */
  serverReceivedAt: string
  /** Where to resume AFTER this event: `{ t, seen }`, the cursor the SSE
   *  frame's `id:` line carries (encoded). */
  positionAfter: { t: string; seen: string[] }
}

export interface RealtimeConnectionInfo {
  state: RealtimeConnectionState
  /** When the stream last delivered or re-established, for the indicator. */
  lastChangeAt: number
  /** What is worth knowing about the current state (an error's cause). */
  reason: string | null
}

/**
 * The sync surface every application implements, regardless of transport.
 * A screen that shows the connection state reads ONE vocabulary on every
 * platform.
 */
export interface RealtimeSyncClient {
  connect(): void
  disconnect(): void
  state(): RealtimeConnectionInfo
  /**
   * Deliver a live event to the application. Implementations are
   * idempotent: the stream re-offers an event on resume, and applying it
   * twice must equal applying it once.
   */
  onEvent(handler: (event: RealtimeSyncEvent) => void): () => void
  onState(handler: (info: RealtimeConnectionInfo) => void): () => void
  /**
   * The resume position to hand back on (re)connect — where the client
   * last read to. The application persists it so a restart resumes where
   * it left off instead of from the top.
   */
  lastPosition(): string | null
}

/**
 * How one streaming connection ended — `SseRealtimeStream`'s vocabulary.
 *
 *   'connected'   — the stream came up and later ended (server restart,
 *                   deployment): reconnect and resume.
 *   'refused'     — 401/403: the session is the problem; reported as an
 *                   error a person sees, and retried slowly.
 *   'unavailable' — any other non-2xx (route not deployed yet, a 5xx): not
 *                   the person's problem, so not an error.
 *   'dropped'     — the network failed mid-connection.
 */
export type StreamOutcome = 'connected' | 'refused' | 'unavailable' | 'dropped'

export interface SseRealtimeStreamOptions {
  /** The stream URL, token included (see `realtimeStreamUrl`). */
  urlFor: () => string
  /** The position to resume from on the first open, for a restart. */
  initialFrom?: string
  /** Reconnect backoff base in ms; doubled per failure, capped at 30s. */
  reconnectBaseMs?: number
  /** fetch override, for tests. */
  fetch?: typeof fetch
  now?: () => number
}

/**
 * The URL a device opens its stream at. The token travels in the query
 * (SSE reopens cannot set headers), which the API's session reader already
 * accepts — and stays scoped to the caller's own shop because the route
 * forces the session's shopId onto every read.
 */
export function realtimeStreamUrl(baseUrl: string, token: string, from?: string): string {
  const host = baseUrl.replace(/\/+$/, '')
  const params = new URLSearchParams({ token })
  if (from) params.set('from', from)
  return `${host}/api/v1/realtime/stream?${params.toString()}`
}

/**
 * Encode a resume position in the server's cursor format: base64url of
 * `{ t, seen }`, no padding. The counterpart of what each frame's `id:`
 * line already carries.
 */
export function encodeResumePosition(position: { t: string; seen: string[] }): string {
  const json = JSON.stringify(position)
  const base64 = typeof Buffer !== 'undefined'
    ? Buffer.from(json, 'utf8').toString('base64')
    : btoa(unescape(encodeURIComponent(json)))
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
