import assert from "node:assert/strict";
import { getSubscribeRoute } from "../../src/api/routes.ts";
import type { HubClient } from "../../src/hub-client.ts";
import { SubscribeHandler } from "../../src/subscribe-handler.ts";
import { SubscriptionFactory } from "../../src/subscription-factory.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

/** SubscribeHandler behind its generated route (`subscribe`). */
class SubscribeHandlerTest extends TestSuite {
  #subscribe(f: Fixtures, query: string): Promise<Response> {
    const handler = new SubscribeHandler(new SubscriptionFactory(f.hub as unknown as HubClient, 10_000, 1_000));
    return f.request(f.serve(getSubscribeRoute, (c) => handler.handle(c)), "GET", `/subscribe${query}`);
  }

  async streamsTheChannelsEvents(): Promise<void> {
    const f = new Fixtures();
    const channelId = `orders-${await f.schemaHash()}`;
    const res = await this.#subscribe(f, `?channel_id=${channelId}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/event-stream");
    const body = res.text(); // read while it streams: a write waits for its reader
    while (f.hub.subscribers.size === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    await f.hub.publish(channelId, "e1", '{"id":"e1"}');
    f.hub.dropAll();
    const [text] = await Promise.all([body, ...f.tasks]);
    assert.match(text as string, /id: e1\ndata: \{"id":"e1"\}/);
    assert.deepEqual(f.hub.callsTo("join").map(([channel]) => channel), [channelId]);
  }

  async neverSeesAMissingOrInvalidChannelId(): Promise<void> {
    const f = new Fixtures();
    for (const query of ["?channel_id=x", ""]) assert.equal((await this.#subscribe(f, query)).status, 400, query);
    assert.equal(f.hub.calls.length, 0);
  }
}

new SubscribeHandlerTest().register();
