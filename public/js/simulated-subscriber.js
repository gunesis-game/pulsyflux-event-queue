/**
 * One simulated subscriber: an SSE connection to a channel, with the counters the
 * dashboard shows. The service waits for its channel's Notifier to ring and
 * only then pulls. Subrequests against the stream's budget: 1 for the queue lookup,
 * 1 to listen and 1 kept to leave the Notifier; each `: empty` (a ring whose pull
 * found nothing) is a pull, and each batch of events (those arriving in one network
 * read) is a pull plus an ack. A `: ping` is only a heartbeat and costs nothing.
 *
 * Dispatches "change" when its counters move and "delivery" (detail: { event }) for
 * each event it receives.
 */
export class SimulatedSubscriber extends EventTarget {
  /** @type {"connecting" | "live" | "reconnecting" | "failing" | "stopped"} */
  state = "connecting";
  received = 0;
  streams = 0;
  budgetUsed = 0;
  emptyPulls = 0;
  lastError = "";
  lastEventAt = 0;

  #reader;
  #meter;
  #lastChunk = -1;

  /**
   * @param {number} slot      fixed position 0..7; picks the colour
   * @param {string} channelId
   * @param {import("./sse-reader.js").SseReader} reader
   * @param {import("./ops-meter.js").OpsMeter} meter
   * @param {number} budget    subrequests per stream
   */
  constructor(slot, channelId, reader, meter, budget) {
    super();
    this.slot = slot;
    this.label = `S${slot + 1}`;
    this.channelId = channelId;
    this.budget = budget;
    this.#reader = reader;
    this.#meter = meter;
    reader.addEventListener("open", () => this.#open());
    reader.addEventListener("comment", (e) => this.#comment(e.detail.text));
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
    this.budgetUsed = 3; // queue lookup, listening to the Notifier, and leaving it
    this.lastError = "";
    this.#set("live");
  }

  #comment(text) {
    if (text !== "empty") return;
    this.emptyPulls++;
    this.budgetUsed++;
    this.#meter.record(1);
    this.#set("live");
  }

  #message({ id, data, chunk }) {
    if (chunk !== this.#lastChunk) {
      this.#lastChunk = chunk;
      this.budgetUsed += 2; // one pull and one ack per batch
    }
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      event = { id, data };
    }
    this.received++;
    this.lastEventAt = Date.now();
    this.#meter.record(2);
    this.dispatchEvent(new CustomEvent("delivery", { detail: { event } }));
    this.#set("live");
  }

  #set(state) {
    this.state = state;
    this.dispatchEvent(new Event("change"));
  }
}
