import { describe, it, expect, vi } from 'vitest'

// The stream pulls errors and branded types from sibling packages; the
// tests exercise the transport, so the mocks stay as plain stand-ins.
vi.mock('@soostori/core', () => ({
  FIDSCRIPT_API_BASE: 'https://test.invalid',
  SoostoriError: class SoostoriError extends Error {},
  CloudError: class CloudError extends Error {},
  NetworkError: class NetworkError extends Error {},
  ValidationError: class ValidationError extends Error {},
}))
vi.mock('@soostori/contracts', () => ({
  asFileId: (id: unknown) => String(id),
}))
vi.mock('@soostori/schema', () => ({
  validateEntity: () => undefined,
}))
vi.mock('@soostori/events', () => ({
  createEvent: (input: unknown) => input,
  SYSTEM_ERROR: 'system.error',
}))

import {
  SseRealtimeStream,
  encodeResumePosition,
  realtimeStreamUrl,
} from '../src/index'

/** A fetch that streams the given SSE frames, one chunk at a time.
 *  `status` is the HTTP answer; anything but 200 answers with no stream. */
function fakeFetch(frames: string[], status = 200) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const fetch = (async (input: unknown, init: RequestInit = {}) => {
    calls.push({ url: String(input), headers: (init.headers ?? {}) as Record<string, string> })
    if (status !== 200) {
      return new Response('no', { status, headers: { 'Content-Type': 'text/plain' } })
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame))
        controller.close()
      },
    })
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }) as unknown as typeof fetch
  return { fetch, calls }
}

const EVENT_A = {
  id: 'a', shopId: 'shopA', deviceId: 'dev-1', entity: 'products', entityId: 'p1',
  operation: 'update', payload: {}, idempotencyKey: 'k-a', version: 1,
  clientCreatedAt: '2026-12-04T09:00:00.000Z', serverReceivedAt: '2026-12-04T09:00:00.000Z',
  positionAfter: { t: '2026-12-04T09:00:00.000Z', seen: ['a'] },
}

const syncFrame = (id: string, event: unknown) =>
  `event: open\ndata: {"shopId":"shopA"}\n\nid: ${id}\nevent: sync\ndata: ${JSON.stringify(event)}\n\n`

describe('SseRealtimeStream', () => {
  it('moves connecting → connected, delivers each event exactly once', async () => {
    const { fetch, calls } = fakeFetch([syncFrame('cursor-1', EVENT_A)])
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/api/v1/realtime/stream', fetch, reconnectBaseMs: 10 })
    const states: string[] = []
    const events: unknown[] = []
    stream.onState((info) => states.push(info.state))
    stream.onEvent((event) => events.push(event))

    stream.connect()
    await vi.waitFor(() => expect(events.length).toBe(1))

    expect(events).toEqual([EVENT_A])
    expect(states[0]).toBe('connecting')
    expect(states).toContain('connected')
    // The stream ended; the client will reconnect — stop it before noise.
    stream.disconnect()
    expect(stream.state().state).toBe('offline')
    // No resume position was handed in, so no Last-Event-ID on the open.
    expect(calls[0].headers['Last-Event-ID']).toBeUndefined()
  })

  it('deduplicates a re-offered event: applying it twice equals applying it once', async () => {
    const frames = [
      syncFrame('cursor-1', EVENT_A),
      // Same event again — what a resume re-offers.
      syncFrame('cursor-1', EVENT_A),
    ]
    const { fetch } = fakeFetch(frames)
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/stream', fetch, reconnectBaseMs: 10 })
    let count = 0
    stream.onEvent(() => {
      count += 1
    })
    stream.connect()
    await vi.waitFor(() => expect(count).toBe(1))
    stream.disconnect()
    expect(count).toBe(1)
  })

  it('hands its last position back as Last-Event-ID on reconnect', async () => {
    const frames1 = [syncFrame('cursor-after-a', EVENT_A)]
    const { fetch: fetch1, calls: calls1 } = fakeFetch(frames1)
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/stream', fetch: fetch1, reconnectBaseMs: 10 })
    stream.connect()
    await vi.waitFor(() => expect(stream.lastPosition()).toBe('cursor-after-a'))

    // Simulate the stream dropping: the loop reconnects with the position.
    stream.disconnect()
    const fresh = fakeFetch([syncFrame('cursor-after-a', EVENT_A)])
    const stream2 = new SseRealtimeStream({
      urlFor: () => 'https://h/stream',
      fetch: fresh.fetch,
      reconnectBaseMs: 10,
      initialFrom: 'cursor-after-a',
    })
    stream2.connect()
    await vi.waitFor(() => expect(fresh.calls.length).toBeGreaterThan(0))
    expect(fresh.calls[0].headers['Last-Event-ID']).toBe('cursor-after-a')
    stream2.disconnect()
  })

  it('reports an honest error when the server refuses the stream', async () => {
    const { fetch } = fakeFetch([], 401) // the session is the problem
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/stream', fetch, reconnectBaseMs: 10 })
    let info = stream.state()
    stream.onState((next) => {
      info = next
    })
    stream.connect()
    await vi.waitFor(() => expect(info.state).toBe('error'))
    expect(info.reason).toBeTruthy()
    stream.disconnect()
  })

  it('treats a route that is not there (404) as a reconnect, NOT an error', async () => {
    // The live channel can reach a server that does not serve it yet (a
    // deployment lag). That is not the person's problem: the pull keeps
    // the device in step, and a red "sign in again" would be a lie.
    const { fetch, calls } = fakeFetch([], 404)
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/stream', fetch, reconnectBaseMs: 10 })
    const states: string[] = []
    stream.onState((info) => states.push(info.state))
    stream.connect()
    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2))
    stream.disconnect()
    expect(states).not.toContain('error')
    expect(states).toContain('reconnecting')
    expect(stream.state().state).toBe('offline') // disconnect is explicit
  })

  it('backs off on a server that keeps saying "not found", not hammering it', async () => {
    const { fetch, calls } = fakeFetch([], 404)
    const stream = new SseRealtimeStream({ urlFor: () => 'https://h/stream', fetch, reconnectBaseMs: 50 })
    stream.connect()
    await new Promise((resolve) => setTimeout(resolve, 260))
    stream.disconnect()
    // Base 50ms then 100ms then 200ms: ~3 attempts in 260ms. At the base
    // rate (the old behaviour, which reset the backoff on every answer)
    // it would have been 5+.
    expect(calls.length).toBeLessThanOrEqual(4)
    expect(calls.length).toBeGreaterThanOrEqual(2)
  })

  it('encodeResumePosition round-trips through the server\'s base64url cursor', () => {
    const encoded = encodeResumePosition({ t: '2026-12-04T09:00:00.000Z', seen: ['a', 'b'] })
    // No padding, url-safe alphabet only.
    expect(encoded).not.toMatch(/[+/=]/)
    const decoded = JSON.parse(
      Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    )
    expect(decoded).toEqual({ t: '2026-12-04T09:00:00.000Z', seen: ['a', 'b'] })
  })
})

describe('realtimeStreamUrl', () => {
  it('carries the token in the query — SSE reopens cannot set headers', () => {
    const url = realtimeStreamUrl('https://soostori.co.ke/', 'tok-123')
    expect(url).toBe('https://soostori.co.ke/api/v1/realtime/stream?token=tok-123')
  })

  it('adds ?from= only when a resume position exists', () => {
    expect(realtimeStreamUrl('https://h', 't')).not.toContain('from=')
    expect(realtimeStreamUrl('https://h', 't', 'abc').split('?')[1]).toContain('from=abc')
  })
})
