import assert from "node:assert/strict";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { FakeAccess } from "../support/fake-access.ts";
import { TestSuite } from "../support/test-suite.ts";

/**
 * End to end against a running Worker (`wrangler dev` in CI, with its local Durable
 * Objects): create a channel, publish to it, and check that every connected
 * subscriber receives the event. Nothing is created in the Cloudflare account and
 * nothing needs cleaning up. Tests run in declaration order and share state.
 *
 * Cloudflare Access is played by a FakeAccess serving its keys on 127.0.0.1:8788; the
 * Worker must be started with ACCESS_TEAM_DOMAIN=http://127.0.0.1:8788 and
 * ACCESS_AUD=e2e (`.dev.vars`). Every request carries a token it signed.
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
  // A fresh key id per run, so a Worker copy still holding an earlier run's key fetches the new one.
  readonly #access = new FakeAccess("http://127.0.0.1:8788", `e2e-${Date.now()}`, "e2e");
  #channelId = "";
  #token = "";

  async refusesRequestsWithoutAnAccessToken(): Promise<void> {
    await this.#access.listen(8788);
    this.#token = await this.#access.token();
    const res = await fetch(`${this.#base}/limits`);
    assert.equal(res.status, 401);
  }

  async refusesATokenWithoutAnEmail(): Promise<void> {
    const service = await this.#access.token({ email: undefined, common_name: "client.access", sub: "" });
    const res = await fetch(`${this.#base}/limits`, { headers: { "Cf-Access-Jwt-Assertion": service } });
    assert.equal(res.status, 403);
  }

  /**
   * The API reference is static assets, all under /docs (public in production): served
   * before the Worker runs, with everything its page loads, and no token.
   */
  async servesTheApiReference(): Promise<void> {
    const page = await fetch(`${this.#base}/docs/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    const loads = [...html.matchAll(/(?:src|href)="(\/[^"]*)"/g)].map((m) => m[1]).filter((url) => url !== "/");
    assert.ok(loads.length >= 4, html);
    for (const url of loads) {
      assert.match(url, /^\/docs\//, `${url} is outside the public /docs`);
      assert.equal((await fetch(`${this.#base}${url}`)).status, 200, url);
    }
    const spec = await fetch(`${this.#base}/docs/openapi.json`);
    assert.equal(spec.status, 200);
    assert.equal((await spec.json()).openapi, "3.0.3");
  }

  async createsAChannel(): Promise<void> {
    const res = await this.#post("/channels", { name: this.#name, schema: this.#schema });
    assert.equal(res.status, 201, await res.clone().text());
    const { channel_id } = await res.json();
    assert.equal(channel_id, `${this.#name}-${await new SchemaHasher(32).hash(this.#schema)}`);
    this.#channelId = channel_id;
  }

  /** The spec's checks run in the generated layer, before the service. */
  async refusesARequestThatBreaksTheSpec(): Promise<void> {
    const res = await this.#post("/channels", { name: "Not_Valid", schema: this.#schema });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /^name: /);
    const plain = await fetch(`${this.#base}/channels`, { method: "POST", body: "{}", headers: this.#headers() });
    assert.equal(plain.status, 415);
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
      data: { message },
    });
    assert.equal(res.status, 200, await res.clone().text());
    return res.json();
  }

  #post(path: string, body: unknown): Promise<Response> {
    return fetch(`${this.#base}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { ...this.#headers(), "Content-Type": "application/json" },
    });
  }

  /**
   * Opens ONE connection of the channel's SSE stream and waits for `: connected`, after
   * which every publish reaches it. `until(marker)` reads on until the marker appears;
   * a stream that ends early fails the test.
   */
  async #open(signal: AbortSignal): Promise<{ until: (marker: string) => Promise<string> }> {
    const res = await fetch(`${this.#base}/subscribe?channel_id=${this.#channelId}`, { signal, headers: this.#headers() });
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

  #headers(): Record<string, string> {
    return { "Cf-Access-Jwt-Assertion": this.#token };
  }

  #env(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} must be set`);
    return value;
  }
}

new ChannelLifecycleTest().register();
