import type { postChannelsRoute } from "./api/routes.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { HubClient } from "./hub-client.ts";
import type { OperationContext } from "./operation-context.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * The spec's `createChannel` (POST /channels): `{ name, schema }` → 201 `{ channel_id }`.
 *
 * A channel is a name and a JSON Schema; its id carries both, and its hub comes to
 * life on first use. Nothing is created or stored: this loads the schema, keeps it in
 * this Worker copy's memory and answers the channel_id. The same name and schema
 * always give the same channel. The body's shape (a name matching the pattern, a
 * schema that is an object) is the spec's, checked before this runs.
 *
 * After answering, this Worker copy keeps a reference to its schema cache with the
 * channel's hub for `schemaHoldMs` (in waitUntil), so a publish that follows on
 * another copy gets the schema from here instead of a 428.
 */
export class CreateChannelHandler {
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #hub: HubClient;
  readonly #schemaHoldMs: number;

  constructor(registry: SchemaRegistry, hasher: SchemaHasher, parser: ChannelIdParser, hub: HubClient, schemaHoldMs: number) {
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#hub = hub;
    this.#schemaHoldMs = schemaHoldMs;
  }

  async handle(c: OperationContext<typeof postChannelsRoute>) {
    const { name, schema } = c.req.valid("json");
    const hash = await this.#hasher.hash(schema);
    const problem = this.#registry.register(hash, schema);
    if (problem) return c.json({ error: problem }, 422);

    const channelId = this.#parser.create(name, hash).toString();
    c.executionCtx.waitUntil(
      this.#hub.offerSchema(channelId, this.#schemaHoldMs).catch((err) => console.error("schema offer failed", err)),
    );
    return c.json({ channel_id: channelId }, 201);
  }
}
