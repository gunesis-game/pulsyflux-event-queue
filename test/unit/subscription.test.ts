import assert from "node:assert/strict";
import type { HubClient } from "../../src/hub-client.ts";
import { SseStream } from "../../src/sse-stream.ts";
import { Subscription } from "../../src/subscription.ts";
import { FakeHubClient } from "../support/fake-hub-client.ts";
import { TestSuite } from "../support/test-suite.ts";

class SubscriptionTest extends TestSuite {
  #subscribe(hub: FakeHubClient, signal: AbortSignal, heartbeatMs = 5): Subscription {
    return new Subscription(hub as unknown as HubClient, "orders-abc", new SseStream(), signal, heartbeatMs, 1_000);
  }

  async writesEveryEventInOrder(): Promise<void> {
    const hub = new FakeHubClient();
    const controller = new AbortController();
    const subscription = this.#subscribe(hub, controller.signal, 10_000);
    const run = subscription.run();
    const reader = subscription.response().body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = await this.#readFrom(reader, "", (t) => t.includes(": connected"));
    while (hub.subscribers.size === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    await hub.publish("orders-abc", "e1", '{"id":"e1","data":1}');
    await hub.publish("orders-abc", "e2", "two\nlines");
    text = await this.#readFrom(reader, text, (t) => t.includes("data: lines"));
    controller.abort();
    await run;
    assert.match(text, /^retry: 1000\n\n: connected\n\n/);
    assert.match(text, /id: e1\ndata: \{"id":"e1","data":1\}\n\nid: e2\ndata: two\ndata: lines\n\n/);
    const [[channelId, socket]] = hub.callsTo("join");
    assert.equal(channelId, "orders-abc");
    assert.deepEqual(hub.callsTo("leave"), [[socket]]);
  }

  async pingsWhileIdle(): Promise<void> {
    const hub = new FakeHubClient();
    const controller = new AbortController();
    const subscription = this.#subscribe(hub, controller.signal);
    const run = subscription.run();
    const reader = subscription.response().body!.pipeThrough(new TextDecoderStream()).getReader();
    await this.#readFrom(reader, "", (t) => (t.match(/: ping/g) ?? []).length >= 3);
    controller.abort();
    await run;
    assert.equal(hub.callsTo("join").length, 1); // pings cost nothing
  }

  async stopsWhenTheClientDisconnects(): Promise<void> {
    const hub = new FakeHubClient();
    const controller = new AbortController();
    controller.abort();
    const subscription = this.#subscribe(hub, controller.signal);
    await Promise.all([subscription.run(), subscription.response().text()]);
    assert.equal(hub.subscribers.size, 0);
  }

  async stopsWhenTheHubSocketCloses(): Promise<void> {
    const hub = new FakeHubClient();
    const subscription = this.#subscribe(hub, new AbortController().signal, 10_000);
    const body = subscription.response().text();
    const run = subscription.run();
    while (hub.subscribers.size === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    hub.dropAll();
    await Promise.all([run, body]); // the stream ends, so EventSource reconnects
    assert.equal(hub.callsTo("leave").length, 1);
  }

  async #readFrom(
    reader: ReadableStreamDefaultReader<string>,
    text: string,
    done: (text: string) => boolean,
  ): Promise<string> {
    while (!done(text)) {
      const { value, done: ended } = await reader.read();
      if (ended) break;
      text += value;
    }
    return text;
  }
}

new SubscriptionTest().register();
