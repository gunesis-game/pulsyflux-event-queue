import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { ApiCall } from "./generated/api-call.ts";
import type { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * GET /subscribe?channel_id=<channel id> — the channel's events as a Server-Sent
 * Events stream, from the moment the stream opens. Serves the generated MessagesApi's
 * `subscribe` (through MessagesEndpoints), with the query parameter the generated
 * ApiGateway has taken.
 */
export class SubscribeHandler {
  readonly #parser: ChannelIdParser;
  readonly #subscriptions: SubscriptionFactory;

  constructor(parser: ChannelIdParser, subscriptions: SubscriptionFactory) {
    this.#parser = parser;
    this.#subscriptions = subscriptions;
  }

  subscribe(channelIdParam: string | null, call: ApiCall): Response {
    const channelId = this.#parser.parse(channelIdParam);
    if (!channelId) return Response.json({ error: "invalid channel_id" }, { status: 422 });

    const subscription = this.#subscriptions.create(channelId.toString(), call.request.signal);
    call.ctx.waitUntil(subscription.run());
    return subscription.response();
  }
}
