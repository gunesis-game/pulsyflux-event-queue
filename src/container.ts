import { AccessGate } from "./access-gate.ts";
import { AccessKeys } from "./access-keys.ts";
import type { AppConfig } from "./app-config.ts";
import { AppSettings } from "./app-settings.ts";
import { ChannelIdParser } from "./channel-id-parser.ts";
import { CreateChannelHandler } from "./create-channel-handler.ts";
import type { Env } from "./env.ts";
import type { ApiImplementation } from "./generated/api-implementation.ts";
import { HubClient } from "./hub-client.ts";
import { JsonBodyReader } from "./json-body-reader.ts";
import { LimitsHandler } from "./limits-handler.ts";
import { MessagesEndpoints } from "./messages-endpoints.ts";
import { PublishHandler } from "./publish-handler.ts";
import { SchemaHasher } from "./schema-hasher.ts";
import { SchemaRegistry } from "./schema-registry.ts";
import { SubscribeHandler } from "./subscribe-handler.ts";
import { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * Composition root and the API library's implementation of the generated
 * ApiImplementation: only the generated ApiEntry creates it, once per Worker copy, and
 * only the generated ApiGateway calls it. It builds the object graph and injects every
 * dependency through constructors. State that must outlive a request (the schema cache,
 * Access's keys) is kept here; anything that needs Env is built per request.
 */
export class Container implements ApiImplementation<Env> {
  readonly #config: AppConfig;
  readonly #parser: ChannelIdParser;
  readonly #hasher: SchemaHasher;
  readonly #registry: SchemaRegistry;
  readonly #reader: JsonBodyReader;
  readonly #fetcher: { fetch(url: string): Promise<Response> };
  #accessKeys: AccessKeys | null = null;

  /** The generated ApiEntry passes nothing: the service's own settings and the platform's fetch. */
  constructor(config: AppConfig = new AppSettings(), fetcher: { fetch(url: string): Promise<Response> } = globalThis) {
    const l = config.limits;
    this.#config = config;
    this.#fetcher = fetcher;
    this.#parser = new ChannelIdParser(config.schemaHashLength, l.max_channel_name_length);
    this.#hasher = new SchemaHasher(config.schemaHashLength);
    this.#registry = new SchemaRegistry(l.schema_draft);
    this.#reader = new JsonBodyReader(l.max_body_bytes);
  }

  cors(): Record<string, string> {
    return this.#config.cors;
  }

  /** The spec's security: a Cloudflare Access token with an email address. */
  authorize(request: Request, env: Env): Promise<Response | null> {
    return this.#gate(env).check(request);
  }

  readBody(request: Request): Promise<Record<string, unknown> | Response> {
    return this.#reader.read(request);
  }

  channels(env: Env): CreateChannelHandler {
    return new CreateChannelHandler(this.#registry, this.#hasher, this.#parser, this.#hub(env), this.#config.schemaHoldMs);
  }

  messages(env: Env): MessagesEndpoints {
    const c = this.#config;
    const hub = this.#hub(env);
    return new MessagesEndpoints(
      new PublishHandler(this.#registry, this.#hasher, this.#parser, hub),
      new SubscribeHandler(this.#parser, new SubscriptionFactory(hub, c.limits.heartbeat_interval_ms, c.reconnectMs)),
    );
  }

  service(): LimitsHandler {
    return new LimitsHandler(this.#config.limits);
  }

  #hub(env: Env): HubClient {
    return new HubClient(env.HUB, this.#registry, this.#hasher, this.#parser);
  }

  /** The Access keys are kept for the life of this Worker copy, like the schema cache. */
  #gate(env: Env): AccessGate {
    const team = env.ACCESS_TEAM_DOMAIN;
    const aud = env.ACCESS_AUD;
    if (!team || !aud) return new AccessGate(null, "", "");
    this.#accessKeys ??= new AccessKeys(team, this.#fetcher, this.#config.accessKeysRefetchMs);
    return new AccessGate(this.#accessKeys, team, aud);
  }
}
