import assert from "node:assert/strict";
import { CreateChannelHandler } from "../../src/create-channel-handler.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class CreateChannelHandlerTest extends TestSuite {
  #handler(f: Fixtures, maxQueues = 10_000): CreateChannelHandler {
    return new CreateChannelHandler(
      f.client as unknown as QueueClient, f.directory, f.registry, f.hasher, f.parser, f.reader, maxQueues,
    );
  }

  async createsTheQueueAndPullConsumer(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema }));
    const hash = await f.schemaHash();
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { channel_id: `orders-${hash}` });
    assert.deepEqual(f.client.callsTo("createQueue"), [[`ch-orders-${hash}`]]);
    assert.deepEqual(f.client.callsTo("addPullConsumer"), [[`id-ch-orders-${hash}`]]);
    assert.ok(f.registry.has(hash));
  }

  async rejectsAnInvalidName(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "Bad_Name", schema: f.schema }));
    assert.equal(res.status, 422);
    assert.equal(f.client.calls.length, 0);
  }

  async rejectsASchemaThatIsNotAnObject(): Promise<void> {
    const f = new Fixtures();
    const res = await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: [1] }));
    assert.equal(res.status, 422);
  }

  async rejectsANameAlreadyInUse(): Promise<void> {
    const f = new Fixtures();
    f.client.queues = [{ queue_id: "x", queue_name: `ch-orders-${"b".repeat(32)}` }];
    const res = await this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema }));
    assert.equal(res.status, 409);
    assert.equal(f.client.callsTo("createQueue").length, 0);
  }

  async refusesAtTheQueueLimit(): Promise<void> {
    const f = new Fixtures();
    f.client.queues = [{ queue_id: "a", queue_name: "other-1" }, { queue_id: "b", queue_name: "other-2" }];
    const res = await this.#handler(f, 2).handle(f.post("/channels", { name: "orders", schema: f.schema }));
    assert.equal(res.status, 507);
    assert.equal(f.client.callsTo("createQueue").length, 0);
  }

  async deletesTheQueueWhenTheConsumerFails(): Promise<void> {
    const f = new Fixtures();
    f.client.failAddPullConsumer = true;
    await assert.rejects(this.#handler(f).handle(f.post("/channels", { name: "orders", schema: f.schema })));
    assert.equal(f.client.callsTo("deleteQueue").length, 1);
    assert.equal(f.client.queues.length, 0);
  }
}

new CreateChannelHandlerTest().register();
