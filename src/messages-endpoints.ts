import type { ApiCall } from "./generated/api-call.ts";
import type { MessagesApi } from "./generated/messages-api.ts";
import type { PublishRequest } from "./generated/model/publishRequest.ts";
import type { PublishHandler } from "./publish-handler.ts";
import type { SubscribeHandler } from "./subscribe-handler.ts";

/** The generated MessagesApi (the spec's Messages tag): publish and subscribe, each served by its handler. */
export class MessagesEndpoints implements MessagesApi {
  readonly #publish: PublishHandler;
  readonly #subscribe: SubscribeHandler;

  constructor(publish: PublishHandler, subscribe: SubscribeHandler) {
    this.#publish = publish;
    this.#subscribe = subscribe;
  }

  publish(body: PublishRequest): Promise<Response> {
    return this.#publish.publish(body);
  }

  subscribe(channelId: string | null, call: ApiCall): Response {
    return this.#subscribe.subscribe(channelId, call);
  }
}
