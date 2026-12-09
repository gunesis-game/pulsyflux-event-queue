import assert from "node:assert/strict";
import { LimitsHandler } from "../../src/limits-handler.ts";
import type { ServiceLimits } from "../../src/service-limits.ts";
import { TestSuite } from "../support/test-suite.ts";

class LimitsHandlerTest extends TestSuite {
  async reportsTheLimits(): Promise<void> {
    const limits: ServiceLimits = {
      hub_requests_per_day: 100_000,
      max_body_bytes: 120_000,
      max_channel_name_length: 25,
      schema_draft: "2020-12",
      heartbeat_interval_ms: 30_000,
    };
    const res = new LimitsHandler(limits).getLimits();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { limits });
  }
}

new LimitsHandlerTest().register();
