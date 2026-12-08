import type { ChannelDirectory } from "./channel-directory.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { QueueClient } from "./queue-client.ts";
import type { SubscriptionFactory } from "./subscription-factory.ts";

/** GET /subscribe?channel_id=<channel id> — the channel's events as a Server-Sent Events stream. */
export class SubscribeHandler {
  readonly #client: QueueClient;
  readonly #directory: ChannelDirectory;
  readonly #parser: ChannelIdParser;
  readonly #subscriptions: SubscriptionFactory;

  constructor(
    client: QueueClient,
    directory: ChannelDirectory,
    parser: ChannelIdParser,
    subscriptions: SubscriptionFactory,
  ) {
    this.#client = client;
    this.#directory = directory;
    this.#parser = parser;
    this.#subscriptions = subscriptions;
  }

  async handle(req: Request, ctx: ExecutionContext): Promise<Response> {
    const channelId = this.#parser.parse(new URL(req.url).searchParams.get("channel_id"));
    if (!channelId) return Response.json({ error: "invalid channel_id" }, { status: 422 });

    const queueId = await this.#directory.queueIdFor(this.#client, channelId);
    if (!queueId) return Response.json({ error: "channel not found" }, { status: 404 });

    const subscription = this.#subscriptions.create(channelId.toString(), queueId, req.signal, 1); // 1: a possible queue lookup
    ctx.waitUntil(subscription.run());
    return subscription.response();
  }
}
