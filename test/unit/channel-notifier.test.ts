import assert from "node:assert/strict";
import { ChannelNotifier } from "../../src/channel-notifier.ts";
import { FakeNotifierNamespace } from "../support/fake-notifier-namespace.ts";
import { TestSuite } from "../support/test-suite.ts";

class ChannelNotifierTest extends TestSuite {
  #notifier(namespace: FakeNotifierNamespace): ChannelNotifier {
    return new ChannelNotifier(namespace as unknown as ConstructorParameters<typeof ChannelNotifier>[0]);
  }

  async listensOnTheChannelsOwnNotifier(): Promise<void> {
    const namespace = new FakeNotifierNamespace();
    const callback = (): void => {};
    await this.#notifier(namespace).listen("orders-abc", "l1", callback);
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "thisIsWhereIAm", args: ["l1", callback] }]);
  }

  async leavesByListenerId(): Promise<void> {
    const namespace = new FakeNotifierNamespace();
    await this.#notifier(namespace).leave("orders-abc", "l1");
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "iAmGone", args: ["l1"] }]);
  }

  async ringsAndReportsHowManyListened(): Promise<void> {
    const namespace = new FakeNotifierNamespace();
    assert.equal(await this.#notifier(namespace).ring("orders-abc"), 2);
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "notify", args: [] }]);
  }
}

new ChannelNotifierTest().register();
