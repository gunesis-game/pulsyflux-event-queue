import assert from "node:assert/strict";
import { SchemaFieldFactory } from "../../../public/js/schema-field-factory.js";
import { SchemaImporter } from "../../../public/js/schema-importer.js";
import { SchemaTemplates } from "../../../public/js/schema-templates.js";
import { TestSuite } from "../../support/test-suite.ts";

class SchemaFieldTest extends TestSuite {
  buildsAnObjectSchemaFromFields(): void {
    const factory = new SchemaFieldFactory();
    const root = factory.create("", "object");
    const id = factory.create("id", "string");
    id.maxLength = "12";
    id.format = "uuid";
    const qty = factory.create("qty", "integer");
    qty.required = false;
    qty.minimum = "1";
    const tags = factory.create("tags", "array");
    tags.maxItems = "3";
    const color = factory.create("color", "string");
    factory.retype(color, "enum");
    root.children.push(id, qty, tags, color, factory.create("", "string"));
    assert.deepEqual(root.toSchema(), {
      type: "object",
      properties: {
        id: { type: "string", maxLength: 12, format: "uuid" },
        qty: { type: "integer", minimum: 1 },
        tags: { type: "array", items: { type: "string" }, maxItems: 3 },
        color: { enum: ["red", "green", "blue"] },
      },
      required: ["id", "tags", "color"],
      additionalProperties: false,
    });
  }

  ignoresConstraintsThatAreNotNumbers(): void {
    const field = new SchemaFieldFactory().create("n", "string");
    field.minLength = "abc";
    field.maxLength = "-1";
    assert.deepEqual(field.toSchema(), { type: "string" });
  }

  findsDuplicateNames(): void {
    const factory = new SchemaFieldFactory();
    const root = factory.create("", "object");
    root.children.push(factory.create("a"), factory.create("a "), factory.create("b"));
    assert.deepEqual([...root.duplicateNames()], ["a"]);
  }

  everyTemplateRoundTripsThroughTheBuilder(): void {
    for (const t of new SchemaTemplates().list()) {
      const root = new SchemaImporter(new SchemaFieldFactory()).importRoot(t.schema);
      assert.deepEqual(this.#sorted(root.toSchema()), this.#sorted(t.schema), t.key);
    }
  }

  refusesSchemasTheBuilderCannotShow(): void {
    const importer = new SchemaImporter(new SchemaFieldFactory());
    assert.throws(() => importer.importRoot({ type: "string" }), /object at the top level/);
    assert.throws(() => importer.importRoot({ type: "object", properties: { a: { oneOf: [] } } }), /type/);
    assert.throws(() => importer.importRoot({ type: "object", properties: { a: { type: "string", const: "x" } } }), /"const"/);
    assert.throws(() => importer.importRoot({ type: "object", properties: { a: { enum: [1, 2] } } }), /plain strings/);
  }

  #sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((v) => this.#sorted(v));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, this.#sorted((value as Record<string, unknown>)[k])]));
    }
    return value;
  }
}

new SchemaFieldTest().register();
