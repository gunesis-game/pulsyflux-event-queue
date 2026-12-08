import type { AppConfig } from "./app-config.ts";
import { ChannelDirectory } from "./channel-directory.ts";
import { ChannelIdParser } from "./channel-id-parser.ts";
import { CreateChannelHandler } from "./create-channel-handler.ts";
import type { Env } from "./env.ts";
import { JsonBodyReader } from "./json-body-reader.ts";
import { PublishHandler } from "./publish-handler.ts";
import { QueueClient } from "./queue-client.ts";
import { Router } from "./router.ts";
import { SchemaHasher } from "./schema-hasher.ts";
import { SchemaRegistry } from "./schema-registry.ts";
import { SubscribeHandler } from "./subscribe-handler.ts";
import { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * Composition root: builds the object graph and injects every dependency through
 * constructors. State that must outlive a request (schemas, channel → queue ids)
 * is created once per Worker copy; anything that needs Env is built per request.
 */
export class Container {
  readonly #config: AppConfig;
  readonly #parser: ChannelIdParser;
  readonly #hasher: SchemaHasher;
  readonly #registry: SchemaRegistry;
  readonly #directory: ChannelDirectory;
  readonly #reader: JsonBodyReader;

  constructor(config: AppConfig) {
    this.#config = config;
    this.#parser = new ChannelIdParser(config.queuePrefix, config.schemaHashLength, config.maxChannelNameLength);
    this.#hasher = new SchemaHasher(config.schemaHashLength);
    this.#registry = new SchemaRegistry(config.schemaDraft);
    this.#directory = new ChannelDirectory(this.#parser);
    this.#reader = new JsonBodyReader(config.maxBodyBytes);
  }

  router(env: Env): Router {
    const c = this.#config;
    const client = new QueueClient(c.queuesApiBase, env.ACCOUNT_ID, env.QUEUES_API_TOKEN, c.queuesPerPage);
    const subscriptions = new SubscriptionFactory(client, {
      ...c.subscription,
      maxSubrequests: Number(env.MAX_SUBREQUESTS ?? 45),
    });
    return new Router(
      new CreateChannelHandler(
        client, this.#directory, this.#registry, this.#hasher, this.#parser, this.#reader,
        Number(env.MAX_QUEUES ?? 10_000),
      ),
      new PublishHandler(client, this.#directory, this.#registry, this.#hasher, this.#parser, this.#reader),
      new SubscribeHandler(client, this.#directory, this.#parser, subscriptions),
      c.cors,
    );
  }
}
