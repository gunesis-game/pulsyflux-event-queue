import assert from "node:assert/strict";
import { LimitsHandler } from "../../src/limits-handler.ts";
import type { QueueClient } from "../../src/queue-client.ts";
import type { ServiceLimits } from "../../src/service-limits.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

class LimitsHandlerTest extends TestSuite {
  readonly #limits: ServiceLimits = {
    max_queues: 10_000,
    queue_operations_per_day: 10_000,
    subrequests_per_stream: 45,
    max_body_bytes: 120_000,
    max_message_bytes: 128_000,
    max_channel_name_length: 25,
    max_queue_name_length: 63,
    message_retention_hours: 24,
    schema_draft: "2020-12",
    heartbeat_interval_ms: 30_000,
    pull_batch_size: 10,
    visibility_timeout_ms: 30_000,
  };

  async reportsQueueUsageAndLimits(): Promise<void> {
    const f = new Fixtures();
    f.client.queues = [
      { queue_id: "a", queue_name: `ch-orders-${"a".repeat(32)}` },
      { queue_id: "b", queue_name: "someone-elses-queue" },
    ];
    const res = await new LimitsHandler(f.client as unknown as QueueClient, f.parser, this.#limits).handle();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      queues: { used: 2, channels: 1, max: 10_000 },
      limits: this.#limits,
    });
  }
}

new LimitsHandlerTest().register();
