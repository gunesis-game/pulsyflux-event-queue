import assert from "node:assert/strict";
import { ApiClient } from "../../../public/js/api-client.js";
import { TestSuite } from "../../support/test-suite.ts";

class ApiClientTest extends TestSuite {
  async resendsWithTheSchemaAfter428(): Promise<void> {
    const bodies: Record<string, unknown>[] = [];
    const fetchFn = async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      return "schema" in body ? Response.json({ queued: true, id: "e1" }, { status: 202 }) : Response.json({}, { status: 428 });
    };
    const res = await new ApiClient("http://t", fetchFn).publish("orders-x", { a: 1 }, { type: "object" });
    assert.equal(res.status, 202);
    assert.equal(res.retried, true);
    assert.deepEqual(bodies, [
      { channel_id: "orders-x", data: { a: 1 } },
      { channel_id: "orders-x", data: { a: 1 }, schema: { type: "object" } },
    ]);
  }

  async doesNotResendWithoutASchema(): Promise<void> {
    let calls = 0;
    const fetchFn = async () => { calls++; return Response.json({ error: "schema required" }, { status: 428 }); };
    const res = await new ApiClient("http://t", fetchFn).publish("orders-x", {}, undefined);
    assert.equal(res.status, 428);
    assert.equal(calls, 1);
  }

  async throwsTheServiceErrorForReads(): Promise<void> {
    const fetchFn = async () => Response.json({ error: "internal error" }, { status: 500 });
    await assert.rejects(new ApiClient("http://t", fetchFn).limits(), /internal error \(HTTP 500\)/);
  }
}

new ApiClientTest().register();
