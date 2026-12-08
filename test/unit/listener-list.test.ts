import assert from "node:assert/strict";
import { ListenerList } from "../../src/listener-list.ts";
import { TestSuite } from "../support/test-suite.ts";

class ListenerListTest extends TestSuite {
  async callsEveryListener(): Promise<void> {
    const list = new ListenerList();
    const rung: string[] = [];
    list.add("a", () => rung.push("a"));
    list.add("b", () => rung.push("b"));
    assert.equal(list.notifyAll(), 2);
    await this.#settle();
    assert.deepEqual(rung.sort(), ["a", "b"]);
  }

  async removesAListenerThatLeft(): Promise<void> {
    const list = new ListenerList();
    let disposed = false;
    const callback = Object.assign(() => {}, { [Symbol.dispose]: () => { disposed = true; } });
    list.add("a", callback);
    list.remove("a");
    assert.equal(list.size, 0);
    assert.equal(disposed, true);
    list.remove("a"); // leaving twice is harmless
  }

  async dropsAListenerWhoseCallbackFails(): Promise<void> {
    const list = new ListenerList();
    list.add("gone", () => { throw new Error("stub disposed"); });
    list.add("here", async () => {});
    list.notifyAll();
    await this.#settle();
    assert.equal(list.size, 1);
  }

  async replacesACallbackForTheSameId(): Promise<void> {
    const list = new ListenerList();
    const rung: string[] = [];
    list.add("a", () => rung.push("old"));
    list.add("a", () => rung.push("new"));
    list.notifyAll();
    await this.#settle();
    assert.deepEqual(rung, ["new"]);
  }

  #settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
}

new ListenerListTest().register();
