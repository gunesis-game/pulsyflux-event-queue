import assert from "node:assert/strict";
import { HubClient } from "../../src/hub-client.ts";
import { Fixtures } from "../support/fixtures.ts";
import { FakeHubNamespace } from "../support/fake-hub-namespace.ts";
import { TestSuite } from "../support/test-suite.ts";

class HubClientTest extends TestSuite {
  #hub(f: Fixtures, namespace: FakeHubNamespace): HubClient {
    return new HubClient(
      namespace as unknown as ConstructorParameters<typeof HubClient>[0], f.registry, f.hasher, f.parser,
    );
  }

  async #channelId(f: Fixtures): Promise<string> {
    return `orders-${await f.schemaHash()}`;
  }

  async #holdSchema(f: Fixtures): Promise<void> {
    f.registry.register(await f.schemaHash(), f.schema);
  }

  async joinsOverASocketToTheChannelsOwnHub(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    const channelId = await this.#channelId(f);
    await this.#holdSchema(f);
    const socket = await this.#hub(f, namespace).join(channelId, () => {}, () => {});
    const [call] = namespace.calls;
    assert.equal(call.id, `id:${channelId}`);
    assert.equal(call.method, "fetch");
    assert.deepEqual(call.args[1], { Upgrade: "websocket" });
    assert.equal(socket, namespace.sockets[0]);
    assert.equal(namespace.sockets[0].accepted, true);
  }

  async passesEachEventItIsSent(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    const events: [string, string][] = [];
    await this.#hub(f, namespace).join(await this.#channelId(f), (id, event) => events.push([id, event]), () => {});
    namespace.sockets[0].receive(JSON.stringify({ type: "event", id: "e1", event: "{}" }));
    namespace.sockets[0].receive(JSON.stringify({ type: "event", id: "e2" }));
    namespace.sockets[0].receive("not json");
    assert.deepEqual(events, [["e1", "{}"]]);
  }

  async answersSchemaQuestionsFromItsOwnCache(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    await this.#hub(f, namespace).join(await this.#channelId(f), () => {}, () => {});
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
    const namespace = new FakeHubNamespace();
    let closed = false;
    await this.#hub(f, namespace).join(await this.#channelId(f), () => {}, () => (closed = true));
    namespace.sockets[0].drop();
    assert.equal(closed, true);
  }

  async failsWhenTheHubRefusesASocket(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    namespace.acceptSockets = false;
    await assert.rejects(this.#hub(f, namespace).join(await this.#channelId(f), () => {}, () => {}), /426/);
  }

  async asksForTheSchemaOnlyWhenItLacksIt(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    const channelId = await this.#channelId(f);
    const hub = this.#hub(f, namespace);
    await hub.join(channelId, () => {}, () => {});
    await this.#holdSchema(f);
    await hub.join(channelId, () => {}, () => {});
    assert.deepEqual(namespace.calls.map((c) => c.method), ["fetch", "askForSchema", "fetch"]);
  }

  async adoptsTheSchemaAnotherCopyHoldsWhenJoining(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    namespace.schemaAnswer = f.schema;
    await this.#hub(f, namespace).join(await this.#channelId(f), () => {}, () => {});
    assert.ok(f.registry.has(await f.schemaHash()));
  }

  async leavingClosesTheSocket(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    const hub = this.#hub(f, namespace);
    const socket = await hub.join(await this.#channelId(f), () => {}, () => {});
    hub.leave(socket);
    assert.deepEqual(namespace.sockets[0].closed, { code: 1000, reason: "subscriber left" });
  }

  async fetchesTheSchemaFromAnotherCopy(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    namespace.schemaAnswer = f.schema;
    assert.equal(await this.#hub(f, namespace).fetchSchema(await this.#channelId(f)), true);
    assert.ok(f.registry.has(await f.schemaHash()));
    assert.deepEqual(namespace.calls.map((c) => c.method), ["askForSchema"]);
  }

  async refusesASchemaThatDoesNotMatchTheChannel(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    namespace.schemaAnswer = { type: "string" };
    assert.equal(await this.#hub(f, namespace).fetchSchema(await this.#channelId(f)), false);
    assert.equal(f.registry.has(await f.schemaHash()), false);
  }

  async reportsNoSchemaWhenNoCopyHoldsIt(): Promise<void> {
    const f = new Fixtures();
    assert.equal(await this.#hub(f, new FakeHubNamespace()).fetchSchema(await this.#channelId(f)), false);
  }

  async offersAReferenceToItsSchemaCacheThenLeaves(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    const channelId = await this.#channelId(f);
    await this.#holdSchema(f);
    await this.#hub(f, namespace).offerSchema(channelId, 0);
    const [here, gone] = namespace.calls;
    assert.equal(here.method, "thisIsWhereIAm");
    assert.deepEqual((here.args[1] as () => unknown)(), f.schema);
    assert.deepEqual(gone, { id: `id:${channelId}`, method: "iAmGone", args: [here.args[0]] });
  }

  async publishesAndReportsHowManyItReached(): Promise<void> {
    const f = new Fixtures();
    const namespace = new FakeHubNamespace();
    assert.equal(await this.#hub(f, namespace).publish("orders-abc", "e1", "{}"), 2);
    assert.deepEqual(namespace.calls, [{ id: "id:orders-abc", method: "publish", args: ["e1", "{}"] }]);
  }
}

new HubClientTest().register();
