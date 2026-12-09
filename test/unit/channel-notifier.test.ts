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

  async #holdSchema(f: Fixtures): Promise<void> {
    f.registry.register(await f.schemaHash(), f.schema);
  }

  async listensOverASocketToTheChannelsOwnNotifier(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    await this.#holdSchema(f);
    const socket = await this.#notifier(f, namespace).listen(channelId, () => {}, () => {});
    const [call] = namespace.calls;
    assert.equal(call.id, `id:${channelId}`);
    assert.equal(call.method, "fetch");
    assert.deepEqual(call.args[1], { Upgrade: "websocket" });
    assert.equal(socket, namespace.sockets[0]);
    assert.equal(namespace.sockets[0].accepted, true);
  }

  async ringsTheDoorbellWhenTheNotifierRings(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    let rung = 0;
    await this.#notifier(f, namespace).listen(await this.#channelId(f), () => rung++, () => {});
    namespace.sockets[0].receive(JSON.stringify({ type: "ring" }));
    namespace.sockets[0].receive("not json");
    assert.equal(rung, 1);
  }

  async answersSchemaQuestionsFromItsOwnCache(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    await this.#notifier(f, namespace).listen(await this.#channelId(f), () => {}, () => {});
    const socket = namespace.sockets[0];
    socket.receive(JSON.stringify({ type: "ask", id: "q1" }));
    await this.#holdSchema(f);
    socket.receive(JSON.stringify({ type: "ask", id: "q2" }));
    assert.deepEqual(socket.sent.map((t) => JSON.parse(t)), [
      { type: "answer", id: "q1", schema: null },
      { type: "answer", id: "q2", schema: f.schema },
    ]);
  }

  async reportsWhenTheSocketCloses(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    let closed = false;
    await this.#notifier(f, namespace).listen(await this.#channelId(f), () => {}, () => (closed = true));
    namespace.sockets[0].drop();
    assert.equal(closed, true);
  }

  async failsWhenTheNotifierRefusesASocket(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    namespace.acceptSockets = false;
    await assert.rejects(this.#notifier(f, namespace).listen(await this.#channelId(f), () => {}, () => {}), /426/);
  }

  async asksForTheSchemaOnlyWhenItLacksIt(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    const notifier = this.#notifier(f, namespace);
    await notifier.listen(channelId, () => {}, () => {});
    await this.#holdSchema(f);
    await notifier.listen(channelId, () => {}, () => {});
    assert.deepEqual(namespace.calls.map((c) => c.method), ["fetch", "askForSchema", "fetch"]);
  }

  async adoptsTheSchemaAnotherCopyHoldsWhenListening(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    namespace.schemaAnswer = f.schema;
    await this.#notifier(f, namespace).listen(await this.#channelId(f), () => {}, () => {});
    assert.ok(f.registry.has(await f.schemaHash()));
  }

  async leavingClosesTheSocket(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const notifier = this.#notifier(f, namespace);
    const socket = await notifier.listen(await this.#channelId(f), () => {}, () => {});
    notifier.leave(socket);
    assert.deepEqual(namespace.sockets[0].closed, { code: 1000, reason: "subscriber left" });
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

  async offersAReferenceToItsSchemaCacheThenLeaves(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    const channelId = await this.#channelId(f);
    await this.#holdSchema(f);
    await this.#notifier(f, namespace).offerSchema(channelId, 0);
    const [here, gone] = namespace.calls;
    assert.equal(here.method, "thisIsWhereIAm");
    assert.deepEqual((here.args[1] as () => unknown)(), f.schema);
    assert.deepEqual(gone, { id: `id:${channelId}`, method: "iAmGone", args: [here.args[0]] });
  }

  async ringsAndReportsHowManyListened(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeNotifierNamespace();
    assert.equal(await this.#notifier(f, namespace).ring("orders-abc"), 2);
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "notify", args: [] }]);
  }
}

new ChannelNotifierTest().register();
