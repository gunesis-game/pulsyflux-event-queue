import assert from "node:assert/strict";
import { CreateChannelHandler } from "../../src/create-channel-handler.ts";
import type { HubClient } from "../../src/hub-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class CreateChannelHandlerTest extends TestSuite {
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

  #handler(f: Fixtures): CreateChannelHandler {
    return new CreateChannelHandler(f.registry, f.hasher, f.parser, f.hub as unknown as HubClient, 25_000);
  }

  async answersTheChannelIdAndKeepsTheSchema(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).createChannel({ name: "orders", schema: f.schema }, { request: f.post("/channels", ""), ctx: this.#ctx });
    const hash = await f.schemaHash();
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { channel_id: `orders-${hash}` });
    assert.ok(f.registry.has(hash));
  }

  async theSameNameAndSchemaGiveTheSameChannel(): Promise<void> {
    const f = new Fixtures();
    const create = async (): Promise<unknown> =>
      (await this.#handler(f).createChannel({ name: "orders", schema: f.schema }, { request: f.post("/channels", ""), ctx: this.#ctx })).json();
    assert.deepEqual(await create(), await create());
  }

  async offersItsSchemaToOtherWorkerCopiesAfterCreating(): Promise<void> {
    const f = new Fixtures();
    const tasks: unknown[] = [];
    const ctx = { waitUntil: (p: unknown) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    await this.#handler(f).createChannel({ name: "orders", schema: f.schema }, { request: f.post("/channels", ""), ctx: ctx });
    assert.equal(tasks.length, 1);
    assert.deepEqual(f.hub.callsTo("offerSchema"), [[`orders-${await f.schemaHash()}`, 25_000]]);
  }

  async rejectsAnInvalidName(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).createChannel({ name: "Bad_Name", schema: f.schema }, { request: f.post("/channels", ""), ctx: this.#ctx });
    assert.equal(res.status, 422);
    assert.equal(f.hub.calls.length, 0);
  }

  async rejectsASchemaThatIsNotAnObject(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).createChannel({ name: "orders", schema: [1] }, { request: f.post("/channels", ""), ctx: this.#ctx });
    assert.equal(res.status, 422);
    assert.equal(f.hub.calls.length, 0);
  }
}

new CreateChannelHandlerTest().register();
