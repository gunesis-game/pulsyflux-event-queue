import assert from "node:assert/strict";
import { SchemaHasher as BrowserSchemaHasher } from "../../../public/js/schema-hasher.js";
import { SchemaTemplates } from "../../../public/js/schema-templates.js";
import { SchemaHasher } from "../../../src/schema-hasher.ts";
import { TestSuite } from "../../support/test-suite.ts";

/** The dashboard previews channel ids, so its hash must equal the Worker's. */
class BrowserSchemaHasherTest extends TestSuite {
  async matchesTheWorkersHash(): Promise<void> {
    const browser = new BrowserSchemaHasher(32, crypto.subtle);
    const worker = new SchemaHasher(32);
    for (const t of new SchemaTemplates().list()) {
      assert.equal(await browser.hash(t.schema), await worker.hash(t.schema), t.key);
    }
    const unordered = { b: [1, { z: true, a: null }], a: "x" };
    assert.equal(await browser.hash(unordered), await worker.hash(unordered));
  }
}

new BrowserSchemaHasherTest().register();
