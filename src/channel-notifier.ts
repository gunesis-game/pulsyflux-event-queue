import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { Notifier } from "./notifier.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * Reaches a channel's Notifier Durable Object, named by the channel_id. Each call
 * is one Durable Object request and one subrequest of the calling request.
 *
 * Every "here I am" also leaves a reference to this Worker copy's schema cache: a
 * callback, like the doorbell, that answers with the channel's schema while this
 * run is alive. A schema that comes back from another copy is loaded only if it
 * hashes to the value in channel_id.
 */
export class ChannelNotifier {
  readonly #namespace: DurableObjectNamespace<Notifier>;
  readonly #registry: SchemaRegistry;
  readonly #hasher: SchemaHasher;
  readonly #parser: ChannelIdParser;

  constructor(
    namespace: DurableObjectNamespace<Notifier>,
    registry: SchemaRegistry,
    hasher: SchemaHasher,
    parser: ChannelIdParser,
  ) {
    this.#namespace = namespace;
    this.#registry = registry;
    this.#hasher = hasher;
    this.#parser = parser;
  }

  /**
   * Leaves `doorbell` (called on every publish) and this copy's schema reference with
   * the channel's Notifier. If this copy lacks the schema, it comes back in the same call.
   */
  async listen(channelId: string, listenerId: string, doorbell: () => void): Promise<void> {
    await this.#hereIAm(channelId, listenerId, doorbell);
  }

  async leave(channelId: string, listenerId: string): Promise<void> {
    await this.#stub(channelId).iAmGone(listenerId);
  }

  /**
   * Leaves only this copy's schema reference for `holdMs`, then leaves. Run after
   * creating a channel (in waitUntil), so a publish that follows on another Worker
   * copy finds the schema. Waiting uses no CPU.
   */
  async offerSchema(channelId: string, holdMs: number): Promise<void> {
    const id = crypto.randomUUID();
    await this.#hereIAm(channelId, id, null);
    try {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    } finally {
      await this.leave(channelId, id);
    }
  }

  /** Asks the channel's Notifier for the schema from another copy; true once this copy holds it. */
  async fetchSchema(channelId: string): Promise<boolean> {
    return this.#adopt(this.#hash(channelId), await this.#stub(channelId).askForSchema());
  }

  /** Rings the channel's listeners; returns how many were rung. */
  async ring(channelId: string): Promise<number> {
    return this.#stub(channelId).notify();
  }

  async #hereIAm(channelId: string, id: string, doorbell: (() => void) | null): Promise<void> {
    const hash = this.#hash(channelId);
    const schemaSource = (): unknown => this.#registry.schema(hash);
    const schema = await this.#stub(channelId).thisIsWhereIAm(
      id, doorbell as never, schemaSource as never, !this.#registry.has(hash),
    );
    await this.#adopt(hash, schema);
  }

  /** Loads a schema another copy sent, if it matches the hash; true when this copy holds it. */
  async #adopt(hash: string, schema: unknown): Promise<boolean> {
    if (this.#registry.has(hash)) return true;
    if (schema === null || schema === undefined) return false;
    if ((await this.#hasher.hash(schema)) !== hash) return false;
    return this.#registry.register(hash, schema) === null;
  }

  #hash(channelId: string): string {
    const id = this.#parser.parse(channelId);
    if (!id) throw new Error(`invalid channel_id ${channelId}`);
    return id.schemaHash;
  }

  #stub(channelId: string): DurableObjectStub<Notifier> {
    return this.#namespace.get(this.#namespace.idFromName(channelId));
  }
}
