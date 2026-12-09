/**
 * The limits and quotas strip: today's hub requests (estimated from this browser),
 * what one message costs with the running subscribers, and the fixed limits as specs.
 */
export class LimitsView {
  #root;
  #dom;
  #number = new Intl.NumberFormat("en");
  #status = {
    good: { icon: "●", label: "OK" },
    warning: { icon: "▲", label: "High" },
    critical: { icon: "■", label: "Over" },
  };

  /**
   * @param {HTMLElement} root
   * @param {import("./dom.js").Dom} dom
   */
  constructor(root, dom) {
    this.#root = root;
    this.#dom = dom;
  }

  showError(message) {
    const d = this.#dom;
    d.fill(this.#root, d.el("div", { class: "tile tile-error" },
      d.el("div", { class: "tile-title" }, "Limits unavailable"),
      d.el("p", {}, message),
      d.el("p", { class: "muted" }, "The service didn't answer GET /limits.")));
  }

  /**
   * @param {{ limits: Record<string, any> }} info
   * @param {{ today: number, pace: number, subscribers: number }} usage
   */
  render(info, usage) {
    const l = info.limits;
    const d = this.#dom;
    const n = (v) => this.#number.format(v);
    const quota = l.hub_requests_per_day;
    // A publish is one request to the channel's hub, which sends it on to every
    // subscriber for free. Waiting subscribers cost nothing.
    const subscribers = usage.subscribers;

    d.fill(this.#root,
      this.#tile("Hub requests today", n(usage.today), `/ ${n(quota)}`, usage.today / quota, 0.7,
        `estimated from this browser · pace ${n(usage.pace)}/day`),
      this.#tile("Cost per message", "1", "request", null, 0,
        `reaches ${n(subscribers)} ${subscribers === 1 ? "subscriber" : "subscribers"} · idle subscribers cost 0`),
      this.#tile("Message size", `${Math.round(l.max_body_bytes / 1000)} KB`, "per request", null, 0,
        `request body ≤ ${n(l.max_body_bytes)} B, schema included`),
      this.#tile("Channel name", n(l.max_channel_name_length), "chars", null, 0,
        "channel_id is <name>-<schema hash>"),
      d.el("div", { class: "specs", "aria-label": "Delivery settings" },
        this.#spec("delivery", "every subscriber / msg"),
        this.#spec("kept", "nothing"),
        this.#spec("heartbeat", `${l.heartbeat_interval_ms / 1000} s`),
        this.#spec("schema", `draft ${l.schema_draft}`)),
    );
  }

  #tile(title, big, unit, ratio, warnAt, foot) {
    const d = this.#dom;
    const status = ratio === null ? null : ratio >= 1 ? "critical" : ratio >= warnAt ? "warning" : "good";
    return d.el("div", { class: "tile" },
      d.el("div", { class: "tile-title" }, title,
        status && d.el("span", { class: `status status-${status}` },
          d.el("span", { "aria-hidden": "true" }, this.#status[status].icon), ` ${this.#status[status].label}`)),
      d.el("div", { class: "tile-value" }, d.el("span", { class: "big" }, big), " ", d.el("span", { class: "unit" }, unit)),
      ratio !== null && d.el("div", {
        class: "meter", role: "meter", "aria-valuemin": 0, "aria-valuemax": 100,
        "aria-valuenow": Math.round(Math.min(ratio, 1) * 100), "aria-label": title,
      }, d.el("div", { class: `meter-fill status-bg-${status}`, style: `width:${Math.max(Math.min(ratio, 1) * 100, ratio > 0 ? 1.5 : 0)}%` })),
      d.el("div", { class: "tile-foot" }, foot));
  }

  #spec(name, value) {
    return this.#dom.el("span", { class: "spec" }, `${name} `, this.#dom.el("b", {}, value));
  }
}
