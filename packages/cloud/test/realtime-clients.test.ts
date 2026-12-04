import { describe, it, expect, vi } from 'vitest'

// The index re-exports the sibling-package transport too; the mocks keep
// the graph at the realtime modules under test.
vi.mock('@soostori/core', () => ({
  FIDSCRIPT_API_BASE: 'https://test.invalid',
  SoostoriError: class SoostoriError extends Error {},
  CloudError: class CloudError extends Error {},
  NetworkError: class NetworkError extends Error {},
  ValidationError: class ValidationError extends Error {},
}))
vi.mock('@soostori/contracts', () => ({ asFileId: (id: unknown) => String(id) }))
vi.mock('@soostori/schema', () => ({ validateEntity: () => undefined }))
vi.mock('@soostori/events', () => ({
  createEvent: (input: unknown) => input,
  SYSTEM_ERROR: 'system.error',
}))

import { SseFrameParser, type EventSourceLike } from '../src/index'
import { EventSourceRealtimeClient } from '../src/index'

const EVENT = {
  id: 'e1',
  shopId: 'shopA',
  deviceId: 'dev-1',
  entity: 'products',
  entityId: 'p1',
  operation: 'update',
  payload: { name: 'Milk' },
  idempotencyKey: 'k1',
  version: 1,
  clientCreatedAt: '2026-12-04T09:00:00.000Z',
  serverReceivedAt: '2026-12-04T09:00:00.000Z',
  positionAfter: { t: '2026-12-04T09:00:00.000Z', seen: ['e1'] },
}

describe('SseFrameParser', () => {
  it('frames event / data / id and skips the keepalive comment', () => {
    const parser = new SseFrameParser()
    const frames = parser.push(
      'event: open\r\ndata: {"shopId":"shopA"}\r\n\r\n' +
        ': hb 1733312400000\n\n' +
        `id: cursor-1\nevent: sync\ndata: ${JSON.stringify(EVENT)}\n\n`,
    )
    expect(frames.map((frame) => frame.event)).toEqual(['open', 'sync'])
    expect(frames[1].id).toBe('cursor-1')
    expect(JSON.parse(frames[1].data)).toEqual(EVENT)
  })

  it('survives a line break split across two chunks', () => {
    const parser = new SseFrameParser()
    // The CRLF arrives as "\r" then "\n" — neither half is a full line.
    expect(parser.push('event: sync\r')).toEqual([])
    expect(parser.push(`\ndata: ${JSON.stringify(EVENT)}\r`)).toEqual([])
    const frames = parser.push('\n\r\n')
    expect(frames).toHaveLength(1)
    expect(frames[0].event).toBe('sync')
  })

  it('joins multi-line data with newlines and resets after each frame', () => {
    const parser = new SseFrameParser()
    const frames = parser.push('event: sync\ndata: first\ndata: second\n\nid: c2\nevent: sync\ndata: third\n\n')
    expect(frames).toHaveLength(2)
    expect(frames[0].data).toBe('first\nsecond')
    expect(frames[0].id).toBeNull()
    expect(frames[1].id).toBe('c2')
  })

  it('defaults the event name to message and ignores unknown fields', () => {
    const parser = new SseFrameParser()
    const frames = parser.push('retry: 5000\ndata: hello\n\n')
    expect(frames[0]).toEqual({ event: 'message', data: 'hello', id: null })
  })

  it('flush hands back a frame whose closing blank line never came', () => {
    const parser = new SseFrameParser()
    expect(parser.push('event: sync\ndata: tail')).toEqual([])
    expect(parser.flush()).toEqual({ event: 'sync', data: 'tail', id: null })
    expect(parser.flush()).toBeNull()
  })
})

/** A stand-in for the browser's EventSource, driven by the test. */
class FakeEventSource implements EventSourceLike {
  readyState = 0
  lastEventId = ''
  onopen: ((event: unknown) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  closed = false
  private onSync: ((event: { data: string }) => void) | null = null

  addEventListener(type: string, listener: (event: { data: string }) => void): void {
    if (type === 'sync') this.onSync = listener
  }

  close(): void {
    this.closed = true
    this.readyState = 2
  }

  open(): void {
    this.readyState = 1
    this.onopen?.(undefined)
  }

  sync(data: unknown, id: string): void {
    this.lastEventId = id
    this.onSync?.({ data: JSON.stringify(data) })
  }
}

function makeClient() {
  const source = new FakeEventSource()
  const client = new EventSourceRealtimeClient({
    urlFor: () => 'https://h/api/v1/realtime/stream?token=t',
    createSource: () => source,
  })
  return { source, client }
}

describe('EventSourceRealtimeClient', () => {
  it('moves connecting → connected on open', () => {
    const { source, client } = makeClient()
    const states: string[] = []
    client.onState((info) => states.push(info.state))
    client.connect()
    source.open()
    expect(states).toEqual(['connecting', 'connected'])
    expect(client.state().state).toBe('connected')
  })

  it('delivers each sync event once and records the resume position', () => {
    const { source, client } = makeClient()
    const events: string[] = []
    client.onEvent((event) => events.push(event.id))
    client.connect()
    source.sync(EVENT, 'cursor-1')
    source.sync(EVENT, 'cursor-1') // what a resume re-offers
    expect(events).toEqual(['e1'])
    expect(client.lastPosition()).toBe('cursor-1')
  })

  it('says reconnecting while the platform retries, and does not give up', () => {
    const { source, client } = makeClient()
    const states: string[] = []
    client.onState((info) => states.push(info.state))
    client.connect()
    source.readyState = 0 // CONNECTING: the browser is retrying on its own
    source.onerror?.(undefined)
    expect(states[states.length - 1]).toBe('reconnecting')
    expect(client.state().state).toBe('reconnecting')
  })

  it('reports an error and closes when the server ends the stream for good', () => {
    const { source, client } = makeClient()
    client.connect()
    source.readyState = 2 // CLOSED: the browser will not retry
    source.onerror?.(undefined)
    expect(client.state()).toMatchObject({ state: 'error' })
    expect(client.state().reason).toBeTruthy()
    expect(source.closed).toBe(true)
  })

  it('is honest where no EventSource exists instead of failing silently', () => {
    const client = new EventSourceRealtimeClient({ urlFor: () => 'https://h/stream' })
    expect(() => client.connect()).toThrow(/SseRealtimeStream/)
    expect(client.state().state).toBe('connecting') // it tried
  })

  it('disconnect closes the connection and reports offline', () => {
    const { source, client } = makeClient()
    client.connect()
    client.disconnect()
    expect(source.closed).toBe(true)
    expect(client.state().state).toBe('offline')
  })
})
