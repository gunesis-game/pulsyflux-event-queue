import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { HubClient } from "./hub-client.ts";
import type { JsonBodyReader } from "./json-body-reader.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * POST /publish  { "channel_id": "...", "data": ... }  →  200 { "id", "delivered" }
 *
 * Validates `data` against the channel's schema and sends it through the channel's
 * hub to every subscriber connected now; `delivered` says how many. Nothing is kept:
 * with no subscriber connected the message reaches no one.
 *
 * If this Worker copy doesn't hold the schema it asks the channel's hub, which asks
 * the other copies' schema caches through their references. Only if none answers
 * does it reply 428: send the request again with "schema" added. Either way the
 * schema must hash to the value in channel_id.
 */
export class PublishHandler {
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #reader: JsonBodyReader;
  readonly #hub: HubClient;

  constructor(
    registry: SchemaRegistry,
    hasher: SchemaHasher,
    parser: ChannelIdParser,
    reader: JsonBodyReader,
    hub: HubClient,
  ) {
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#reader = reader;
    this.#hub = hub;
  }

  async handle(req: Request): Promise<Response> {
    const body = await this.#reader.read(req);
    if (body instanceof Response) return body;

    const channelId = this.#parser.parse(body.channel_id);
    if (!channelId) return Response.json({ error: "invalid channel_id" }, { status: 422 });
    if (!("data" in body)) return Response.json({ error: "data is required" }, { status: 422 });

    const schemaProblem = await this.#ensureSchema(channelId, body.schema);
    if (schemaProblem) return schemaProblem;

    const errors = this.#registry.validate(channelId.schemaHash, body.data);
    if (errors.length > 0) {
      return Response.json({ error: "data does not match schema", details: errors }, { status: 422 });
    }

    const event = {
      id: crypto.randomUUID(),
      channel_id: channelId.toString(),
      time: new Date().toISOString(),
      data: body.data,
    };
    const delivered = await this.#hub.publish(event.channel_id, event.id, JSON.stringify(event));
    return Response.json({ id: event.id, delivered });
  }

  /** Makes sure the channel's schema is in memory; returns the error response if it can't be. */
  async #ensureSchema(channelId: ChannelId, schema: unknown): Promise<Response | null> {
    if (this.#registry.has(channelId.schemaHash)) return null;
    if (schema === undefined) {
      const fetched = await this.#hub.fetchSchema(channelId.toString()).catch((err) => {
        console.error("schema lookup failed", err);
        return false;
      });
      if (fetched) return null;
      return Response.json(
        { error: "schema required", detail: "resend this request with the channel's schema included" },
        { status: 428 },
      );
    }
    if ((await this.#hasher.hash(schema)) !== channelId.schemaHash) {
      return Response.json({ error: "schema does not match channel_id" }, { status: 409 });
    }
    const problem = this.#registry.register(channelId.schemaHash, schema);
    return problem ? Response.json({ error: problem }, { status: 422 }) : null;
  }
}
