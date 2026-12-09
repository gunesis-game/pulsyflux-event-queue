import assert from "node:assert/strict";
import type { ApiImplementation } from "../../src/generated/api-implementation.ts";
import { ApiGateway } from "../../src/generated/api-gateway.ts";
import { FakeApi } from "../support/fake-api.ts";
import { TestSuite } from "../support/test-suite.ts";

/** The generated ApiGateway (from public/docs/openapi.json and codegen/templates/api.module.mustache). */
class ApiGatewayTest extends TestSuite {
  readonly #env = { name: "env" };
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

  #gateway(api: FakeApi): ApiGateway<unknown> {
    return new ApiGateway(api as unknown as ApiImplementation<unknown>);
  }

  async #send(api: FakeApi, method: string, path: string, body?: unknown): Promise<Response> {
    const init = body === undefined ? { method } : { method, body: JSON.stringify(body) };
    return this.#gateway(api).handle(new Request(`http://t${path}`, init), this.#env, this.#ctx);
  }

  async routesEachOperationToItsTag(): Promise<void> {
    const api = new FakeApi();
    await this.#send(api, "POST", "/channels", { name: "orders" });
    await this.#send(api, "POST", "/publish", { channel_id: "x" });
    await this.#send(api, "GET", "/subscribe?channel_id=orders-1");
    await this.#send(api, "GET", "/limits");
    assert.deepEqual(api.methods(), [
      "authorize", "readBody", "channels", "createChannel",
      "authorize", "readBody", "messages", "publish",
      "authorize", "messages", "subscribe",
      "authorize", "service", "getLimits",
    ]);
    const args = (m: string) => api.calls.find((c) => c.method === m)?.args ?? [];
    assert.deepEqual(args("createChannel")[0], { name: "orders" });
    assert.deepEqual(args("publish")[0], { channel_id: "x" });
    assert.equal(args("subscribe")[0], "orders-1");
    assert.equal(args("channels")[0], this.#env);
    const call = args("getLimits")[0] as { request: Request; ctx: ExecutionContext };
    assert.equal(new URL(call.request.url).pathname, "/limits");
    assert.equal(call.ctx, this.#ctx);
  }

  async givesAMissingQueryParameterAsNull(): Promise<void> {
    const api = new FakeApi();
    await this.#send(api, "GET", "/subscribe");
    assert.equal(api.calls.find((c) => c.method === "subscribe")?.args[0], null);
  }

  async refusesBeforeReadingTheBody(): Promise<void> {
    const api = new FakeApi();
    api.refusal = Response.json({ error: "no" }, { status: 401 });
    const res = await this.#send(api, "POST", "/publish", {});
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
    assert.deepEqual(api.methods(), ["authorize"]);
  }

  async answersTheBodyReadersRefusal(): Promise<void> {
    const api = new FakeApi();
    api.bodyRefusal = Response.json({ error: "body must be a JSON object" }, { status: 400 });
    const res = await this.#send(api, "POST", "/channels", {});
    assert.equal(res.status, 400);
    assert.deepEqual(api.methods(), ["authorize", "readBody"]);
  }

  async refusesUnknownRoutesThenAnswers404(): Promise<void> {
    const api = new FakeApi();
    const res = await this.#send(api, "GET", "/nope");
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
    assert.equal((await this.#send(api, "GET", "/channels")).status, 404);
    assert.deepEqual(api.methods(), ["authorize", "authorize"]);
    api.refusal = Response.json({ error: "no" }, { status: 401 });
    assert.equal((await this.#send(api, "GET", "/nope")).status, 401);
  }

  async answersPreflightWithoutAToken(): Promise<void> {
    const api = new FakeApi();
    api.refusal = Response.json({ error: "no" }, { status: 401 });
    const res = await this.#send(api, "OPTIONS", "/publish");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Access-Control-Allow-Methods"), "GET, POST, OPTIONS");
    assert.deepEqual(api.methods(), []);
  }

  async turnsAnUndocumentedStatusInto500(): Promise<void> {
    const api = new FakeApi();
    api.answer = () => Response.json({ error: "teapot" }, { status: 418 });
    const res = await this.#quietly(() => this.#send(api, "GET", "/limits"));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "internal error" });
    api.answer = () => Response.json({ error: "x" }, { status: 409 }); // documented for publish only
    assert.equal((await this.#quietly(() => this.#send(api, "POST", "/channels", {}))).status, 500);
    assert.equal((await this.#send(api, "POST", "/publish", {})).status, 409);
  }

  async turnsUnexpectedErrorsInto500(): Promise<void> {
    const api = new FakeApi();
    api.answer = () => { throw new Error("boom"); };
    const res = await this.#quietly(() => this.#send(api, "POST", "/channels", {}));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "internal error" });
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  }

  async leavesEventStreamHeadersAlone(): Promise<void> {
    const api = new FakeApi();
    api.answer = () => new Response("", { headers: { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "x" } });
    const res = await this.#send(api, "GET", "/subscribe?channel_id=a");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "x");
  }

  /** Runs `fn` with console.error silenced: these errors are expected. */
  async #quietly<T>(fn: () => Promise<T>): Promise<T> {
    const error = console.error;
    console.error = () => {};
    try {
      return await fn();
    } finally {
      console.error = error;
    }
  }
}

new ApiGatewayTest().register();
