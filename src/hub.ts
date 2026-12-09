import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";
import { SchemaHolders } from "./schema-holders.ts";
import { SchemaQuestion } from "./schema-question.ts";

/** A callback that arrives over RPC as a stub; dup() keeps it past the call. */
type Callback = (() => unknown) & { dup(): () => unknown };

/**
 * A channel's hub: one Durable Object per channel, named by its channel_id. Every
 * publish to the channel passes through it to every subscriber, wherever they are
 * connected. It stores nothing: a message is sent on and forgotten, schemas are
 * never kept, nothing is written to disk. In memory it holds only references:
 *
 * - one hibernatable WebSocket per open SSE stream. `publish()` sends the event down
 *   every socket. Between publishes the hub hibernates: the sockets stay connected
 *   and no duration is billed.
 * - callbacks into channel creators' schema caches, held for a short while after
 *   creating (`thisIsWhereIAm`). While one is held the hub can't hibernate.
 *
 * A Worker copy that lacks the channel's schema asks `askForSchema()`: the
 * creators' callbacks first, then every socket, whose Worker copies answer from
 * their own caches. The schema passes through; the hub never keeps it.
 *
 * The runtime constructs Durable Objects, so nothing can be injected: it creates
 * its own SchemaHolders and one SchemaQuestion per question.
 */
export class Hub extends DurableObject<Env> {
  readonly #holders = new SchemaHolders();
  readonly #questions = new Map<string, SchemaQuestion>();
  readonly #askTimeoutMs = 2_000;

  /** A subscriber's Worker run connects here with `Upgrade: websocket`. */
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected a WebSocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** Sends one event to every subscriber; returns how many it reached. */
  publish(id: string, event: string): number {
    const text = JSON.stringify({ type: "event", id, event });
    let reached = 0;
    for (const ws of this.ctx.getWebSockets()) if (this.#send(ws, text)) reached++;
    return reached;
  }

  /** "Here I am": a channel creator leaves a reference to its schema cache. */
  thisIsWhereIAm(id: string, schemaSource: Callback): void {
    this.#holders.add(id, schemaSource.dup());
  }

  iAmGone(id: string): void {
    this.#holders.remove(id);
  }

  /** The channel's schema from any Worker copy that holds it, or null. */
  async askForSchema(): Promise<unknown> {
    return (await this.#holders.firstAnswer()) ?? this.#askSockets();
  }

  webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer): void {
    let msg: { type?: string; id?: string; schema?: unknown };
    try {
      msg = JSON.parse(String(message));
    } catch {
      return;
    }
    if (msg?.type === "answer" && typeof msg.id === "string") this.#questions.get(msg.id)?.hear(msg.schema);
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // already closed
    }
  }

  async #askSockets(): Promise<unknown> {
    const id = crypto.randomUUID();
    const sockets = this.ctx.getWebSockets();
    const question = new SchemaQuestion(sockets.length, this.#askTimeoutMs);
    this.#questions.set(id, question);
    try {
      const text = JSON.stringify({ type: "ask", id });
      for (const ws of sockets) if (!this.#send(ws, text)) question.hear(null);
      return await question.answer();
    } finally {
      this.#questions.delete(id);
    }
  }

  /** Sends to one socket; false if it is gone (it then leaves getWebSockets on its own). */
  #send(ws: WebSocket, text: string): boolean {
    try {
      ws.send(text);
      return true;
    } catch {
      return false;
    }
  }
}
