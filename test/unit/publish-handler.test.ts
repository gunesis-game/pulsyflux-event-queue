import assert from "node:assert/strict";
import { postPublishRoute } from "../../src/api/routes.ts";
import type { HubClient } from "../../src/hub-client.ts";
import { PublishHandler } from "../../src/publish-handler.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

/** PublishHandler behind its generated route (`publish`). */
class PublishHandlerTest extends TestSuite {
  #publish(f: Fixtures, body: unknown): Promise<Response> {
    const handler = new PublishHandler(f.registry, f.hasher, f.parser, f.hub as unknown as HubClient);
    return f.request(f.serve(postPublishRoute, (c) => handler.handle(c)), "POST", "/publish", body);
  }

  /** The channel's id; `known` puts its schema in memory. */
  async #channel(f: Fixtures, known: boolean): Promise<string> {
    const hash = await f.schemaHash();
    if (known) f.registry.register(hash, f.schema);
    return `orders-${hash}`;
  }

  async sendsValidDataToEverySubscriber(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    const received: string[] = [];
    await f.hub.join(channelId, (_id, event) => received.push(event), () => {});
    await f.hub.join(channelId, (_id, event) => received.push(event), () => {});
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "hi" } });
    assert.equal(res.status, 200);
    const answer = await res.json();
    assert.equal(answer.delivered, 2);
    const [[channel, id, body]] = f.hub.callsTo("publish") as [string, string, string][];
    assert.equal(channel, channelId);
    assert.equal(id, answer.id);
    const event = JSON.parse(body);
    assert.equal(event.id, answer.id);
    assert.equal(event.channel_id, channelId);
    assert.deepEqual(event.data, { message: "hi" });
    assert.deepEqual(received, [body, body]);
  }

  async reachesNobodyWhenNobodyIsSubscribed(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "hi" } });
    assert.equal((await res.json()).delivered, 0);
  }

  async asksForTheSchemaWhenItIsNotInMemory(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "hi" } });
    assert.equal(res.status, 428);
    assert.equal(f.hub.callsTo("publish").length, 0);
  }

  async getsTheSchemaFromAnotherWorkerCopy(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const hash = await f.schemaHash();
    f.hub.onFetchSchema = () => f.registry.register(hash, f.schema) === null;
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "hi" } });
    assert.equal(res.status, 200);
    assert.deepEqual(f.hub.callsTo("fetchSchema"), [[channelId]]);
  }

  async answers428WhenTheLookupFails(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    f.hub.onFetchSchema = () => { throw new Error("hub unavailable"); };
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "hi" } });
    assert.equal(res.status, 428);
  }

  async acceptsTheResentSchema(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const req = { channel_id: channelId, schema: f.schema, data: { message: "hi" } };
    assert.equal((await this.#publish(f, req)).status, 200);
    assert.ok(f.registry.has(await f.schemaHash()));
  }

  async rejectsASchemaThatDoesNotMatchTheChannel(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const req = { channel_id: channelId, schema: { type: "string" }, data: "x" };
    assert.equal((await this.#publish(f, req)).status, 409);
  }

  async rejectsDataThatFailsTheSchema(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    const res = await this.#publish(f, { channel_id: channelId, data: { message: "toolong" } });
    assert.equal(res.status, 422);
    assert.ok((await res.json()).details.length > 0);
    assert.equal(f.hub.callsTo("publish").length, 0);
  }

  /** The spec's checks run before the handler: a publish without data or with an invalid id never reaches it. */
  async neverSeesARequestTheSpecRefuses(): Promise<void> {
    const f = new Fixtures();
    assert.equal((await this.#publish(f, { channel_id: await this.#channel(f, true) })).status, 400);
    assert.equal((await this.#publish(f, { channel_id: "nope", data: {} })).status, 400);
    assert.equal(f.hub.calls.length, 0);
  }
}

new PublishHandlerTest().register();
