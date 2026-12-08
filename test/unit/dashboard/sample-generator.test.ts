import assert from "node:assert/strict";
import { SampleGenerator } from "../../../public/js/sample-generator.js";
import { SchemaTemplates } from "../../../public/js/schema-templates.js";
import { SchemaRegistry } from "../../../src/schema-registry.ts";
import { TestSuite } from "../../support/test-suite.ts";

/** Checks generated samples with the same validator the Worker uses. */
class SampleGeneratorTest extends TestSuite {
  readonly #generator = new SampleGenerator(Math.random, () => crypto.randomUUID());

  validSamplesPassEveryTemplate(): void {
    for (const t of new SchemaTemplates().list()) {
      const registry = new SchemaRegistry("2020-12");
      assert.equal(registry.register(t.key, t.schema), null);
      for (let i = 0; i < 50; i++) {
        const data = this.#generator.valid(t.schema);
        assert.deepEqual(registry.validate(t.key, data), [], `${t.key}: ${JSON.stringify(data)}`);
      }
    }
  }

  invalidSamplesFailEveryTemplate(): void {
    for (const t of new SchemaTemplates().list()) {
      const registry = new SchemaRegistry("2020-12");
      registry.register(t.key, t.schema);
      for (let i = 0; i < 20; i++) {
        const { data, reason } = this.#generator.invalid(t.schema);
        assert.ok(registry.validate(t.key, data).length > 0, `${t.key} (${reason}): ${JSON.stringify(data)}`);
      }
    }
  }

  keepsStringsWithinTheirLengths(): void {
    const schema = { type: "string", minLength: 30, maxLength: 32 };
    for (let i = 0; i < 20; i++) {
      const s = this.#generator.valid(schema) as string;
      assert.ok(s.length >= 30 && s.length <= 32, s);
    }
  }
}

new SampleGeneratorTest().register();
