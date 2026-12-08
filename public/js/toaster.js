/** Short notices in the corner of the page. */
export class Toaster {
  #root;
  #dom;

  /**
   * @param {HTMLElement} root
   * @param {import("./dom.js").Dom} dom
   */
  constructor(root, dom) {
    this.#root = root;
    this.#dom = dom;
  }

  /** @param {"info" | "good" | "critical"} kind */
  show(message, kind = "info") {
    const icon = { info: "ℹ", good: "✓", critical: "✕" }[kind];
    const toast = this.#dom.el("div", { class: `toast toast-${kind}`, role: "status" },
      this.#dom.el("span", { class: "toast-icon", "aria-hidden": "true" }, icon), message);
    this.#root.append(toast);
    setTimeout(() => toast.classList.add("toast-out"), 4200);
    setTimeout(() => toast.remove(), 4700);
  }
}
