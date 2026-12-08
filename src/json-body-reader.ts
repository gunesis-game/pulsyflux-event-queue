/** Reads a request body that must be a JSON object within a size limit. */
export class JsonBodyReader {
  readonly #maxBytes: number;

  constructor(maxBytes: number) {
    this.#maxBytes = maxBytes;
  }

  /** The parsed object, or the error response to send back. */
  async read(req: Request): Promise<Record<string, unknown> | Response> {
    const text = await req.text();
    if (new TextEncoder().encode(text).byteLength > this.#maxBytes) {
      return Response.json({ error: `body over ${this.#maxBytes} bytes` }, { status: 413 });
    }
    try {
      const body = JSON.parse(text);
      if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
    } catch {
      // fall through
    }
    return Response.json({ error: "body must be a JSON object" }, { status: 400 });
  }
}
