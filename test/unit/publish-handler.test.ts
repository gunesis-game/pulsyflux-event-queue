import assert from "node:assert/strict";
import { PublishHandler } from "../../src/publish-handler.ts";
import type { ChannelNotifier } from "../../src/channel-notifier.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class PublishHandlerTest extends TestSuite {
  #handler(f: Fixtures): PublishHandler {
    return new PublishHandler(
      f.client as unknown as QueueClient, f.directory, f.registry, f.hasher, f.parser, f.reader,
      f.notifier as unknown as ChannelNotifier,
    );
  }

  /** A channel whose queue exists; `known` puts its schema in memory. */
  async #channel(f: Fixtures, known: boolean): Promise<string> {
    const hash = await f.schemaHash();
    f.client.queues = [{ queue_id: "q1", queue_name: `ch-orders-${hash}` }];
    if (known) f.registry.register(hash, f.schema);
    return `orders-${hash}`;
  }

  async sendsValidDataToTheChannelQueue(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 202);
    const [[queueId, body]] = f.client.callsTo("sendMessage") as [string, string][];
    assert.equal(queueId, "q1");
    const event = JSON.parse(body);
    assert.equal(event.channel_id, channelId);
    assert.deepEqual(event.data, { message: "hi" });
    assert.equal(event.id, (await res.json()).id);
    assert.deepEqual(f.notifier.callsTo("ring"), [[channelId]]);
  }

  async stillQueuesWhenTheNotifierFails(): Promise<void> {
    const f = new Fixtures();
    f.notifier.failRing = true;
    const channelId = await this.#channel(f, true);
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 202);
    assert.equal(f.client.callsTo("sendMessage").length, 1);
  }

  async asksForTheSchemaWhenItIsNotInMemory(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 428);
  }

  async getsTheSchemaFromAnotherWorkerCopy(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const hash = await f.schemaHash();
    f.notifier.onFetchSchema = () => f.registry.register(hash, f.schema) === null;
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 202);
    assert.deepEqual(f.notifier.callsTo("fetchSchema"), [[channelId]]);
  }

  async answers428WhenTheLookupFails(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    f.notifier.onFetchSchema = () => { throw new Error("notifier unavailable"); };
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 428);
  }

  async acceptsTheResentSchema(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const req = f.post("/publish", { channel_id: channelId, schema: f.schema, data: { message: "hi" } });
    assert.equal((await this.#handler(f).handle(req)).status, 202);
    assert.ok(f.registry.has(await f.schemaHash()));
  }

  async rejectsASchemaThatDoesNotMatchTheChannel(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, false);
    const req = f.post("/publish", { channel_id: channelId, schema: { type: "string" }, data: "x" });
    assert.equal((await this.#handler(f).handle(req)).status, 409);
  }

  async rejectsDataThatFailsTheSchema(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "toolong" } }));
    assert.equal(res.status, 422);
    assert.ok((await res.json()).details.length > 0);
    assert.equal(f.client.callsTo("sendMessage").length, 0);
  }

  async rejectsAMissingOrInvalidChannelId(): Promise<void> {
    const f = new Fixtures();
    assert.equal((await this.#handler(f).handle(f.post("/publish", { channel_id: "nope", data: {} }))).status, 422);
    const channelId = await this.#channel(f, true);
    assert.equal((await this.#handler(f).handle(f.post("/publish", { channel_id: channelId }))).status, 422);
  }

  async returns404WhenTheChannelQueueIsGone(): Promise<void> {
    const f = new Fixtures();
    const channelId = await this.#channel(f, true);
    f.client.queues = [];
    const res = await this.#handler(f).handle(f.post("/publish", { channel_id: channelId, data: { message: "hi" } }));
    assert.equal(res.status, 404);
  }
}

new PublishHandlerTest().register();
