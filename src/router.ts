import type { CreateChannelHandler } from "./create-channel-handler.ts";
import type { LimitsHandler } from "./limits-handler.ts";
import type { ListChannelsHandler } from "./list-channels-handler.ts";
import type { PublishHandler } from "./publish-handler.ts";
import type { SubscribeHandler } from "./subscribe-handler.ts";

/**
 * Sends each API request to its handler; adds CORS and turns unexpected errors into
 * 500s. The dashboard (`public/`) is served as Workers assets before the Worker runs.
 */
export class Router {
  readonly #createChannel: CreateChannelHandler;
  readonly #listChannels: ListChannelsHandler;
  readonly #limits: LimitsHandler;
  readonly #publish: PublishHandler;
  readonly #subscribe: SubscribeHandler;
  readonly #cors: Record<string, string>;

  constructor(
    createChannel: CreateChannelHandler,
    listChannels: ListChannelsHandler,
    limits: LimitsHandler,
    publish: PublishHandler,
    subscribe: SubscribeHandler,
    cors: Record<string, string>,
  ) {
    this.#createChannel = createChannel;
    this.#listChannels = listChannels;
    this.#limits = limits;
    this.#publish = publish;
    this.#subscribe = subscribe;
    this.#cors = cors;
  }

  async handle(req: Request, ctx: ExecutionContext): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { headers: this.#cors });

    const route = `${req.method} ${new URL(req.url).pathname}`;
    try {
      const res = await this.#dispatch(route, req, ctx);
      if (res.headers.get("Content-Type") !== "text/event-stream") {
        res.headers.set("Access-Control-Allow-Origin", this.#cors["Access-Control-Allow-Origin"]);
      }
      return res;
    } catch (err) {
      console.error(route, err);
      return Response.json({ error: "internal error" }, { status: 500, headers: this.#cors });
    }
  }

  #dispatch(route: string, req: Request, ctx: ExecutionContext): Promise<Response> | Response {
    switch (route) {
      case "POST /channels":
        return this.#createChannel.handle(req, ctx);
      case "GET /channels":
        return this.#listChannels.handle();
      case "GET /limits":
        return this.#limits.handle();
      case "POST /publish":
        return this.#publish.handle(req);
      case "GET /subscribe":
        return this.#subscribe.handle(req, ctx);
      default:
        return Response.json({ error: "not found" }, { status: 404 });
    }
  }
}
