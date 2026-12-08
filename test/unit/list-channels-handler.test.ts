import assert from "node:assert/strict";
import { ListChannelsHandler } from "../../src/list-channels-handler.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class ListChannelsHandlerTest extends TestSuite {
  async listsChannelQueuesOnlySortedById(): Promise<void> {
    const f = new Fixtures();
    const a = "a".repeat(32);
    const b = "b".repeat(32);
    f.client.queues = [
      { queue_id: "2", queue_name: `ch-sensors-${b}` },
      { queue_id: "x", queue_name: "unrelated" },
      { queue_id: "1", queue_name: `ch-orders-${a}` },
    ];
    const handler = new ListChannelsHandler(f.client as unknown as QueueClient, f.directory, f.parser);
    const res = await handler.handle();
    assert.deepEqual(await res.json(), {
      channels: [
        { channel_id: `orders-${a}`, name: "orders", schema_hash: a },
        { channel_id: `sensors-${b}`, name: "sensors", schema_hash: b },
      ],
    });
  }

  async remembersTheQueuesItListed(): Promise<void> {
    const f = new Fixtures();
    const a = "a".repeat(32);
    f.client.queues = [{ queue_id: "1", queue_name: `ch-orders-${a}` }];
    await new ListChannelsHandler(f.client as unknown as QueueClient, f.directory, f.parser).handle();
    const id = f.parser.parse(`orders-${a}`)!;
    assert.equal(await f.directory.queueIdFor(f.client as unknown as QueueClient, id), "1");
    assert.equal(f.client.callsTo("listQueues").length, 1);
  }
}

new ListChannelsHandlerTest().register();
