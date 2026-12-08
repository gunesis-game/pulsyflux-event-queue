import type { AppConfig } from "./app-config.ts";
import { ChannelDirectory } from "./channel-directory.ts";
import { ChannelIdParser } from "./channel-id-parser.ts";
import { ChannelNotifier } from "./channel-notifier.ts";
import { CreateChannelHandler } from "./create-channel-handler.ts";
import type { Env } from "./env.ts";
import { JsonBodyReader } from "./json-body-reader.ts";
import { LimitsHandler } from "./limits-handler.ts";
import { ListChannelsHandler } from "./list-channels-handler.ts";
import { PublishHandler } from "./publish-handler.ts";
import { QueueClient } from "./queue-client.ts";
import { Router } from "./router.ts";
import { SchemaHasher } from "./schema-hasher.ts";
import { SchemaRegistry } from "./schema-registry.ts";
import type { ServiceLimits } from "./service-limits.ts";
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
    const limits = this.limits(env);
    const client = new QueueClient(c.queuesApiBase, env.ACCOUNT_ID, env.QUEUES_API_TOKEN, c.queuesPerPage);
    const notifier = new ChannelNotifier(env.NOTIFIER, this.#registry, this.#hasher, this.#parser);
    const subscriptions = new SubscriptionFactory(client, notifier, {
      ...c.subscription,
      maxSubrequests: limits.subrequests_per_stream,
    });
    return new Router(
      new CreateChannelHandler(
        client, this.#directory, this.#registry, this.#hasher, this.#parser, this.#reader, limits.max_queues,
        c.consumerReady.attempts, c.consumerReady.delayMs, notifier, c.schemaHoldMs,
      ),
      new ListChannelsHandler(client, this.#directory, this.#parser),
      new LimitsHandler(client, this.#parser, limits),
      new PublishHandler(client, this.#directory, this.#registry, this.#hasher, this.#parser, this.#reader, notifier),
      new SubscribeHandler(client, this.#directory, this.#parser, subscriptions),
      c.cors,
    );
  }

  /** The limits this deploy runs under: the fixed settings plus the per-deploy vars. */
  limits(env: Env): ServiceLimits {
    const c = this.#config;
    return {
      max_queues: Number(env.MAX_QUEUES ?? 10_000),
      queue_operations_per_day: Number(env.QUEUE_OPERATIONS_PER_DAY ?? 10_000),
      subrequests_per_stream: Number(env.MAX_SUBREQUESTS ?? 45),
      max_body_bytes: c.maxBodyBytes,
      max_message_bytes: c.maxMessageBytes,
      max_channel_name_length: c.maxChannelNameLength,
      max_queue_name_length: c.maxQueueNameLength,
      message_retention_hours: c.messageRetentionHours,
      schema_draft: c.schemaDraft,
      heartbeat_interval_ms: c.subscription.heartbeatMs,
      pull_batch_size: c.subscription.batchSize,
      visibility_timeout_ms: c.subscription.visibilityTimeoutMs,
    };
  }
}
