/**
 * One simulated subscriber: an SSE connection to a channel, with the counters the
 * dashboard shows. Each stream it opens is one request to the channel's hub; the
 * events that arrive and the `: ping` heartbeats cost nothing. It receives every
 * message published while it is connected, and none sent while it was away.
 *
 * Dispatches "change" when its counters move and "delivery" (detail: { event }) for
 * each event it receives.
 */
export class SimulatedSubscriber extends EventTarget {
  /** @type {"connecting" | "live" | "reconnecting" | "failing" | "stopped"} */
  state = "connecting";
  received = 0;
  streams = 0;
  lastError = "";
  lastEventAt = 0;

  #reader;
  #meter;

  /**
   * @param {number} slot      fixed position 0..7; picks the colour
   * @param {string} channelId
   * @param {import("./sse-reader.js").SseReader} reader
   * @param {import("./request-meter.js").RequestMeter} meter
   */
  constructor(slot, channelId, reader, meter) {
    super();
    this.slot = slot;
    this.label = `S${slot + 1}`;
    this.channelId = channelId;
    this.#reader = reader;
    this.#meter = meter;
    reader.addEventListener("open", () => this.#open());
    reader.addEventListener("message", (e) => this.#message(e.detail));
    reader.addEventListener("close", () => this.#set("reconnecting"));
    reader.addEventListener("failure", (e) => { this.lastError = e.detail.error; this.#set("failing"); });
  }

  start() {
    this.#reader.start();
  }

  stop() {
    this.#reader.stop();
    this.#set("stopped");
  }

  #open() {
    this.streams++;
    this.lastError = "";
    this.#meter.record(1); // joining the channel's hub
    this.#set("live");
  }

  #message({ id, data }) {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      event = { id, data };
    }
    this.received++;
    this.lastEventAt = Date.now();
    this.dispatchEvent(new CustomEvent("delivery", { detail: { event } }));
    this.#set("live");
  }

  #set(state) {
    this.state = state;
    this.dispatchEvent(new Event("change"));
  }
}
