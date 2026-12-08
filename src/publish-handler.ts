import type { ChannelDirectory } from "./channel-directory.ts";
import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { JsonBodyReader } from "./json-body-reader.ts";
import type { QueueClient } from "./queue-client.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * POST /publish  { "channel_id": "...", "data": ... }
 *
 * Validates `data` against the channel's schema and sends it to the channel's queue.
 * If this Worker copy doesn't hold the schema it answers 428: send the request again
 * with "schema" added. The schema must hash to the value in channel_id.
 */
export class PublishHandler {
  readonly #client: QueueClient;
  readonly #directory: ChannelDirectory;
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #reader: JsonBodyReader;

  constructor(
    client: QueueClient,
    directory: ChannelDirectory,
    registry: SchemaRegistry,
    hasher: SchemaHasher,
    parser: ChannelIdParser,
    reader: JsonBodyReader,
  ) {
    this.#client = client;
    this.#directory = directory;
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#reader = reader;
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

    const queueId = await this.#directory.queueIdFor(this.#client, channelId);
    if (!queueId) return Response.json({ error: "channel not found" }, { status: 404 });

    const event = {
      id: crypto.randomUUID(),
      channel_id: channelId.toString(),
      time: new Date().toISOString(),
      data: body.data,
    };
    await this.#client.sendMessage(queueId, JSON.stringify(event));
    return Response.json({ queued: true, id: event.id }, { status: 202 });
  }

  /** Makes sure the channel's schema is in memory; returns the error response if it can't be. */
  async #ensureSchema(channelId: ChannelId, schema: unknown): Promise<Response | null> {
    if (this.#registry.has(channelId.schemaHash)) return null;
    if (schema === undefined) {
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
