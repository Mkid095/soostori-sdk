/**
 * SseRealtimeStream — the live channel where there is no EventSource
 * (Electron main, Node, a worker): a streaming fetch read as SSE.
 *
 * Same contract as the browser client. The guarantees it exists for:
 *
 *   RESUMABLE — the last `id:` (the feed's cursor, not a row id) is sent
 *   back as `Last-Event-ID` on every reconnect, so a frame the client
 *   missed is re-offered; the seen-window makes a re-offer a no-op.
 *
 *   HONEST — only a refused session is an error a person should see (see
 *   `StreamOutcome`); everything else is a reconnect, and the pull keeps
 *   the device in step in the meantime.
 *
 * The outbox stays the system of record; this stream never blocks writes.
 */

import { SeenWindow } from './realtime-seen-window.js'
import type { SseFrame } from './realtime-sse-frames.js'
import { readSseStream } from './realtime-read.js'
import { backoffAfter, classifyRefusal, waitBeforeRetry } from './realtime-reconnect.js'
import type {
  RealtimeConnectionInfo,
  RealtimeConnectionState,
  RealtimeSyncClient,
  RealtimeSyncEvent,
  SseRealtimeStreamOptions,
  StreamOutcome,
} from './realtime-contract.js'

export class SseRealtimeStream implements RealtimeSyncClient {
  private readonly urlFor: () => string
  private readonly fetch: typeof fetch
  private readonly now: () => number
  private readonly reconnectBaseMs: number
  private readonly seen = new SeenWindow()
  private readonly eventHandlers = new Set<(event: RealtimeSyncEvent) => void>()
  private readonly stateHandlers = new Set<(info: RealtimeConnectionInfo) => void>()
  private info: RealtimeConnectionInfo = { state: 'offline', lastChangeAt: 0, reason: null }
  private running = false
  private stopped = false
  private lastEventId: string | null = null
  private controller: AbortController | null = null

  constructor(options: SseRealtimeStreamOptions) {
    this.urlFor = options.urlFor
    this.fetch = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.now = options.now ?? Date.now
    this.reconnectBaseMs = options.reconnectBaseMs ?? 1000
    if (options.initialFrom) this.lastEventId = options.initialFrom
  }

  connect(): void {
    if (this.running || this.stopped) return
    this.running = true
    void this.loop()
  }

  disconnect(): void {
    this.stopped = true
    this.running = false
    this.controller?.abort()
    this.controller = null
    this.setState('offline')
  }

  state(): RealtimeConnectionInfo {
    return this.info
  }

  /** The resume position this client sends back on its next connection. */
  lastPosition(): string | null {
    return this.lastEventId
  }

  onEvent(handler: (event: RealtimeSyncEvent) => void): () => void {
    this.eventHandlers.add(handler)
    return () => this.eventHandlers.delete(handler)
  }

  onState(handler: (info: RealtimeConnectionInfo) => void): () => void {
    this.stateHandlers.add(handler)
    return () => this.stateHandlers.delete(handler)
  }

  /** Connect, read, reconnect — the waits come from `realtime-reconnect`. */
  private async loop(): Promise<void> {
    let backoffMs = this.reconnectBaseMs
    while (this.running && !this.stopped) {
      this.setState(backoffMs === this.reconnectBaseMs ? 'connecting' : 'reconnecting')
      let outcome: StreamOutcome
      try {
        outcome = await this.streamOnce()
      } catch {
        outcome = 'dropped'
      }
      if (!this.running || this.stopped) return
      backoffMs = backoffAfter(outcome, this.reconnectBaseMs, backoffMs)
      await sleep(waitBeforeRetry(outcome, backoffMs))
    }
  }

  /** One streaming connection; `StreamOutcome` says how it ended. */
  private async streamOnce(): Promise<StreamOutcome> {
    this.controller = new AbortController()
    const headers: Record<string, string> = {}
    if (this.lastEventId) headers['Last-Event-ID'] = this.lastEventId
    const res = await this.fetch(this.urlFor(), { headers, signal: this.controller.signal })
    if (!res.ok || !res.body) {
      const outcome = classifyRefusal(res.status)
      this.setState(
        outcome === 'refused' ? 'error' : 'reconnecting',
        outcome === 'refused'
          ? 'The live channel was refused; sign in again.'
          : `The live channel answered ${res.status || 'nothing'}; retrying`,
      )
      return outcome
    }
    this.setState('connected')
    await readSseStream(res, (frames) => this.dispatch(frames))
    // The server closed the stream; the resume position is intact, so the
    // next connection picks up where this one stopped.
    return 'connected'
  }

  /** Only `sync` frames apply; `open` / `closed` are lifecycle notices. */
  private dispatch(frames: SseFrame[]): void {
    for (const frame of frames) {
      if (frame.event !== 'sync') continue
      if (frame.id) this.lastEventId = frame.id
      const event = JSON.parse(frame.data) as RealtimeSyncEvent
      if (this.seen.has(event.id)) continue // re-offer on resume: already applied
      this.seen.add(event.id)
      this.setState('syncing')
      this.eventHandlers.forEach((handler) => handler(event))
      setTimeout(() => {
        if (this.running && !this.stopped) this.setState('connected')
      }, 500)
    }
  }

  private setState(state: RealtimeConnectionState, reason: string | null = null): void {
    this.info = { state, reason, lastChangeAt: this.now() }
    this.stateHandlers.forEach((handler) => handler(this.info))
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
