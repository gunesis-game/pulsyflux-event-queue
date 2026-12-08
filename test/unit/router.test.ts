import assert from "node:assert/strict";
import type { CreateChannelHandler } from "../../src/create-channel-handler.ts";
import type { LimitsHandler } from "../../src/limits-handler.ts";
import type { ListChannelsHandler } from "../../src/list-channels-handler.ts";
import type { PublishHandler } from "../../src/publish-handler.ts";
import { Router } from "../../src/router.ts";
import type { SubscribeHandler } from "../../src/subscribe-handler.ts";
import { TestSuite } from "../support/test-suite.ts";

/** A handler double that answers with a fixed status, or throws. */
class StubHandler {
  readonly #status: number;
  readonly #fail: boolean;

  constructor(status: number, fail = false) {
    this.#status = status;
    this.#fail = fail;
  }

  async handle(): Promise<Response> {
    if (this.#fail) throw new Error("boom");
    return Response.json({ status: this.#status }, { status: this.#status });
  }
}

class RouterTest extends TestSuite {
  readonly #cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

  #router(fail = false): Router {
    return new Router(
      new StubHandler(201, fail) as unknown as CreateChannelHandler,
      new StubHandler(203) as unknown as ListChannelsHandler,
      new StubHandler(206) as unknown as LimitsHandler,
      new StubHandler(202) as unknown as PublishHandler,
      new StubHandler(200) as unknown as SubscribeHandler,
      this.#cors,
    );
  }

  async routesToEachHandler(): Promise<void> {
    const router = this.#router();
    assert.equal((await router.handle(new Request("http://t/channels", { method: "POST" }), this.#ctx)).status, 201);
    assert.equal((await router.handle(new Request("http://t/channels"), this.#ctx)).status, 203);
    assert.equal((await router.handle(new Request("http://t/limits"), this.#ctx)).status, 206);
    assert.equal((await router.handle(new Request("http://t/publish", { method: "POST" }), this.#ctx)).status, 202);
    assert.equal((await router.handle(new Request("http://t/subscribe"), this.#ctx)).status, 200);
  }

  async unknownRoutesAre404WithCors(): Promise<void> {
    const res = await this.#router().handle(new Request("http://t/nope"), this.#ctx);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  }

  async answersPreflight(): Promise<void> {
    const res = await this.#router().handle(new Request("http://t/publish", { method: "OPTIONS" }), this.#ctx);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Access-Control-Allow-Methods"), "GET, POST, OPTIONS");
  }

  async turnsUnexpectedErrorsInto500(): Promise<void> {
    const res = await this.#router(true).handle(new Request("http://t/channels", { method: "POST" }), this.#ctx);
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "internal error" });
  }
}

new RouterTest().register();
