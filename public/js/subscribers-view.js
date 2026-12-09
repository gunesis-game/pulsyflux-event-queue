/**
 * The subscriber lanes: state, events received and how many streams each opened.
 * Dispatches "add" (detail: { count }), "remove" (detail: { slot }) and "stopall".
 */
export class SubscribersView extends EventTarget {
  #root;
  #dom;
  #lanes;
  #head;
  #max;
  #states = {
    connecting: { icon: "◌", label: "connecting" },
    live: { icon: "●", label: "live" },
    reconnecting: { icon: "↻", label: "reconnecting" },
    failing: { icon: "✕", label: "failing" },
    stopped: { icon: "■", label: "stopped" },
  };

  /**
   * @param {HTMLElement} root
   * @param {import("./dom.js").Dom} dom
   * @param {number} max most subscribers at once (one per colour)
   */
  constructor(root, dom, max) {
    super();
    this.#root = root;
    this.#dom = dom;
    this.#max = max;
    const d = dom;
    this.#head = d.el("h2", {}, "Subscribers");
    this.#lanes = d.el("div", { class: "lanes" });
    d.fill(root,
      d.el("div", { class: "panel-head" }, this.#head,
        d.el("div", { class: "row" },
          d.el("button", { class: "btn btn-primary btn-small", "data-add": "1", onclick: () => this.#add(1) }, "+ 1"),
          d.el("button", { class: "btn btn-ghost btn-small", "data-add": "3", onclick: () => this.#add(3) }, "+ 3"),
          d.el("button", { class: "btn btn-ghost btn-small", onclick: () => this.dispatchEvent(new Event("stopall")) }, "Stop all"))),
      d.el("p", { class: "hint" }, "Every subscriber gets every message published while it is connected; nothing is kept for later."),
      this.#lanes);
  }

  /** @param {import("./simulated-subscriber.js").SimulatedSubscriber[]} subscribers */
  render(subscribers, enabled) {
    const d = this.#dom;
    this.#head.textContent = `Subscribers · ${subscribers.length}/${this.#max}`;
    for (const b of this.#root.querySelectorAll("[data-add]")) {
      b.disabled = !enabled || subscribers.length + Number(b.dataset.add) > this.#max;
    }
    if (subscribers.length === 0) {
      d.fill(this.#lanes, d.el("p", { class: "empty" }, enabled ? "Add subscribers to watch messages arrive." : "Pick a channel first."));
      return;
    }
    d.fill(this.#lanes, [...subscribers].sort((a, b) => a.slot - b.slot).map((s) => this.#lane(s)));
  }

  #lane(s) {
    const d = this.#dom;
    const st = this.#states[s.state];
    return d.el("div", { class: "lane" },
      d.el("span", { class: `lane-chip series-bg-${s.slot + 1}` }, s.label),
      d.el("div", { class: "lane-body" },
        d.el("div", { class: "lane-top" },
          d.el("span", { class: `state state-${s.state}`, title: s.lastError || st.label },
            d.el("span", { "aria-hidden": "true" }, st.icon), ` ${st.label}`),
          d.el("span", { class: "lane-count" }, d.el("b", {}, String(s.received)), " received")),
        d.el("div", { class: "lane-foot muted" },
          `stream #${s.streams || "–"}`,
          s.state === "failing" && s.lastError ? d.el("span", { class: "lane-error" }, ` · ${s.lastError}`) : null)),
      d.el("button", {
        class: "btn btn-icon", "aria-label": `Remove ${s.label}`, title: `Remove ${s.label}`,
        onclick: () => this.dispatchEvent(new CustomEvent("remove", { detail: { slot: s.slot } })),
      }, "✕"));
  }

  #add(count) {
    this.dispatchEvent(new CustomEvent("add", { detail: { count } }));
  }
}
