import assert from "node:assert/strict";
import { ChannelNotifier } from "../../src/channel-notifier.ts";
import { Fixtures } from "../support/fixtures.ts";
import { FakeNotifierNamespace } from "../support/fake-notifier-namespace.ts";
import { TestSuite } from "../support/test-suite.ts";

class ChannelNotifierTest extends TestSuite {
  #notifier(f: Fixtures, namespace: FakeNotifierNamespace): ChannelNotifier {
    return new ChannelNotifier(
      namespace as unknown as ConstructorParameters<typeof ChannelNotifier>[0], f.registry, f.hasher, f.parser,
    );
  }

  async #channelId(f: Fixtures): Promise<string> {
    return `orders-${await f.schemaHash()}`;
  }

  async listensOnTheChannelsOwnNotifier(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    const doorbell = (): void => {};
    await this.#notifier(f, namespace).listen(channelId, "l1", doorbell);
    const [call] = namespace.calls;
    assert.equal(call.id, `id:${channelId}`);
    assert.equal(call.method, "thisIsWhereIAm");
    assert.equal(call.args[0], "l1");
    assert.equal(call.args[1], doorbell);
  }

  async leavesAReferenceToItsOwnSchemaCache(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    const notifier = this.#notifier(f, namespace);
    await notifier.listen(channelId, "l1", () => {});
    const source = namespace.calls[0].args[2] as () => unknown;
    assert.equal(source(), null); // this copy doesn't hold it yet
    f.registry.register(await f.schemaHash(), f.schema);
    assert.deepEqual(source(), f.schema);
  }

  async asksForTheSchemaOnlyWhenItLacksIt(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    const notifier = this.#notifier(f, namespace);
    await notifier.listen(channelId, "l1", () => {});
    f.registry.register(await f.schemaHash(), f.schema);
    await notifier.listen(channelId, "l2", () => {});
    assert.deepEqual(namespace.calls.map((c) => c.args[3]), [true, false]);
  }

  async adoptsTheSchemaAnotherCopyHolds(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    namespace.schemaAnswer = f.schema;
    await this.#notifier(f, namespace).listen(await this.#channelId(f), "l1", () => {});
    assert.ok(f.registry.has(await f.schemaHash()));
  }

  async fetchesTheSchemaFromAnotherCopy(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    namespace.schemaAnswer = f.schema;
    assert.equal(await this.#notifier(f, namespace).fetchSchema(await this.#channelId(f)), true);
    assert.ok(f.registry.has(await f.schemaHash()));
    assert.deepEqual(namespace.calls.map((c) => c.method), ["askForSchema"]);
  }

  async refusesASchemaThatDoesNotMatchTheChannel(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    namespace.schemaAnswer = { type: "string" };
    assert.equal(await this.#notifier(f, namespace).fetchSchema(await this.#channelId(f)), false);
    assert.equal(f.registry.has(await f.schemaHash()), false);
  }

  async reportsNoSchemaWhenNoCopyHoldsIt(): Promise<void> {
    const f = new Fixtures();
    assert.equal(await this.#notifier(f, new FakeNotifierNamespace()).fetchSchema(await this.#channelId(f)), false);
  }

  async offersTheSchemaWithoutADoorbellThenLeaves(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    f.registry.register(await f.schemaHash(), f.schema);
    await this.#notifier(f, namespace).offerSchema(channelId, 0);
    const [here, gone] = namespace.calls;
    assert.equal(here.method, "thisIsWhereIAm");
    assert.equal(here.args[1], null);
    assert.deepEqual((here.args[2] as () => unknown)(), f.schema);
    assert.deepEqual(gone, { id: `id:${channelId}`, method: "iAmGone", args: [here.args[0]] });
  }

  async leavesByListenerId(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    await this.#notifier(f, namespace).leave("orders-abc", "l1");
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "iAmGone", args: ["l1"] }]);
  }

  async ringsAndReportsHowManyListened(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    assert.equal(await this.#notifier(f, namespace).ring("orders-abc"), 2);
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "notify", args: [] }]);
  }
}

new ChannelNotifierTest().register();
