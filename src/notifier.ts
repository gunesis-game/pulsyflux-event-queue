import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";
import { ListenerList } from "./listener-list.ts";

/** A callback that arrives over RPC as a stub; dup() keeps it past the call. */
type Callback = (() => unknown) & { dup(): () => unknown };

/**
 * A channel's Notifier: one Durable Object per channel, named by its channel_id.
 * It stores nothing: no messages (they stay in the channel's queue), no schemas,
 * nothing on disk. It holds in memory only callbacks into Worker runs:
 *
 * - doorbells, one per open SSE stream; a publish calls `notify()`, which rings them;
 * - references to Worker copies' schema caches. A copy that lacks the channel's
 *   schema asks the Notifier, which asks the references until one answers. The
 *   schema passes through; the Notifier never keeps it.
 *
 * The runtime constructs Durable Objects, so nothing can be injected: it creates
 * its own ListenerLists. When the last callback leaves it holds nothing and
 * Cloudflare may evict it; the next caller starts a fresh one.
 */
export class Notifier extends DurableObject<Env> {
  readonly #doorbells = new ListenerList();
  readonly #schemaSources = new ListenerList();

  /**
   * "Here I am": leaves a reference to the caller's schema cache and, for a
   * subscriber, its doorbell. When the caller lacks the schema, it is fetched from
   * another reference and returned in the same call; otherwise returns null.
   */
  async thisIsWhereIAm(id: string, doorbell: Callback | null, schemaSource: Callback, needSchema: boolean): Promise<unknown> {
    const schema = needSchema ? await this.#schemaSources.firstAnswer() : null;
    if (doorbell) this.#doorbells.add(id, doorbell.dup());
    this.#schemaSources.add(id, schemaSource.dup());
    return schema;
  }

  iAmGone(id: string): void {
    this.#doorbells.remove(id);
    this.#schemaSources.remove(id);
  }

  /** The channel's schema from any Worker copy that holds it, or null. */
  askForSchema(): Promise<unknown> {
    return this.#schemaSources.firstAnswer();
  }

  /** Rings every doorbell, fire and forget; returns how many were rung. */
  notify(): number {
    return this.#doorbells.notifyAll();
  }
}
