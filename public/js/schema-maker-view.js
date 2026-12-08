/**
 * The "New channel" dialog: a visual JSON Schema builder with templates, a live
 * schema preview (editable as JSON), example data, and the channel_id the service
 * will give the channel. Dispatches "created" (detail: { channelId }) on success.
 */
export class SchemaMakerView extends EventTarget {
  #dialog;
  #dom;
  #factory;
  #importer;
  #templates;
  #hasher;
  #generator;
  #highlighter;
  #api;
  #store;
  #toaster;

  #root = null; // the root SchemaField
  #raw = null; // schema text while edited as JSON
  #open = new Set(); // ids of fields with their options shown
  #tab = "schema";
  #maxName = 25;
  #maxQueueName = 63;
  #queuePrefix = "ch-";
  #hashLength = 32;
  #previewSeq = 0;
  #ui = {};
  #types = [
    ["string", "Aa", "Text"],
    ["number", "1.5", "Number"],
    ["integer", "123", "Integer"],
    ["boolean", "◐", "Yes / no"],
    ["enum", "≡", "One of"],
    ["array", "[ ]", "List"],
    ["object", "{ }", "Object"],
  ];
  #formats = ["", "email", "uri", "date-time", "date", "uuid"];

  constructor(dialog, dom, factory, importer, templates, hasher, generator, highlighter, api, store, toaster) {
    super();
    this.#dialog = dialog;
    this.#dom = dom;
    this.#factory = factory;
    this.#importer = importer;
    this.#templates = templates;
    this.#hasher = hasher;
    this.#generator = generator;
    this.#highlighter = highlighter;
    this.#api = api;
    this.#store = store;
    this.#toaster = toaster;
    this.#build();
  }

  setLimits(limits) {
    this.#maxName = limits.max_channel_name_length;
    this.#maxQueueName = limits.max_queue_name_length;
  }

  open() {
    this.#ui.error.textContent = "";
    this.#ui.name.value = "";
    this.#useTemplate(this.#templates.list()[0]);
    this.#dialog.showModal();
    this.#ui.name.focus();
  }

  // ── layout ────────────────────────────────────────────────────────────────

  #build() {
    const d = this.#dom;
    const ui = this.#ui;
    ui.name = d.el("input", {
      class: "input input-lg mono", id: "maker-name", autocomplete: "off", spellcheck: "false",
      placeholder: "orders", oninput: () => this.#refresh(),
    });
    ui.nameHint = d.el("span", { class: "muted" }, "");
    ui.title = d.el("input", { class: "input", placeholder: "Title (optional)", "aria-label": "Schema title", oninput: (e) => { this.#root.title = e.target.value; this.#refresh(); } });
    ui.description = d.el("input", { class: "input", placeholder: "Description (optional)", "aria-label": "Schema description", oninput: (e) => { this.#root.description = e.target.value; this.#refresh(); } });
    ui.tree = d.el("div", { class: "tree" });
    ui.builder = d.el("div", { class: "builder" }, d.el("div", { class: "row" }, ui.title, ui.description), ui.tree);
    ui.rawNote = d.el("div", { class: "callout", hidden: true });
    ui.templates = d.el("div", { class: "templates", role: "group", "aria-label": "Templates" },
      this.#templates.list().map((t) => d.el("button", { class: "template", onclick: () => this.#useTemplate(t) },
        d.el("span", { "aria-hidden": "true" }, t.icon), ` ${t.label}`)));

    ui.tabs = d.el("div", { class: "tabs", role: "tablist" },
      this.#tabButton("schema", "Schema"), this.#tabButton("sample", "Example data"));
    ui.preview = d.el("pre", { class: "json preview" });
    ui.editor = d.el("textarea", {
      class: "input code preview", spellcheck: "false", hidden: true, "aria-label": "Schema as JSON",
      oninput: () => { this.#raw = ui.editor.value; this.#refresh(); },
    });
    ui.editToggle = d.el("button", { class: "btn btn-ghost btn-small", onclick: () => this.#toggleRaw() }, "Edit as JSON");
    ui.reroll = d.el("button", { class: "btn btn-ghost btn-small", hidden: true, onclick: () => this.#refresh() }, "🎲 Another");
    ui.channelId = d.el("div", { class: "channel-id mono" });
    ui.queueMeter = d.el("div", { class: "meter meter-thin", role: "meter", "aria-label": "Queue name length" }, d.el("div", { class: "meter-fill status-bg-good" }));
    ui.queueText = d.el("span", { class: "mono muted" });
    ui.schemaSize = d.el("span", { class: "muted" });
    ui.error = d.el("div", { class: "form-error", role: "alert" });
    ui.create = d.el("button", { class: "btn btn-primary", onclick: () => this.#create() }, "Create channel");

    d.fill(this.#dialog,
      d.el("form", { method: "dialog", class: "maker", onsubmit: (e) => e.preventDefault() },
        d.el("header", { class: "maker-head" },
          d.el("div", {},
            d.el("h2", {}, "New channel"),
            d.el("p", { class: "muted" }, "A channel is one queue bound to one JSON Schema. Every message is checked against it.")),
          d.el("button", { class: "btn btn-icon", type: "button", "aria-label": "Close", onclick: () => this.#dialog.close() }, "✕")),
        d.el("div", { class: "maker-body" },
          d.el("section", { class: "maker-left" },
            d.el("label", { class: "field-label", for: "maker-name" }, "Channel name"),
            d.el("div", { class: "name-row" }, ui.name, ui.nameHint),
            d.el("div", { class: "field-label" }, "Start from"),
            ui.templates,
            d.el("div", { class: "field-label" }, "Message fields"),
            ui.rawNote,
            ui.builder),
          d.el("section", { class: "maker-right" },
            d.el("div", { class: "panel-head" }, ui.tabs, d.el("div", { class: "row" }, ui.reroll, ui.editToggle)),
            ui.preview, ui.editor,
            d.el("div", { class: "id-card" },
              d.el("div", { class: "field-label" }, "channel_id"),
              ui.channelId,
              d.el("div", { class: "size-row" }, ui.queueMeter, ui.queueText),
              ui.schemaSize))),
        d.el("footer", { class: "maker-foot" }, ui.error,
          d.el("button", { class: "btn btn-ghost", type: "button", onclick: () => this.#dialog.close() }, "Cancel"),
          ui.create)));
  }

  #tabButton(key, label) {
    return this.#dom.el("button", {
      type: "button", class: "tab", role: "tab", "data-tab": key, "aria-selected": String(this.#tab === key),
      onclick: () => {
        this.#tab = key;
        for (const b of this.#ui.tabs.children) b.setAttribute("aria-selected", String(b.dataset.tab === key));
        this.#refresh();
      },
    }, label);
  }

  // ── state changes ────────────────────────────────────────────────────────

  #useTemplate(template) {
    this.#raw = null;
    this.#open.clear();
    this.#root = this.#importer.importRoot(template.schema);
    const name = this.#ui.name.value.trim();
    const templateNames = this.#templates.list().map((t) => t.channel);
    if (!name || templateNames.includes(name)) this.#ui.name.value = template.channel;
    this.#renderTree();
  }

  #toggleRaw() {
    const ui = this.#ui;
    if (this.#raw === null) {
      this.#raw = JSON.stringify(this.#root.toSchema(), null, 2);
      ui.editor.value = this.#raw;
      this.#tab = "schema";
      for (const b of ui.tabs.children) b.setAttribute("aria-selected", String(b.dataset.tab === "schema"));
      this.#renderTree();
      ui.editor.focus();
      return;
    }
    try {
      this.#root = this.#importer.importRoot(JSON.parse(this.#raw));
      this.#raw = null;
      this.#renderTree();
    } catch (err) {
      this.#ui.error.textContent = `Can't show this in the builder: ${err.message}. Keep editing as JSON, or create the channel as written.`;
    }
  }

  /** The schema the channel will get, or an error message. */
  #schema() {
    if (this.#raw === null) return { schema: this.#root.toSchema() };
    try {
      const schema = JSON.parse(this.#raw);
      if (!schema || typeof schema !== "object" || Array.isArray(schema)) return { error: "The schema must be a JSON object." };
      return { schema };
    } catch (err) {
      return { error: `Not valid JSON: ${err.message}` };
    }
  }

  // ── field tree ───────────────────────────────────────────────────────────

  #renderTree() {
    const d = this.#dom;
    const ui = this.#ui;
    const raw = this.#raw !== null;
    ui.builder.hidden = raw;
    ui.rawNote.hidden = !raw;
    d.fill(ui.rawNote, "Editing the schema as JSON. Any draft 2020-12 keyword works here. ",
      d.el("button", { type: "button", class: "btn btn-ghost btn-small", onclick: () => this.#toggleRaw() }, "Back to builder"));
    ui.editor.hidden = !raw;
    ui.preview.hidden = raw && this.#tab === "schema";
    ui.editToggle.textContent = raw ? "Back to builder" : "Edit as JSON";
    ui.title.value = this.#root.title;
    ui.description.value = this.#root.description;
    d.fill(ui.tree, this.#children(this.#root, 0));
    this.#ui.error.textContent = "";
    this.#refresh();
  }

  /** An object's fields, plus its "add field" and "extra properties" controls. */
  #children(parent, depth) {
    const d = this.#dom;
    const dupes = parent.duplicateNames();
    return d.el("div", { class: "fields", "data-depth": depth },
      parent.children.length === 0 ? d.el("p", { class: "empty" }, "No fields: any object is accepted.") : null,
      parent.children.map((f, i) => this.#fieldRow(parent, f, i, depth, dupes)),
      d.el("div", { class: "row fields-foot" },
        d.el("button", {
          type: "button", class: "btn btn-ghost btn-small",
          onclick: () => {
            const f = this.#factory.create(this.#freeName(parent), "string");
            parent.children.push(f);
            this.#renderTree();
            this.#ui.tree.querySelector(`[data-field="${f.id}"] .field-name`)?.focus();
          },
        }, "+ Add field"),
        d.el("label", { class: "toggle", title: "additionalProperties" },
          d.el("input", { type: "checkbox", checked: parent.additionalProperties, onchange: (e) => { parent.additionalProperties = e.target.checked; this.#refresh(); } }),
          " allow other fields")));
  }

  #fieldRow(parent, f, index, depth, dupes) {
    const d = this.#dom;
    const isOpen = this.#open.has(f.id);
    const dupe = dupes.has(f.name.trim());
    const row = d.el("div", { class: `field type-${f.type}`, "data-field": f.id },
      d.el("div", { class: "field-row" },
        d.el("span", { class: "type-icon", "aria-hidden": "true" }, this.#typeIcon(f.type)),
        d.el("input", {
          class: `input field-name mono${dupe ? " invalid" : ""}`, value: f.name, placeholder: "field_name",
          "aria-label": "Field name", spellcheck: "false", title: dupe ? "This name is used twice" : "",
          oninput: (e) => { f.name = e.target.value; this.#refresh(); },
        }),
        this.#typeSelect(f),
        d.el("button", {
          type: "button", class: `pill${f.required ? " pill-on" : ""}`, "aria-pressed": String(f.required),
          onclick: () => { f.required = !f.required; this.#renderTree(); },
        }, f.required ? "required" : "optional"),
        d.el("button", {
          type: "button", class: `btn btn-icon${isOpen ? " active" : ""}`, "aria-expanded": String(isOpen),
          "aria-label": "Field options", title: "Options",
          onclick: () => { isOpen ? this.#open.delete(f.id) : this.#open.add(f.id); this.#renderTree(); },
        }, "⚙"),
        d.el("button", { type: "button", class: "btn btn-icon", "aria-label": "Move up", disabled: index === 0, onclick: () => this.#move(parent, index, -1) }, "↑"),
        d.el("button", { type: "button", class: "btn btn-icon", "aria-label": "Move down", disabled: index === parent.children.length - 1, onclick: () => this.#move(parent, index, 1) }, "↓"),
        d.el("button", {
          type: "button", class: "btn btn-icon danger", "aria-label": `Remove ${f.name || "field"}`,
          onclick: () => { parent.children.splice(index, 1); this.#renderTree(); },
        }, "✕")),
      isOpen ? this.#options(f) : this.#summary(f),
      this.#nested(f, depth));
    return row;
  }

  /** Objects show their fields; arrays show their item type. */
  #nested(f, depth) {
    const d = this.#dom;
    if (f.type === "object") return this.#children(f, depth + 1);
    if (f.type !== "array") return null;
    const item = f.items;
    return d.el("div", { class: "items", "data-depth": depth + 1 },
      d.el("div", { class: "field-row" },
        d.el("span", { class: "type-icon", "aria-hidden": "true" }, this.#typeIcon(item.type)),
        d.el("span", { class: "items-label muted" }, "each item is"),
        this.#typeSelect(item),
        d.el("button", {
          type: "button", class: `btn btn-icon${this.#open.has(item.id) ? " active" : ""}`, "aria-label": "Item options",
          onclick: () => { this.#open.has(item.id) ? this.#open.delete(item.id) : this.#open.add(item.id); this.#renderTree(); },
        }, "⚙")),
      this.#open.has(item.id) ? this.#options(item) : this.#summary(item),
      this.#nested(item, depth + 1));
  }

  #typeSelect(f) {
    const d = this.#dom;
    return d.el("select", {
      class: "input type-select", "aria-label": "Type", value: f.type,
      onchange: (e) => { this.#factory.retype(f, e.target.value); this.#renderTree(); },
    }, this.#types.map(([v, , label]) => d.el("option", { value: v }, label)));
  }

  /** One line of the constraints in force, shown when options are closed. */
  #summary(f) {
    const s = f.toSchema();
    const parts = [];
    if (s.format) parts.push(s.format);
    if (s.pattern) parts.push(`/${s.pattern}/`);
    if (s.enum) parts.push(s.enum.join(" | "));
    for (const [k, label] of [["minLength", "≥"], ["maxLength", "≤"], ["minimum", "≥"], ["maximum", "≤"], ["minItems", "≥"], ["maxItems", "≤"]]) {
      if (k in s) parts.push(`${label}${s[k]}${k.includes("Length") ? " chars" : k.includes("Items") ? " items" : ""}`);
    }
    if (s.description) parts.push(`“${s.description}”`);
    return parts.length ? this.#dom.el("div", { class: "field-summary muted" }, parts.join(" · ")) : null;
  }

  #options(f) {
    const d = this.#dom;
    const input = (key, label, attrs = {}) => d.el("label", { class: "opt" }, d.el("span", {}, label),
      d.el("input", { class: "input", value: f[key], ...attrs, oninput: (e) => { f[key] = e.target.value; this.#refresh(); } }));
    const controls = [];
    if (f.type === "string") {
      controls.push(input("minLength", "Min length", { type: "number", min: 0 }), input("maxLength", "Max length", { type: "number", min: 0 }),
        d.el("label", { class: "opt" }, d.el("span", {}, "Format"),
          d.el("select", { class: "input", value: f.format, onchange: (e) => { f.format = e.target.value; this.#refresh(); } },
            this.#formats.map((v) => d.el("option", { value: v }, v || "any text")))),
        input("pattern", "Pattern (regex)", { class: "input mono", placeholder: "^A-[0-9]{4}$" }));
    }
    if (f.type === "number" || f.type === "integer") {
      controls.push(input("minimum", "Minimum", { type: "number" }), input("maximum", "Maximum", { type: "number" }));
    }
    if (f.type === "enum") controls.push(input("enumValues", "Allowed values (comma separated)", { class: "input wide" }));
    if (f.type === "array") controls.push(input("minItems", "Min items", { type: "number", min: 0 }), input("maxItems", "Max items", { type: "number", min: 0 }));
    controls.push(input("description", "Description", { class: "input wide" }));
    return d.el("div", { class: "options" }, controls);
  }

  #move(parent, index, by) {
    const [f] = parent.children.splice(index, 1);
    parent.children.splice(index + by, 0, f);
    this.#renderTree();
  }

  #freeName(parent) {
    const used = new Set(parent.children.map((c) => c.name));
    for (let i = 1; ; i++) if (!used.has(`field_${i}`)) return `field_${i}`;
  }

  #typeIcon(type) {
    return this.#types.find(([v]) => v === type)?.[1] ?? "?";
  }

  // ── preview ──────────────────────────────────────────────────────────────

  /** Updates everything derived from the name and schema; never rebuilds inputs. */
  async #refresh() {
    const d = this.#dom;
    const ui = this.#ui;
    const seq = ++this.#previewSeq;
    const name = ui.name.value.trim();
    const nameProblem = this.#nameProblem(name);
    ui.nameHint.textContent = nameProblem ?? `${name.length}/${this.#maxName}`;
    ui.nameHint.className = nameProblem ? "hint-bad" : "muted";
    const { schema, error } = this.#problem() ?? this.#schema();
    const raw = this.#raw !== null;
    ui.reroll.hidden = this.#tab !== "sample";
    ui.editToggle.hidden = this.#tab !== "schema";
    ui.editor.hidden = !(raw && this.#tab === "schema");
    ui.preview.hidden = raw && this.#tab === "schema";

    if (error) {
      d.fill(ui.channelId, d.el("span", { class: "hint-bad" }, error));
      ui.create.disabled = true;
      return;
    }
    if (this.#tab === "schema" && !raw) d.fill(ui.preview, this.#highlighter.render(schema));
    if (this.#tab === "sample") d.fill(ui.preview, this.#highlighter.render(this.#generator.valid(schema)));

    const bytes = new TextEncoder().encode(JSON.stringify(schema)).length;
    ui.schemaSize.textContent = `Schema: ${bytes.toLocaleString("en")} B, sent along with a publish when the service asks (428).`;
    const hash = await this.#hasher.hash(schema);
    if (seq !== this.#previewSeq) return;
    const shownName = name || "name";
    d.fill(ui.channelId, d.el("span", { class: nameProblem ? "muted" : "" }, shownName), d.el("span", { class: "muted" }, "-"), d.el("span", { class: "accent" }, hash));
    const queueLength = this.#queuePrefix.length + shownName.length + 1 + this.#hashLength;
    const ratio = queueLength / this.#maxQueueName;
    ui.queueMeter.firstChild.className = `meter-fill status-bg-${ratio > 1 ? "critical" : ratio > 0.9 ? "warning" : "good"}`;
    ui.queueMeter.firstChild.style.width = `${Math.min(ratio, 1) * 100}%`;
    ui.queueText.textContent = `queue name ${queueLength}/${this.#maxQueueName} chars`;
    ui.create.disabled = Boolean(nameProblem);
  }

  /** A builder problem that blocks creating the channel, as { error }. */
  #problem() {
    if (this.#raw !== null) return null;
    const dupe = this.#firstDuplicate(this.#root);
    return dupe ? { error: `The field name "${dupe}" is used twice in one object.` } : null;
  }

  #firstDuplicate(field) {
    const [dupe] = field.duplicateNames();
    if (dupe) return dupe;
    for (const child of [...field.children, ...(field.items ? [field.items] : [])]) {
      const found = this.#firstDuplicate(child);
      if (found) return found;
    }
    return null;
  }

  #nameProblem(name) {
    if (!name) return "a name is required";
    if (name.length > this.#maxName) return `at most ${this.#maxName} characters`;
    if (!/^[a-z0-9-]+$/.test(name)) return "use a–z, 0–9 and -";
    if (name.startsWith("-") || name.endsWith("-")) return "can't start or end with -";
    return null;
  }

  async #create() {
    const ui = this.#ui;
    const name = ui.name.value.trim();
    const { schema, error } = this.#problem() ?? this.#schema();
    if (error || this.#nameProblem(name)) return;
    ui.create.disabled = true;
    ui.create.textContent = "Creating…";
    ui.error.textContent = "";
    try {
      const res = await this.#api.createChannel(name, schema);
      if (res.status === 201) {
        this.#store.set(res.body.channel_id, schema);
        this.#toaster.show(`Channel ${name} created`, "good");
        this.#dialog.close();
        this.dispatchEvent(new CustomEvent("created", { detail: { channelId: res.body.channel_id } }));
      } else {
        const why = { 409: "That name is already in use.", 503: "The new queue didn't get ready in time; try again.", 507: "The account's queue limit is reached." }[res.status];
        ui.error.textContent = `${res.status}: ${why ?? res.body.error ?? "could not create the channel"}`;
      }
    } catch (err) {
      ui.error.textContent = `Network error: ${err.message}`;
    } finally {
      ui.create.textContent = "Create channel";
      ui.create.disabled = false;
    }
  }
}
