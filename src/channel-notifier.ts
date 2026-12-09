import type { ChannelIdParser } from "./channel-id-parser.ts";
import type { Notifier } from "./notifier.ts";
import type { SchemaHasher } from "./schema-hasher.ts";
import type { SchemaRegistry } from "./schema-registry.ts";

/**
 * Reaches a channel's Notifier Durable Object, named by the channel_id. Each call,
 * and opening a socket, is one Durable Object request and one subrequest of the
 * calling request; messages on an open socket are neither.
 *
 * A subscriber listens over a WebSocket, so the Notifier can hibernate between
 * publishes. The socket also answers the Notifier's schema questions from this
 * Worker copy's cache. A schema that comes back from another copy is loaded only
 * if it hashes to the value in channel_id.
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
   * Opens a socket to the channel's Notifier: `doorbell` runs on every publish,
   * `onClosed` once the socket closes. If this copy lacks the schema it asks for it
   * (one more request). Returns the socket, to hand back to `leave`.
   */
  async listen(channelId: string, doorbell: () => void, onClosed: () => void): Promise<WebSocket> {
    const hash = this.#hash(channelId);
    const res = await this.#stub(channelId).fetch("https://notifier/listen", { headers: { Upgrade: "websocket" } });
    const socket = res.webSocket;
    if (!socket) throw new Error(`the Notifier refused a socket (${res.status})`);
    socket.accept();
    socket.addEventListener("message", (e) => this.#hear(socket, hash, e.data, doorbell));
    socket.addEventListener("close", () => onClosed());
    socket.addEventListener("error", () => onClosed());
    if (!this.#registry.has(hash)) await this.fetchSchema(channelId);
    return socket;
  }

  /** Closes a listening socket; the Notifier forgets it. Costs no request. */
  leave(socket: WebSocket): void {
    try {
      socket.close(1000, "subscriber left");
    } catch {
      // already closed
    }
  }

  /**
   * Leaves a reference to this copy's schema cache for `holdMs`, then leaves. Run
   * after creating a channel (in waitUntil), so a publish that follows on another
   * Worker copy finds the schema. Waiting uses no CPU.
   */
  async offerSchema(channelId: string, holdMs: number): Promise<void> {
    const hash = this.#hash(channelId);
    const id = crypto.randomUUID();
    const schemaSource = (): unknown => this.#registry.schema(hash);
    const stub = this.#stub(channelId);
    await stub.thisIsWhereIAm(id, schemaSource as never);
    try {
      await new Promise((resolve) => setTimeout(resolve, holdMs));
    } finally {
      await stub.iAmGone(id);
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

  /** A message from the Notifier: a ring, or a question for this copy's schema. */
  #hear(socket: WebSocket, hash: string, data: unknown, doorbell: () => void): void {
    let msg: { type?: string; id?: string };
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (msg?.type === "ring") doorbell();
    else if (msg?.type === "ask") this.#answer(socket, msg.id, this.#registry.schema(hash));
  }

  #answer(socket: WebSocket, id: unknown, schema: unknown): void {
    try {
      socket.send(JSON.stringify({ type: "answer", id, schema }));
    } catch {
      // the socket is closing; the Notifier stops waiting on its own
    }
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
