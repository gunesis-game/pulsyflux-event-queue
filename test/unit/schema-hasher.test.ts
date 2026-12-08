import assert from "node:assert/strict";
import { SchemaHasher } from "../../src/schema-hasher.ts";
import { TestSuite } from "../support/test-suite.ts";

class SchemaHasherTest extends TestSuite {
  readonly #hasher = new SchemaHasher(32);

  async keyOrderDoesNotChangeTheHash(): Promise<void> {
    const a = await this.#hasher.hash({ type: "object", properties: { a: { type: "string" }, b: {} } });
    const b = await this.#hasher.hash({ properties: { b: {}, a: { type: "string" } }, type: "object" });
    assert.equal(a, b);
  }

  async differentSchemasHashDifferently(): Promise<void> {
    assert.notEqual(await this.#hasher.hash({ type: "string" }), await this.#hasher.hash({ type: "number" }));
  }

  async hashHasTheConfiguredLength(): Promise<void> {
    assert.match(await this.#hasher.hash({}), /^[a-f0-9]{32}$/);
    assert.match(await new SchemaHasher(12).hash({}), /^[a-f0-9]{12}$/);
  }

  canonicalJsonSortsKeysAtEveryLevel(): void {
    assert.equal(this.#hasher.canonicalJson({ b: [{ d: 1, c: 2 }], a: null }), '{"a":null,"b":[{"c":2,"d":1}]}');
  }
}

new SchemaHasherTest().register();
