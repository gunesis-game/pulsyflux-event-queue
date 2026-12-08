/** Received events, newest first, with the subscriber that got each one. */
export class EventLogView {
  #root;
  #dom;
  #highlighter;
  #list;
  #count;
  #paused = false;
  #total = 0;
  #max = 150;

  /**
   * @param {HTMLElement} root
   * @param {import("./dom.js").Dom} dom
   * @param {import("./json-highlighter.js").JsonHighlighter} highlighter
   */
  constructor(root, dom, highlighter) {
    this.#root = root;
    this.#dom = dom;
    this.#highlighter = highlighter;
    const d = dom;
    this.#count = d.el("span", { class: "muted" }, "");
    this.#list = d.el("ol", { class: "log", "aria-live": "polite" });
    const pause = d.el("button", { class: "btn btn-ghost btn-small", "aria-pressed": "false" }, "Pause");
    pause.addEventListener("click", () => {
      this.#paused = !this.#paused;
      pause.textContent = this.#paused ? "Resume" : "Pause";
      pause.setAttribute("aria-pressed", String(this.#paused));
    });
    d.fill(root,
      d.el("div", { class: "panel-head" },
        d.el("h2", {}, "Received events ", this.#count),
        d.el("div", { class: "row" }, pause,
          d.el("button", { class: "btn btn-ghost btn-small", onclick: () => this.clear() }, "Clear"))),
      this.#list);
    this.clear();
  }

  clear() {
    this.#total = 0;
    this.#count.textContent = "";
    this.#dom.fill(this.#list, this.#dom.el("li", { class: "empty" }, "Events your subscribers receive appear here."));
  }

  /** @param {import("./simulated-subscriber.js").SimulatedSubscriber} subscriber */
  add(event, subscriber) {
    this.#total++;
    this.#count.textContent = `· ${this.#total}`;
    if (this.#paused) return;
    const d = this.#dom;
    this.#list.querySelector(".empty")?.remove();
    const time = new Date().toISOString().slice(11, 23);
    const row = d.el("li", { class: "log-row" },
      d.el("button", { class: "log-line", "aria-expanded": "false" },
        d.el("span", { class: "mono muted" }, time),
        d.el("span", { class: `chip series-bg-${subscriber.slot + 1}` }, subscriber.label),
        d.el("span", { class: "mono muted" }, String(event.id ?? "").slice(0, 8)),
        d.el("span", { class: "log-data mono" }, this.#highlighter.render(event.data, 0))),
      d.el("pre", { class: "json log-detail", hidden: true }, this.#highlighter.render(event)));
    row.firstChild.addEventListener("click", () => {
      const detail = row.lastChild;
      detail.hidden = !detail.hidden;
      row.firstChild.setAttribute("aria-expanded", String(!detail.hidden));
    });
    this.#list.prepend(row);
    while (this.#list.children.length > this.#max) this.#list.lastChild.remove();
  }
}
