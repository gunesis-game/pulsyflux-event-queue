import assert from "node:assert/strict";
import { ChannelIdParser } from "../../src/channel-id-parser.ts";
import { TestSuite } from "../support/test-suite.ts";

class ChannelIdParserTest extends TestSuite {
  readonly #parser = new ChannelIdParser("ch-", 32, 25);
  readonly #hash = "0123456789abcdef0123456789abcdef";

  acceptsValidNames(): void {
    for (const name of ["a", "orders", "user-events", "a".repeat(25)]) assert.ok(this.#parser.isValidName(name), name);
  }

  rejectsInvalidNames(): void {
    for (const name of ["", "-a", "a-", "Orders", "a_b", "a".repeat(26), 5, null]) {
      assert.equal(this.#parser.isValidName(name), false, String(name));
    }
  }

  parsesAChannelIdItCreated(): void {
    const id = this.#parser.create("user-events", this.#hash);
    const parsed = this.#parser.parse(id.toString());
    assert.equal(parsed?.name, "user-events");
    assert.equal(parsed?.schemaHash, this.#hash);
  }

  rejectsMalformedChannelIds(): void {
    for (const value of ["orders", `orders-${this.#hash.slice(1)}`, `Orders-${this.#hash}`, 42, undefined]) {
      assert.equal(this.#parser.parse(value), null, String(value));
    }
  }

  queueNameFitsTheQueueLimit(): void {
    const id = this.#parser.create("a".repeat(25), this.#hash);
    assert.equal(id.queueName, `ch-${"a".repeat(25)}-${this.#hash}`);
    assert.ok(id.queueName.length <= 63);
  }

  recognisesChannelQueuesOnly(): void {
    assert.equal(this.#parser.fromQueueName(`ch-orders-${this.#hash}`)?.name, "orders");
    assert.equal(this.#parser.fromQueueName(`other-orders-${this.#hash}`), null);
    assert.equal(this.#parser.fromQueueName("ch-orders"), null);
  }
}

new ChannelIdParserTest().register();
