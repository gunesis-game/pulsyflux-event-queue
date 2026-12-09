import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * GET /subscribe?channel_id=<channel id> — the channel's events as a Server-Sent
 * Events stream, from the moment the stream opens.
 */
export class SubscribeHandler {
  readonly #parser: ChannelIdParser;
  readonly #subscriptions: SubscriptionFactory;

  constructor(parser: ChannelIdParser, subscriptions: SubscriptionFactory) {
    this.#parser = parser;
    this.#subscriptions = subscriptions;
  }

  handle(req: Request, ctx: ExecutionContext): Response {
    const channelId = this.#parser.parse(new URL(req.url).searchParams.get("channel_id"));
    if (!channelId) return Response.json({ error: "invalid channel_id" }, { status: 422 });

    const subscription = this.#subscriptions.create(channelId.toString(), req.signal);
    ctx.waitUntil(subscription.run());
    return subscription.response();
  }
}
