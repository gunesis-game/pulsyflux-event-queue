import assert from "node:assert/strict";
import { getLimitsRoute } from "../../src/api/routes.ts";
import { LimitsHandler } from "../../src/limits-handler.ts";
import type { ServiceLimits } from "../../src/service-limits.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

/** LimitsHandler behind its generated route (`getLimits`). */
class LimitsHandlerTest extends TestSuite {
  async reportsTheLimits(): Promise<void> {
    const limits: ServiceLimits = {
      hub_requests_per_day: 100_000,
      max_body_bytes: 120_000,
      max_channel_name_length: 25,
      schema_draft: "2020-12",
      heartbeat_interval_ms: 30_000,
    };
    const f = new Fixtures();
    const handler = new LimitsHandler(limits);
    const res = await f.request(f.serve(getLimitsRoute, (c) => handler.handle(c)), "GET", "/limits");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { limits });
  }
}

new LimitsHandlerTest().register();
