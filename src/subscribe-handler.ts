import type { getSubscribeRoute } from "./api/routes.ts";
import type { OperationContext } from "./operation-context.ts";
import type { SubscriptionFactory } from "./subscription-factory.ts";

/**
 * The spec's `subscribe` (GET /subscribe?channel_id=…): the channel's events as a
 * Server-Sent Events stream, from the moment the stream opens. `channel_id` has been
 * checked against the spec's pattern before this runs.
 */
export class SubscribeHandler {
  readonly #subscriptions: SubscriptionFactory;

  constructor(subscriptions: SubscriptionFactory) {
    this.#subscriptions = subscriptions;
  }

  handle(c: OperationContext<typeof getSubscribeRoute>) {
    const { channel_id } = c.req.valid("query");
    const subscription = this.#subscriptions.create(channel_id, c.req.raw.signal);
    c.executionCtx.waitUntil(subscription.run());
    return subscription.response();
  }
}
