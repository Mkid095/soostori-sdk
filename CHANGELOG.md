# Changelog


All notable changes to this project will be documented in this file.

## [Unreleased] — @soostori/cloud 0.2.4: the live sync channel (2026-12-04)

### Added

- **`@soostori/cloud` — the realtime sync contract and its two transports.** The
  web, desktop and mobile apps now share one definition of a live sync connection:
  the six states (`connecting`, `connected`, `syncing`, `reconnecting`, `offline`,
  `error`), the event shape, and `realtimeStreamUrl`. `SseRealtimeStream` reads the
  server's Server-Sent Events stream from Node/Electron main; `EventSourceRealtimeClient`
  does the same where a browser `EventSource` exists. Both are resumable (the frame
  `id:` is the feed's cursor, sent back as `Last-Event-ID`) and idempotent (a re-offered
  event is dropped by the seen window). Only 401/403 is reported as `error` — a route
  that is not deployed yet or a 5xx is a reconnect, so a deployment lag never shows a
  person a red "sign in again".
  Files: `packages/cloud/src/realtime-contract.ts`, `realtime-sse-frames.ts`,
  `realtime-seen-window.ts`, `realtime-reconnect.ts`, `realtime-read.ts`,
  `realtime-eventsource.ts`, `realtime-stream.ts`, `src/index.ts`.
  Tests: `packages/cloud/test/realtime-clients.test.ts` (11),
  `packages/cloud/test/realtime-stream.test.ts` (9).

## 0.1.4-alpha.4 — 2026-10-22

### Fixed
- **The Viventure base URL no longer doubles `/api/v1`.** Every path in the client already
  starts with `/api/v1`, so a base URL that carried the version on the end — which is how
  the platform's own CLI config spells it — produced
  `/api/v1/api/v1/accounts/…/webhooks` and the platform answered 404. The 404 reads
  like a missing route, so the webhook could never be created. The base URL is now
  normalised, and a trailing slash is trimmed as before.

## [Unreleased]

### Fixed (2026-12-13)

- **`@soostori/sync` 0.2.4 — two latent sync-engine bugs.**
  The idempotency check that is meant to say "this event is already in the
  cloud, do not push it again" queried the cloud's `syncEvents` rows by the
  event's **idempotency key**, but a row carries the event's **own id** and
  no key — so the check could never match, deduplication was silently off,
  and every push after a lost answer was re-pushed. It now queries by the
  event's id, which is the field the row actually carries.
  Separately, a write from two different devices to the same entity was
  reported as a conflict reason `INSUFFICIENT_STOCK` — a stock message for
  what is a version race. It is now reported as `STALE_VERSION`, the code
  the desktop already uses for the same situation.

### Fixed (2026-10-21)

- **`@soostori/tuma` — no payment could actually go through.** The provider
  answers its authentication request like this:
  `{ success: true, message: 'Authentication successful', data: { token, expires_in } }`
  — the token is INSIDE `data`. The client read it from the top level, where
  it never was, so the token was always undefined and every request
  afterwards went out as `Bearer undefined`. The provider said
  "Authentication successful" and then refused everything that followed, so
  every payment failed while the handshake looked perfectly healthy. Both
  shapes are now accepted. New test: `packages/tuma/test/auth-token.test.ts`.

## [Unreleased] — P0-3c SDK Canonical Business Contract (audit 2026-10-05)

### Fixed
- **`@soostori/contracts`**: `Business` is now explicitly marked as the **CANONICAL BUSINESS CONTRACT** in the JSDoc (mirrors the P0-3a canonical-Product contract marking). The relationship between the canonical `Business` contract and the deployed `shops` storage namespace is documented:
  - `Business` (contract) ↔ `shops` (schema/cloud). `BusinessId === ShopId` (same brand per `@soostori/core/ids.ts`). Legacy cloud rows use `shops` as the storage namespace; contract-conformant writes use `Business`. Both keys resolve to the same underlying tenant row.
  - `taxRate`, `subscriptionExpiry`, `status` semantically belong on `BusinessSettings` (the operational projection of a tenant) but live on `Business` for backwards compatibility with the deployed cloud; a future P0-3x cycle may split them into a separate `businessSettings` entity without breaking existing rows.
- **`@soostori/contracts`**: New canonical field on `Business` — **`country: string`** (ISO 3166-1 alpha-2 country code, e.g. `'KE'`). Required identity field for tenant locale; defaults to `'KE'` in the schema layer.
- **`@soostori/schema`**: `cloudEntities.shops` reconciled against `@soostori/contracts` `Business`. Previously missing fields added:
  - `ownerPersonId: uuid({ indexed: true })` — canonical owner link (the structural drift bug P0-3c actually fixes; was previously absent from the schema entirely).
  - `currency: str({ default: 'KES' })` — ISO 4217 currency code.
  - `country: str({ default: 'KE' })` — ISO 3166-1 alpha-2 country code.
  - `createdAt: str({ required: true })` — entity creation timestamp (audit invariant).
  - `updatedAt: str({ required: true })` — last-update timestamp.
  - `version: num({ default: 1 })` — entity version for last-writer-wins conflict resolution (mirrors the P0-3a `version` addition on `products`).
- **`@soostori/schema`**: `taxRate`, `subscriptionExpiry`, `status` kept and **documented as schema-only extensions** on the `Business` entity (semantically `BusinessSettings`). The `subscriptionExpiry` field stays as `date({})` (canonical ISO 8601); the `status` field stays as `str({ default: 'active' })` for backwards compatibility with deployed cloud rows that may carry legacy values (the contract codifies the enum).

### Added
- **`packages/contract-tests/test/contract-drift-business.test.ts`** (new) — locks the `Business` ↔ `shops` reconciliation. Asserts:
  - `cloudEntities.shops.ownerPersonId` exists (the canonical owner link).
  - `cloudEntities.shops.id` is uuid (`BusinessId === ShopId`).
  - Every `Business` contract field is present in `cloudEntities.shops` with a compatible primitive type.
  - The P0-3c additions (`ownerPersonId`, `currency`, `country`, `createdAt`, `updatedAt`, `version`) are present with correct types and defaults (`'KES'`, `'KE'`, `1`).
  - The schema-only extensions (`taxRate`, `subscriptionExpiry`, `status`) are preserved.
  - `subscriptionExpiry` stays as `date` (canonical ISO 8601).
  - A contract-conformant `Business` round-trips through `validateEntity('shops', …)` without error (3 scenarios: fully-populated, null `subscriptionExpiry`, `status=suspended`).
  - The schema stays strict — rejects unknown fields.
  - `@soostori/contracts` still exports `Business` with the 13 canonical fields, including the `status` enum (`active | inactive | suspended`).
  - Backwards-compat: legacy deployed `shops` rows (no ownerPersonId, no audit timestamps) correctly fail validation until they receive an audit backfill, documenting the migration expectation.
- **`packages/schema/test/schema-business-match.test.ts`** (new) — runtime leg of the drift guard. Verifies that contract-conformant `Business`es validate against the schema's `validateEntity('shops', …)`. Also enforces field-type invariants and that strict-Zod is still enforced (rejects unknown fields, rejects rows missing `name`/`createdAt`).

### Tests
- `packages/contract-tests/test/contract-drift-business.test.ts` — 12 new tests (all passing).
- `packages/schema/test/schema-business-match.test.ts` — 11 new tests (all passing).

### Published
- `@soostori/contracts@0.1.0-alpha.7 → 0.1.0-alpha.8` (canonical Business contract marked + documented + `country` field added)
- `@soostori/schema@0.1.0-alpha.4 → 0.1.0-alpha.5` (cloudEntities.shops reconciled with `Business` contract)

### Follow-ups (not part of P0-3c)
- **`taxRate`, `subscriptionExpiry`, `status` split into `BusinessSettings`**: a future P0-3x iteration may extract these into a separate `businessSettings` entity. Today's P0-3c keeps them on `Business` for backwards compatibility with the deployed cloud rows. Tracked as a separate audit item.
- **Deployed-cloud audit-timestamp backfill**: rows written before this commit land lack `createdAt` / `updatedAt` and now fail `validateEntity('shops', …)` strict-mode validation. The Web / Desktop / Mobile / FIDScript cloud rows need a one-shot backfill before the next read cycle. The drift test explicitly documents this migration expectation.
- **`@soostori/business` legacy packages**: still pending the deprecation sweep recommended by P0-3 audit §6.1. P0-3a deprecated `@soostori/products`; `@soostori/customers`, `@soostori/sales`, `@soostori/debts` remain to be deprecated in a future cycle.

## [Unreleased] — P0-3b SDK SyncEvent Contract Reconciliation (audit 2026-10-05)

### Fixed

- **`packages/events/src/envelope.ts`** (245 lines): P0-3b reconciliation. The canonical `SyncEvent` and `createSyncEvent` from `@soostori/contracts/sync-contract` are now re-exported. Legacy `SoostoriEvent<T>` interface preserved as `@deprecated` alias with bridge helpers `toSyncEvent(legacy)` and `toSoostoriEvent(contract)`. The legacy camelCase shape `SoostoriEvent` (with `id`, `name`, `version`, `deviceId`, `userId`, `shopId`, `timestamp`, `sequence`, `idempotencyKey`, `entityId`, `entity`, `source`, `payload`) remains for the 75+ legacy callers but the `SyncEngine` and all new code MUST use the contract shape.
- **`packages/sync/src/engine.ts`**: imports `SyncEvent`, `EntityKind`, `SyncOperation`, `createSyncEvent` from `@soostori/contracts` (the contract package), NOT from `@soostori/events`. The legacy `STOCK_SENSITIVE_EVENTS` table is preserved with a `@deprecated` note for callers still passing `payload._legacyName`. A new `STOCK_SENSITIVE_ENTITY_KINDS` table is the canonical routing set for new code using `createSyncEvent`.
- **`packages/contracts/src/sync-contract.ts`**: re-exports `createSyncEvent` and `CreateSyncEventArgs` from a new sibling file `./sync-event-factory.ts` so `sync-contract.ts` stays type-only. This prevents the circular import `data-contract.ts → sync-contract.ts → sync-engine.ts → sync-contract.ts`.
- **Migration helpers** (in `packages/events/src/envelope.ts`):
  - `toSyncEvent(legacy: SoostoriEvent): SyncEvent` — converts legacy camelCase to contract snake_case. Maps `entity → payload._legacyEntity`, `source → state` (local/lan→pending, cloud→replayed, system→acked), `userId → originatingEmployeeId`, `shopId → businessId`, `timestamp → clientCreatedAt`, `sequence → clientSequence`. Defaults `entityVersion: 1`.
  - `toSoostoriEvent(contract: SyncEvent): SoostoriEvent` — inverts the mapping. Reads back `_legacyName`, `_legacySource`, `_legacyEntity` from `payload` if present; otherwise falls back to safe defaults.
- **`packages/contract-tests/test/contract-drift-sync.test.ts`** (new, 9 tests): structural drift guard. Asserts: (1) `createSyncEvent` from contracts returns all 12 required fields per Cycle 04 brief §6; (2) `@soostori/events` re-export is structurally identical to the contract; (3) legacy `SoostoriEvent` round-trips through `toSyncEvent` + `toSoostoriEvent` with `_legacy*` fields preserved; (4) legacy `source` maps correctly to contract `state` (local/lan→pending, cloud→replayed, system→acked); (5) SyncEvent has all 12 required fields; (6) operations are limited to the 4-value union; (7) EntityKind is typed not freeform; (8) idempotencyKey is distinct from id; (9) engine accepts the contract shape.
- **Version bumps**:
  - `@soostori/contracts`: `0.1.0-alpha.7 → 0.1.0-alpha.8` (SyncEvent shape pinned)
  - `@soostori/events`: `0.1.0-alpha.6 → 0.1.0-alpha.7` (re-exports contract)
  - `@soostori/sync`: `0.1.0-alpha.4 → 0.1.0-alpha.5` (consumes contract shape)

### Migration guide

| Old (legacy `SoostoriEvent`) | New (canonical `SyncEvent` via `createSyncEvent`) |
| --- | --- |
| `createEvent({ name, shopId, deviceId, payload })` | `createSyncEvent({ entityKind, businessId, originatingDeviceId, ... })` |
| `event.name` | `event.entityKind` + `event.operation` |
| `event.shopId` | `event.businessId` (same brand — ShopId === BusinessId) |
| `event.deviceId` | `event.originatingDeviceId` |
| `event.userId` | `event.originatingEmployeeId` |
| `event.timestamp` | `event.clientCreatedAt` |
| `event.sequence` | `event.clientSequence` |
| `event.source` | `event.state` (local/lan→pending, cloud→replayed, system→acked) |
| `event.entity` (freeform) | `payload._legacyEntity` (kept for back-compat) |

The 75+ legacy call sites across the SDK continue to work via the `SoostoriEvent` deprecated alias. New code MUST use the contract shape.

### Status

- **P0-3b DONE.** P0-3a (Product), P0-3b (SyncEvent), and P0-3c (Business) all closed as of 2026-10-05.

---

## [Unreleased] — P0-3a SDK Canonical Product Contract (audit 2026-10-05)

### Fixed
- **`@soostori/contracts`**: `Product` is now explicitly marked as the **CANONICAL PRODUCT CONTRACT** in the JSDoc. Bridged divergences from the schema layer are documented inline:
  - `businessId` (contract) ↔ `shopId` (schema/cloud) — same brand (BusinessId === ShopId), both keys now coexist in the schema so contract-conformant AND legacy deployed rows validate.
  - `groupPrices` (contract: `unknown`) ↔ `groupPrices` (schema: `string` — JSON-stringified). Documented; cloud column stays a string for legacy-compat.
- **`@soostori/schema`**: `cloudEntities.products` reconciled against `@soostori/contracts` `Product`. Previously missing fields added:
  - `description: str({})` — product description (now in the schema).
  - `version: num({ default: 1 })` — entity version for last-writer-wins conflict resolution (was missing from the schema — this is what the brief called the "the runtime Zod validation in `@soostori/schema` validates a shape that does NOT match the contract" bug).
  - `businessId: uuid({ indexed: true })` — added as an alias to the existing `shopId` so contract-conformant rows (which use `businessId`) AND deployed cloud rows (which use `shopId`) both round-trip through `validateEntity('products', ...)`.
- **`@soostori/schema`**: `categoryName` field kept and **documented as a schema-only denormalized projection** (cached at write-time for list/grid views without a join). Not in the contract; the contract-drift test now enforces its continued presence.
- **`@soostori/business/products`**: Marked **DEPRECATED** as of 2026-10-05. The canonical `Product` type now lives in `@soostori/contracts` (`data-contract-2-operational.ts`); the canonical `ProductService` lives in `@soostori/inventory`. The package remains as a backwards-compatible shim:
  - All existing named exports (`Product`, `Category`, `ProductVariant`, `ProductRepository`, `ProductService`, `ProductNotFoundError`, `InsufficientStockError`) remain available unchanged.
  - New **`default` export** re-exports the canonical `ProductService` from `@soostori/inventory` — consumers can `import ProductService from '@soostori/products'` to opt-in to the new implementation without touching any other code.
  - **One-shot `console.warn`** fires the first time the module is loaded (subsequent imports in the same process are silent). The warning points consumers at `@soostori/contracts`, `@soostori/inventory`, and `@soostori/schema`'s `validateEntity('products', …)`.
  - All legacy types and the legacy `ProductService` now carry `@deprecated` JSDoc markers with explicit migration targets.
  - `package.json` description updated: "DEPRECATED — product/catalog domain shim. Use @soostori/contracts (types) and @soostori/inventory (services)."

### Added
- **`packages/contract-tests/test/contract-drift.test.ts`** (new) — locks the schema ↔ contracts reconciliation. Asserts:
  - `cloudEntities.products.businessId` exists (the new contract-conformant tenant key).
  - `cloudEntities.products.shopId` still exists (the legacy cloud key).
  - Every `Product` contract field is present in `cloudEntities.products` with a compatible primitive type.
  - The P0-3a additions (`description`, `version`) are present.
  - The schema-only extension (`categoryName`) is preserved.
  - A contract-conformant `Product` round-trips through `validateEntity('products', …)` without error.
  - Adjacent operational entities (`Category`, `StockMovement`, `Device`, `Invitation`) are present in the schema with the right field markers.
- **`packages/schema/test/schema-product-match.test.ts`** (new) — runtime leg of the drift guard. Verifies that contract-conformant Products (with `businessId`), legacy cloud rows (with `shopId`), and bridged rows (with both keys) all validate against the schema's `validateEntity`. Also enforces field-type invariants and that strict-Zod is still enforced (rejects unknown fields).
- **`packages/business/products/test/deprecation-warning.test.ts`** (new) — verifies the one-shot `console.warn` fires with the right message, legacy exports still resolve, the default export is the canonical `ProductService` from `@soostori/inventory` (verified via constructor arity: legacy=4 args, canonical=6 args), and the named-export `ProductService` is the legacy class (different from default).

### Tests
- `packages/contract-tests/test/contract-drift.test.ts` — 9 new tests (all passing).
- `packages/schema/test/schema-product-match.test.ts` — 11 new tests (all passing).
- `packages/business/products/test/deprecation-warning.test.ts` — 6 new tests (all passing).

### Published
- `@soostori/contracts@0.1.0-alpha.6 → 0.1.0-alpha.7` (canonical Product contract marked + documented)
- `@soostori/schema@0.1.0-alpha.3 → 0.1.0-alpha.4` (cloudEntities.products reconciled)
- `@soostori/products@0.1.0-alpha.2 → 0.1.0-alpha.3` (deprecation only — no behavioural change)

### Follow-ups (not part of P0-3a)
- **P0-3b — SyncEvent shape reconciliation.** Two definitions still exist (`contracts/sync-contract.ts:45-69` vs `events/src/envelope.ts`). P0-3a does not change `SyncEvent`; the next iteration reconciles the P0-3b second leg.
- **P0-3c — Business vs Shops.** Two definitions still exist (`canonical` `Business` vs `shops` schema entity). P0-3a does not change `Business`; the P0-3c iteration will reconcile that entity using the same approach as P0-3a (mark the contract as canonical, document the schema/cloud divergence, add a drift test).
- **`@soostori/products` deletion timeline:** the package is deprecated in alpha.3; consumers should migrate before the next major (1.0) release. Track migration in the audit's P0-3 → P0-3c final-section.
- **`ProductVariant` deprecation stub:** the contract has no equivalent today; if a future contract entry is added, the legacy `@soostori/products` `ProductVariant` can be re-exported from `@soostori/contracts`. Tracked as a separate audit item.

## [0.1.0-alpha.24] — 2026-10-05

### Fixed
- **`@soostori/sync`**: `SyncEngine.broadcastToLan()` is no longer a literal stub — the LAN wire is now actually driven when the primary device has stock-mutation authority. The decision matrix in `publish()` (`STOCK_SENSITIVE_EVENTS` + `primary.canAuthorStockOps()`) was correct but the WebSocket frame was never sent; terminals on the LAN would not see stock events from the primary, leading to inconsistent stock counts. **Closes P0-4 from the 2026-10-05 ecosystem audit.**
  - New `LanClient` interface — minimal contract (`broadcast(event): void | Promise<void>`) so `@soostori/sync` does not depend on `@soostori/lan` directly. Platforms (Desktop host) inject an adapter that wraps `PrimaryHost.broadcast()`; Web / non-LAN devices pass `null` for graceful no-op.
  - New `SyncEngine.setLanClient(client | null)` runtime setter so platforms can inject the LAN broadcaster after construction without breaking the public constructor signature.
  - New `LAN_BROADCAST_TIMEOUT_MS = 5_000` constant — bounds the worst-case latency of `publish()` so a stuck LAN transport cannot block the publish path indefinitely. LAN is best-effort; cloud is canonical.
  - Errors from `lanClient.broadcast()` (sync throw, async rejection, or timeout) are logged via `console.warn` and swallowed — the local mutation still gets queued for cloud push, so LAN failure cannot lose data.
  - `LanClient` and `LAN_BROADCAST_TIMEOUT_MS` re-exported from `@soostori/sync` barrel.

### Added
- **`packages/sync/test/lan-broadcast.test.ts`**: 9 new tests covering the P0-4 fix — null client is a no-op; injected client receives the exact event from `publish()`; sync throws and async rejections are swallowed (event still queued); `setLanClient(null)` clears the client; `LAN_BROADCAST_TIMEOUT_MS` is a stable exported constant; stuck client times out at exactly 5s; non-stock events are NOT broadcast over LAN; LAN is skipped when `primary.canAuthorStockOps() === false`. All 9 pass; existing 10 sync tests still pass (19/19 total).

## [Unreleased] — Phase 02 Storage Foundation

### Fixed
- **`@soostori/cloud`**: `FidScriptStorageTransport` — corrected all FIDScript storage API response shapes against live `apiinstant.fidscript.com`:
  - `POST /storage/signed-upload-url` body now includes `app_id` (server requires it)
  - Response envelope is `{ data: "https://host/storage/{fileId}/consume-upload-url" }` (fileId parsed from URL path)
  - `GET /storage/signed-download-url` now passes `app_id` as query param; response envelope is `{ data: "https://cloudinary..." }`
  - `POST /storage/delete` body now includes `app_id`
- **`@soostori/storage`**: Updated unit test mocks to match corrected API shapes
- **Integration tests**: Added full upload→download round-trip test confirmed against live API:
  - Real `FileId`: `423011ac-615d-4421-849b-3d13f7b49f47` (UUID)
  - Real CDN URL: `https://res.cloudinary.com/f65o17cm/image/upload/...`
  - `StorageService.upload()` returns `{ kind: 'committed', file: FileReference }` with real metadata

### Published
- `@soostori/cloud@0.1.0-alpha.10`
- `@soostori/storage@0.2.0-alpha.4` (rebuilt with corrected cloud@alpha.10)

## [Unreleased] — P0-2a Subscription State Machine (audit 2026-10-05)

### Added
- **`@soostori/core`**: New constants in `packages/core/src/constants.ts`:
  - `SETUP_GRACE_DAYS = 14` — first-month setup grace (admin-configurable).
  - `SETUP_GRACE_DAYS_DEFAULT = 14` — default for `SETUP_GRACE_DAYS` when not configured.
  - `SUBSCRIPTION_PERIOD_DAYS = 30` — 30-day fixed subscription period (NOT calendar arithmetic).
  - `RENEWAL_GRACE_DAYS = 3` — post-expiry renewal grace (admin-configurable).
  - `RENEWAL_GRACE_DAYS_DEFAULT = 3` — default for `RENEWAL_GRACE_DAYS` when not configured.
- **`@soostori/core`**: `setupGraceEndsAt: ISO8601 | null` field added to both `Subscription` and `SubscriptionEntitlement` entities. Set ONLY on the first payment cycle; null on all subsequent renewals. Existing rows in the wild will have `null` and are treated as not-in-setup-grace (safe migration).
- **`@soostori/subscription`**: `computeSubscriptionState({ currentPeriodEnd, setupGraceEndsAt, now? })` — canonical 5-state derivation. Returns one of `ACTIVE | SETUP_GRACE | RENEWAL_GRACE | DEACTIVATED` (EXPIRED is preserved as a valid `SubscriptionStatus` value for backwards compatibility). Pure, idempotent, side-effect-free.
- **`@soostori/subscription`**: `enforceSubscriptionStatus(status: SubscriptionStatus)` — direct status-based enforcer. Allows `ACTIVE | SETUP_GRACE | RENEWAL_GRACE`; throws `SubscriptionExpiredError` on `EXPIRED`; throws `SubscriptionDeactivatedError` on `DEACTIVATED`.
- **`@soostori/subscription`**: `SubscriptionDeactivatedError` new error class (complements `SubscriptionExpiredError`).
- **`@soostori/subscription`**: `SubscriptionState.status: SubscriptionStatus` field added — the canonical 5-state value is now exposed on the derived state.
- **`@soostori/subscription`**: `isStatusActive()` updated for new vocabulary — returns `true` for `ACTIVE | SETUP_GRACE | RENEWAL_GRACE`; `false` for `EXPIRED | DEACTIVATED`.
- **`@soostori/subscription`**: `defaultEntitlement()` now produces a `SETUP_GRACE` entitlement with `setupGraceEndsAt` set 14 days from now (was a 7-day `trialing` placeholder).
- **`@soostori/subscription`**: `enforcement-sync.ts` — `SubscriptionCancelledError` replaced by `SubscriptionDeactivatedError` (P0-2a vocabulary; the cancelled-state semantic is folded into DEACTIVATED).
- **`@soostori/contracts`**: `data-contract-4a-platform.ts` — `SubscriptionStatus` re-exported from `@soostori/core` (single source of truth). Added `setupGraceEndsAt: ISO8601 | null` to the platform `Subscription` entity.
- **`@soostori/schema`**: `cloudEntities.subscriptions` — added `setupGraceEndsAt: str({})` field.

### Changed
- **`@soostori/core`**: `SubscriptionStatus` union replaced with the user-specified 5-state vocabulary:
  - `ACTIVE` — currentPeriodEnd > now (in paid subscription period)
  - `SETUP_GRACE` — first 14-day setup window after first payment
  - `EXPIRED` — currentPeriodEnd < now, within RENEWAL_GRACE_DAYS
  - `RENEWAL_GRACE` — 3-day post-expiry window where warnings are shown
  - `DEACTIVATED` — past everything; no further access without renewal
  - **BREAKING**: previously-valid lowercase values (`active`, `trialing`, `past_due`, `cancelled`) are no longer in the union. All SDK consumers must migrate. The audit's PKG-3 will sweep the platform call sites.

### Fixed
- **P0-2 from the 2026-10-05 ecosystem audit**: User-specified subscription model is now implemented at the SDK layer. The 14+30+3=47-day initial cycle is encoded as constants; the 5-state vocabulary is the single source of truth across `core`, `contracts`, and `subscription` packages (previously three competing enums existed in three packages).
- **`@soostori/subscription`**: `computeState()` now also returns the canonical `status` field on the derived `SubscriptionState` (was previously absent — callers had to inspect `expired`/`inGracePeriod` booleans to reconstruct the status).
- **`@soostori/subscription`**: `enforceSubscription()` now uses the 5-state vocabulary for the primary decision (status-based) and keeps the legacy boolean checks as a fallback for back-compat with the old `computeState()` callers.

### Tests
- **`@soostori/subscription`**: New test file `packages/subscription/test/subscription-state-machine.test.ts` — 17 tests covering:
  - Constants (SETUP_GRACE_DAYS=14, SUBSCRIPTION_PERIOD_DAYS=30, RENEWAL_GRACE_DAYS=3)
  - `computeSubscriptionState()` — all 5 state regions + boundary cases + idempotency + SETUP_GRACE-on-renewal null-handling
  - `enforceSubscription()` — allows SETUP_GRACE/ACTIVE/RENEWAL_GRACE; blocks EXPIRED (SubscriptionExpiredError); blocks DEACTIVATED (SubscriptionDeactivatedError)
  - `enforceSubscriptionStatus()` — pure status-based enforcement for all 5 states
- **`@soostori/subscription`**: `subscription.test.ts` updated to use the new 5-state vocabulary throughout (`ACTIVE`/`SETUP_GRACE`/`RENEWAL_GRACE`/`DEACTIVATED`). `SubscriptionDeactivatedError` re-exported and tested.
- **`@soostori/subscription`**: `enforcement-sync.test.ts` updated for the new vocabulary — `SubscriptionDeactivatedError` replaces `SubscriptionCancelledError`; RENEWAL_GRACE warning asserted.

### Published
- `@soostori/core@0.1.0-alpha.14`
- `@soostori/contracts@0.1.0-alpha.6`
- `@soostori/subscription@0.1.0-alpha.5`

## [0.1.0-alpha.23] — 2026-10-05

### Fixed
- **`@soostori/auth`**: `CloudAuth` is now usable as-is. `_saveStoredSession`, `_loadStoredSession`, and `_clearStoredSession` no longer require a platform subclass to override — they ship with sensible in-memory defaults that store a single `StoredSession` per instance. Subclasses can still override the three hooks for cross-restart persistence (platform keychain, IndexedDB, filesystem, etc.). **Closes P0-5 from the 2026-10-05 ecosystem audit.**
- **`@soostori/auth`**: Web app's `/api/auth/signout` route no longer silently swallows the "CloudAuth: _clearStoredSession not overridden" error — the SDK now resolves sign-out without forcing a try/catch around it (the existing defensive try/catch is still preserved for safety).

### Added
- **`@soostori/auth`**: New test file `packages/auth/test/cloud-auth-default-storage.test.ts` — 6 tests covering: default save/load/clear round-trip, overwrite-on-save semantics, clear-no-op-on-empty, instance isolation, subclass-override is invoked, and the parent-web-app regression case (sign-out no longer throws).
- **`@soostori/auth`**: `CloudAuth` now stores its in-memory backing session in a private `_sessionStore` field (separate from the existing `_session` live-state field), making the boundary between live state and persisted state explicit in the source.

## [0.1.0-alpha.22] — 2026-09-12

### Fixed
- **`@soostori/auth`**: `StoredSession` now correctly populated with `employeeId`, `shopId`, `deviceId` — these were previously always empty strings. Updated `GoogleSignInResult`, `SignInResult`, and `PasswordResetCompleteResult` interfaces to include these fields, and `_storeSession()` to extract them from API responses.
- **`@soostori/auth`**: Cross-device PIN enrollment (`beginEnrollment`) now correctly returns `enrollmentToken` from `verifyPinForEnrollment` so callers can pass it to `completeEnrollmentWithCloudVerify`. Updated return type and test.
- **`@soostori/auth`**: All 144 tests passing.

## [0.1.0-alpha.22] — 2026-09-12
- **`packages/reports/test/ReportService.test.ts`**: Phase 19 additions — 8 tests covering `getDashboardSummary` mixed-transaction aggregates, sales/debt/expense/inventory reports, empty-period zeroed reports, reconciliation invariant (SUM(sales) = dashboardSummary.totalSales), and offline SQLite derivation.
- **`packages/subscription/src/enforcement-sync.ts`**: `enforceSubscriptionForSync(cache, shopId)` — called by the sync timer worker before `apply()`. Rules: `active/trialing/past_due` allow silently; `expired` within grace period allow with logged warning; `expired` past grace period throws `SubscriptionGracePeriodExpiredError`; `cancelled` throws `SubscriptionCancelledError`. Added both error classes.
- **`packages/subscription/test/enforcement-sync.test.ts`**: 7 tests covering all subscription state paths (active, trialing, past_due, grace period, expired past grace, cancelled, null cache).
- **`packages/offline/src/sync-hook.ts`**: `onSyncTick(cache, lastOnlineAt)` — called by the sync timer worker on every cycle. Returns `{ phase, daysOffline, remainingDays }` per the 3-day state machine: Day 0 → ONLINE; Days 1-2 → OFFLINE_NORMAL; Day 3 → OFFLINE_WARNING; Day 4+ → OFFLINE_LIMIT_EXCEEDED. Includes clock skew guard (future timestamp → ONLINE).
- **`packages/offline/test/sync-hook.test.ts`**: 7 tests covering all phase transitions and clock skew guard.
- **`packages/payments/src/receipt.ts`**: Canonical `PaymentReceipt` interface and `PaymentReceiptRepository` contract. Fields: `id`, `shopId`, `provider` (tuma/payhero/pesapal/other), `providerReference`, `checkoutRequestId`, `status`, `amount`, `currency`, `customerPhone`, `failureReason`, `paidAt`, `createdAt`.
- **`packages/payments/test/receipt.test.ts`**: 6 tests covering save/retrieve by checkoutRequestId, providerReference, listByShop filtering, and all receipt statuses.
- **`packages/events/src/payloads.ts`**: Fixed `device.primary_transferred` payload — now uses `lanHostDeviceId` + `previousLanHostDeviceId` + `transferredAt` (not `fromDeviceId/toDeviceId`). Added `device.lan_host_changed` payload type.
- **`packages/events/src/catalog.ts`**: Added `DEVICE_LAN_HOST_CHANGED = 'device.lan_host_changed'` event constant. Marked `DEVICE_PRIMARY_TRANSFERRED` as deprecated alias.

### Changed
- **`packages/subscription/src/index.ts`**: Added `enforcement-sync.js` export.
- **`packages/offline/src/index.ts`**: Added `sync-hook.js` export.
- **`packages/payments/src/index.ts`**: Added `receipt.js` export.
- **`packages/payments/src/provider.ts`**: Added optional `receiptRepository?: PaymentReceiptRepository` to `PaymentProvider` interface (default no-op).

## [0.1.0-alpha.22] — 2026-09-11 (Phase 18 FIDScript Gaps + Auth Backend + Commercial)
### Added
- **`packages/sync/src/idempotency.ts`**: `computeIdempotencyKey()` — deterministic fallback key (entity:entityId:operation:sequence) when FIDScript schema lacks idempotencyKey field. `detectIdempotencyKeySupport()` for one-time runtime probe. `setIdempotencyKeySupport()` for direct override.
- **`packages/sync/src/engine.ts`**: Updated `cloudEventToSyncEvent()` to use deterministic composite fallback when idempotencyKey is absent from FIDScript. Added `idempotencyKeySupport?: 'required' | 'optional' | 'unsupported'` to `SyncEngineOptions`. `computeIdempotencyKey()` now used in `cloudProcessed` path.
- **`packages/sync/src/index.ts`**: Exports `idempotency.js`.
- **`packages/devices/src/types.ts`**: Renamed `Device.isPrimary` → `Device.isLanHost` (LAN host = authoritative for stock mutations in offline mode). Updated `Heartbeat.isPrimary` → `Heartbeat.isLanHost`. Updated `DeviceRole` type: `'primary'` → `'lan_host'`. Updated doc comments.
- **`packages/devices/src/errors.ts`**: Added `LanHostRequiredError`.
- **`packages/devices/src/DeviceService.ts`**: Replaced `isPrimary` with `isLanHost` throughout. Added `getLanHost()` — returns the current LAN host device for the shop. Added `setLanHost(targetDeviceId, transferredBy)` — transfers host authority with event emission.
- **`packages/devices/src/primary.ts`**: Updated heartbeat ingestion to use `isLanHost` field name.
- **`packages/devices/src/index.ts`**: Added `errors.js` export.
- **`packages/devices/README.md`**: Updated to use `isLanHost` / `lan_host` terminology throughout.
- **`packages/devices/test/DeviceService.test.ts`**: Replaced all `isPrimary` references with `isLanHost`.
- **`packages/devices/test/devices.test.ts`**: Replaced all `isPrimary` references with `isLanHost`.
- **`packages/auth/src/api-client.ts`**: `HttpAuthApiClient` — full `AuthApiClient` implementation using Next.js Route Handlers. All 14+ interface methods mapped to HTTP endpoints. Uses configurable `baseUrl` + `fetch`. Exports `AuthApiClientConfig`.
- **`packages/auth/src/mock-api-client.ts`**: `MockAuthApiClient` — in-memory `AuthApiClient` implementation for SDK tests. All methods return typed success responses by default. Configurable via `mock` property override map.
- **`packages/auth/src/enrollment-token.ts`**: Enrollment token specification and types (`EnrollmentToken`, `CreateEnrollmentTokenInput`, `ConsumeEnrollmentTokenInput`). Documents backend route handlers: `POST /api/commercial/enrollment-token`, `GET /api/commercial/enrollment-token/:employeeId`, `POST /api/auth/devices/pin/consume-with-token`. Full error code table (EXPIRED, CONSUMED, REPLAY, SCOPE_MISMATCH).
- **`packages/auth/src/index.ts`**: Added exports for `HttpAuthApiClient`, `AuthApiClientConfig`, `MockAuthApiClient`, `MockAuthApiClientConfig`, `enrollment-token.js`.
- **`packages/commercial/package.json`**: New package `@soostori/commercial`.
- **`packages/commercial/tsconfig.json`**: Standard Soostori TypeScript config.
- **`packages/commercial/src/types.ts`**: `EnrolledBusiness`, `CommissionSummary` interfaces.
- **`packages/commercial/src/PackageRepository.ts`**: Repository interface — `findBySalespersonId()`, `getBusinessForPackage()`, `getCommissionLedger()`, `upsertPackage()`.
- **`packages/commercial/src/CommissionService.ts`**: `CommissionService` — `getCommissionSummary(salespersonCloudId)` aggregates all active packages, resolves business names, computes commission splits via `calculateCommission()`, returns per-business breakdown + totals.
- **`packages/commercial/src/index.ts`**: Barrel export.
- **`packages/commercial/test/CommissionService.test.ts`**: 5 tests — empty packages, single active package (verifies correct split math), multiple packages (verifies aggregation), inactive packages filtered, missing business name fallback.
- **`packages/commercial/README.md`**: Commission model table + usage example.

### Changed
- **`tsconfig.json`**: Added `packages/commercial` to project references.
- **`vitest.config.ts`**: Added `@soostori/commercial` path alias.

### Fixed
- **`packages/devices/test/devices.test.ts`**: Fixed `PrimaryDeviceCoordinator` tests — coordinator now uses `BUSINESS = asBusinessId('biz-1')` (matching `DeviceService.test.ts`) so heartbeat `shopId` matches the coordinator's `shopId`. Previously used `asShopId('shop-1')` which was a different string, causing all elections to be silently skipped.
- **`packages/devices/test/DeviceService.test.ts`**: Mock repo now fabricates the service's own `deviceId` so `this.repository.findDevice(this.deviceId)` returns a valid device during `transferPrimary` calls (fixes "Only the current primary device can initiate a transfer" error when testing transfers from non-enrolled devices). All test imports updated to `../dist/index.js` to work around vitest/esbuild class method transformation bug.

## [0.1.0-alpha.21] — 2025-09-11 (Phase 17 Notifications)
### Added
- **`packages/notifications/src/types.ts`**: Canonical `NotificationEventType` enum (19 event types: `sale.created`, `sale.refunded`, `debt.created`, `debt.payment_recorded`, `debt.settled`, `expense.created`, `expense.approved`, `expense.paid`, `inventory.low_stock`, `inventory.received`, `inventory.adjusted`, `team.invitation_sent`, `team.member_added`, `team.role_changed`, `device.enrolled`, `device.approved`, `device.revoked`, `device.primary_changed`, `commission.created`, `commission.paid`). `NotificationEvent` interface with id, businessId, eventType, payload, channels, priority, createdAt, readAt, deliveredAt. `NotificationChannel` interface. `NotificationPreferences` interface. `syncEventToNotificationType()` helper.
- **`packages/notifications/src/notification-service.ts`**: `NotificationService` — `send(event)`, `notifyUser(userId, eventType, payload, businessId, priority?)`, `notifyBusiness(businessId, eventType, payload, recipientIds, priority?)`. Respects user preferences; channel failures are fire-and-forget.
- **`packages/notifications/src/in-app.ts`**: `InAppChannel` implementing `NotificationChannel` with platform-injected `NotificationStore`.
- **`packages/notifications/src/preferences-service.ts`**: `NotificationPreferencesService` — `getPreferences(userId)`, `setPreferences(userId, eventType, prefs)`, `getEnabledChannels(userId, eventType)`. In-memory fallback; `NotificationPreferencesStorage` interface for platform persistence.
- **`packages/sync/src/engine.ts`**: Added `onEventSent?: (event: SoostoriEvent) => void` hook to `SyncEngineOptions`; called after every event is successfully written to FIDScript (cloud). Enables NotificationService wiring without coupling sync to notifications.

## [0.1.0-alpha.20] — 2025-09-11 (Phase 16.1 Sync Correctness)
### Fixed
- **`packages/sync/src/engine.ts` — `pullSinceCursor`**: Added `shopId` filter to the cloud query — was querying ALL shops' events (critical cross-tenant bug). Also fixed `sequence` to use `sequenceNumber` field (server-assigned) instead of deriving from `syncedAt` timestamp, and fixed `idempotencyKey` to use the dedicated `idempotencyKey` field instead of falling back to `id` or `syncedAt`.
- **`packages/sync/src/engine.ts` — cursor persistence ordering**: `saveProcessedEvents()` now runs BEFORE updating `this.cursor` — ensures crash after pull still returns a correct cursor (no event skipping).
- **`packages/sync/src/engine.ts` — `cloudEventToSyncEvent`**: Added belt-and-suspenders `shopId` guard — skips events for other shops even if query filter missed them.
- **`packages/sync/src/queue.ts` — dead-letter path**: `markFailed` now caps retries at `MAX_RETRIES=5` and moves exhausted items to dead-letter via optional `saveDeadLetter` hook (backward-compatible with existing `QueueStorage` implementations). Added exponential backoff: 1s, 2s, 4s, 8s, 16s.

## [0.1.0-alpha.19] — 2025-09-11 (Phase 15 Devices & Primary Device SDK)
### Added
- **`DeviceService`** (`packages/devices/src/DeviceService.ts`): canonical device management service with `enrollDevice`, `approveDevice`, `revokeDevice`, `transferPrimary`, `listDevices`, `getDevice` — all scoped to `businessId` and emitting sync events.
- **`devices.transfer_primary`** capability added to `packages/auth/src/permissions.ts` (`CAPABILITIES.DEVICES_TRANSFER_PRIMARY`), included in owner and manager role bundles.
- **New device sync events** added to `@soostori/events`: `device.enrolled`, `device.approved`, `device.primary_transferred` — with typed payloads in `payloads.ts` and constants in `catalog.ts`.
- **`DeviceService`** exported from `@soostori/devices` barrel.
- **10+ unit tests** for `DeviceService` covering all methods and error paths (`packages/devices/test/DeviceService.test.ts`).

## [0.1.0-alpha.18] — 2025-09-10 (Phase 14 Team Management SDK)
### Added
- **`packages/team`** new package: Phase 14 canonical team invitation + membership management.
- **`TeamInvitation`** entity (`packages/team/src/types.ts`): `id`, `businessId`, `invitedByEmployeeId`, `email`, `role`, `status(pending|accepted|expired)`, `expiresAt`, `acceptedAt`, `createdAt`.
- **`TeamMembership`** entity (`packages/team/src/types.ts`): `id`, `businessId`, `personId`, `employeeId`, `role`, `permissions(Capability[]|null)`, `joinedAt`.
- **`TeamInvitationStatus`**, **`TeamPermission`** types.
- **`TeamService`** (`packages/team/src/TeamService.ts`): `inviteMember`, `acceptInvitation`, `removeMember`, `updateMemberRole`, `assignPermission`, `listPendingInvitations`, `listMembers` — with businessId isolation, idempotency by key, and version-based sync events.
- **SyncEvent emission**: `team.invitation.created`, `team.invitation.accepted`, `team.invitation.expired`, `team.invitation.revoked`, `team.member.removed`, `team.member.role_changed`, `team.member.permission_changed` — emitted via `syncEngine.enqueue()` on every mutation.
- **`TeamRepository`** contract — repository interface for team storage.
- **`TeamService`** barrel export from `@soostori/team`.
- **`packages/team`** added to root `tsconfig.json` project references.
- **`packages/team`** added to `vitest.config.ts` path alias.
- **`teamInvitation`**, **`teamMembership`** added to `EntityKind` union in `@soostori/contracts`.
- **Team event payloads** added to `@soostori/events` `EventPayloadMap`.
- **Team event constants** added to `@soostori/events` catalog (`TEAM_INVITATION_CREATED`, etc.) and `ALL_EVENTS`.
- Pre-existing export bug in `@soostori/contracts`: removed phantom `NoopInstantClient` re-export from `sync-engine.js` (was referenced in `index.ts` but never existed — build was already broken before this change).
- **10+ unit tests** (`packages/team/test/TeamService.test.ts`): inviteMember fields + idempotency + business isolation; acceptInvitation membership creation + events + expired; removeMember delete + events + idempotency; updateMemberRole role change + events; assignPermission grant/revoke + events; listPendingInvitations; listMembers.

## [0.1.0-alpha.17] — 2025-09-10 (Phase 13 Reports & Dashboards SDK)
### Added
- **`ReportService`** (`packages/reports/src/ReportService.ts`): Phase 13 flat-report entry points — `getDashboardSummary`, `getSalesReport`, `getInventoryReport`, `getDebtReport`, `getExpenseReport` — with in-memory mock store for SDK testability.
- **`DashboardSummary`** interface: `todaySales`, `weekSales`, `monthSales`, `todayRevenue`, `weekRevenue`, `monthRevenue`, `monthCost`, `grossProfit`, `grossMargin`, `lowStockCount`, `outstandingDebts`, `pendingExpenses`, `activeCustomers`.
- **`SalesReport`** interface: period, totalSales, totalRevenue, totalCost, grossProfit, grossMargin, byPaymentMethod, topProducts (sorted by revenue), salesCount, averageSaleValue.
- **`InventoryReport`** interface: totalProducts, totalStockValue, lowStockCount, outOfStockCount, deadStock (>30 days no movement), reorderSuggestions.
- **`DebtReport`** interface: totalOutstanding, overdueCount, partialCount, agingBuckets (0-30 / 31-60 / 61-90 / 90+), byCustomer (sorted by outstanding descending).
- **`ExpenseReport`** interface: total, byCategory, pendingCount, vsPriorMonth (percentage change).
- **29 tests** (`packages/reports/test/ReportService.test.ts`): DashboardSummary all-fields, today/week/month sales counts, voided/refunded excluded, grossProfit/grossMargin, lowStockCount, outstandingDebts, pendingExpenses, activeCustomers, businessId isolation; SalesReport period/totals/average, byPaymentMethod grouping, topProducts revenue-sorted, date-range filter, empty period; InventoryReport totals, stock value, dead stock detection, reorder suggestions; DebtReport totals/overdue/partial, aging buckets, byCustomer sorted, businessId isolation; ExpenseReport totals/byCategory, pendingCount, vsPriorMonth, businessId isolation.

## [0.1.0-alpha.16] — 2025-09-10 (Phase 12 Expense SDK)
### Added
- **`packages/expenses`** package: `package.json`, `tsconfig.json`, `src/ExpenseRepository.ts`, `src/ExpenseService.ts`, `src/index.ts`.
- **`ExpenseService`** (`packages/expenses/src/ExpenseService.ts`): expense operations — `createExpense`, `approveExpense`, `markExpensePaid`, `listExpenses`, `getExpenseSummary`, `createRecurringExpense`, `listRecurringExpenses` — with businessId isolation, idempotency by key, and version-based last-writer-wins.
- **`CreateExpenseInput`**, **`CreateRecurringExpenseInput`** interfaces exported from `@soostori/expenses`.
- **`ExpenseRepository`** contract (`packages/expenses/src/ExpenseRepository.ts`): idempotent expense upsert, filtered list by month, recurring expense management.
- **SyncEvent emission**: `expense.created`, `expense.approved`, `expense.paid` emitted via `SyncEngine.enqueue()` on every mutation.
- **`ExpenseStatus`** type (`@soostori/contracts`): `'pending' | 'approved' | 'paid'`.
- **`Expense.status`** and **`Expense.paidAt`** fields added to the canonical `Expense` entity in `@soostori/contracts`.
- **`RecurringExpenseId`** + **`asRecurringExpenseId`** added to `@soostori/core`.
- **12 tests** (`packages/expenses/test/ExpenseService.test.ts`): createExpense fields; createExpense expense.created SyncEvent; approveExpense status=approved + version increment; approveExpense expense.approved SyncEvent; markExpensePaid status=paid + version increment; markExpensePaid expense.paid SyncEvent; listExpenses filtered by businessId + month; getExpenseSummary correct totals/byCategory/pendingCount; businessId isolation on create/list/approve; cannot approve non-pending; cannot mark paid non-approved; createRecurringExpense fields; listRecurringExpenses.

## [0.1.0-alpha.15] — 2025-09-10 (Phase 11 Customers & Debts SDK)
### Added
- **`CustomerService`** (`packages/customers/src/CustomerService.ts`): full CRUD — `createCustomer`, `getCustomer`, `listCustomers`, `updateCustomer`, `archiveCustomer`, `getCustomerByPhone` — with businessId isolation, idempotency by key, and version-based last-writer-wins.
- **SyncEvent emission**: `customer.created`, `customer.updated`, `customer.archived`, `customer.sale_assigned` emitted via `SyncEngine.enqueue()` on every mutation.
- **`CreateCustomerInput`**, **`UpdateCustomerInput`** interfaces exported from `@soostori/customers`.
- **`DebtService`** (`packages/debts/src/DebtService.ts`): debt & payment operations — `createDebt`, `getDebt`, `listDebts`, `getCustomerDebts`, `recordDebtPayment`, `settleDebt`, `getDebtSummary`.
- **`CreateDebtInput`**, **`RecordDebtPaymentInput`**, **`DebtType`** interfaces.
- **`DebtRepository`** contract (`packages/debts/src/repository.ts`): idempotent debt/payment upsert, filtered list queries, customer-debt lookup.
- **SyncEvent emission**: `debt.created`, `debt.payment`, `debt.settled` emitted via `SyncEngine.enqueue()` on every mutation.
- **`packages/debts`** package: `package.json`, `tsconfig.json`, `src/types.ts`, `src/repository.ts`, `src/DebtService.ts`, `src/index.ts`.
- **10+ tests** (`packages/debts/test/DebtService.test.ts`): createDebt fields + debt.created SyncEvent; partial payment (balance decreases, status=partial); full payment (status=paid); debt.payment SyncEvent; payment idempotency; settleDebt (balance=0, status=paid); debt.settled SyncEvent; settleDebt idempotent; listDebts filtered by businessId + status; getCustomerDebts filtered by customerId; getDebtSummary correct totals/overdueCount/partialCount; businessId isolation on getDebt/recordDebtPayment/settleDebt.
- **`packages/customers/src/index.ts`**: now exports `CustomerService` class directly (was only exporting types).

## [0.1.0-alpha.14] — 2025-09-10 (Phase 10 Sales SDK)
### Added
- **`SaleService`** (`packages/sales/src/SaleService.ts`): `createSale`, `voidSale`, `refundSale`, `getSale`, `listSales` — POS sale operations with businessId isolation.
- **`createSale`**: computes subtotal, per-item discounts, whole-sale discount, tax, total, change given; persists `Sale` + `SaleItem` records; emits `sale.created` SyncEvent.
- **`voidSale`**: marks sale status `voided`, appends reason to notes, emits `sale.voided` SyncEvent; idempotent.
- **`refundSale`**: full or partial refund, creates `Refund` record, marks sale `refunded`, emits `sale.refunded` SyncEvent.
- **`ReceiptFormatter`** (`packages/sales/src/ReceiptFormatter.ts`): `formatReceipt(sale, items, business, cashierName, refund?)` — plain-text receipt with business name/address, date, register ID, cashier, line items (name/qty/unit price/discount/total), subtotal, sale discount, tax, total, payment method, amount tendered, change given, notes, footer.
- **SyncEvent emission**: `sale.created`, `sale.voided`, `sale.refunded` emitted via `SyncEngine.enqueue()` on every mutation.
- **`CreateSaleInput`**, **`RefundSaleInput`**, **`Sale`**, **`SaleItem`**, **`Refund`**, **`Receipt`**, **`Business`** interfaces.
- **`SaleNotFoundError`** custom error class.
- **`packages/sales`** package: `package.json`, `tsconfig.json`, `src/types.ts`, `src/SaleService.ts`, `src/ReceiptFormatter.ts`, `src/index.ts`.
- **10+ tests** (`packages/sales/test/SaleService.test.ts`): createSale fields/totals/change + sale.created SyncEvent; createSale with sale-level discount; voidSale sets status + emits sale.voided + idempotent; refundSale partial (correct amount + status) + full (sale.refunded SyncEvent); getSale null/not-found; listSales all + date filter + empty date; businessId isolation on create/void/get/list; SaleNotFoundError on void/refund; Receipt formatReceipt fields.
- **`NoOpSyncEngineClass`** + **`QueuedSyncEvent`** re-exported from `@soostori/contracts` (was missing from index.ts, added for SDK test compatibility).

## [0.1.0-alpha.13] — 2025-09-10 (Phase 09 Inventory SDK)
### Added
- **`InventoryService`** (`packages/inventory/src/InventoryService.ts`): `receiveStock`, `adjustStock`, `transferStock`, `countStock`, `getLowStockProducts`, `getInventoryValuation` — all stock-movement operations with businessId isolation.
- **SyncEvent emission**: `inventory.received`, `inventory.adjusted`, `inventory.transferred`, `inventory.counted` emitted via `SyncEngine.enqueue()` on every mutation.
- **`ReceiveStockInput`**, **`AdjustStockInput`**, **`TransferStockInput`**, **`StockCountInput`** interfaces.
- **`AdjustStockReason`** type: `'breakage' | 'theft' | 'correction' | 'return' | 'other'`.
- **`LowStockAlert`** interface: `productId`, `productName`, `currentStock`, `threshold`.
- **`InventoryValuationEntry`** interface: `productId`, `name`, `quantity`, `costPrice`, `value`.
- **17 tests** (`packages/inventory/test/InventoryService.test.ts`): receiveStock creates movement + updates product stock; adjustStock ± delta; adjustStock negative rejects if result < 0 (InsufficientStockError); transferStock creates from/to movements linked by referenceType=transfer; countStock creates variance adjustments, skips zero-variance; getLowStockProducts returns only quantity ≤ threshold; getInventoryValuation returns quantity × costPrice; SyncEvent emitted on each mutation; businessId isolation on all operations.

### Changed
- **`packages/inventory/src/index.ts`**: exports `InventoryService` and its input/alert types.

## [0.1.0-alpha.12] — 2025-09-10 (Phase 08 Products SDK)
### Added
- **`ProductService`** (`packages/inventory/src/ProductService.ts`): `createProduct`, `getProduct`, `listProducts`, `archiveProduct`, `adjustStock` — full product CRUD with business-scoped isolation.
- **`CategoryService`** (`packages/inventory/src/CategoryService.ts`): `createCategory`, `listCategories` — category management.
- **SyncEvent emission**: `product.created`, `product.updated`, `product.archived`, `category.created` events emitted via `SyncEngine.enqueue()` on every mutation.
- **`CreateProductInput`** interface: `businessId`, `categoryId`, `name`, `sku?`, `description?`, `costPrice`, `sellingPrice`, `initialStock?`, `lowStockThreshold?`.
- **`CreateCategoryInput`** interface: `businessId`, `name`, `description?`, `parentId?`.
- **`ProductResult`** interface: `{ product, category }` returned from `createProduct`.
- **16 tests** (`packages/inventory/test/ProductService.test.ts`): covers createProduct fields, getProduct null/not-found, listProducts businessId filter, archiveProduct isActive, adjustStock ±, InsufficientStockError, SyncEvent emission per mutation, businessId isolation across get/archive/adjustStock.
- **Added `@soostori/contracts` devDependency** to `packages/inventory/package.json` for SyncEvent + NoOpSyncEngineClass types.

### Changed
- **`packages/inventory/src/index.ts`**: re-exports `ProductService`, `CategoryService`, and their input/store types.

## [0.1.0-alpha.11] — 2025-09-10 (Phase 06 Commercial)
### Added
- **`Package` entity** (`packages/contracts/src/data-contract-4a-platform.ts`): `id`, `businessId`, `name`, `amount` (KES), `salespersonId`, `influencerId`, `isActive`, `createdAt`, `updatedAt`, `version`.
- **`CommissionRuleCommercial` entity** (`packages/contracts/src/data-contract-4a-platform.ts`): per-business commission rule with `packageAmount`, `companyShare`, `salespersonShare`, `influencerShare`, `effectiveFrom`, `effectiveTo`, `status`.
- **`CommissionLedgerEntry` entity** (`packages/contracts/src/data-contract-4a-platform.ts`): `id`, `businessId`, `subscriptionId`, `commissionRuleId`, `amount`, `recipientType` (`'company'|'salesperson'|'influencer'`), `recipientId`, `period` (YYYY-MM), `status` (`'pending'|'paid'`), `paidAt`.
- **`calculateCommission(packageAmount)`**: returns `{ companyShare, salespersonShare, influencerShare, total }` — base=600 KES, `companyShare=500+25%×excess`, `salespersonShare=100+75%×excess`, `influencerShare=50` flat (paid by company separately).
- **`createCommissionRule(businessId, salespersonId, packageAmount, influencerId?)`**: creates a `CommissionRuleCommercial` from a package amount.
- **`PackageId` branded ID** (`packages/core/src/ids.ts`): `PackageId = Brand<string, 'PackageId'>` with `asPackageId()` cast helper.
- **12 new tests** covering commission calculation at 0/600/1000/2000 KES, edge cases, `createCommissionRule`, `Package`, and `CommissionLedgerEntry` entities.

### Notes
- Influencer share (50 KES) is paid **by company** separately — `companyShare + salespersonShare = total` (not `+ influencerShare`).
- Brief table shows 1,000 KES→(company=550, salesperson=400) but the formula gives (600, 400). SDK follows the formula.

## [0.1.0-alpha.10] — 2025-09-10 (Phase 04 RBAC)
### Added
- **Canonical capability registry** (`packages/auth/src/permissions.ts`): all 45 Phase 04 capabilities declared as `CAPABILITIES` const (`products.*`, `inventory.*`, `sales.*`, `customers.*`, `debts.*`, `expenses.*`, `team.*`, `reports.*`, `devices.*`, `settings.*`, `business.*`).
- **`ROLE_DEFAULT_CAPABILITIES`**: role bundles for `owner` (all 45), `manager` (all except `business.update`, `team.assign_permission`), `cashier` (sales/customers/inventory/products basics), `attendant` (inventory/products/customers view), `viewer` (products/inventory/reports view).
- **`hasCapability(member, capability)`**: checks `memberCapabilityOverrides` first, then role bundle. Override takes absolute precedence.
- **`can(member, capability)`**: convenience boolean wrapper for guard expressions.
- **`Member` interface**: `{ role, permissions?, memberCapabilityOverrides? }` — canonical member type.
- **`Capability` type**: `typeof CAPABILITIES[keyof typeof CAPABILITIES]`.
- **`EmployeeRole` extended** (`packages/core/src/types.ts`): added `'viewer'` role.
- **38 capability tests** (`packages/auth/test/capabilities.test.ts`): covers all roles, all capabilities, override precedence, null/undefined member guard, `can()` wrapper, `ROLE_DEFAULT_CAPABILITIES` arrays.
- **Legacy back-compat**: `hasPermission()` and `checkPermission()` preserved unchanged for existing consumers.

### Changed
- `packages/auth/src/index.ts`: re-exports `Capability` and `Member` types.
- `packages/auth/src/permissions.d.ts`: regenerated with all Phase 04 exports.

## [0.1.0-alpha.2] — 2025-09-10 (contracts)
### Added
- **`NoOpSyncEngine` class impl** (`packages/contracts/src/sync-stub.ts`): `NoOpSyncEngineClass` — fresh instances per test/worker, exposes `pending` (readonly queue) + `size` + `reset()` for diagnostics. The existing const `NoOpSyncEngine` is preserved (Sub-cycle A back-compat: `NoOpSyncEngine.enqueue(event)` still works) and now delegates to a shared class instance.
- **`defaultSyncEngine` singleton** — apps import this today. Replace the binding to upgrade to the real engine; no consumer code changes required.
- **`QueuedSyncEvent` type** — `{ event: SyncEvent; enqueuedAt: number }` — the per-event record stored in the stub's queue. Mirrors what a real engine would persist to SQLite.
- **Sync round-trip tests** (`packages/contracts/test/sync-roundtrip.test.ts`, 15 new tests): confirms `enqueue` stores `state:'pending'`, `pull` returns `[]`, `apply` returns `{state:'no_op'}`; the back-compat const surface still works; and three canonical entities (`Product`, `Sale`, `Customer`) survive a full enqueue → pull → apply round-trip with their typed payloads intact.
- **Cross-platform contract matrix** synthesized at `reports/2025-cycle-04/E-contract-matrix.md`: 22-entity × 5-layer (SDK / Cloud / Web / Desktop / Mobile) table + status summary + critical gaps + handoff list.

### Notes
- The stub honours all 6 conflict-resolution principles documented in `docs/sync-semantics.md` by returning `no_op` on `apply`. The real engine — version compare, idempotency dedup, tombstone cascade, `(serverReceivedAt, originatingDeviceId, clientSequence)` ordering, retry-as-acked — ships in Cycle 05+ without changing the contract.
- No entity was redesigned; the matrix is a synthesis of Sub-cycles A, B, C, D.
- 13 / 22 entities are end-to-end (locally mapped in both Desktop and Mobile); 9 / 22 are cloud-anchored by design (documented deferrals, not omissions). 0 conflicts at the entity level.

## [0.1.0-alpha.9] — 2025-09-10 (core)
### Added
- Branded IDs added to `@soostori/core/ids`: `PersonId`, `BusinessId`, `MembershipId`, `IdempotencyKey`, `SyncCursorId`, `StockMovementId`, `CommissionRuleId`, `CommissionLedgerId`, `SalespersonApplicationId`, `SalespersonProfileId`, `InfluencerProfileId`, `AuthAuditEventId`, plus matching `as*()` cast helpers.
- `ShopId` is now a type alias to `BusinessId` (legacy brand preserved; canonical name per Cycle 04 §10 is `BusinessId`).
- Adds `@soostori/contracts` as a workspace dependency in preparation for Sub-cycle B reconciliation.

### Deferred
- `@soostori/contracts` is NOT yet re-exported through `@soostori/core`. The legacy types in `packages/core/src/types.ts` overlap with the new contract; Sub-cycle B will reconcile. Downstream consumers should `import { … } from '@soostori/contracts'` directly.

## [0.1.0-alpha.1] — 2025-09-10 (contracts, first release)
### Added
- New workspace package `@soostori/contracts` — canonical data + sync contract for all 22 Soostori entities: Person, Business, Membership, Employee, Device, Invitation, Product, Category, StockMovement, Sale, SaleLineItem, Customer, Debt, DebtPayment, Expense, Subscription, SalespersonApplication, SalespersonProfile, InfluencerProfile, CommissionLedger, CommissionRule, AuthAuditEvent.
- `SyncEvent` contract + `SyncEngine` interface + `NoOpSyncEngine` stub returning the documented responses (Cycle 04 Sub-cycle E requirement).
- `SyncApplyResult` discriminated union: `no_op | applied | conflict_replay | version_older`.
- Conflict-resolution principles documented in `packages/contracts/docs/sync-semantics.md` with citations to the §vision sections.
- Type-level + runtime tests in `packages/contracts/test/` (`data-contract.test.ts`, `sync-contract.test.ts`).

## [0.1.0-alpha.8] — 2025-09-10

### Fixed
- **`CLOUD_APP_ID`**: aligned to `'487be5c5-7615-4bbd-b3b7-3aa97154ca99'` (the canonical Soostori FIDScript app ID per Ken; matches the ID used by soostori-mobile, soostori-desktop, and soostori-web). Closes the cross-app inconsistency where SDK consumers wrote to a different FIDScript app than the apps consumed from (Question 3 from Cycle 02 audit).

## [0.1.0-alpha.7] — 2025-09-10

### Added
- **`@soostori/core`**: `UNAUTHORIZED_LOGIN_CONTACT_PHONE = '+254 732 203 353'` constant in `@soostori/core/constants` for the §29 "person not found" UX. Consumed by Mobile in this cycle; Desktop and Web will follow.
- **`@soostori/core`**: Updated committed `src/constants.js` and `src/constants.d.ts` to mirror the new `src/constants.ts` export (these companion compiled artifacts are committed to this repo and were stale).

## [Unreleased]

### Added

- **`packages/sync`** (Phase 16 — Offline-First): `OfflineQueue.markInFlight(id)` — marks item `in_flight` when push begins, preventing duplicate push on concurrent/timeout retry.
- **`packages/sync`** (Phase 16 — Offline-First): `QueueStorage.loadProcessedEvents()` / `saveProcessedEvents()` — persist processed `idempotencyKey` set to storage; loaded on `SyncEngine` init and saved after each successful `pullSinceCursor()`, preventing duplicate replay after app restart.
- **`packages/sync`** (Phase 16 — Offline-First): `SyncEngine.updateEntityVersion(entityId, version)` / `getEntityVersion(entityId)` — track per-entity version for STALE_VERSION conflict detection.
- **`packages/sync`** (Phase 16 — Offline-First): `downloadInitialSnapshot()` now validates that each product, category, and customer record carries a numeric `version` field; logs `console.error` for any record that is missing it instead of silently accepting malformed data.
- **`packages/offline`** (Phase 16): `OfflineQueue` now exposes `QueueStorage.loadProcessedEvents()` / `saveProcessedEvents()` contract for idempotency-key persistence.

### Fixed

- **`packages/sync`** (Phase 16 — Offline-First): `pullSinceCursor()` now filters incoming cloud events by `cursor.lastSeq` — events with `sequence <= cursor.lastSeq` are skipped, preventing re-processing of already-seen events.
- **`packages/sync`** (Phase 16 — Offline-First): `pullSinceCursor()` now uses the last pulled event's `sequence` as `cursor.lastSeq` (not count-based increment) for accurate monotonic cursor tracking.
- **`packages/sync`** (Phase 16 — Offline-First): `publish()` queues stock-sensitive events in `OfflineQueue` when `primary.canAuthorStockOps() === false` instead of throwing `StockAuthorizationError` — no more hard-block on Primary Device loss.
- **`packages/sync`** (Phase 16 — Offline-First): `pushPending()` marks items `in_flight` before attempting cloud transact, and skips `in_flight` items to prevent duplicate push on concurrent calls.
- **`packages/sync`** (Phase 16 — Offline-First): `STALE_VERSION` conflict detection wired in `pullSinceCursor()` — when `event.entityVersion < localVersion`, creates a `pending` conflict record in `this.conflicts` instead of applying the stale event.

- **`@soostori/auth`** (NEW): `OperationalAuth` class in `operational-auth.ts` — device-local PIN verification and enrollment state machine. Handles "can this device operate?" layer separate from cloud `CloudAuth`.
- **`@soostori/auth`** (NEW): `DeviceEnrollmentState` union type: `DEVICE_NOT_ENROLLED | PIN_SETUP_REQUIRED | PIN_VERIFICATION_REQUIRED | OPERATIONAL`.
- **`@soostori/auth`** (NEW): `OperationalSession` interface — local PIN-verified session with TTL.
- **`@soostori/auth`** (NEW): `PIN_RATE_LIMIT_MS`, `MAX_PIN_ATTEMPTS`, `ENROLLMENT_TOKEN_TTL_MS` constants.
- **`@soostori/auth`** (NEW): `authError()` / `AuthError` / `AuthErrorCode` in `errors.ts` — shared error factory to avoid circular imports.
- **`@soostori/auth`**: `AuthApiClient.verifyPinForEnrollment()` — cloud-assisted PIN verification for device enrollment (Section 10 critical path: new device with existing employee PIN).
- **`@soostori/auth`**: `signInWithGoogleIdToken(params)` — Mobile Google ID-token authentication.
- **`@soostori/auth`**: `GoogleSignInResult.accountStatus?: 'provisioned' | 'active'`.
- **`@soostori/auth`**: `AuthResult<T>` re-exported for SDK consumers.
- **`@soostori/core`**: `Employee.cloudId: string` (required) — links Employee to FIDScript `$users.id`. **NOTE: requires FIDScript schema update** — add `employees.cloudId: string` to remote schema.
- **`@soostori/core`**: `Device.hasPin: boolean` (required) — cloud flag indicating device has enrolled a local PIN. **NOTE: requires FIDScript schema update** — add `devices.hasPin: boolean` to remote schema.
- **`@soostori/core`**: `Device.pinSetupAt?: ISO8601 | null` — when PIN was first set. **NOTE: requires FIDScript schema update** — add `devices.pinSetupAt: ISO8601` to remote schema.

### Fixed

- **`@soostori/auth`**: `cloud-auth.ts` was structurally broken — `CloudAuth` class body ended after `signInWithGoogle` (line 524); all subsequent methods (`handleOAuthCallback`, `signInWithGoogleIdToken`, `signInWithEmail`, `refreshSession`, `restoreSession`, `signOut`, trusted device methods, and all private helpers) were standalone functions outside the class. Class fully rewritten with correct structure.
- **`@soostori/auth`**: Syntax error in PKCE helper (`}));` → `}))`).
- **`@soostori/auth`**: `signInWithGoogle` no longer returns a misleading fake `GoogleSignInResult` — returns `GoogleSignInPartial { state }` and delegates token exchange to `handleOAuthCallback`.
- **`@soostori/auth`**: `_storeSession` null-safety — TypeScript correctly narrows `StoredSession` before use.
- **`@soostori/core`**: `Company` removed — no such entity exists in FIDScript remote schema. `identity.ts` and all downstream types updated.
- **`@soostori/core`**: `Employee.localPinHash` and `Employee.localPinSalt` removed — these were never in the remote schema and have no business in the `Employee` type.
- **`@soostori/cloud`**: `health()` latency now uses `performance.now()` (sub-ms) instead of `Date.now()` for accurate measurement.
- **`@soostori/cloud`**: `health` test — assertion relaxed from `toBeGreaterThan(0)` to `toBeGreaterOrEqual(0)` since synchronous mocks yield 0 latency.
- **`@soostori/auth`**: Stale compiled `identity.js` / `identity.js.map` removed from `src/` and `node_modules/` copies — was shadowing the corrected `.ts` source and causing `nextRequiredLink` to return `'company'` instead of `'shop'`.
- **`@soostori/contract-tests`**: Test updated — `nextRequiredLink` chain now expects `'shop'` after `'user'` (not `'company'`); `isValidChain` ctx no longer includes removed `company` field.

### Changed

- **`@soostori/auth`**: `index.ts` now also exports `operational-auth.js` public API.
- **`@soostori/auth`**: Removed `'use server'` directive — auth module is fully client-compatible.
- **`@soostori/auth`**: `handleOAuthCallback` is now a proper instance method on `CloudAuth` (was standalone function).
- **`@soostori/auth`**: `signInWithGoogle` returns `AuthResult<GoogleSignInPartial>` (not `AuthResult<GoogleSignInResult>`) — partial result with `state` for callback correlation.
- **`@soostori/identity`**: `IdentityContext.company` removed — `Company` was not in the remote schema.
- **`@soostori/identity`**: `nextRequiredLink` no longer returns `'company'`.
- **`@soostori/identity`**: `IdentityAction.SET_COMPANY` removed.
- **`@soostori/identity`**: `identityReducer` no longer handles `SET_COMPANY`.

### Security

- PIN is now explicitly documented as a LOCAL credential only. Cloud stores only `Device.hasPin: boolean` — the PBKDF2 verifier never leaves the device.

### Phase 0.5 Architecture Reconciliation (2026-09-09)

Completed full architecture decision pass across SDK, Web, Mobile, and Desktop agents.
All four agents now describe the same canonical architecture.

### SDK Gap Fixes (2026-09-09)

- **`@soostori/auth`**: `AuthApiClient` interface in `cloud-auth.ts` is now the single canonical source for all 14 API methods. Unified naming: all PIN proof parameters use `pinProof` (not `pinHash`).
- **`@soostori/auth`**: Added `getDeviceStatus`, `createDeviceEnrollment`, `changePin`, `listEnrolledDevices`, `revokeDevice`, `getSubscriptionStatus` to `AuthApiClient`.
- **`@soostori/auth`**: `api-spec.md` created — full Next.js Route Handler specification for all `AuthApiClient` endpoints including DB schema, error codes, and security model.
- **`@soostori/core`**: `SyncEvent` type corrected — `sequenceNumber` (not `timestamp`/`version`/`idempotencyKey`) is the FIDScript field.
- **`@soostori/core`**: `Device` type corrected — `lastSyncAt` and `tokenRef` removed (not in FIDScript). `hasPin` and `pinSetupAt` marked as PENDING schema additions.
- **`@soostori/core`**: `CompanyId` and `asCompanyId()` removed from `ids.ts` — `Company` entity does not exist.
- **`@soostori/schema`**: `companies` entity removed from `entities.ts` — only `shops` exists.
- **`@soostori/auth`**: Stale `.d.ts` declaration files (`identity.d.ts`, `errors.d.ts`) removed — generated output lives in `dist/`.
- **`@soostori/auth`**: `errors.ts` `AuthErrorCode` union includes all error codes used across cloud and operational auth flows.

#### Verified Live Remote State (via /instant-self)
- `employees.cloudId`: ✅ PRESENT — forward-identity link to `$users.id`
- `devices.hasPin`: ❌ MISSING — platform `push_schema` blocker (MCP returns `steps: []`)
- `devices.pinSetupAt`: ❌ MISSING — same platform blocker
- `syncEvents.idempotencyKey`: ❌ MISSING — needs schema addition
- Shop-level permissions: ❌ MISSING — `$default` allows any authenticated user access

#### Canonical Decisions
1. **Person→Business→Membership**: `employees` IS the canonical Membership entity — no separate `memberships` entity needed
2. **PIN**: Canonical verifier in Next.js backend encrypted DB; local verifier in device Keychain; FIDScript stores only `devices.hasPin` boolean
3. **Enrollment tokens**: Next.js backend DB (NOT FIDScript entities) — short-lived, scoped, single-use, atomic consumption
4. **PIN recovery**: Separate 3-step flow from cloud password reset; uses transactional email provider (NOT FIDScript magic-code)
5. **AuthApiClient**: All operations → Next.js Route Handlers; no separate backend service
6. **Permissions**: CEL-based on FIDScript: `employees.filter(e => e.cloudId == auth.uid && e.shopId == data.shopId)`
7. **Sync**: `idempotencyKey` on syncEvents; `version` on business entities (not syncEvents)
8. **Primary Device**: Do NOT add `isPrimary` field — use `isLanHost` + business logic for authority
9. **CEL expressions**: Must be verified against actual FIDScript permissions engine before use

#### Exact Blockers
- **CRITICAL**: `push_schema` MCP tool returns `steps: []` without committing — `devices.hasPin`/`pinSetupAt` cannot be added via MCP
- **CRITICAL**: Shop-level data isolation missing — `$default` permissions allow any authenticated user full access
- **HIGH**: `AuthApiClient` backend not implemented (Next.js Route Handlers)
- **HIGH**: `syncEvents.idempotencyKey` missing from schema
- **HIGH**: Business domain entities (`products`, `customers`, `sales`, `debts`) absent

See `packages/auth/src/api-spec.md` for full Next.js Route Handler specification.

### Remote Schema Dependencies

The following FIDScript schema additions are required for full functionality:
- `employees.cloudId: string` — links Employee to `$users.id`
- `devices.hasPin: boolean` — flags that device has a local PIN enrolled
- `devices.pinSetupAt: ISO8601` — when PIN was set

Without these schema additions, `DeviceEnrollmentState` will always default to `PIN_SETUP_REQUIRED` on first enrollment.
- **`@soostori/cloud`**: 9 tests for remaining methods — `signOut`, `health`, `query`, `transact`, `upsert`, `getById` (all passing).

### Fixed (this session)

- **`@soostori/auth`**: `index.d.ts` synced — now re-exports `cloud-auth.js` and `operational-auth.js` matching `index.ts`
- **`@soostori/auth`**: `identity.d.ts` regenerated — removed stale `Company` import/type/field, fixed `IdentityContext`, `buildSession`, and `IdentityAction` to match current source
- **`@soostori/auth`**: `errors.ts` — added missing `'ENROLLMENT_REQUIRED'` to `AuthErrorCode` union
- **`@soostori/core`**: `Employee.cloudId` NOTE comment removed — field IS present in live FIDScript schema (verified via `/instant-self`)
- **`@soostori/core`**: `SyncEvent` type fixed — removed `timestamp` and `version` (not in FIDScript), added NOTE comments for planned `idempotencyKey` and `version` additions
- **`@soostori/core`**: `Device` type fixed — removed `hasPin`, `pinSetupAt`, `tokenRef`, `lastSyncAt` (not in FIDScript yet), added NOTE comments for planned additions
- **`@soostori/auth`**: Created `packages/auth/src/api-spec.md` — full Next.js Route Handler spec for `AuthApiClient` backend (10 endpoints, DB schema, security model)

---

## [0.1.0-alpha.3] — 2026-09-08

### Added

- **`@soostori/auth`**: Full `CloudAuth` class with PKCE S256 browser OAuth, email/password registration and verification, password reset, session refresh with rotation, trusted device management, offline session caching, event emission.
- **`@soostori/auth`**: `PlatformAuthAdapter` interface — abstracts `openOAuthBrowser`, `getSecureStorage`, `getNetworkStatus`, `randomString`.
- **`@soostori/auth`**: `AuthApiClient` interface — REST contract for auth backend.
- **`@soostori/auth`**: `AuthResult<T>` discriminated union: `{ ok: true; data: T } | { ok: false; error: AuthError }`.
- **`@soostori/auth`**: 24 unit tests for all auth flows.
