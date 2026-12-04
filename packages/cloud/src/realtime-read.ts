/**
 * Read one Server-Sent Events response body to its end, handing complete
 * frames to `onFrames` as they arrive.
 *
 * Split out of the stream client so the reading is testable with a plain
 * `Response`, and so the reader is always released: a `disconnect()` that
 * aborts the fetch must not leave the body locked.
 */

import { SseFrameParser, type SseFrame } from './realtime-sse-frames.js'

export async function readSseStream(
  res: Response,
  onFrames: (frames: SseFrame[]) => void,
): Promise<void> {
  if (!res.body) return
  const parser = new SseFrameParser()
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done || !value) break
      onFrames(parser.push(decoder.decode(value, { stream: true })))
    }
    const last = parser.flush()
    if (last) onFrames([last])
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // already released by the abort
    }
  }
}
