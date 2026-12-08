import assert from "node:assert/strict";
import type { ChannelNotifier } from "../../src/channel-notifier.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import { SubscribeHandler } from "../../src/subscribe-handler.ts";
import { SubscriptionFactory } from "../../src/subscription-factory.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class SubscribeHandlerTest extends TestSuite {
  #handler(f: Fixtures): SubscribeHandler {
    const client = f.client as unknown as QueueClient;
    const subscriptions = new SubscriptionFactory(client, f.notifier as unknown as ChannelNotifier, {
      maxSubrequests: 5, heartbeatMs: 10_000, batchSize: 10, visibilityTimeoutMs: 30_000, reconnectMs: 1_000,
    });
    return new SubscribeHandler(client, f.directory, f.parser, subscriptions);
  }

  #ctx(tasks: Promise<unknown>[]): ExecutionContext {
    return { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  }

  async streamsAnExistingChannel(): Promise<void> {
    const f = new Fixtures();
    const hash = await f.schemaHash();
    f.client.queues = [{ queue_id: "q1", queue_name: `ch-orders-${hash}` }];
    f.client.pulls = [[{ id: "m1", lease_id: "l1", body: '{"id":"e1"}' }]];
    const tasks: Promise<unknown>[] = [];
    const res = await this.#handler(f).handle(new Request(`http://t/subscribe?channel_id=orders-${hash}`), this.#ctx(tasks));
    assert.equal(res.headers.get("Content-Type"), "text/event-stream");
    const [text] = await Promise.all([res.text(), ...tasks]);
    assert.match(text as string, /id: e1\ndata: \{"id":"e1"\}/);
    assert.equal(f.client.callsTo("pullMessages")[0][0], "q1");
    assert.deepEqual(f.notifier.callsTo("listen").map(([channel]) => channel), [`orders-${hash}`]);
  }

  async rejectsAnInvalidChannelId(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(new Request("http://t/subscribe?channel_id=x"), this.#ctx([]));
    assert.equal(res.status, 422);
  }

  async returns404ForAnUnknownChannel(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(
      new Request(`http://t/subscribe?channel_id=orders-${"a".repeat(32)}`),
      this.#ctx([]),
    );
    assert.equal(res.status, 404);
  }
}

new SubscribeHandlerTest().register();
