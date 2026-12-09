import assert from "node:assert/strict";
import { getLimitsRoute, getSubscribeRoute } from "../../src/api/routes.ts";
import { ResponseContract } from "../../src/response-contract.ts";
import { TestSuite } from "../support/test-suite.ts";

class ResponseContractTest extends TestSuite {
  readonly #contract = new ResponseContract();
  readonly #limits = { hub_requests_per_day: 1, max_body_bytes: 1, max_channel_name_length: 1, schema_draft: "2020-12", heartbeat_interval_ms: 1 };

  async acceptsADocumentedAnswer(): Promise<void> {
    assert.equal(await this.#contract.problem(getLimitsRoute, Response.json({ limits: this.#limits })), null);
    assert.equal(await this.#contract.problem(getLimitsRoute, Response.json({ error: "x" }, { status: 401 })), null);
  }

  async refusesAnUndocumentedStatus(): Promise<void> {
    assert.match((await this.#contract.problem(getLimitsRoute, Response.json({ error: "x" }, { status: 404 }))) ?? "", /404/);
  }

  async refusesABodyThatBreaksItsSchema(): Promise<void> {
    assert.match((await this.#contract.problem(getLimitsRoute, Response.json({ limits: {} }))) ?? "", /breaks its schema/);
    assert.match((await this.#contract.problem(getLimitsRoute, Response.json({}, { status: 500 }))) ?? "", /breaks its schema/);
  }

  async refusesAnUndocumentedMediaType(): Promise<void> {
    const text = new Response("hi", { headers: { "Content-Type": "text/plain" } });
    assert.match((await this.#contract.problem(getLimitsRoute, text)) ?? "", /text\/plain/);
  }

  /** A stream is checked by its status and media type only: reading it would wait for it to end. */
  async doesNotReadAnEventStream(): Promise<void> {
    const stream = new Response(new ReadableStream(), { headers: { "Content-Type": "text/event-stream" } });
    assert.equal(await this.#contract.problem(getSubscribeRoute, stream), null);
    assert.equal(stream.bodyUsed, false);
  }
}

new ResponseContractTest().register();
