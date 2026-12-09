import assert from "node:assert/strict";
import { QueueClient } from "../../src/queue-client.ts";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { TestSuite } from "../support/test-suite.ts";

/**
 * End to end against a running Worker (`wrangler dev` in CI) and the real Cloudflare
 * Queues API: create a throwaway channel, publish to it, receive the event over SSE,
 * get rung for an event published while listening, then delete the channel's queue. Tests run in declaration order and share state.
 *
 * Env: E2E_BASE_URL, ACCOUNT_ID, QUEUES_API_TOKEN, optional E2E_RUN_ID.
 */
class ChannelLifecycleTest extends TestSuite {
  readonly #base = this.#env("E2E_BASE_URL");
  readonly #name = `e2e-${(process.env.E2E_RUN_ID ?? String(Date.now())).slice(-12)}`;
  readonly #schema = {
    type: "object",
    required: ["message"],
    properties: { message: { type: "string", maxLength: 20 } },
    additionalProperties: false,
  };
  readonly #client = new QueueClient(
    "https://api.cloudflare.com/client/v4",
    this.#env("ACCOUNT_ID"),
    this.#env("QUEUES_API_TOKEN"),
    500,
  );
  #channelId = "";
  #eventId = "";

  async createsAChannel(): Promise<void> {
    const res = await this.#post("/channels", { name: this.#name, schema: this.#schema });
    assert.equal(res.status, 201, await res.clone().text());
    const { channel_id } = await res.json();
    assert.equal(channel_id, `${this.#name}-${await new SchemaHasher(32).hash(this.#schema)}`);
    this.#channelId = channel_id;
  }

  async refusesADuplicateChannelName(): Promise<void> {
    const res = await this.#post("/channels", { name: this.#name, schema: { type: "string" } });
    assert.equal(res.status, 409);
  }

  async rejectsDataThatFailsTheSchema(): Promise<void> {
    const res = await this.#post("/publish", { channel_id: this.#channelId, data: { message: 42 } });
    assert.equal(res.status, 422);
  }

  async publishesAnEvent(): Promise<void> {
    const res = await this.#post("/publish", {
      channel_id: this.#channelId,
      schema: this.#schema, // used only if the Worker copy lacks it (428 flow)
      data: { message: "hello e2e" },
    });
    assert.equal(res.status, 202, await res.clone().text());
    this.#eventId = (await res.json()).id;
  }

  async subscriberReceivesTheEvent(): Promise<void> {
    const text = await this.#readStreamUntil(() => `id: ${this.#eventId}`, 45_000);
    const line = text.split("\n").find((l) => l.startsWith("data: ") && l.includes(this.#eventId));
    assert.ok(line, `event ${this.#eventId} not received; stream was:\n${text}`);
    const event = JSON.parse(line.slice("data: ".length));
    assert.equal(event.channel_id, this.#channelId);
    assert.deepEqual(event.data, { message: "hello e2e" });
  }

  /** The queue is drained (": empty"), so this event can only arrive by a ring over the Notifier socket. */
  async subscriberIsRungByALaterPublish(): Promise<void> {
    let laterId = "";
    const text = await this.#readStreamUntil(() => (laterId ? `id: ${laterId}` : "\u0000"), 45_000, async (t) => {
      if (laterId || !t.includes(": empty")) return;
      const res = await this.#post("/publish", { channel_id: this.#channelId, data: { message: "rung" } });
      assert.equal(res.status, 202, await res.clone().text());
      laterId = (await res.json()).id;
    });
    assert.ok(text.includes(`id: ${laterId}`));
  }

  /** Runs last; deletes the channel's queue even if earlier tests failed. */
  async removesTheTestQueue(): Promise<void> {
    const queue = (await this.#client.listQueues()).find((q) => q.queue_name.startsWith(`ch-${this.#name}-`));
    if (queue) await this.#client.deleteQueue(queue.queue_id);
  }

  #post(path: string, body: unknown): Promise<Response> {
    return fetch(`${this.#base}${path}`, { method: "POST", body: JSON.stringify(body) });
  }

  /**
   * Reads ONE connection of the channel's SSE stream until `marker()` appears, calling
   * `onText` with the text so far after each chunk. It does not reconnect: a stream
   * that ends early (a server error closes it) fails the test, as does running out of
   * time.
   */
  async #readStreamUntil(
    marker: () => string,
    timeoutMs: number,
    onText: (text: string) => Promise<void> = async () => {},
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let text = "";
    try {
      const res = await fetch(`${this.#base}/subscribe?channel_id=${this.#channelId}`, { signal: controller.signal });
      assert.equal(res.status, 200);
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      while (!text.includes(marker())) {
        const { value, done } = await reader.read();
        if (done) assert.fail(`stream ended before ${marker()}; stream was:\n${text}`);
        text += value;
        await onText(text);
      }
      await reader.cancel().catch(() => {});
    } catch (err) {
      if (controller.signal.aborted) assert.fail(`no ${marker()} within ${timeoutMs} ms; stream was:\n${text}`);
      throw err;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
    return text;
  }

  #env(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} must be set`);
    return value;
  }
}

new ChannelLifecycleTest().register();
