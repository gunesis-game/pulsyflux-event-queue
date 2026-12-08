/**
 * The limits and quotas strip: queue count, today's Queue operations (estimated from
 * this browser), the cost of idle subscribers, and the fixed limits as specs.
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
      d.el("p", { class: "muted" }, "The service couldn't list the account's queues. Check ACCOUNT_ID and QUEUES_API_TOKEN.")));
  }

  /**
   * @param {{ queues: { used: number, channels: number, max: number }, limits: Record<string, any> }} info
   * @param {{ today: number, pace: number, subscribers: number }} usage
   */
  render(info, usage) {
    const { queues, limits: l } = info;
    const d = this.#dom;
    const n = (v) => this.#number.format(v);
    const quota = l.queue_operations_per_day;
    const perIdle = Math.round(86_400_000 / l.idle_pull_interval_ms);
    const idleCost = usage.subscribers * perIdle;
    const reconnectS = Math.round(((l.subrequests_per_stream - 1) * l.idle_pull_interval_ms) / 1000);

    d.fill(this.#root,
      this.#tile("Queues in the account", n(queues.used), `/ ${n(queues.max)}`, queues.used / queues.max, 0.7,
        `${n(queues.channels)} channel queues · ${n(queues.used - queues.channels)} other`),
      this.#tile("Queue operations today", n(usage.today), `/ ${n(quota)}`, usage.today / quota, 0.7,
        `estimated from this browser · pace ${n(usage.pace)}/day`),
      this.#tile("Idle subscriber cost", n(idleCost), "ops / day", idleCost / quota, 0.7,
        usage.subscribers
          ? `${usage.subscribers} × ${n(perIdle)}: each polls every ${l.idle_pull_interval_ms / 1000} s`
          : `each idle subscriber polls every ${l.idle_pull_interval_ms / 1000} s ≈ ${n(perIdle)}/day`),
      this.#tile("Stream budget", n(l.subrequests_per_stream), "subrequests", null, 0,
        `pulls + acks per stream; an idle stream reconnects every ≈ ${reconnectS} s`),
      this.#tile("Message size", `${Math.round(l.max_message_bytes / 1000)} KB`, "per message", null, 0,
        `request body ≤ ${n(l.max_body_bytes)} B · unread kept ${l.message_retention_hours} h`),
      this.#tile("Channel name", n(l.max_channel_name_length), "chars", null, 0,
        `queue ch-<name>-<hash> ≤ ${l.max_queue_name_length} chars`),
      d.el("div", { class: "specs", "aria-label": "Delivery settings" },
        this.#spec("batch", `${l.pull_batch_size} msgs`),
        this.#spec("visibility", `${l.visibility_timeout_ms / 1000} s`),
        this.#spec("idle pull", `${l.idle_pull_interval_ms / 1000} s`),
        this.#spec("schema", `draft ${l.schema_draft}`),
        this.#spec("delivery", "one subscriber / msg")),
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
