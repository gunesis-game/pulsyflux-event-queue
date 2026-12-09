import type { HubClient } from "./hub-client.ts";
import type { SseStream } from "./sse-stream.ts";

/**
 * One SSE stream on one channel. It joins the channel's hub over a socket and writes
 * every event the hub sends as an SSE event, in order. Every subscriber gets every
 * message published while it is connected; nothing is kept for later, so a message
 * published while a subscriber is away is not delivered to it.
 *
 * While nothing is published it only writes a `: ping` comment now and then, so
 * proxies keep the stream open; that costs nothing. Its first comment, `: connected`,
 * comes once it has joined: every publish after that reaches it. The stream ends when the
 * client leaves or the hub socket closes; EventSource then reconnects on its own.
 */
export class Subscription {
  readonly #hub: HubClient;
  readonly #channelId: string;
  readonly #stream: SseStream;
  readonly #signal: AbortSignal;
  readonly #heartbeatMs: number;
  readonly #reconnectMs: number;

  constructor(
    hub: HubClient,
    channelId: string,
    stream: SseStream,
    signal: AbortSignal,
    heartbeatMs: number,
    reconnectMs: number,
  ) {
    this.#hub = hub;
    this.#channelId = channelId;
    this.#stream = stream;
    this.#signal = signal;
    this.#heartbeatMs = heartbeatMs;
    this.#reconnectMs = reconnectMs;
  }

  response(): Response {
    return this.#stream.response();
  }

  async run(): Promise<void> {
    const lost = new AbortController(); // the hub socket closed or the client stopped reading
    const stop = AbortSignal.any([this.#signal, lost.signal]);
    let socket: WebSocket | null = null;
    let writes = Promise.resolve();
    try {
      await this.#stream.retry(this.#reconnectMs);
      socket = await this.#hub.join(
        this.#channelId,
        (id, event) => {
          writes = writes.then(() => this.#stream.event(id, event)).catch(() => lost.abort());
        },
        () => lost.abort(),
      );
      await this.#stream.comment("connected"); // from here on, every publish reaches this stream
      while (!stop.aborted) {
        await this.#pause(stop);
        if (!stop.aborted) await this.#stream.comment("ping").catch(() => lost.abort()); // the client is gone
      }
    } catch (err) {
      console.error("subscription ended", err);
    } finally {
      if (socket) this.#hub.leave(socket);
      await writes;
      await this.#stream.close();
    }
  }

  /** Waits one heartbeat, or until `stop` aborts. */
  #pause(stop: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        stop.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, this.#heartbeatMs);
      stop.addEventListener("abort", done, { once: true });
    });
  }
}
