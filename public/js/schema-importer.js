/**
 * Turns a JSON Schema back into schema maker fields, so a template or a hand-edited
 * schema can be shown in the builder. Throws for anything the builder can't show
 * exactly; the schema is then used as written.
 */
export class SchemaImporter {
  #factory;
  #common = ["title", "description"];
  #allowed = {
    string: ["type", "minLength", "maxLength", "pattern", "format"],
    number: ["type", "minimum", "maximum"],
    integer: ["type", "minimum", "maximum"],
    boolean: ["type"],
    enum: ["enum"],
    array: ["type", "items", "minItems", "maxItems"],
    object: ["type", "properties", "required", "additionalProperties"],
  };

  /** @param {import("./schema-field-factory.js").SchemaFieldFactory} factory */
  constructor(factory) {
    this.#factory = factory;
  }

  /** @returns {import("./schema-field.js").SchemaField} the root object field */
  importRoot(schema) {
    const root = this.#field("", schema, "");
    if (root.type !== "object") throw new Error("the builder needs an object at the top level");
    return root;
  }

  #field(name, schema, path) {
    if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error(`${path || "schema"} is not an object`);
    const type = "enum" in schema ? "enum" : schema.type;
    const allowed = this.#allowed[type];
    if (!allowed) throw new Error(`${path || "schema"}: type ${JSON.stringify(type)} isn't supported by the builder`);
    const extra = Object.keys(schema).filter((k) => !allowed.includes(k) && !this.#common.includes(k));
    if (extra.length) throw new Error(`${path || "schema"}: "${extra[0]}" isn't supported by the builder`);

    const field = this.#factory.create(name, type === "array" ? "string" : type);
    field.type = type;
    field.title = schema.title ?? "";
    field.description = schema.description ?? "";
    for (const key of ["minLength", "maxLength", "pattern", "format", "minimum", "maximum", "minItems", "maxItems"]) {
      if (key in schema) field[key] = String(schema[key]);
    }
    if (type === "enum") field.enumValues = this.#enum(schema.enum, path);
    if (type === "array") field.items = this.#field("item", schema.items ?? {}, `${path}[]`);
    if (type === "object") this.#object(field, schema, path);
    return field;
  }

  #object(field, schema, path) {
    const required = new Set(schema.required ?? []);
    for (const [name, child] of Object.entries(schema.properties ?? {})) {
      const sub = this.#field(name, child, path ? `${path}.${name}` : name);
      sub.required = required.has(name);
      field.children.push(sub);
    }
    if ("additionalProperties" in schema && typeof schema.additionalProperties !== "boolean") {
      throw new Error(`${path || "schema"}: additionalProperties must be true or false for the builder`);
    }
    field.additionalProperties = schema.additionalProperties ?? true;
  }

  #enum(values, path) {
    if (!Array.isArray(values) || !values.every((v) => typeof v === "string" && v.trim() === v && v && !v.includes(","))) {
      throw new Error(`${path || "schema"}: the builder supports enums of plain strings only`);
    }
    return values.join(", ");
  }
}
