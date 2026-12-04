/**
 * The resume deduplication window — the ids a client has already applied.
 *
 * The stream re-offers a frame on purpose (a reconnect resumes from the
 * last position and the tail comes back), so a client must be able to
 * tell "already applied" from "new" by id alone.
 *
 * The window is bounded because it only has to cover one resume, not the
 * shop's history: an event older than the window is still refused by the
 * record's own version check when it is applied.
 */

const WINDOW_SIZE = 2000

export class SeenWindow {
  private readonly ids = new Set<string>()

  /** Whether this id was already delivered. */
  has(id: string): boolean {
    return this.ids.has(id)
  }

  /** Remember an id as delivered; the oldest ids are forgotten past the cap. */
  add(id: string): void {
    this.ids.add(id)
    if (this.ids.size > WINDOW_SIZE) this.ids.clear()
  }
}
