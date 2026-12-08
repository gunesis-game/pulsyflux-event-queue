/**
 * The live map: a transit-style line from the publisher into the channel's queue,
 * and out to each subscriber. A published message rides into the queue and waits
 * there; when a subscriber receives it, it rides out on that subscriber's line,
 * which shows that each message goes to exactly one subscriber.
 */
export class BusMapView {
  #svg;
  #dom;
  #reducedMotion;
  #width = 640;
  #height = 260;
  #subscribers = [];
  #parked = new Map(); // event id → dot element waiting in the queue
  #pendingIds = new Set(); // event ids published here and not yet delivered
  #gone = new Set(); // event ids delivered before their dot reached the queue
  #published = 0;
  #layers = {};
  #paths = new Map(); // slot → path to that subscriber
  #inbound = null;
  #queueLabel = "";

  /**
   * @param {SVGSVGElement} svg
   * @param {import("./dom.js").Dom} dom
   * @param {boolean} reducedMotion
   */
  constructor(svg, dom, reducedMotion) {
    this.#svg = svg;
    this.#dom = dom;
    this.#reducedMotion = reducedMotion;
    this.#draw();
  }

  /** Starts over for another channel. */
  reset(queueLabel) {
    this.#queueLabel = queueLabel;
    this.#parked.clear();
    this.#pendingIds.clear();
    this.#gone.clear();
    this.#published = 0;
    this.#subscribers = [];
    this.#draw();
  }

  /** @param {import("./simulated-subscriber.js").SimulatedSubscriber[]} subscribers */
  setSubscribers(subscribers) {
    this.#subscribers = [...subscribers].sort((a, b) => a.slot - b.slot);
    this.#draw();
  }

  /** A message was accepted by the service: it rides into the queue and waits. */
  published(eventId) {
    this.#published++;
    this.#pendingIds.add(eventId);
    this.#counters();
    const dot = this.#dom.svg("circle", { r: 5, class: "dot dot-pending" });
    this.#layers.moving.append(dot);
    this.#ride(dot, this.#inbound, 600, () => {
      if (this.#gone.delete(eventId)) return dot.remove();
      this.#parked.set(eventId, dot);
      this.#layers.parked.append(dot);
      this.#arrangeParked();
    });
  }

  /** A subscriber received a message: it leaves the queue on that subscriber's line. */
  delivered(eventId, subscriber) {
    let dot = this.#parked.get(eventId);
    if (dot) {
      this.#parked.delete(eventId);
    } else {
      // Still riding in, or published elsewhere: start a fresh dot at the queue.
      if (this.#pendingIds.has(eventId)) this.#gone.add(eventId);
      dot = this.#dom.svg("circle", { r: 5, cx: 398, cy: this.#height / 2 });
    }
    this.#pendingIds.delete(eventId);
    dot.setAttribute("class", `dot series-fill-${subscriber.slot + 1}`);
    this.#layers.moving.append(dot);
    this.#arrangeParked();
    const path = this.#paths.get(subscriber.slot);
    if (!path) return dot.remove();
    this.#ride(dot, path, 700, () => {
      dot.remove();
      const station = this.#svg.querySelector(`[data-station="${subscriber.slot}"]`);
      station?.classList.remove("pulse");
      station?.getBoundingClientRect();
      station?.classList.add("pulse");
      this.#counters();
    });
  }

  #draw() {
    const n = this.#subscribers.length;
    this.#height = Math.max(260, 70 + n * 52);
    const h = this.#height;
    const cy = h / 2;
    const d = this.#dom;
    this.#svg.setAttribute("viewBox", `0 0 ${this.#width} ${h}`);
    this.#paths.clear();

    const tracks = d.svg("g", { class: "tracks" });
    const stations = d.svg("g", { class: "stations" });
    this.#inbound = d.svg("path", { d: `M 70 ${cy} L 262 ${cy}`, class: "track track-in" });
    tracks.append(this.#inbound);

    stations.append(
      d.svg("circle", { cx: 70, cy, r: 20, class: "station station-pub" }),
      d.svg("text", { x: 70, y: cy + 4, class: "station-glyph", "text-anchor": "middle" }, "P"),
      d.svg("text", { x: 70, y: cy + 40, class: "map-label", "text-anchor": "middle" }, "PUBLISHER"),
      d.svg("text", { x: 70, y: cy + 56, class: "map-sub", "text-anchor": "middle", "data-count": "published" }, ""),
      d.svg("rect", { x: 262, y: cy - 44, width: 136, height: 88, rx: 14, class: "depot" }),
      d.svg("text", { x: 330, y: cy - 52, class: "map-label", "text-anchor": "middle" }, "QUEUE"),
      d.svg("text", { x: 330, y: cy + 64, class: "map-sub", "text-anchor": "middle", "data-count": "waiting" }, ""),
      d.svg("text", { x: 330, y: cy + 80, class: "map-sub mono", "text-anchor": "middle" }, this.#short(this.#queueLabel)),
    );

    if (n === 0) {
      tracks.append(d.svg("path", { d: `M 398 ${cy} L 560 ${cy}`, class: "track track-ghost" }));
      stations.append(
        d.svg("circle", { cx: 572, cy, r: 13, class: "station station-ghost" }),
        d.svg("text", { x: 572, y: cy + 34, class: "map-sub", "text-anchor": "middle" }, "no subscribers"),
      );
    }
    this.#subscribers.forEach((sub, i) => {
      const y = (h / (n + 1)) * (i + 1);
      const path = d.svg("path", {
        d: `M 398 ${cy} C 470 ${cy}, 480 ${y}, 556 ${y}`,
        class: `track series-stroke-${sub.slot + 1}`,
      });
      this.#paths.set(sub.slot, path);
      tracks.append(path);
      stations.append(
        d.svg("circle", { cx: 568, cy: y, r: 12, class: `station series-ring-${sub.slot + 1}`, "data-station": sub.slot }),
        d.svg("text", { x: 568, y: y + 4, class: "station-glyph small", "text-anchor": "middle" }, String(sub.slot + 1)),
        d.svg("text", { x: 588, y: y + 4, class: "map-label" }, sub.label),
        d.svg("text", { x: 588, y: y + 18, class: "map-sub", "data-received": sub.slot }, ""),
      );
    });

    this.#layers = { parked: d.svg("g"), moving: d.svg("g") };
    for (const dot of this.#parked.values()) if (dot) this.#layers.parked.append(dot);
    this.#svg.replaceChildren(tracks, stations, this.#layers.parked, this.#layers.moving);
    this.#arrangeParked();
    this.#counters();
  }

  /** Lays waiting messages out in rows inside the queue. */
  #arrangeParked() {
    const cy = this.#height / 2;
    const dots = [...this.#parked.values()].filter(Boolean);
    dots.forEach((dot, i) => {
      const shown = i < 24;
      dot.setAttribute("cx", String(278 + (i % 8) * 15));
      dot.setAttribute("cy", String(cy - 22 + Math.floor(i / 8) * 15));
      dot.style.display = shown ? "" : "none";
    });
    this.#counters();
  }

  #counters() {
    const waiting = [...this.#parked.values()].filter(Boolean).length;
    this.#text('[data-count="published"]', this.#published ? `${this.#published} sent` : "");
    this.#text('[data-count="waiting"]', waiting ? `${waiting} waiting` : "empty");
    for (const sub of this.#subscribers) this.#text(`[data-received="${sub.slot}"]`, `${sub.received} received`);
  }

  #text(selector, value) {
    const node = this.#svg.querySelector(selector);
    if (node) node.textContent = value;
  }

  #short(label) {
    return label.length > 22 ? `${label.slice(0, 13)}…${label.slice(-6)}` : label;
  }

  /** Moves a dot along a path, then calls done. */
  #ride(dot, path, ms, done) {
    const length = path.getTotalLength();
    if (this.#reducedMotion || length === 0 || this.#svg.ownerDocument.hidden) return done();
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const p = path.getPointAtLength(eased * length);
      dot.setAttribute("cx", String(p.x));
      dot.setAttribute("cy", String(p.y));
      if (t < 1) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  }
}
