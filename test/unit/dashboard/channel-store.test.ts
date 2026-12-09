import assert from "node:assert/strict";
import { ChannelStore } from "../../../public/js/channel-store.js";
import { TestSuite } from "../../support/test-suite.ts";

/** An in-memory Storage. */
class MemoryStorage {
  readonly #items = new Map<string, string>();
  getItem(key: string): string | null { return this.#items.get(key) ?? null; }
  setItem(key: string, value: string): void { this.#items.set(key, value); }
}

class ChannelStoreTest extends TestSuite {
  readonly #hash = "0123456789abcdef0123456789abcdef";

  listsTheChannelsItKnowsWithTheirNames(): void {
    const store = new ChannelStore(new MemoryStorage(), "k", 32);
    store.set(`user-events-${this.#hash}`, { type: "object" });
    store.set(`orders-${this.#hash}`, { type: "object" });
    assert.deepEqual(store.channels(), [
      { channel_id: `orders-${this.#hash}`, name: "orders", schema_hash: this.#hash },
      { channel_id: `user-events-${this.#hash}`, name: "user-events", schema_hash: this.#hash },
    ]);
  }

  remembersAChannelOpenedByLinkWithoutItsSchema(): void {
    const store = new ChannelStore(new MemoryStorage(), "k", 32);
    store.add(`orders-${this.#hash}`);
    store.add("not-a-channel");
    assert.deepEqual(store.channels().map((c) => c.channel_id), [`orders-${this.#hash}`]);
    assert.equal(store.has(`orders-${this.#hash}`), false);
    assert.equal(store.get(`orders-${this.#hash}`), undefined);
  }

  addingAKnownChannelKeepsItsSchema(): void {
    const store = new ChannelStore(new MemoryStorage(), "k", 32);
    store.set(`orders-${this.#hash}`, { type: "object" });
    store.add(`orders-${this.#hash}`);
    assert.deepEqual(store.get(`orders-${this.#hash}`), { type: "object" });
  }
}

new ChannelStoreTest().register();
