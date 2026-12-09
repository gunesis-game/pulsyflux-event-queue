import type { postPublishRoute } from "./api/routes.ts";
import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { HubClient } from "./hub-client.ts";
import type { OperationContext } from "./operation-context.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

type PublishContext = OperationContext<typeof postPublishRoute>;

/**
 * The spec's `publish` (POST /publish): `{ channel_id, data, schema? }` → 200 `{ id, delivered }`.
 *
 * Validates `data` against the channel's schema and sends it through the channel's
 * hub to every subscriber connected now; `delivered` says how many. Nothing is kept:
 * with no subscriber connected the message reaches no one.
 *
 * If this Worker copy doesn't hold the schema it asks the channel's hub, which asks
 * the other copies' schema caches through their references. Only if none answers
 * does it reply 428: send the request again with "schema" added. Either way the
 * schema must hash to the value in channel_id.
 *
 * The body's shape is the spec's, checked before this runs. `channel_id` matches the
 * spec's pattern, which OpenApiSpecTest keeps equal to what ChannelIdParser parses.
 */
export class PublishHandler {
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #hub: HubClient;

  constructor(registry: SchemaRegistry, hasher: SchemaHasher, parser: ChannelIdParser, hub: HubClient) {
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#hub = hub;
  }

  async handle(c: PublishContext) {
    const body = c.req.valid("json");
    const channelId = this.#parser.parse(body.channel_id);
    if (!channelId) return c.json({ error: "channel_id: must be `<name>-<32 hex characters>`" }, 400);

    const refused = await this.#ensureSchema(c, channelId, body.schema);
    if (refused) return refused;

    const errors = this.#registry.validate(channelId.schemaHash, body.data);
    if (errors.length > 0) return c.json({ error: "data does not match schema" as const, details: errors }, 422);

    const event = {
      id: crypto.randomUUID(),
      channel_id: channelId.toString(),
      time: new Date().toISOString(),
      data: body.data,
    };
    const delivered = await this.#hub.publish(event.channel_id, event.id, JSON.stringify(event));
    return c.json({ id: event.id, delivered }, 200);
  }

  /** Makes sure the channel's schema is in memory; returns the answer that refuses the publish if it can't be. */
  async #ensureSchema(c: PublishContext, channelId: ChannelId, schema: Record<string, unknown> | undefined) {
    if (this.#registry.has(channelId.schemaHash)) return null;
    if (schema === undefined) {
      const fetched = await this.#hub.fetchSchema(channelId.toString()).catch((err) => {
        console.error("schema lookup failed", err);
        return false;
      });
      if (fetched) return null;
      return c.json(
        { error: "schema required" as const, detail: "resend this request with the channel's schema included" },
        428,
      );
    }
    if ((await this.#hasher.hash(schema)) !== channelId.schemaHash) {
      return c.json({ error: "schema does not match channel_id" }, 409);
    }
    const problem = this.#registry.register(channelId.schemaHash, schema);
    return problem ? c.json({ error: problem }, 422) : null;
  }
}
