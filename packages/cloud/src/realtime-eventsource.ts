/**
 * EventSourceRealtimeClient — the live channel where a browser-style
 * `EventSource` exists (web, Electron renderer).
 *
 * EventSource gives the reconnect, the `Last-Event-ID` resend and the
 * `id:` bookkeeping for free; this adds the state machine and the
 * no-op-on-duplicate guarantee a screen can rely on.
 *
 * The connection is injectable (`createSource`) so the state machine is
 * testable without a browser, and so this file needs no DOM types.
 */

import { SeenWindow } from './realtime-seen-window.js'
import type {
  RealtimeConnectionInfo,
  RealtimeConnectionState,
  RealtimeSyncClient,
  RealtimeSyncEvent,
} from './realtime-contract.js'

/** `EventSource.readyState` — the connection was closed and will not retry. */
const READY_STATE_CLOSED = 2

/** The slice of the platform's EventSource this client relies on. */
export interface EventSourceLike {
  readonly readyState: number
  readonly lastEventId: string
  onopen: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
  addEventListener(type: string, listener: (event: { data: string }) => void): void
  close(): void
}

export interface EventSourceRealtimeClientOptions {
  /** The stream URL, token included (see `realtimeStreamUrl`). */
  urlFor: () => string
  /** Opens the connection. Defaults to the platform's EventSource. */
  createSource?: (url: string) => EventSourceLike
  now?: () => number
}

export class EventSourceRealtimeClient implements RealtimeSyncClient {
  private readonly urlFor: () => string
  private readonly createSource: (url: string) => EventSourceLike
  private readonly now: () => number
  private readonly eventHandlers = new Set<(event: RealtimeSyncEvent) => void>()
  private readonly stateHandlers = new Set<(info: RealtimeConnectionInfo) => void>()
  private readonly seen = new SeenWindow()
  private info: RealtimeConnectionInfo = { state: 'offline', lastChangeAt: 0, reason: null }
  private source: EventSourceLike | null = null
  private lastFrameId: string | null = null
  private syncTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: EventSourceRealtimeClientOptions) {
    this.urlFor = options.urlFor
    this.now = options.now ?? Date.now
    this.createSource = options.createSource ?? platformEventSource()
  }

  connect(): void {
    if (this.source) return
    this.setState('connecting')
    const source = this.createSource(this.urlFor())
    this.source = source
    source.onopen = () => this.setState('connected')
    source.onerror = () => {
      // EventSource reconnects on its own; say so. When the server CLOSED
      // the stream (a dead session) it will not retry — stop asking and
      // tell the person why.
      if (source.readyState === READY_STATE_CLOSED) {
        this.teardown()
        this.setState('error', 'The live channel was refused; sign in again.')
      } else {
        this.setState('reconnecting')
      }
    }
    source.addEventListener('sync', (raw) => this.deliver(raw.data, source.lastEventId))
  }

  disconnect(): void {
    this.teardown()
    this.setState('offline')
  }

  state(): RealtimeConnectionInfo {
    return this.info
  }

  lastPosition(): string | null {
    return this.lastFrameId
  }

  onEvent(handler: (event: RealtimeSyncEvent) => void): () => void {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
  }

  onState(handler: (info: RealtimeConnectionInfo) => void): () => void {
    this.stateHandlers.add(handler)
    return () => this.stateHandlers.delete(handler)
  }

  /** Deliver one `sync` frame. The frame id is the resume position. */
  private deliver(data: string, frameId: string | null): void {
    const event = JSON.parse(data) as RealtimeSyncEvent
    if (frameId) this.lastFrameId = frameId
    if (this.seen.has(event.id)) return // re-offer on resume: already applied
    this.seen.add(event.id)
    this.setState('syncing')
    this.eventHandlers.forEach((handler) => handler(event))
    this.syncTimer = setTimeout(() => this.setState('connected'), 500)
  }

  private teardown(): void {
    if (this.syncTimer !== null) clearTimeout(this.syncTimer)
    this.syncTimer = null
    this.source?.close()
    this.source = null
  }

  private setState(state: RealtimeConnectionState, reason: string | null = null): void {
    this.info = { state, reason, lastChangeAt: this.now() }
    this.stateHandlers.forEach((handler) => handler(this.info))
  }
}

/** The platform's EventSource, looked up lazily so Node never needs the type. */
function platformEventSource(): (url: string) => EventSourceLike {
  return (url) => {
    const ctor = (globalThis as unknown as { EventSource?: new (url: string) => EventSourceLike }).EventSource
    if (!ctor) throw new Error('EventSource is not available on this platform; use SseRealtimeStream')
    return new ctor(url)
  }
}
