import type { AccessGate } from "./access-gate.ts";
import type { CreateChannelHandler } from "./create-channel-handler.ts";
import type { LimitsHandler } from "./limits-handler.ts";
import type { PublishHandler } from "./publish-handler.ts";
import type { SubscribeHandler } from "./subscribe-handler.ts";

/**
 * Sends each API request to its handler once the AccessGate lets it through; adds
 * CORS and turns unexpected errors into 500s. CORS preflights pass without a token:
 * they carry no data and get only the CORS headers. The dashboard (`public/`) is served as Workers assets before the Worker runs.
 */
export class Router {
  readonly #gate: AccessGate;
  readonly #createChannel: CreateChannelHandler;
  readonly #limits: LimitsHandler;
  readonly #publish: PublishHandler;
  readonly #subscribe: SubscribeHandler;
  readonly #cors: Record<string, string>;

  constructor(
    gate: AccessGate,
    createChannel: CreateChannelHandler,
    limits: LimitsHandler,
    publish: PublishHandler,
    subscribe: SubscribeHandler,
    cors: Record<string, string>,
  ) {
    this.#gate = gate;
    this.#createChannel = createChannel;
    this.#limits = limits;
    this.#publish = publish;
    this.#subscribe = subscribe;
    this.#cors = cors;
  }

  async handle(req: Request, ctx: ExecutionContext): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { headers: this.#cors });

    const route = `${req.method} ${new URL(req.url).pathname}`;
    try {
      const res = (await this.#gate.check(req)) ?? (await this.#dispatch(route, req, ctx));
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
