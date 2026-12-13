/**
 * @soostori/contracts — public entry point.
 *
 * Canonical Soostori data + sync contract. See `./data-contract.ts` for the
 * 22 entity types and `./sync-contract.ts` for the SyncEvent / SyncEngine
 * surface (including `NoOpSyncEngine`).
 *
 * Cycle 05 additionally exports `SyncEngineClass` (real engine), `InstantClient`
 * interface, and `NoopInstantClient` (placeholder) from `./sync-engine.ts`.
 */

export * from './data-contract.js'
export * from './sync-contract.js'
export * from './file-types.js'
// The canonical SyncEvent constructor. Tests and callers import it from the
// package root; without this re-export the module resolves but the name does
// not, and every `createSyncEvent(...)` read as undefined.
export { createSyncEvent, type CreateSyncEventArgs } from './sync-event-factory.js'
export { SyncEngineClass, type InstantClient } from './sync-engine.js'
export { NoOpSyncEngineClass, NoOpSyncEngine, type QueuedSyncEvent } from './sync-stub.js'
