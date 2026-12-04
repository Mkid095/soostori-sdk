/**
 * Server-Sent Events framing — the line rules the live stream uses.
 *
 * Split out of the transports so both the fetch reader (desktop main) and
 * anything else that reads a stream frame events the same way, and so the
 * awkward parts are testable without a socket: a line break that arrives
 * cut in half across two chunks, multi-line `data:`, CRLF, and the
 * keepalive comment line that must carry no state.
 *
 * This is the subset of the WHATWG event-stream rules the Soostori stream
 * uses: `event:`, `data:`, `id:` and `:` comments; unknown fields ignored.
 */

/** One complete frame: everything accumulated up to a blank line. */
export interface SseFrame {
  /** The `event:` name; 'message' when the frame did not set one. */
  event: string
  /** The `data:` lines joined with newlines. */
  data: string
  /** The `id:` line, when the frame carried one. */
  id: string | null
}

/** Incremental frame parser: feed it text as it arrives, take frames out. */
export class SseFrameParser {
  private buffer = ''
  private event = 'message'
  private data = ''
  private id: string | null = null

  /** Feed the next decoded chunk; returns every frame it completed. */
  push(text: string): SseFrame[] {
    this.buffer += text
    const frames: SseFrame[] = []
    for (;;) {
      const end = this.lineEnd()
      if (end === null) break
      const frame = this.line(this.buffer.slice(0, end.at))
      this.buffer = this.buffer.slice(end.at + end.width)
      if (frame) frames.push(frame)
    }
    return frames
  }

  /**
   * End of stream: hand back a frame whose data arrived without the
   * closing blank line, if there is one.
   */
  flush(): SseFrame | null {
    const rest = this.buffer
    this.buffer = ''
    let frame = rest === '' ? null : this.line(rest.replace(/\r$/, ''))
    if (!frame) frame = this.line('')
    return frame
  }

  /**
   * Where the next line ends: `{ at, width }`, or null when the buffer
   * holds no complete line. A `\r` as the very last character is left
   * alone — it may be the first half of a CRLF that has not arrived yet.
   */
  private lineEnd(): { at: number; width: number } | null {
    const lf = this.buffer.indexOf('\n')
    const cr = this.buffer.indexOf('\r')
    if (lf !== -1 && (cr === -1 || lf < cr)) return { at: lf, width: 1 }
    if (cr === -1) return null
    if (cr === this.buffer.length - 1) return null
    return { at: cr, width: this.buffer[cr + 1] === '\n' ? 2 : 1 }
  }

  /** Apply one line to the frame being accumulated. */
  private line(line: string): SseFrame | null {
    if (line === '') {
      const frame = this.data === '' ? null : { event: this.event, data: this.data, id: this.id }
      this.event = 'message'
      this.data = ''
      this.id = null
      return frame
    }
    if (line.startsWith(':')) return null // keepalive comment: no state
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '')
    if (field === 'event') this.event = value
    else if (field === 'data') this.data = this.data ? `${this.data}\n${value}` : value
    else if (field === 'id') this.id = value
    return null
  }
}
