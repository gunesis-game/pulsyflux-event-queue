/**
 * Publishes to the selected channel: a JSON editor with valid and invalid samples
 * made from the schema, a payload size gauge, and bursts of random messages.
 * Dispatches "published" (detail: { id }) for each message the service accepted.
 */
export class PublisherView extends EventTarget {
  #root;
  #dom;
  #api;
  #store;
  #generator;
  #hasher;
  #meter;
  #toaster;
  #channel = null;
  #maxBody = 120_000;
  #burst = null; // AbortController of a running burst
  #ui = {};

  constructor(root, dom, api, store, generator, hasher, meter, toaster) {
    super();
    this.#root = root;
    this.#dom = dom;
    this.#api = api;
    this.#store = store;
    this.#generator = generator;
    this.#hasher = hasher;
    this.#meter = meter;
    this.#toaster = toaster;
    this.setChannel(null);
  }

  setLimits(limits) {
    this.#maxBody = limits.max_body_bytes;
    this.#updateSize();
  }

  /** @param {{ channel_id: string, name: string, schema_hash: string } | null} channel */
  setChannel(channel) {
    this.#stopBurst();
    this.#channel = channel;
    const d = this.#dom;
    if (!channel) {
      d.fill(this.#root, d.el("div", { class: "panel-head" }, d.el("h2", {}, "Publish")),
        d.el("p", { class: "empty" }, "Pick or create a channel to publish to it."));
      return;
    }
    const schema = this.#store.get(channel.channel_id);
    const ui = (this.#ui = {});
    ui.editor = d.el("textarea", {
      class: "input code", rows: 9, spellcheck: "false", "aria-label": "Message data (JSON)",
      oninput: () => this.#updateSize(),
      onkeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") this.#send(); },
    });
    ui.size = d.el("div", { class: "meter meter-thin", role: "meter", "aria-label": "Request size", "aria-valuemin": 0, "aria-valuemax": 100 },
      d.el("div", { class: "meter-fill status-bg-good" }));
    ui.sizeText = d.el("span", { class: "mono muted" }, "");
    ui.result = d.el("div", { class: "result", "aria-live": "polite" });
    ui.count = d.el("input", { class: "input input-num", type: "number", min: 1, max: 200, value: "10", "aria-label": "Messages in burst" });
    ui.every = d.el("input", { class: "input input-num", type: "number", min: 0, max: 5000, step: 50, value: "250", "aria-label": "Milliseconds between messages" });
    ui.burstBtn = d.el("button", { class: "btn btn-ghost", onclick: () => (this.#burst ? this.#stopBurst() : this.#startBurst()) }, "Start burst");

    d.fill(this.#root,
      d.el("div", { class: "panel-head" },
        d.el("h2", {}, "Publish to ", d.el("span", { class: "accent" }, channel.name)),
        schema
          ? d.el("span", { class: "badge badge-good" }, "schema saved")
          : d.el("span", { class: "badge badge-warn" }, "schema unknown")),
      schema ? null : this.#schemaPrompt(channel),
      ui.editor,
      d.el("div", { class: "size-row" }, ui.size, ui.sizeText),
      d.el("div", { class: "row wrap" },
        d.el("button", { class: "btn btn-ghost", disabled: !schema, onclick: () => this.#fill(false), title: "Random data that fits the schema" }, "🎲 Valid sample"),
        d.el("button", { class: "btn btn-ghost", disabled: !schema, onclick: () => this.#fill(true), title: "Data that breaks the schema, to see the 422" }, "💥 Invalid sample"),
        d.el("span", { class: "spacer" }),
        d.el("button", { class: "btn btn-primary", onclick: () => this.#send(), title: "Ctrl+Enter" }, "Send ▶")),
      d.el("div", { class: "row wrap burst" },
        d.el("span", { class: "muted" }, "Burst"), ui.count, d.el("span", { class: "muted" }, "random messages, every"), ui.every,
        d.el("span", { class: "muted" }, "ms"), ui.burstBtn),
      ui.result);
    if (schema) this.#fill(false);
    else ui.editor.value = "{\n  \n}";
    this.#updateSize();
  }

  /** Asks for the schema of a channel this browser didn't create. */
  #schemaPrompt(channel) {
    const d = this.#dom;
    const area = d.el("textarea", { class: "input code", rows: 5, spellcheck: "false", placeholder: '{ "type": "object", ... }', "aria-label": "Channel schema" });
    const note = d.el("span", { class: "muted" }, "");
    const save = async () => {
      let schema;
      try {
        schema = JSON.parse(area.value);
      } catch {
        note.textContent = "That isn't valid JSON.";
        return;
      }
      if ((await this.#hasher.hash(schema)) !== channel.schema_hash) {
        note.textContent = "That schema's hash doesn't match this channel.";
        return;
      }
      this.#store.set(channel.channel_id, schema);
      this.#toaster.show("Schema saved for this channel", "good");
      this.dispatchEvent(new Event("schemasaved"));
      this.setChannel(channel);
    };
    return d.el("div", { class: "callout" },
      d.el("p", {}, "This browser doesn't have this channel's schema. Publishing still works while the Worker remembers it; when a Worker copy answers ",
        d.el("code", {}, "428"), ", the schema must be sent again. Paste it to enable samples and the retry."),
      area,
      d.el("div", { class: "row" }, d.el("button", { class: "btn btn-ghost btn-small", onclick: save }, "Save schema"), note));
  }

  #fill(invalid) {
    const schema = this.#store.get(this.#channel.channel_id);
    if (!schema) return;
    if (invalid) {
      const { data, reason } = this.#generator.invalid(schema);
      this.#ui.editor.value = JSON.stringify(data, null, 2);
      this.#note(`Invalid sample: ${reason}. Send it to see the service refuse it.`);
    } else {
      this.#ui.editor.value = JSON.stringify(this.#generator.valid(schema), null, 2);
    }
    this.#updateSize();
  }

  /** Sends what's in the editor. */
  async #send() {
    let data;
    try {
      data = JSON.parse(this.#ui.editor.value);
    } catch (err) {
      this.#show({ status: 0, body: { error: `Not valid JSON: ${err.message}` } });
      return;
    }
    this.#show(await this.#publish(data));
  }

  async #publish(data) {
    const channel = this.#channel;
    try {
      const res = await this.#api.publish(channel.channel_id, data, this.#store.get(channel.channel_id));
      if (res.status === 200) {
        this.#meter.record(res.retried ? 2 : 1); // the publish; after a 428 also the hub's schema question
        this.dispatchEvent(new CustomEvent("published", { detail: { id: res.body.id } }));
      }
      return res;
    } catch (err) {
      return { status: 0, body: { error: `Network error: ${err.message}` } };
    }
  }

  async #startBurst() {
    const schema = this.#store.get(this.#channel.channel_id);
    if (!schema) {
      this.#toaster.show("Bursts need the channel's schema to make samples", "critical");
      return;
    }
    const count = Math.min(Math.max(Number(this.#ui.count.value) || 1, 1), 200);
    const every = Math.min(Math.max(Number(this.#ui.every.value) || 0, 0), 5000);
    const burst = (this.#burst = new AbortController());
    this.#ui.burstBtn.textContent = "Stop burst";
    let accepted = 0;
    let last = null;
    for (let i = 0; i < count && !burst.signal.aborted; i++) {
      last = await this.#publish(this.#generator.valid(schema));
      if (last.status === 200) accepted++;
      else break;
      this.#note(`Burst: ${accepted}/${count} accepted`);
      if (every) await new Promise((r) => setTimeout(r, every));
    }
    if (this.#burst === burst) {
      this.#burst = null;
      this.#ui.burstBtn.textContent = "Start burst";
    }
    if (last && last.status !== 200) this.#show(last);
    else this.#note(`Burst done: ${accepted}/${count} accepted`);
  }

  #stopBurst() {
    this.#burst?.abort();
    this.#burst = null;
    if (this.#ui.burstBtn) this.#ui.burstBtn.textContent = "Start burst";
  }

  #updateSize() {
    if (!this.#ui.editor || !this.#channel) return;
    const body = { channel_id: this.#channel.channel_id, data: this.#safeParse(this.#ui.editor.value) };
    const schema = this.#store.get(this.#channel.channel_id);
    const bytes = new TextEncoder().encode(JSON.stringify({ ...body, schema })).length;
    const ratio = bytes / this.#maxBody;
    const status = ratio >= 1 ? "critical" : ratio >= 0.7 ? "warning" : "good";
    const fill = this.#ui.size.firstChild;
    fill.className = `meter-fill status-bg-${status}`;
    fill.style.width = `${Math.max(Math.min(ratio, 1) * 100, 1)}%`;
    this.#ui.size.setAttribute("aria-valuenow", String(Math.round(Math.min(ratio, 1) * 100)));
    this.#ui.sizeText.textContent = `${bytes.toLocaleString("en")} B of ${this.#maxBody.toLocaleString("en")} B request limit (with schema)`;
  }

  #safeParse(text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  #note(text) {
    this.#dom.fill(this.#ui.result, this.#dom.el("span", { class: "muted" }, text));
  }

  #show(res) {
    const d = this.#dom;
    const kind = res.status === 200 ? "good" : res.status === 0 ? "critical" : res.status >= 500 ? "critical" : "warning";
    const words = { 200: "Sent", 400: "Bad request", 409: "Schema mismatch", 413: "Too large", 422: "Refused", 428: "Schema required", 500: "Service error" };
    d.fill(this.#ui.result,
      d.el("div", { class: "row wrap" },
        d.el("span", { class: `status status-${kind}` }, res.status ? `${res.status} ${words[res.status] ?? ""}` : "Not sent"),
        res.body?.id ? d.el("span", { class: "mono muted" }, `id ${res.body.id}`) : null,
        res.status === 200 ? d.el("span", {}, `reached ${res.body.delivered} ${res.body.delivered === 1 ? "subscriber" : "subscribers"}`) : null,
        res.retried ? d.el("span", { class: "badge" }, "resent with schema after 428") : null,
        res.body?.error && res.status !== 200 ? d.el("span", {}, res.body.error) : null),
      Array.isArray(res.body?.details) && res.body.details.length
        ? d.el("ul", { class: "errors" }, res.body.details.slice(0, 6).map((e) =>
          d.el("li", {}, d.el("code", {}, e.instanceLocation ?? ""), " ", e.error ?? JSON.stringify(e))))
        : null);
  }
}
