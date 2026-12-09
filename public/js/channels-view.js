/**
 * The channel list. Dispatches "select" (detail: { channel }) and "create".
 */
export class ChannelsView extends EventTarget {
  #root;
  #dom;
  #store;
  #channels = [];
  #selected = null;
  #filter = "";
  #list;

  /**
   * @param {HTMLElement} root
   * @param {import("./dom.js").Dom} dom
   * @param {import("./channel-store.js").ChannelStore} store this browser's channels
   */
  constructor(root, dom, store) {
    super();
    this.#root = root;
    this.#dom = dom;
    this.#store = store;
    const d = dom;
    this.#list = d.el("ul", { class: "channel-list", role: "listbox", "aria-label": "Channels" });
    d.fill(root,
      d.el("div", { class: "panel-head" },
        d.el("h2", {}, "Channels"),
        d.el("button", { class: "btn btn-primary btn-small", onclick: () => this.dispatchEvent(new Event("create")) }, "+ New")),
      d.el("input", {
        class: "input search", type: "search", placeholder: "Filter channels", "aria-label": "Filter channels",
        oninput: (e) => { this.#filter = e.target.value.trim().toLowerCase(); this.#renderList(); },
      }),
      this.#list);
  }

  /** @param {{ channel_id: string, name: string, schema_hash: string }[]} channels */
  render(channels, selectedId) {
    this.#channels = channels;
    this.#selected = selectedId;
    this.#renderList();
  }

  showError(message) {
    this.#dom.fill(this.#list, this.#dom.el("li", { class: "empty" }, message));
  }

  #renderList() {
    const d = this.#dom;
    const shown = this.#channels.filter((c) => c.channel_id.includes(this.#filter));
    if (shown.length === 0) {
      d.fill(this.#list, d.el("li", { class: "empty" },
        this.#channels.length ? "No channel matches." : "No channels in this browser yet. Create one, or open a channel link."));
      return;
    }
    d.fill(this.#list, shown.map((c) => {
      const known = this.#store.has(c.channel_id);
      return d.el("li", {},
        d.el("button", {
          class: `channel${c.channel_id === this.#selected ? " selected" : ""}`,
          role: "option", "aria-selected": String(c.channel_id === this.#selected),
          onclick: () => this.dispatchEvent(new CustomEvent("select", { detail: { channel: c } })),
        },
          d.el("span", { class: "channel-bullet", "aria-hidden": "true" }, c.name.slice(0, 1).toUpperCase()),
          d.el("span", { class: "channel-text" },
            d.el("span", { class: "channel-name" }, c.name),
            d.el("span", { class: "channel-hash mono" }, `${c.schema_hash.slice(0, 8)}…${c.schema_hash.slice(-4)}`)),
          d.el("span", { class: `badge${known ? " badge-good" : ""}`, title: known ? "Schema saved in this browser" : "Schema not known in this browser" },
            known ? "schema ✓" : "schema ?")));
    }));
  }
}
