import assert from "node:assert/strict";
import type { ChannelNotifier } from "../../src/channel-notifier.ts";
import { Doorbell } from "../../src/doorbell.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import { SseStream } from "../../src/sse-stream.ts";
import { Subscription } from "../../src/subscription.ts";
import type { SubscriptionSettings } from "../../src/subscription-settings.ts";
import { FakeChannelNotifier } from "../support/fake-channel-notifier.ts";
import { FakeQueueClient } from "../support/fake-queue-client.ts";
import { TestSuite } from "../support/test-suite.ts";

class SubscriptionTest extends TestSuite {
  readonly #settings: SubscriptionSettings = {
    maxSubrequests: 45,
    heartbeatMs: 5,
    batchSize: 10,
    visibilityTimeoutMs: 30_000,
    reconnectMs: 1_000,
  };

  #subscribe(
    client: FakeQueueClient,
    notifier: FakeChannelNotifier,
    signal: AbortSignal,
    settings = this.#settings,
  ): Subscription {
    return new Subscription(
      client as unknown as QueueClient, notifier as unknown as ChannelNotifier, "orders-abc", "q1",
      new SseStream(), new Doorbell(), signal, settings, 0,
    );
  }

  async deliversWhatWasQueuedBeforeItListened(): Promise<void> {
    const client = new FakeQueueClient();
    const notifier = new FakeChannelNotifier();
    const controller = new AbortController();
    client.pulls = [[
      { id: "m1", lease_id: "l1", body: JSON.stringify({ id: "e1", data: 1 }) },
      { id: "m2", lease_id: "l2", body: "plain" },
    ]];
    const subscription = this.#subscribe(client, notifier, controller.signal);
    const run = subscription.run();
    const text = await this.#readUntil(subscription.response(), (t) => t.includes("data: plain"));
    controller.abort();
    await run;
    assert.match(text, /id: e1\ndata: \{"id":"e1","data":1\}\n\n/);
    assert.match(text, /id: m2\ndata: plain\n\n/);
    assert.deepEqual(client.callsTo("ackMessages"), [["q1", ["l1", "l2"]]]);
    assert.equal(client.callsTo("pullMessages").length, 1); // a short batch means the queue is drained
  }

  async pullsOnlyWhenTheNotifierRings(): Promise<void> {
    const client = new FakeQueueClient();
    const notifier = new FakeChannelNotifier();
    const controller = new AbortController();
    const subscription = this.#subscribe(client, notifier, controller.signal);
    const run = subscription.run();
    const reader = subscription.response().body!.pipeThrough(new TextDecoderStream()).getReader();

    let text = await this.#readFrom(reader, "", (t) => (t.match(/: ping/g) ?? []).length >= 3);
    assert.match(text, /: empty/); // the pull on connect found nothing
    assert.equal(client.callsTo("pullMessages").length, 1); // and heartbeats pulled nothing

    client.pulls = [[{ id: "m1", lease_id: "l1", body: '{"id":"e1"}' }]];
    await notifier.ring("orders-abc");
    text = await this.#readFrom(reader, text, (t) => t.includes("id: e1"));
    assert.equal(client.callsTo("pullMessages").length, 2);

    controller.abort();
    await run;
    const [[channelId, socket]] = notifier.callsTo("listen");
    assert.equal(channelId, "orders-abc");
    assert.deepEqual(notifier.callsTo("leave"), [[socket]]);
  }

  async stopsWithinTheSubrequestBudget(): Promise<void> {
    const client = new FakeQueueClient();
    const notifier = new FakeChannelNotifier();
    const subscription = this.#subscribe(client, notifier, new AbortController().signal, {
      ...this.#settings,
      maxSubrequests: 6,
    });
    const ringer = setInterval(() => notifier.ring("orders-abc"), 1);
    await Promise.all([subscription.run(), subscription.response().text()]);
    clearInterval(ringer);
    // 6 subrequests: 2 to listen (socket and a possible schema lookup), and a pull needs 2 left to start.
    assert.equal(client.callsTo("pullMessages").length, 3);
    assert.equal(notifier.callsTo("leave").length, 1);
  }

  async stopsWhenTheClientDisconnects(): Promise<void> {
    const client = new FakeQueueClient();
    const notifier = new FakeChannelNotifier();
    const controller = new AbortController();
    controller.abort();
    const subscription = this.#subscribe(client, notifier, controller.signal);
    await Promise.all([subscription.run(), subscription.response().text()]);
    assert.equal(client.callsTo("pullMessages").length, 0);
    assert.equal(notifier.listeners.size, 0);
  }

  async stopsWhenTheNotifierSocketCloses(): Promise<void> {
    const client = new FakeQueueClient();
    const notifier = new FakeChannelNotifier();
    const subscription = this.#subscribe(client, notifier, new AbortController().signal, {
      ...this.#settings,
      heartbeatMs: 10_000,
    });
    const body = subscription.response().text();
    const run = subscription.run();
    while (notifier.listeners.size === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    notifier.dropAll();
    await Promise.all([run, body]); // the stream ends, so EventSource reconnects
    assert.equal(notifier.callsTo("leave").length, 1);
  }

  async #readUntil(response: Response, done: (text: string) => boolean): Promise<string> {
    return this.#readFrom(response.body!.pipeThrough(new TextDecoderStream()).getReader(), "", done);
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
