import assert from "node:assert/strict";
import { CreateChannelHandler } from "../../src/create-channel-handler.ts";
import type { HubClient } from "../../src/hub-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class CreateChannelHandlerTest extends TestSuite {
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

  #handler(f: Fixtures): CreateChannelHandler {
    return new CreateChannelHandler(f.registry, f.hasher, f.parser, f.reader, f.hub as unknown as HubClient, 25_000);
  }

  async answersTheChannelIdAndKeepsTheSchema(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema }), this.#ctx);
    const hash = await f.schemaHash();
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { channel_id: `orders-${hash}` });
    assert.ok(f.registry.has(hash));
  }

  async theSameNameAndSchemaGiveTheSameChannel(): Promise<void> {
    const f = new Fixtures();
    const create = async (): Promise<unknown> =>
      (await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema }), this.#ctx)).json();
    assert.deepEqual(await create(), await create());
  }

  async offersItsSchemaToOtherWorkerCopiesAfterCreating(): Promise<void> {
    const f = new Fixtures();
    const tasks: unknown[] = [];
    const ctx = { waitUntil: (p: unknown) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema }), ctx);
    assert.equal(tasks.length, 1);
    assert.deepEqual(f.hub.callsTo("offerSchema"), [[`orders-${await f.schemaHash()}`, 25_000]]);
  }

  async rejectsAnInvalidName(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "Bad_Name", schema: f.schema }), this.#ctx);
    assert.equal(res.status, 422);
    assert.equal(f.hub.calls.length, 0);
  }

  async rejectsASchemaThatIsNotAnObject(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: [1] }), this.#ctx);
    assert.equal(res.status, 422);
    assert.equal(f.hub.calls.length, 0);
  }
}

new CreateChannelHandlerTest().register();
