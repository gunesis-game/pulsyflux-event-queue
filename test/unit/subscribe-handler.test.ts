import assert from "node:assert/strict";
import type { HubClient } from "../../src/hub-client.ts";
import { SubscribeHandler } from "../../src/subscribe-handler.ts";
import { SubscriptionFactory } from "../../src/subscription-factory.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class SubscribeHandlerTest extends TestSuite {
  #handler(f: Fixtures): SubscribeHandler {
    return new SubscribeHandler(f.parser, new SubscriptionFactory(f.hub as unknown as HubClient, 10_000, 1_000));
  }

  async streamsTheChannelsEvents(): Promise<void> {
    const f = new Fixtures();
    const channelId = `orders-${await f.schemaHash()}`;
    const tasks: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const res = this.#handler(f).subscribe(channelId, { request: new Request(`http://t/subscribe?channel_id=${channelId}`), ctx });
    assert.equal(res.headers.get("Content-Type"), "text/event-stream");
    const body = res.text(); // read while it streams: a write waits for its reader
    while (f.hub.subscribers.size === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    await f.hub.publish(channelId, "e1", '{"id":"e1"}');
    f.hub.dropAll();
    const [text] = await Promise.all([body, ...tasks]);
    assert.match(text as string, /id: e1\ndata: \{"id":"e1"\}/);
    assert.deepEqual(f.hub.callsTo("join").map(([channel]) => channel), [channelId]);
  }

  async rejectsAnInvalidChannelId(): Promise<void> {
    const f = new Fixtures();
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
    const res = this.#handler(f).subscribe("x", { request: new Request("http://t/subscribe?channel_id=x"), ctx });
    assert.equal(res.status, 422);
    assert.equal(f.hub.calls.length, 0);
  }
}

new SubscribeHandlerTest().register();
