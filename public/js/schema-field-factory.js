import { SchemaField } from "./schema-field.js";

/** Creates schema maker fields, each with its own id. */
export class SchemaFieldFactory {
  #next = 1;

  create(name = "", type = "string") {
    const field = new SchemaField(this.#next++, name, type);
    if (type === "array") field.items = this.create("item", "string");
    return field;
  }

  /** Sets a field's type, giving an array its item field. */
  retype(field, type) {
    field.type = type;
    if (type === "array" && !field.items) field.items = this.create("item", "string");
    if (type === "enum" && !field.enumValues) field.enumValues = "red, green, blue";
  }
}
