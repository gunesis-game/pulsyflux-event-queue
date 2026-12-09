import assert from "node:assert/strict";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { TestSuite } from "../support/test-suite.ts";

/**
 * End to end against a running Worker (`wrangler dev` in CI, with its local Durable
 * Objects): create a channel, publish to it, and check that every connected
 * subscriber receives the event. Nothing is created in the Cloudflare account and
 * nothing needs cleaning up. Tests run in declaration order and share state.
 *
 * Env: E2E_BASE_URL, optional E2E_RUN_ID.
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
  #channelId = "";

  async createsAChannel(): Promise<void> {
    const res = await this.#post("/channels", { name: this.#name, schema: this.#schema });
    assert.equal(res.status, 201, await res.clone().text());
    const { channel_id } = await res.json();
    assert.equal(channel_id, `${this.#name}-${await new SchemaHasher(32).hash(this.#schema)}`);
    this.#channelId = channel_id;
  }

  async rejectsDataThatFailsTheSchema(): Promise<void> {
    const res = await this.#post("/publish", { channel_id: this.#channelId, data: { message: 42 } });
    assert.equal(res.status, 422);
  }

  async reachesNobodyBeforeAnyoneSubscribes(): Promise<void> {
    const res = await this.#publish("nobody");
    assert.equal(res.delivered, 0);
  }

  /** Two subscribers on two streams: one publish reaches both. */
  async everySubscriberReceivesTheEvent(): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const [a, b] = await Promise.all([this.#open(controller.signal), this.#open(controller.signal)]);
      const { id, delivered } = await this.#publish("hello e2e");
      assert.ok(delivered >= 2, `delivered to ${delivered}`);
      for (const stream of [a, b]) {
        const text = await stream.until(`id: ${id}`);
        const line = text.split("\n").find((l) => l.startsWith("data: ") && l.includes(id));
        assert.ok(line, `event ${id} not received; stream was:\n${text}`);
        const event = JSON.parse(line.slice("data: ".length));
        assert.equal(event.channel_id, this.#channelId);
        assert.deepEqual(event.data, { message: "hello e2e" });
      }
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  async #publish(message: string): Promise<{ id: string; delivered: number }> {
    const res = await this.#post("/publish", {
      channel_id: this.#channelId,
      schema: this.#schema, // used only if the Worker copy lacks it (428 flow)
      data: { message },
    });
    assert.equal(res.status, 200, await res.clone().text());
    return res.json();
  }

  #post(path: string, body: unknown): Promise<Response> {
    return fetch(`${this.#base}${path}`, { method: "POST", body: JSON.stringify(body) });
  }

  /**
   * Opens ONE connection of the channel's SSE stream and waits for `: connected`, after
   * which every publish reaches it. `until(marker)` reads on until the marker appears;
   * a stream that ends early fails the test.
   */
  async #open(signal: AbortSignal): Promise<{ until: (marker: string) => Promise<string> }> {
    const res = await fetch(`${this.#base}/subscribe?channel_id=${this.#channelId}`, { signal });
    assert.equal(res.status, 200);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const until = async (marker: string): Promise<string> => {
      try {
        while (!text.includes(marker)) {
          const { value, done } = await reader.read();
          if (done) assert.fail(`stream ended before ${marker}; stream was:\n${text}`);
          text += value;
        }
      } catch (err) {
        if (signal.aborted) assert.fail(`no ${marker} in time; stream was:\n${text}`);
        throw err;
      }
      return text;
    };
    await until(": connected");
    return { until };
  }

  #env(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} must be set`);
    return value;
  }
}

new ChannelLifecycleTest().register();
