import { AccessGate } from "./access-gate.ts";
import { AccessKeys } from "./access-keys.ts";
import type { AppConfig } from "./app-config.ts";
import { ChannelIdParser } from "./channel-id-parser.ts";
import { CreateChannelHandler } from "./create-channel-handler.ts";
import type { Env } from "./env.ts";
import { HubClient } from "./hub-client.ts";
import { JsonBodyReader } from "./json-body-reader.ts";
import { LimitsHandler } from "./limits-handler.ts";
import { PublishHandler } from "./publish-handler.ts";
import { Router } from "./router.ts";
import { SchemaHasher } from "./schema-hasher.ts";
import { SchemaRegistry } from "./schema-registry.ts";
import { SubscribeHandler } from "./subscribe-handler.ts";
import { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * Composition root: builds the object graph and injects every dependency through
 * constructors. State that must outlive a request (the schema cache) is created once
 * per Worker copy; anything that needs Env is built per request.
 */
export class Container {
  readonly #config: AppConfig;
  readonly #parser: ChannelIdParser;
  readonly #hasher: SchemaHasher;
  readonly #registry: SchemaRegistry;
  readonly #reader: JsonBodyReader;
  #accessKeys: AccessKeys | null = null;

  constructor(config: AppConfig) {
    const l = config.limits;
    this.#config = config;
    this.#parser = new ChannelIdParser(config.schemaHashLength, l.max_channel_name_length);
    this.#hasher = new SchemaHasher(config.schemaHashLength);
    this.#registry = new SchemaRegistry(l.schema_draft);
    this.#reader = new JsonBodyReader(l.max_body_bytes);
  }

  router(env: Env): Router {
    const c = this.#config;
    const hub = new HubClient(env.HUB, this.#registry, this.#hasher, this.#parser);
    return new Router(
      this.#gate(env),
      new CreateChannelHandler(this.#registry, this.#hasher, this.#parser, this.#reader, hub, c.schemaHoldMs),
      new LimitsHandler(c.limits),
      new PublishHandler(this.#registry, this.#hasher, this.#parser, this.#reader, hub),
      new SubscribeHandler(this.#parser, new SubscriptionFactory(hub, c.limits.heartbeat_interval_ms, c.reconnectMs)),
      c.cors,
    );
  }

  /** The Access keys are kept for the life of this Worker copy, like the schema cache. */
  #gate(env: Env): AccessGate {
    const team = env.ACCESS_TEAM_DOMAIN;
    const aud = env.ACCESS_AUD;
    if (!team || !aud) return new AccessGate(null, "", "");
    this.#accessKeys ??= new AccessKeys(team, globalThis, this.#config.accessKeysRefetchMs);
    return new AccessGate(this.#accessKeys, team, aud);
  }
}
