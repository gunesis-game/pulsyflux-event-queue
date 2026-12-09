import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Validator, type Schema } from "@cfworker/json-schema";
import { AppSettings } from "../../../src/app-settings.ts";
import { ChannelIdParser } from "../../../src/channel-id-parser.ts";
import { Container } from "../../../src/container.ts";
import type { Env } from "../../../src/env.ts";
import { ApiGateway } from "../../../src/generated/api-gateway.ts";
import type { ApiImplementation } from "../../../src/generated/api-implementation.ts";
import { SchemaHasher } from "../../../src/schema-hasher.ts";
import { FakeAccess } from "../../support/fake-access.ts";
import { FakeApi } from "../../support/fake-api.ts";
import { FakeHubNamespace } from "../../support/fake-hub-namespace.ts";
import { TestSuite } from "../../support/test-suite.ts";

type Json = Record<string, any>;

/**
 * The API reference (`public/docs/openapi.json`) must describe the Worker as it is:
 * real requests go through the generated ApiGateway into the real Container, AccessGate
 * and handlers (only Access and the hub are played by fakes), and every answer must be
 * a documented status whose body fits the documented schema.
 */
class OpenApiSpecTest extends TestSuite {
  readonly #root = new URL("../../../", import.meta.url);
  readonly #spec: Json = JSON.parse(readFileSync(new URL("public/docs/openapi.json", this.#root), "utf8"));
  readonly #access = new FakeAccess();
  readonly #ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  readonly #schema = { type: "object", required: ["message"], properties: { message: { type: "string", maxLength: 5 } } };

  isOpenApi303ForThisPackageVersion(): void {
    const pkg = JSON.parse(readFileSync(new URL("package.json", this.#root), "utf8"));
    assert.equal(this.#spec.openapi, "3.0.3");
    assert.equal(this.#spec.info.version, pkg.version);
  }

  /** Each documented operation reaches its operation; anything else is 404. */
  async theGeneratedGatewayServesExactlyTheDocumentedRoutes(): Promise<void> {
    const operations = this.#operations().map(([method, path]) => `${method.toUpperCase()} ${path}`);
    assert.deepEqual(operations.sort(), ["GET /limits", "GET /subscribe", "POST /channels", "POST /publish"]);
    for (const [method, path, op] of this.#operations()) {
      for (const m of ["GET", "POST"]) {
        const api = new FakeApi();
        const gateway = new ApiGateway(api as unknown as ApiImplementation<unknown>);
        const init = m === "POST" ? { method: m, body: "{}" } : { method: m };
        const res = await gateway.handle(new Request(`http://t${path}`, init), {}, this.#ctx);
        const documented = m === method.toUpperCase();
        assert.equal(res.status === 404, !documented, `${m} ${path} answered ${res.status}`);
        if (documented) assert.ok(api.methods().includes(op.operationId), `${m} ${path} missed ${op.operationId}`);
      }
    }
  }

  everyOperationDocumentsTheAccessAndErrorAnswers(): void {
    for (const [, path, op] of this.#operations()) {
      for (const status of ["401", "403", "500"]) assert.ok(op.responses[status], `${path} lacks ${status}`);
      assert.ok(op.operationId && op.summary && op.description && op.tags?.length === 1, `${path} lacks its texts or tag`);
    }
  }

  async createChannelAnswersAsDocumented(): Promise<void> {
    const api = this.#api();
    await api.expect("POST", "/channels", { name: "orders", schema: this.#schema }, 201);
    await api.expect("POST", "/channels", { name: "-orders", schema: this.#schema }, 422);
    await api.expect("POST", "/channels", { name: "orders", schema: [1] }, 422);
    await api.expect("POST", "/channels", "[]", 400);
    await api.expect("POST", "/channels", { name: "orders", schema: { pad: "x".repeat(120_000) } }, 413);
  }

  async publishAnswersAsDocumented(): Promise<void> {
    const api = this.#api();
    const channelId = `orders-${await new SchemaHasher(32).hash(this.#schema)}`;
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: "hi" } }, 428);
    await api.expect("POST", "/publish", { channel_id: channelId, data: {}, schema: { type: "object" } }, 409);
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: "hi" }, schema: this.#schema }, 200);
    await api.expect("POST", "/publish", { channel_id: channelId, data: { message: 42 } }, 422);
    await api.expect("POST", "/publish", { channel_id: channelId }, 422);
    await api.expect("POST", "/publish", { channel_id: "orders", data: 1 }, 422);
    await api.expect("POST", "/publish", "nope", 400);
    await api.expect("POST", "/publish", { channel_id: channelId, data: "x".repeat(120_000) }, 413);
  }

  async limitsAndSubscribeAnswerAsDocumented(): Promise<void> {
    const api = this.#api();
    const limits = await api.expect("GET", "/limits", undefined, 200);
    assert.deepEqual(limits, { limits: new AppSettings().limits });
    await api.expect("GET", "/subscribe?channel_id=x", undefined, 422);
    await api.expect("GET", "/subscribe", undefined, 422);

    const channelId = `orders-${await new SchemaHasher(32).hash(this.#schema)}`;
    const tasks: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
    const req = await this.#sign(new Request(`http://t/subscribe?channel_id=${channelId}`));
    const res = await api.gateway.handle(req, api.env, ctx);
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
      const api = this.#api();
      await this.#fits(op, await api.gateway.handle(new Request(`http://t${path}`, { method }), api.env, this.#ctx), 401);
      const service = await this.#access.token({ email: undefined });
      const req = new Request(`http://t${path}`, { method, headers: { "Cf-Access-Jwt-Assertion": service } });
      await this.#fits(op, await api.gateway.handle(req, api.env, this.#ctx), 403);
      const unconfigured = { HUB: api.hub } as unknown as Env;
      await this.#fits(op, await api.gateway.handle(await this.#sign(new Request(`http://t${path}`, { method })), unconfigured, this.#ctx), 500);
    }
  }

  /** The documented name and id patterns accept exactly what the Worker accepts. */
  namePatternsMatchTheParser(): void {
    const parser = new ChannelIdParser(32, 25);
    const schemas = this.#spec.components.schemas;
    const name = new RegExp(schemas.ChannelName.pattern);
    const id = new RegExp(schemas.ChannelId.pattern);
    const hash = "0123456789abcdef0123456789abcdef";
    const names = ["a", "orders", "a-b", "a--b", "9", "x".repeat(25), "x".repeat(26), "", "-a", "a-", "A", "a_b", "é"];
    for (const n of names) {
      assert.equal(name.test(n) && n.length <= schemas.ChannelName.maxLength, parser.isValidName(n), `name ${n}`);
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

  /** The real stack behind the generated gateway, with Access and the hub played by fakes. */
  #api(): { gateway: ApiGateway<Env>; env: Env; hub: FakeHubNamespace; expect: (method: string, path: string, body: unknown, status: number) => Promise<unknown> } {
    const hub = new FakeHubNamespace();
    const env = { HUB: hub, ACCESS_TEAM_DOMAIN: this.#access.team, ACCESS_AUD: this.#access.aud } as unknown as Env;
    const gateway = new ApiGateway<Env>(new Container(new AppSettings(), this.#access));
    const expect = async (method: string, path: string, body: unknown, status: number): Promise<unknown> => {
      const text = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
      const res = await gateway.handle(await this.#sign(new Request(`http://t${path}`, { method, body: text })), env, this.#ctx);
      return this.#fits(this.#operation(method, path), res, status);
    };
    return { gateway, env, hub, expect };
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
