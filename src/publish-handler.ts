import type { postPublishRoute } from "./api/routes.ts";
import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { HubClient } from "./hub-client.ts";
import type { OperationContext } from "./operation-context.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

type PublishContext = OperationContext<typeof postPublishRoute>;

/**
 * The spec's `publish` (POST /publish): `{ channel_id, data }` → 200 `{ id, delivered }`.
 *
 * Validates `data` against the channel's schema and sends it through the channel's
 * hub to every subscriber connected now; `delivered` says how many. Nothing is kept:
 * with no subscriber connected the message reaches no one.
 *
 * A publish never carries the schema. If this Worker copy doesn't hold it, it asks the
 * channel's hub, which asks the other copies' schema caches through their references.
 * Only if none answers does it reply 428: create the channel again with
 * POST /channels, then publish again.
 *
 * The body's shape is the spec's, checked before this runs (any property besides
 * `channel_id` and `data` is a 400). `channel_id` matches the spec's pattern, which
 * OpenApiSpecTest keeps equal to what ChannelIdParser parses.
 */
export class PublishHandler {
  readonly #registry: SchemaRegistry;
  readonly #parser: ChannelIdParser;
  readonly #hub: HubClient;

  constructor(registry: SchemaRegistry, parser: ChannelIdParser, hub: HubClient) {
    this.#registry = registry;
    this.#parser = parser;
    this.#hub = hub;
  }

  async handle(c: PublishContext) {
    const body = c.req.valid("json");
    const channelId = this.#parser.parse(body.channel_id);
    if (!channelId) return c.json({ error: "channel_id: must be `<name>-<32 hex characters>`" }, 400);

    if (!(await this.#hasSchema(channelId))) {
      return c.json(
        { error: "schema required" as const, detail: "create the channel again with POST /channels, then publish again" },
        428,
      );
    }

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

  /** Whether the channel's schema is in memory, asking the other Worker copies if it isn't. */
  async #hasSchema(channelId: ChannelId): Promise<boolean> {
    if (this.#registry.has(channelId.schemaHash)) return true;
    return this.#hub.fetchSchema(channelId.toString()).catch((err) => {
      console.error("schema lookup failed", err);
      return false;
    });
  }
}
