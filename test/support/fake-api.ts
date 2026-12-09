/**
 * Stands in for the API library behind the generated ApiGateway: implements
 * ApiImplementation and, returning itself for every tag, all the tag APIs. Records each
 * call and answers what the test sets.
 */
export class FakeApi {
  readonly calls: { method: string; args: unknown[] }[] = [];
  /** What `authorize` answers: null lets requests through. */
  refusal: Response | null = null;
  /** What `readBody` answers when it isn't an object. */
  bodyRefusal: Response | null = null;
  /** What every operation answers, or throws. */
  answer: () => Response = () => Response.json({ ok: true });

  cors(): Record<string, string> {
    return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  }

  async authorize(request: Request): Promise<Response | null> {
    this.#record("authorize", request.url);
    return this.refusal;
  }

  async readBody(request: Request): Promise<Record<string, unknown> | Response> {
    this.#record("readBody");
    return this.bodyRefusal ?? JSON.parse(await request.text());
  }

  channels(env: unknown): this {
    this.#record("channels", env);
    return this;
  }

  messages(env: unknown): this {
    this.#record("messages", env);
    return this;
  }

  service(env: unknown): this {
    this.#record("service", env);
    return this;
  }

  createChannel(body: unknown, call: unknown): Response {
    return this.#operation("createChannel", body, call);
  }

  publish(body: unknown, call: unknown): Response {
    return this.#operation("publish", body, call);
  }

  subscribe(channelId: unknown, call: unknown): Response {
    return this.#operation("subscribe", channelId, call);
  }

  getLimits(call: unknown): Response {
    return this.#operation("getLimits", call);
  }

  methods(): string[] {
    return this.calls.map((c) => c.method);
  }

  #operation(method: string, ...args: unknown[]): Response {
    this.#record(method, ...args);
    return this.answer();
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }
}
