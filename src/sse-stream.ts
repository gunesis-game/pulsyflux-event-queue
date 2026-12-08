/** A Server-Sent Events response body that events and comments are written to. */
export class SseStream {
  readonly #headers = {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "Access-Control-Allow-Origin": "*",
  };
  readonly #encoder = new TextEncoder();
  readonly #readable: ReadableStream<Uint8Array>;
  readonly #writer: WritableStreamDefaultWriter<Uint8Array>;

  constructor() {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    this.#readable = readable;
    this.#writer = writable.getWriter();
  }

  response(): Response {
    return new Response(this.#readable, { headers: this.#headers });
  }

  /** Tells EventSource how long to wait before reconnecting. */
  async retry(ms: number): Promise<void> {
    await this.#write(`retry: ${ms}\n\n`);
  }

  async comment(text: string): Promise<void> {
    await this.#write(`: ${text}\n\n`);
  }

  /** One event; each line of a multi-line payload gets its own `data:` line. */
  async event(id: string, data: string): Promise<void> {
    await this.#write(`id: ${id}\ndata: ${data.replace(/\r?\n/g, "\ndata: ")}\n\n`);
  }

  async close(): Promise<void> {
    await this.#writer.close().catch(() => {});
  }

  #write(text: string): Promise<void> {
    return this.#writer.write(this.#encoder.encode(text));
  }
}
