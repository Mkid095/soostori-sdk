# @soostori/cloud

FIDScript REST transport — platform-agnostic.

## Modules

| File | Purpose |
|---|---|
| `client.ts` | `CloudClient` — magic code auth, query, transact, upsert |
| `realtime.ts` | `subscribePolling` — desktop-friendly realtime fallback |
| `realtime-contract.ts` | The live sync contract: six states, event shape, `realtimeStreamUrl` |
| `realtime-sse-frames.ts` | `SseFrameParser` — incremental Server-Sent Events framing |
| `realtime-eventsource.ts` | `EventSourceRealtimeClient` — web / Electron renderer transport |
| `realtime-stream.ts` | `SseRealtimeStream` — Node / Electron main transport (streaming fetch) |
| `realtime-read.ts`, `realtime-reconnect.ts`, `realtime-seen-window.ts` | The stream's body reader, reconnect policy and resume dedup window |

## Live sync channel (0.2.4)

The server pushes each shop's sync events over SSE at
`/api/v1/realtime/stream`. Both transports implement `RealtimeSyncClient`,
so a screen reads one six-state vocabulary everywhere:
`connecting`, `connected`, `syncing`, `reconnecting`, `offline`, `error`.

```ts
import { realtimeStreamUrl, SseRealtimeStream } from '@soostori/cloud'

const stream = new SseRealtimeStream({
  urlFor: () => realtimeStreamUrl('https://soostori.co.ke', sessionToken, savedPosition),
  initialFrom: savedPosition, // resume where the app last applied
})
stream.onEvent((event) => applyEvent(event)) // idempotent: a resume re-offers
stream.onState((info) => showConnectionState(info.state))
stream.connect()
// later: persist stream.lastPosition() so a restart resumes from it
```

- **Resumable:** the frame `id:` is the feed's cursor and is sent back as
  `Last-Event-ID` on reconnect; re-offered events are dropped by the seen
  window.
- **Honest:** only 401/403 is an `error` ("sign in again"). A route that is
  not deployed yet or a 5xx is a `reconnecting`, never a red banner.
- In a browser or the Electron renderer use `EventSourceRealtimeClient`
  with the same interface instead.

## Rules

1. **No platform-specific imports.** No `electron`, no `react-native`, no browser-only APIs.
2. **Uses global `fetch`.** Override via `options.fetch` for testing.
3. **Timeouts default to 30s.** Override via `options.timeoutMs`.
4. **All errors throw typed SDK errors** (`CloudError`, `NetworkError`, `ValidationError`).

## Usage

```ts
import { createCloudClient } from '@soostori/cloud'

const client = createCloudClient({ appId: '...' })

// Magic code login
await client.sendMagicCode('owner@shop.com')
const { user } = await client.verifyMagicCode('owner@shop.com', '123456')

// Set token for subsequent requests
client.setToken('session-token-here')

// Query shops
const result = await client.query({ shops: { $: { where: { status: 'active' } } } })

// Update an entity
await client.upsert('shops', shopId, { name: 'New Name', taxRate: 16 })
```
