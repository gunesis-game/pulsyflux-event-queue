import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Validator, type Schema } from "@cfworker/json-schema";
import { AppSettings } from "../../../src/app-settings.ts";
import { ChannelIdParser } from "../../../src/channel-id-parser.ts";
import api from "../../../src/api/index.ts";
import type { Env } from "../../../src/env.ts";
import { SchemaHasher } from "../../../src/schema-hasher.ts";
import { FakeAccess } from "../../support/fake-access.ts";
import { FakeHubNamespace } from "../../support/fake-hub-namespace.ts";
import { TestSuite } from "../../support/test-suite.ts";

type Json = Record<string, any>;

/**
 * The API reference (`public/docs/openapi.json`) must describe the Worker as it is:
 * real requests go through the app generated from it (src/api/) into the real
 * Container, AccessGate and handlers (only Access and the hub are played by fakes), and
 * every answer must be a documented status whose body fits the documented schema. The
 * Container is the Worker copy's one instance (src/services.ts), so its schema cache
 * lasts the whole file: tests use different schemas where that matters.
 */
class OpenApiSpecTest extends TestSuite {
  readonly #root = new URL("../../../", import.meta.url);
  readonly #spec: Json = JSON.parse(readFileSync(new URL("public/docs/openapi.json", this.#root), "utf8"));
  readonly #access = new FakeAccess();
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  readonly #schema = { type: "object", required: ["message"], properties: { message: { type: "string", maxLength: 5 } } };

  constructor() {
    super();
    // The Container fetches Access's keys with the platform's fetch: here, from FakeAccess.
    globalThis.fetch = ((url: string) => this.#access.fetch(String(url))) as typeof fetch;
  }

  isOpenApi303ForThisPackageVersion(): void {
    const pkg = JSON.parse(readFileSync(new URL("package.json", this.#root), "utf8"));
    assert.equal(this.#spec.openapi, "3.0.3");
    assert.equal(this.#spec.info.version, pkg.version);
  }

  /** Each documented operation is served; any other method or path is 404. */
  async theGeneratedAppServesExactlyTheDocumentedRoutes(): Promise<void> {
    const operations = this.#operations().map(([method, path]) => `${method} ${path}`);
    assert.deepEqual(operations.sort(), ["GET /limits", "GET /subscribe", "POST /channels", "POST /publish"]);
    const { env } = this.#api();
    for (const [method, path] of this.#operations()) {
      for (const m of ["GET", "POST", "PUT", "DELETE", "OPTIONS"]) {
        const res = await api.request(path, { method: m }, env, this.#ctx);
        assert.equal(res.status === 404, m !== method, `${m} ${path} answered ${res.status}`);
      }
    }
    assert.equal((await api.request("/nope", {}, env, this.#ctx)).status, 404);
  }

  everyOperationDocumentsTheAccessAndErrorAnswers(): void {
    for (const [, path, op] of this.#operations()) {
      for (const status of ["401", "403", "500"]) assert.ok(op.responses[status], `${path} lacks ${status}`);
      if (op.requestBody) for (const status of ["400", "413", "415"]) assert.ok(op.responses[status], `${path} lacks ${status}`);
      if (op.parameters) assert.ok(op.responses["400"], `${path} lacks 400`);
      assert.ok(op.operationId && op.summary && op.description && op.tags?.length === 1, `${path} lacks its texts or tag`);
    }
  }

  async createChannelAnswersAsDocumented(): Promise<void> {
    const api = this.#api();
    await api.expect("POST", "/channels", { name: "orders", schema: this.#schema }, 201);
    await api.expect("POST", "/channels", { name: "orders", schema: { $ref: "#/nope" } }, 422);
    const invalid = await api.expect("POST", "/channels", { name: "-orders", schema: this.#schema }, 400);
    assert.deepEqual(invalid, { error: "name: must be lowercase letters, digits and '-', not starting or ending with '-'" });
    await api.expect("POST", "/channels", { name: "x".repeat(26), schema: this.#schema }, 400);
    await api.expect("POST", "/channels", { name: "orders", schema: [1] }, 400);
    await api.expect("POST", "/channels", { name: "orders" }, 400);
    await api.expect("POST", "/channels", "[]", 400);
    await api.expect("POST", "/channels", "{nope", 400);
    await api.expect("POST", "/channels", { name: "orders", schema: this.#schema }, 415, "text/plain");
    await api.expect("POST", "/channels", { name: "orders", schema: { pad: "x".repeat(120_000) } }, 413);
  }

  async publishAnswersAsDocumented(): Promise<void> {
    const api = this.#api();
    const schema = { ...this.#schema, title: "publish" }; // not yet in this copy's cache
    const channelId = `orders-${await new SchemaHasher(32).hash(schema)}`;
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: "hi" } }, 428);
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: "hi" }, schema }, 400);
    await api.expect("POST", "/channels", { name: "orders", schema }, 201); // the documented answer to 428
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: "hi" } }, 200);
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: 42 } }, 422);
    await api.expect("POST", "/publish", { channel_id: channelId }, 400);
    await api.expect("POST", "/publish", { channel_id: "orders", data: 1 }, 400);
    await api.expect("POST", "/publish", "nope", 400);
    await api.expect("POST", "/publish", { channel_id: channelId, data: 1 }, 415, "text/plain");
    await api.expect("POST", "/publish", { channel_id: channelId, data: "x".repeat(120_000) }, 413);
  }

  async limitsAndSubscribeAnswerAsDocumented(): Promise<void> {
    const api = this.#api();
    const limits = await api.expect("GET", "/limits", undefined, 200);
    assert.deepEqual(limits, { limits: new AppSettings().limits });
    await api.expect("GET", "/subscribe?channel_id=x", undefined, 400);
    await api.expect("GET", "/subscribe", undefined, 400);

    const channelId = `orders-${await new SchemaHasher(32).hash(this.#schema)}`;
    const tasks: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const req = await this.#sign(new Request(`http://t/subscribe?channel_id=${channelId}`));
    const res = await api.app.request(req, undefined, api.env, ctx);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Content-Type"), "text/event-stream");
    assert.ok(this.#spec.paths["/subscribe"].get.responses["200"].content["text/event-stream"]);
    const body = res.text();
    while (api.hub.sockets.length === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    await new Promise((resolve) => setTimeout(resolve, 5));
    api.hub.sockets[0].drop();
    const [text] = await Promise.all([body, ...tasks]);
    assert.match(text as string, /^retry: 1000\n\n: connected\n\n/);
  }

  async refusalsAnswerAsDocumented(): Promise<void> {
    for (const [method, path, op] of this.#operations()) {
      const { env, hub } = this.#api();
      await this.#fits(op, await api.request(path, { method }, env, this.#ctx), 401);
      const service = await this.#access.token({ email: undefined });
      await this.#fits(op, await api.request(path, { method, headers: { "Cf-Access-Jwt-Assertion": service } }, env, this.#ctx), 403);
      const unconfigured = { HUB: hub } as unknown as Env;
      await this.#fits(op, await api.request(await this.#sign(new Request(`http://t${path}`, { method })), undefined, unconfigured, this.#ctx), 500);
    }
  }

  /** The documented id pattern accepts exactly the ids the Worker can parse. */
  idPatternMatchesTheParser(): void {
    const parser = new ChannelIdParser(32, 25);
    const schemas = this.#spec.components.schemas;
    const id = new RegExp(schemas.ChannelId.pattern);
    const hash = "0123456789abcdef0123456789abcdef";
    for (const n of ["a", "orders", "a-b", "a--b", "9", "x".repeat(25), "x".repeat(26), "", "-a", "a-", "A", "a_b", "é"]) {
      assert.equal(id.test(`${n}-${hash}`), parser.parse(`${n}-${hash}`) !== null, `id ${n}`);
    }
    for (const bad of [`orders-${hash.slice(1)}`, `orders-${hash.toUpperCase()}`, `orders-${hash}0`, hash]) {
      assert.equal(id.test(bad), parser.parse(bad) !== null, bad);
    }
  }

  /** Every example in the spec fits the schema it illustrates. */
  everyExampleFitsItsSchema(): void {
    for (const [name, schema] of Object.entries<Json>(this.#spec.components.schemas)) {
      if (schema.example !== undefined) this.#valid(schema, schema.example, `schema ${name}`);
    }
    const media: [string, Json][] = [];
    for (const [, path, op] of this.#operations()) {
      if (op.requestBody) media.push([`${path} request`, op.requestBody.content["application/json"]]);
      for (const [status, response] of Object.entries<Json>(op.responses)) {
        const json = this.#resolve(response).content?.["application/json"];
        if (json) media.push([`${path} ${status}`, json]);
      }
    }
    for (const [where, m] of media) {
      const examples = m.examples ? Object.values<Json>(m.examples).map((e) => e.value) : [m.example];
      assert.ok(examples.length > 0 && examples[0] !== undefined, `${where} has no example`);
      for (const example of examples) this.#valid(m.schema, example, where);
    }
  }

  /** `public/docs/swagger-ui/` is the pinned swagger-ui-dist, byte for byte. */
  vendoredSwaggerUiMatchesThePinnedPackage(): void {
    const pkg = JSON.parse(readFileSync(new URL("package.json", this.#root), "utf8"));
    const dist = new URL("node_modules/swagger-ui-dist/", this.#root);
    assert.equal(JSON.parse(readFileSync(new URL("package.json", dist), "utf8")).version, pkg.devDependencies["swagger-ui-dist"]);
    for (const file of ["swagger-ui-bundle.js", "swagger-ui.css", "LICENSE", "NOTICE"]) {
      const vendored = readFileSync(new URL(`public/docs/swagger-ui/${file}`, this.#root));
      assert.ok(vendored.equals(readFileSync(new URL(file, dist))), `${file} differs from swagger-ui-dist`);
    }
  }

  /** The generated app, with Access and the hub played by fakes. */
  #api(): { app: typeof api; env: Env; hub: FakeHubNamespace; expect: (method: string, path: string, body: unknown, status: number, type?: string) => Promise<unknown> } {
    const hub = new FakeHubNamespace();
    const env = { HUB: hub, ACCESS_TEAM_DOMAIN: this.#access.team, ACCESS_AUD: this.#access.aud } as unknown as Env;
    const expect = async (method: string, path: string, body: unknown, status: number, type = "application/json"): Promise<unknown> => {
      const text = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
      const headers = text === undefined ? {} : { "Content-Type": type };
      const res = await api.request(await this.#sign(new Request(`http://t${path}`, { method, body: text, headers })), undefined, env, this.#ctx);
      return this.#fits(this.#operation(method, path), res, status);
    };
    return { app: api, env, hub, expect };
  }

  /** [method, path, operation] for every documented operation. */
  #operations(): [string, string, Json][] {
    return Object.entries<Json>(this.#spec.paths).flatMap(([path, item]) =>
      Object.entries<Json>(item).map(([method, op]): [string, string, Json] => [method.toUpperCase(), path, op]),
    );
  }

  #operation(method: string, path: string): Json {
    return this.#spec.paths[new URL(`http://t${path}`).pathname][method.toLowerCase()];
  }

  /** Checks the answer's status is documented and its body fits; returns the body. */
  async #fits(op: Json, res: Response, status: number): Promise<unknown> {
    const body = await res.json();
    assert.equal(res.status, status, `${op.operationId}: ${JSON.stringify(body)}`);
    const documented = op.responses[String(status)];
    assert.ok(documented, `${op.operationId} doesn't document ${status}`);
    this.#valid(this.#resolve(documented).content["application/json"].schema, body, `${op.operationId} ${status}`);
    return body;
  }

  #valid(schema: Json, value: unknown, where: string): void {
    const result = new Validator(this.#resolve(schema) as Schema, "2020-12", false).validate(value);
    assert.ok(result.valid, `${where}: ${JSON.stringify(value)} ${JSON.stringify(result.errors)}`);
  }

  /** The node with every `$ref` into this spec replaced by what it points at. */
  #resolve(node: unknown): any {
    if (Array.isArray(node)) return node.map((n) => this.#resolve(n));
    if (!node || typeof node !== "object") return node;
    const { $ref, ...rest } = node as Json;
    const target = typeof $ref === "string" ? $ref.slice(2).split("/").reduce((n: Json, key) => n[key], this.#spec) : {};
    return Object.fromEntries(Object.entries({ ...target, ...rest }).map(([k, v]) => [k, this.#resolve(v)]));
  }

  async #sign(req: Request): Promise<Request> {
    const headers = new Headers(req.headers);
    headers.set("Cf-Access-Jwt-Assertion", await this.#access.token());
    const body = req.method === "GET" ? undefined : await req.text();
    return new Request(req.url, { method: req.method, headers, body });
  }
}

new OpenApiSpecTest().register();
