import assert from "node:assert/strict";
import { ApiClient } from "../../../public/js/api-client.js";
import { TestSuite } from "../../support/test-suite.ts";

class ApiClientTest extends TestSuite {
  async createsTheChannelAgainAfter428(): Promise<void> {
    const calls: [string, unknown][] = [];
    let created = false;
    const fetchFn = async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      calls.push([path, JSON.parse(String(init.body))]);
      if (path === "/channels") {
        created = true;
        return Response.json({ channel_id: "my-orders-x" }, { status: 201 });
      }
      return created ? Response.json({ id: "e1", delivered: 0 }) : Response.json({}, { status: 428 });
    };
    const res = await new ApiClient("http://t", fetchFn).publish("my-orders-x", { a: 1 }, { type: "object" });
    assert.equal(res.status, 200);
    assert.equal(res.retried, true);
    assert.deepEqual(calls, [
      ["/publish", { channel_id: "my-orders-x", data: { a: 1 } }],
      ["/channels", { name: "my-orders", schema: { type: "object" } }],
      ["/publish", { channel_id: "my-orders-x", data: { a: 1 } }],
    ]);
  }

  async returnsTheRefusalWhenCreatingAgainFails(): Promise<void> {
    const fetchFn = async (url: string) =>
      new URL(url).pathname === "/channels" ? Response.json({ error: "schema could not be loaded" }, { status: 422 }) : Response.json({}, { status: 428 });
    const res = await new ApiClient("http://t", fetchFn).publish("orders-x", {}, { type: "object" });
    assert.equal(res.status, 422);
    assert.equal(res.retried, true);
  }

  async doesNotRetryWithoutASchema(): Promise<void> {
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
