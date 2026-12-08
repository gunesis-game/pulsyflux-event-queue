import assert from "node:assert/strict";
import { SchemaRegistry } from "../../src/schema-registry.ts";
import { TestSuite } from "../support/test-suite.ts";

class SchemaRegistryTest extends TestSuite {
  readonly #schema = { type: "object", required: ["n"], properties: { n: { type: "integer" } } };

  rejectsSchemasThatAreNotObjects(): void {
    const registry = new SchemaRegistry("2020-12");
    for (const schema of [[1], "x", null, 3]) assert.match(registry.register("h", schema) ?? "", /JSON object/);
    assert.equal(registry.has("h"), false);
  }

  registersAndValidates(): void {
    const registry = new SchemaRegistry("2020-12");
    assert.equal(registry.register("h", this.#schema), null);
    assert.ok(registry.has("h"));
    assert.deepEqual(registry.validate("h", { n: 1 }), []);
    assert.ok(registry.validate("h", { n: "one" }).length > 0);
    assert.ok(registry.validate("h", {}).length > 0);
  }

  returnsTheRegisteredSchema(): void {
    const registry = new SchemaRegistry("2020-12");
    assert.equal(registry.schema("h"), null);
    registry.register("h", this.#schema);
    assert.deepEqual(registry.schema("h"), this.#schema);
  }

  validatingAnUnknownSchemaThrows(): void {
    assert.throws(() => new SchemaRegistry("2020-12").validate("missing", {}), /not registered/);
  }
}

new SchemaRegistryTest().register();
