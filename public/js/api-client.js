/**
 * Talks to the service's HTTP API. Publishing follows the 428 flow: when the Worker
 * copy that answers has no schema for the channel, the request is sent again with it.
 */
export class ApiClient {
  #base;
  #fetch;

  /**
   * @param {string} base   the service origin, e.g. https://messagebus.gunesis.net
   * @param {typeof fetch} fetchFn
   */
  constructor(base, fetchFn) {
    this.#base = base;
    this.#fetch = fetchFn;
  }

  /** `{ queues: { used, channels, max }, limits: {...} }` */
  limits() {
    return this.#json("GET", "/limits");
  }

  /** `[{ channel_id, name, schema_hash }]` */
  async channels() {
    return (await this.#json("GET", "/channels")).channels;
  }

  createChannel(name, schema) {
    return this.#call("POST", "/channels", { name, schema });
  }

  /** @returns {Promise<{status: number, ok: boolean, body: any, retried: boolean}>} */
  async publish(channelId, data, schema) {
    const first = await this.#call("POST", "/publish", { channel_id: channelId, data });
    if (first.status !== 428 || schema === undefined) return first;
    return { ...(await this.#call("POST", "/publish", { channel_id: channelId, data, schema })), retried: true };
  }

  subscribeUrl(channelId) {
    return `${this.#base}/subscribe?channel_id=${encodeURIComponent(channelId)}`;
  }

  async #call(method, path, body) {
    const res = await this.#fetch(`${this.#base}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, body: json, retried: false };
  }

  async #json(method, path) {
    const res = await this.#call(method, path);
    if (!res.ok) throw new Error(res.body.error ? `${res.body.error} (HTTP ${res.status})` : `HTTP ${res.status}`);
    return res.body;
  }
}
