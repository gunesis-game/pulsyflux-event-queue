import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { ApiCall } from "./generated/api-call.ts";
import type { ChannelsApi } from "./generated/channels-api.ts";
import type { CreateChannelRequest } from "./generated/model/createChannelRequest.ts";
import type { HubClient } from "./hub-client.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * POST /channels  { "name": "orders", "schema": { ... } }  →  201 { "channel_id": "orders-<hash>" }
 *
 * A channel is a name and a JSON Schema; its id carries both, and its hub comes to
 * life on first use. Nothing is created or stored: this checks the name and schema,
 * keeps the schema in this Worker copy's memory and answers the channel_id. The same
 * name and schema always give the same channel.
 *
 * After answering, this Worker copy keeps a reference to its schema cache with the
 * channel's hub for `schemaHoldMs` (in waitUntil), so a publish that follows on
 * another copy gets the schema from here instead of a 428.
 *
 * Implements the generated ChannelsApi; only the generated ApiGateway calls it, with the
 * body it has read (not yet checked).
 */
export class CreateChannelHandler implements ChannelsApi {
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

  async createChannel(body: CreateChannelRequest, call: ApiCall): Promise<Response> {
    const { name, schema } = body;

    if (!this.#parser.isValidName(name)) {
      return Response.json(
        { error: "name must be lowercase letters, digits and '-', not starting or ending with '-'" },
        { status: 422 },
      );
    }
    const hash = await this.#hasher.hash(schema);
    const problem = this.#registry.register(hash, schema);
    if (problem) return Response.json({ error: problem }, { status: 422 });

    const channelId = this.#parser.create(name, hash).toString();
    call.ctx.waitUntil(
      this.#hub.offerSchema(channelId, this.#schemaHoldMs).catch((err) => console.error("schema offer failed", err)),
    );
    return Response.json({ channel_id: channelId }, { status: 201 });
  }
}
