import assert from "node:assert/strict";
import { getLimitsRoute, postChannelsRoute } from "../../src/api/routes.ts";
import { Fixtures } from "../support/fixtures.ts";
import { TestSuite } from "../support/test-suite.ts";

/** OperationRouter: what every generated route is served with, read from the route and the document. */
class OperationRouterTest extends TestSuite {
  async appliesTheDocumentsSecurityBeforeReadingTheRequest(): Promise<void> {
    const f = new Fixtures();
    f.security.refusal = Response.json({ error: "a valid Cloudflare Access token is required" }, { status: 401 });
    let reached = false;
    const app = f.serve(postChannelsRoute, (c) => {
      reached = true;
      return c.json({ channel_id: "x" }, 201);
    });
    const res = await f.request(app, "POST", "/channels", "not json");
    assert.equal(res.status, 401);
    assert.deepEqual(f.security.calls, [["accessCookie", "accessToken"]]);
    assert.equal(reached, false);
  }

  async answersARequestThatBreaksTheSpecWith400(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(postChannelsRoute, (c) => c.json({ channel_id: "x" }, 201));
    const res = await f.request(app, "POST", "/channels", { name: "Orders" });
    assert.equal(res.status, 400);
    const { error } = await res.json();
    assert.match(error, /^name: must be lowercase letters/);
    assert.match(error, /schema: /);
  }

  async keepsTheStatusOfARefusalFromTheLibrary(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(postChannelsRoute, (c) => c.json({ channel_id: "x" }, 201));
    const res = await app.request("/channels", { method: "POST", body: "{}", headers: { "Content-Type": "text/plain" } }, f.env, f.ctx);
    assert.equal(res.status, 415);
    assert.deepEqual(await res.json(), { error: "Unsupported Media Type" });
  }

  async refusesABodyOverTheLimit(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(postChannelsRoute, (c) => c.json({ channel_id: "x" }, 201), 50);
    const res = await f.request(app, "POST", "/channels", { name: "orders", schema: { title: "x".repeat(60) } });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: "body over 50 bytes" });
  }

  async turnsAnUndocumentedStatusIntoA500(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(getLimitsRoute, (() => Response.json({ error: "teapot" }, { status: 418 })) as never);
    const res = await this.#quietly(() => f.request(app, "GET", "/limits"));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "internal error" });
  }

  async turnsABodyThatBreaksItsSchemaIntoA500(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(getLimitsRoute, (() => Response.json({ limits: 1 })) as never);
    assert.equal((await this.#quietly(() => f.request(app, "GET", "/limits"))).status, 500);
  }

  async turnsAnErrorIntoA500(): Promise<void> {
    const f = new Fixtures();
    const app = f.serve(getLimitsRoute, () => {
      throw new Error("boom");
    });
    const res = await this.#quietly(() => f.request(app, "GET", "/limits"));
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: "internal error" });
  }

  refusesARouteTheDocumentDoesNotHave(): void {
    const f = new Fixtures();
    assert.throws(() => f.serve({ ...getLimitsRoute, path: "/nope" }, (c) => c.json({}, 200) as never), /not in the OpenAPI document/);
  }

  /** Runs `fn` with console.error silenced: the router logs what it turns into a 500. */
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

new OperationRouterTest().register();
