/**
 * One node of the schema maker: a named field with a type, constraints and, for
 * objects and arrays, nested fields. The root of a schema is a field of type
 * "object" with no name. Constraint values are kept as typed into the form
 * (strings); `toSchema()` turns them into JSON Schema keywords.
 */
export class SchemaField {
  /** @param {number} id unique per maker session, used as the DOM key */
  constructor(id, name, type) {
    this.id = id;
    this.name = name;
    this.type = type; // string | number | integer | boolean | enum | array | object
    this.required = true;
    this.title = "";
    this.description = "";
    this.minLength = "";
    this.maxLength = "";
    this.pattern = "";
    this.format = "";
    this.enumValues = "";
    this.minimum = "";
    this.maximum = "";
    this.minItems = "";
    this.maxItems = "";
    /** @type {SchemaField | null} the item type of an array */
    this.items = null;
    /** @type {SchemaField[]} the properties of an object */
    this.children = [];
    this.additionalProperties = false;
  }

  toSchema() {
    const s = {};
    if (this.title.trim()) s.title = this.title.trim();
    if (this.description.trim()) s.description = this.description.trim();
    switch (this.type) {
      case "string":
        s.type = "string";
        this.#int(s, "minLength", this.minLength);
        this.#int(s, "maxLength", this.maxLength);
        if (this.pattern) s.pattern = this.pattern;
        if (this.format) s.format = this.format;
        break;
      case "number":
      case "integer":
        s.type = this.type;
        this.#num(s, "minimum", this.minimum);
        this.#num(s, "maximum", this.maximum);
        break;
      case "boolean":
        s.type = "boolean";
        break;
      case "enum":
        s.enum = this.enumList();
        break;
      case "array":
        s.type = "array";
        s.items = this.items ? this.items.toSchema() : {};
        this.#int(s, "minItems", this.minItems);
        this.#int(s, "maxItems", this.maxItems);
        break;
      case "object": {
        s.type = "object";
        const named = this.children.filter((c) => c.name.trim());
        s.properties = Object.fromEntries(named.map((c) => [c.name.trim(), c.toSchema()]));
        const required = named.filter((c) => c.required).map((c) => c.name.trim());
        if (required.length) s.required = [...new Set(required)];
        s.additionalProperties = this.additionalProperties;
        break;
      }
    }
    return s;
  }

  /** Enum values typed as "a, b, c". */
  enumList() {
    return [...new Set(this.enumValues.split(",").map((v) => v.trim()).filter(Boolean))];
  }

  /** Names used more than once among this object's fields. */
  duplicateNames() {
    const seen = new Set();
    const dupes = new Set();
    for (const c of this.children) {
      const n = c.name.trim();
      if (n && seen.has(n)) dupes.add(n);
      seen.add(n);
    }
    return dupes;
  }

  #int(s, key, value) {
    const n = Number(value);
    if (String(value).trim() !== "" && Number.isInteger(n) && n >= 0) s[key] = n;
  }

  #num(s, key, value) {
    const n = Number(value);
    if (String(value).trim() !== "" && Number.isFinite(n)) s[key] = n;
  }
}
