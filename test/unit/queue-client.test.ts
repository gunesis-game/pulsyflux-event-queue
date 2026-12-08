import assert from "node:assert/strict";
import { QueueApiError } from "../../src/queue-api-error.ts";
import { QueueClient } from "../../src/queue-client.ts";
import { TestSuite } from "../support/test-suite.ts";

/** Replaces the global fetch for one test and records the requests made. */
class FetchStub {
  readonly requests: { url: string; method: string; body: unknown; auth: string | null }[] = [];
  readonly #responses: Response[];
  readonly #original = globalThis.fetch;

  constructor(responses: Response[]) {
    this.#responses = responses;
  }

  async run(work: () => Promise<void>): Promise<void> {
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      this.requests.push({
        url,
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(init.body as string) : undefined,
        auth: new Headers(init.headers).get("Authorization"),
      });
      return this.#responses.shift() ?? Response.json({ result: {} });
    }) as typeof fetch;
    try {
      await work();
    } finally {
      globalThis.fetch = this.#original;
    }
  }
}

class QueueClientTest extends TestSuite {
  readonly #client = new QueueClient("https://api.test/v4", "acct", "token", 2);

  async listsEveryPage(): Promise<void> {
    const stub = new FetchStub([
      Response.json({ result: [{ queue_id: "1", queue_name: "a" }, { queue_id: "2", queue_name: "b" }], result_info: { total_pages: 2 } }),
      Response.json({ result: [{ queue_id: "3", queue_name: "c" }], result_info: { total_pages: 2 } }),
    ]);
    await stub.run(async () => {
      assert.deepEqual((await this.#client.listQueues()).map((q) => q.queue_id), ["1", "2", "3"]);
    });
    assert.equal(stub.requests[0].url, "https://api.test/v4/accounts/acct/queues?page=1&per_page=2");
    assert.equal(stub.requests[1].url, "https://api.test/v4/accounts/acct/queues?page=2&per_page=2");
    assert.equal(stub.requests[0].auth, "Bearer token");
  }

  async sendsPullsAndAcksWithTheDocumentedBodies(): Promise<void> {
    const stub = new FetchStub([
      Response.json({ result: {} }),
      Response.json({ result: { messages: [{ id: "m", lease_id: "l", body: "x" }] } }),
      Response.json({ result: {} }),
    ]);
    await stub.run(async () => {
      await this.#client.sendMessage("q", "hello");
      assert.equal((await this.#client.pullMessages("q", 10, 30_000)).length, 1);
      await this.#client.ackMessages("q", ["l"]);
    });
    assert.deepEqual(stub.requests.map((r) => [r.method, r.url.replace("https://api.test/v4/accounts/acct/queues", ""), r.body]), [
      ["POST", "/q/messages", { body: "hello", content_type: "text" }],
      ["POST", "/q/messages/pull", { batch_size: 10, visibility_timeout_ms: 30_000 }],
      ["POST", "/q/messages/ack", { acks: [{ lease_id: "l" }], retries: [] }],
    ]);
  }

  async ackingNothingMakesNoRequest(): Promise<void> {
    const stub = new FetchStub([]);
    await stub.run(() => this.#client.ackMessages("q", []));
    assert.equal(stub.requests.length, 0);
  }

  async failuresThrowQueueApiErrorWithTheStatus(): Promise<void> {
    const stub = new FetchStub([Response.json({ success: false }, { status: 409 })]);
    await stub.run(async () => {
      await assert.rejects(this.#client.createQueue("x"), (err) => err instanceof QueueApiError && err.status === 409);
    });
  }

  async isPullableOnlyOnceThePullConsumerIsLive(): Promise<void> {
    const stub = new FetchStub([
      Response.json({ success: false }, { status: 405 }),
      Response.json({ result: { messages: [] } }),
      Response.json({ success: false }, { status: 403 }),
    ]);
    await stub.run(async () => {
      assert.equal(await this.#client.isPullable("q"), false);
      assert.equal(await this.#client.isPullable("q"), true);
      await assert.rejects(this.#client.isPullable("q"), (err) => err instanceof QueueApiError && err.status === 403);
    });
    assert.equal(stub.requests[0].url, "https://api.test/v4/accounts/acct/queues/q/messages/pull");
    assert.deepEqual(stub.requests[0].body, { batch_size: 1, visibility_timeout_ms: 1_000 });
  }
}

new QueueClientTest().register();
