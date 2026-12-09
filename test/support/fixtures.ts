import { readFileSync } from "node:fs";
import type { OpenAPIHono, RouteConfig, RouteHandler } from "@hono/zod-openapi";
import type { ApiDocument } from "../../src/api-document.ts";
import type { ApiEnv } from "../../src/api-env.ts";
import { ChannelIdParser } from "../../src/channel-id-parser.ts";
import type { Env } from "../../src/env.ts";
import { OperationRouter } from "../../src/operation-router.ts";
import { ResponseContract } from "../../src/response-contract.ts";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { SchemaRegistry } from "../../src/schema-registry.ts";
import { FakeHubClient } from "./fake-hub-client.ts";
import { FakeSecurity } from "./fake-security.ts";

/**
 * A fresh set of collaborators wired like the Container does, around a FakeHubClient,
 * and `serve()` to put a handler behind its generated route as the API layer does.
 */
export class Fixtures {
  readonly schema = {
    type: "object",
    required: ["message"],
    properties: { message: { type: "string", maxLength: 5 } },
    additionalProperties: false,
  };
  readonly hub = new FakeHubClient();
  readonly parser = new ChannelIdParser(32, 25);
  readonly hasher = new SchemaHasher(32);
  readonly registry = new SchemaRegistry("2020-12");
  readonly security = new FakeSecurity();
  readonly document: ApiDocument = JSON.parse(readFileSync(new URL("../../public/docs/openapi.json", import.meta.url), "utf8"));
  /** What handlers passed to `waitUntil`. */
  readonly tasks: Promise<unknown>[] = [];
  readonly ctx = { waitUntil: (p: Promise<unknown>) => this.tasks.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
  readonly env = { HUB: {} } as unknown as Env;

  /** The route served as the API layer serves it, with security allowed unless `security.refusal` is set. */
  serve<R extends RouteConfig>(route: R, handler: RouteHandler<R, ApiEnv>, maxBodyBytes = 120_000): OpenAPIHono<ApiEnv> {
    const app = new OperationRouter(this.document, this.security, new ResponseContract(), maxBodyBytes).router(route);
    return app.openapi(route, handler) as unknown as OpenAPIHono<ApiEnv>;
  }

  /** A request to `app`, with a JSON body if one is given. */
  request(app: OpenAPIHono<ApiEnv>, method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const init: RequestInit = { method, signal };
    if (body !== undefined) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
      init.headers = { "Content-Type": "application/json" };
    }
    return Promise.resolve(app.request(path, init, this.env, this.ctx));
  }

  async schemaHash(): Promise<string> {
    return this.hasher.hash(this.schema);
  }
}
