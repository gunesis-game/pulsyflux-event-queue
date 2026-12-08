import type { ChannelDirectory } from "./channel-directory.ts";
import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { JsonBodyReader } from "./json-body-reader.ts";
import { QueueApiError } from "./queue-api-error.ts";
import type { QueueClient } from "./queue-client.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * POST /channels  { "name": "orders", "schema": { ... } }  →  201 { "channel_id": "orders-<hash>" }
 *
 * Creates the channel's queue with an HTTP pull consumer and keeps the schema in
 * memory. Refuses once the account holds `maxQueues` queues.
 */
export class CreateChannelHandler {
  readonly #client: QueueClient;
  readonly #directory: ChannelDirectory;
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #reader: JsonBodyReader;
  readonly #maxQueues: number;

  constructor(
    client: QueueClient,
    directory: ChannelDirectory,
    registry: SchemaRegistry,
    hasher: SchemaHasher,
    parser: ChannelIdParser,
    reader: JsonBodyReader,
    maxQueues: number,
  ) {
    this.#client = client;
    this.#directory = directory;
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#reader = reader;
    this.#maxQueues = maxQueues;
  }

  async handle(req: Request): Promise<Response> {
    const body = await this.#reader.read(req);
    if (body instanceof Response) return body;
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

    const queues = await this.#client.listQueues();
    this.#directory.index(queues);
    if (this.#directory.isNameTaken(queues, name)) {
      return Response.json({ error: "channel name already in use" }, { status: 409 });
    }
    if (queues.length >= this.#maxQueues) {
      return Response.json({ error: `queue limit reached (${queues.length}/${this.#maxQueues})` }, { status: 507 });
    }

    const channelId = this.#parser.create(name, hash);
    const queueId = await this.#createQueue(channelId);
    if (queueId instanceof Response) return queueId;

    this.#directory.remember(channelId, queueId);
    return Response.json({ channel_id: channelId.toString() }, { status: 201 });
  }

  /** Creates the queue and its pull consumer; removes the queue if the consumer fails. */
  async #createQueue(channelId: ChannelId): Promise<string | Response> {
    let queueId: string;
    try {
      queueId = (await this.#client.createQueue(channelId.queueName)).queue_id;
    } catch (err) {
      if (err instanceof QueueApiError && err.status === 409) {
        return Response.json({ error: "channel name already in use" }, { status: 409 });
      }
      throw err;
    }
    try {
      await this.#client.addPullConsumer(queueId);
    } catch (err) {
      await this.#client.deleteQueue(queueId).catch(() => {}); // don't leave a queue nobody can read
      throw err;
    }
    return queueId;
  }
}
