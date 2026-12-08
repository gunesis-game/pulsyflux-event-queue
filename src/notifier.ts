import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";
import { ListenerList } from "./listener-list.ts";

/**
 * A channel's doorbell: one Durable Object per channel, named by its channel_id.
 * It stores no messages (they stay in the channel's queue) and writes nothing to
 * disk. It only holds, in memory, a callback from each Worker run that has a
 * subscriber's SSE stream open; a publish calls `notify()`, which calls them all.
 *
 * The runtime constructs Durable Objects, so nothing can be injected: it creates
 * its own ListenerList. When the last listener leaves it holds nothing and
 * Cloudflare may hibernate or evict it; the next listener starts a fresh one.
 */
export class Notifier extends DurableObject<Env> {
  readonly #listeners = new ListenerList();

  /** Registers a subscriber's callback; the callback arrives as an RPC stub, kept with dup(). */
  thisIsWhereIAm(id: string, callback: (() => unknown) & { dup(): () => unknown }): void {
    this.#listeners.add(id, callback.dup());
  }

  iAmGone(id: string): void {
    this.#listeners.remove(id);
  }

  /** Rings every listener, fire and forget; returns how many were rung. */
  notify(): number {
    return this.#listeners.notifyAll();
  }
}
