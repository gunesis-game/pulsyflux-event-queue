import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { QueueClient } from "./queue-client.ts";
import type { ServiceLimits } from "./service-limits.ts";

/**
 * GET /limits — the service's limits and quotas, and how many queues the account
 * holds now (`queues.used`, all queues; `queues.channels`, channel queues only).
 */
export class LimitsHandler {
  readonly #client: QueueClient;
  readonly #parser: ChannelIdParser;
  readonly #limits: ServiceLimits;

  constructor(client: QueueClient, parser: ChannelIdParser, limits: ServiceLimits) {
    this.#client = client;
    this.#parser = parser;
    this.#limits = limits;
  }

  async handle(): Promise<Response> {
    const queues = await this.#client.listQueues();
    const channels = queues.filter((q) => this.#parser.fromQueueName(q.queue_name)).length;
    return Response.json({
      queues: { used: queues.length, channels, max: this.#limits.max_queues },
      limits: this.#limits,
    });
  }
}
