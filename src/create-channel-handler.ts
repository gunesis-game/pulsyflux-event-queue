import type { ChannelDirectory } from "./channel-directory.ts";
import type { ChannelId } from "./channel-id.ts";
import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { ChannelNotifier } from "./channel-notifier.ts";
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
 *
 * A new pull consumer takes a moment to go live, and until then a pull fails. So it
 * answers 201 only once the queue accepts pulls: it checks up to `readyAttempts`
 * times, `readyDelayMs` apart (each check is one Queue read). This happens once per
 * channel, at creation; nothing waits like this afterwards. If the queue never gets
 * ready it is deleted and the answer is 503, so the same create can simply be retried.
 *
 * After answering 201 this Worker copy keeps a reference to its schema cache with the
 * channel's Notifier for `schemaHoldMs` (in waitUntil), so a publish that follows on
 * another copy gets the schema from here instead of a 428.
 */
export class CreateChannelHandler {
  readonly #client: QueueClient;
  readonly #directory: ChannelDirectory;
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;
  readonly #reader: JsonBodyReader;
  readonly #maxQueues: number;
  readonly #readyAttempts: number;
  readonly #readyDelayMs: number;
  readonly #notifier: ChannelNotifier;
  readonly #schemaHoldMs: number;

  constructor(
    client: QueueClient,
    directory: ChannelDirectory,
    registry: SchemaRegistry,
    hasher: SchemaHasher,
    parser: ChannelIdParser,
    reader: JsonBodyReader,
    maxQueues: number,
    readyAttempts: number,
    readyDelayMs: number,
    notifier: ChannelNotifier,
    schemaHoldMs: number,
  ) {
    this.#client = client;
    this.#directory = directory;
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
    this.#reader = reader;
    this.#maxQueues = maxQueues;
    this.#readyAttempts = readyAttempts;
    this.#readyDelayMs = readyDelayMs;
    this.#notifier = notifier;
    this.#schemaHoldMs = schemaHoldMs;
  }

  async handle(req: Request, ctx: ExecutionContext): Promise<Response> {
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
    ctx.waitUntil(
      this.#notifier
        .offerSchema(channelId.toString(), this.#schemaHoldMs)
        .catch((err) => console.error("schema offer failed", err)),
    );
    return Response.json({ channel_id: channelId.toString() }, { status: 201 });
  }

  /**
   * Creates the queue and its pull consumer and waits until the queue accepts pulls.
   * Removes the queue if the consumer fails or never gets ready.
   */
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
      if (!(await this.#waitUntilPullable(queueId))) {
        await this.#client.deleteQueue(queueId);
        return Response.json(
          { error: "the channel's queue did not get ready in time; try again" },
          { status: 503, headers: { "Retry-After": "5" } },
        );
      }
    } catch (err) {
      await this.#client.deleteQueue(queueId).catch(() => {}); // don't leave a queue nobody can read
      throw err;
    }
    return queueId;
  }

  async #waitUntilPullable(queueId: string): Promise<boolean> {
    for (let attempt = 1; attempt <= this.#readyAttempts; attempt++) {
      if (await this.#client.isPullable(queueId)) return true;
      if (attempt < this.#readyAttempts) await new Promise((resolve) => setTimeout(resolve, this.#readyDelayMs));
    }
    return false;
  }
}
