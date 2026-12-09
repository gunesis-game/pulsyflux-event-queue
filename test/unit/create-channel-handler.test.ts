import assert from "node:assert/strict";
import { postChannelsRoute } from "../../src/api/routes.ts";
import { CreateChannelHandler } from "../../src/create-channel-handler.ts";
import type { HubClient } from "../../src/hub-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

/** CreateChannelHandler behind its generated route (`createChannel`). */
class CreateChannelHandlerTest extends TestSuite {
  #create(f: Fixtures, body: unknown): Promise<Response> {
    const handler = new CreateChannelHandler(f.registry, f.hasher, f.parser, f.hub as unknown as HubClient, 25_000);
    return f.request(f.serve(postChannelsRoute, (c) => handler.handle(c)), "POST", "/channels", body);
  }

  async answersTheChannelIdAndKeepsTheSchema(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#create(f, { name: "orders", schema: f.schema });
    const hash = await f.schemaHash();
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { channel_id: `orders-${hash}` });
    assert.ok(f.registry.has(hash));
  }

  async theSameNameAndSchemaGiveTheSameChannel(): Promise<void> {
    const f = new Fixtures();
    const create = async (): Promise<unknown> => (await this.#create(f, { name: "orders", schema: f.schema })).json();
    assert.deepEqual(await create(), await create());
  }

  async offersItsSchemaToOtherWorkerCopiesAfterCreating(): Promise<void> {
    const f = new Fixtures();
    await this.#create(f, { name: "orders", schema: f.schema });
    assert.equal(f.tasks.length, 1);
    assert.deepEqual(f.hub.callsTo("offerSchema"), [[`orders-${await f.schemaHash()}`, 25_000]]);
  }

  async refusesASchemaThatCannotBeLoaded(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#create(f, { name: "orders", schema: { $ref: "#/nope" } });
    assert.equal(res.status, 422);
    assert.match((await res.json()).error, /^schema could not be loaded/);
    assert.equal(f.hub.calls.length, 0);
  }

  /** The spec's checks run before the handler: it never sees an invalid name. */
  async neverSeesARequestTheSpecRefuses(): Promise<void> {
    const f = new Fixtures();
    for (const body of [{ name: "Bad_Name", schema: f.schema }, { name: "orders", schema: [1] }, { name: "orders" }]) {
      assert.equal((await this.#create(f, body)).status, 400, JSON.stringify(body));
    }
    assert.equal(f.hub.calls.length, 0);
  }
}

new CreateChannelHandlerTest().register();
