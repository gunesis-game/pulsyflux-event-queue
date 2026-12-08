import assert from "node:assert/strict";
import type { QueueClient } from "../../src/queue-client.ts";
import { SseStream } from "../../src/sse-stream.ts";
import { Subscription } from "../../src/subscription.ts";
import type { SubscriptionSettings } from "../../src/subscription-settings.ts";
import { FakeQueueClient } from "../support/fake-queue-client.ts";
import { TestSuite } from "../support/test-suite.ts";

class SubscriptionTest extends TestSuite {
  readonly #settings: SubscriptionSettings = {
    maxSubrequests: 6,
    idleWaitMs: 0,
    batchSize: 10,
    visibilityTimeoutMs: 30_000,
    reconnectMs: 1_000,
  };

  #subscribe(client: FakeQueueClient, signal = new AbortController().signal): Subscription {
    return new Subscription(client as unknown as QueueClient, "q1", new SseStream(), signal, this.#settings, 0);
  }

  async streamsPulledMessagesAndAcksThem(): Promise<void> {
    const client = new FakeQueueClient();
    client.pulls = [[
      { id: "m1", lease_id: "l1", body: JSON.stringify({ id: "e1", data: 1 }) },
      { id: "m2", lease_id: "l2", body: "plain" },
    ]];
    const subscription = this.#subscribe(client);
    const response = subscription.response();
    await Promise.all([subscription.run(), response.text().then((text) => {
      assert.match(text, /id: e1\ndata: \{"id":"e1","data":1\}\n\n/);
      assert.match(text, /id: m2\ndata: plain\n\n/);
    })]);
    assert.deepEqual(client.callsTo("ackMessages"), [["q1", ["l1", "l2"]]]);
  }

  async stopsWithinTheSubrequestBudget(): Promise<void> {
    const client = new FakeQueueClient();
    const subscription = this.#subscribe(client);
    const response = subscription.response();
    await Promise.all([subscription.run(), response.text()]);
    // 6 subrequests, 1 per idle pull, and the loop needs 2 left to continue.
    assert.equal(client.callsTo("pullMessages").length, 5);
  }

  async stopsWhenTheClientDisconnects(): Promise<void> {
    const client = new FakeQueueClient();
    const controller = new AbortController();
    controller.abort();
    const subscription = this.#subscribe(client, controller.signal);
    const response = subscription.response();
    await Promise.all([subscription.run(), response.text()]);
    assert.equal(client.callsTo("pullMessages").length, 0);
  }
}

new SubscriptionTest().register();
