import { SimulatedSubscriber } from "./simulated-subscriber.js";
import { SseReader } from "./sse-reader.js";

/** Creates a simulated subscriber and its SSE connection. */
export class SubscriberFactory {
  #api;
  #fetch;
  #meter;
  #failureMs;

  /**
   * @param {import("./api-client.js").ApiClient} api
   * @param {typeof fetch} fetchFn
   * @param {import("./ops-meter.js").OpsMeter} meter
   * @param {number} failureMs wait before retrying a failed connection
   */
  constructor(api, fetchFn, meter, failureMs) {
    this.#api = api;
    this.#fetch = fetchFn;
    this.#meter = meter;
    this.#failureMs = failureMs;
  }

  create(slot, channelId, budget) {
    const reader = new SseReader(this.#fetch, this.#api.subscribeUrl(channelId), this.#failureMs);
    return new SimulatedSubscriber(slot, channelId, reader, this.#meter, budget);
  }
}
