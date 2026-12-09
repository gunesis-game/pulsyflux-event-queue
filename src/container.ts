import type { OpenAPIHono, RouteConfig } from "@hono/zod-openapi";
import document from "../public/docs/openapi.json" with { type: "json" };
import { AccessSchemes } from "./access-schemes.ts";
import type { ApiDocument } from "./api-document.ts";
import type { ApiEnv } from "./api-env.ts";
import type { AppConfig } from "./app-config.ts";
import { AppSettings } from "./app-settings.ts";
import { ChannelIdParser } from "./channel-id-parser.ts";
import { CreateChannelHandler } from "./create-channel-handler.ts";
import type { Env } from "./env.ts";
import { HubClient } from "./hub-client.ts";
import { LimitsHandler } from "./limits-handler.ts";
import { OperationRouter } from "./operation-router.ts";
import { PublishHandler } from "./publish-handler.ts";
import { ResponseContract } from "./response-contract.ts";
import { SchemaHasher } from "./schema-hasher.ts";
import { SchemaRegistry } from "./schema-registry.ts";
import { SubscribeHandler } from "./subscribe-handler.ts";
import { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * Composition root of the API library, behind the generated API layer (src/api/): the
 * handler files there serve each generated route on `router(route)` and hand the
 * request to the operation's handler from here. It builds the object graph and
 * injects every dependency through constructors. State that must outlive a request
 * (the schema cache, Access's keys) is kept here; anything that needs Env is built
 * per request. There is one, in src/services.ts.
 */
export class Container {
  readonly #config: AppConfig;
  readonly #parser: ChannelIdParser;
  readonly #hasher: SchemaHasher;
  readonly #registry: SchemaRegistry;
  readonly #operations: OperationRouter;

  constructor(config: AppConfig = new AppSettings(), fetcher: { fetch(url: string): Promise<Response> } = globalThis) {
    const l = config.limits;
    this.#config = config;
    this.#parser = new ChannelIdParser(config.schemaHashLength, l.max_channel_name_length);
    this.#hasher = new SchemaHasher(config.schemaHashLength);
    this.#registry = new SchemaRegistry(l.schema_draft);
    this.#operations = new OperationRouter(
      document as unknown as ApiDocument,
      new AccessSchemes(config.securitySchemes, fetcher, config.accessKeysRefetchMs),
      new ResponseContract(),
      l.max_body_bytes,
    );
  }

  /** The router a generated route is served on: the spec's security, body limit, validation and documented answers. */
  router(route: RouteConfig): OpenAPIHono<ApiEnv> {
    return this.#operations.router(route);
  }

  channels(env: Env): CreateChannelHandler {
    return new CreateChannelHandler(this.#registry, this.#hasher, this.#parser, this.#hub(env), this.#config.schemaHoldMs);
  }

  publish(env: Env): PublishHandler {
    return new PublishHandler(this.#registry, this.#hasher, this.#parser, this.#hub(env));
  }

  subscribe(env: Env): SubscribeHandler {
    const l = this.#config;
    return new SubscribeHandler(new SubscriptionFactory(this.#hub(env), l.limits.heartbeat_interval_ms, l.reconnectMs));
  }

  limits(): LimitsHandler {
    return new LimitsHandler(this.#config.limits);
  }

  #hub(env: Env): HubClient {
    return new HubClient(env.HUB, this.#registry, this.#hasher, this.#parser);
  }
}
