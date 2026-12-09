/**
 * Talks to the service's HTTP API. A publish sends only `channel_id` and `data`; on a
 * 428 (no Worker copy holds the channel's schema) it creates the channel again with
 * the schema and publishes again.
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

  /** `{ limits: {...} }` */
  limits() {
    return this.#json("GET", "/limits");
  }

  createChannel(name, schema) {
    return this.#call("POST", "/channels", { name, schema });
  }

  /**
   * @param {string} channelId
   * @param {unknown} data
   * @param {object | undefined} schema the channel's schema, to create it again after a 428
   * @returns {Promise<{status: number, ok: boolean, body: any, retried: boolean}>}
   */
  async publish(channelId, data, schema) {
    const body = { channel_id: channelId, data };
    const first = await this.#call("POST", "/publish", body);
    if (first.status !== 428 || schema === undefined) return first;
    const created = await this.createChannel(channelId.slice(0, channelId.lastIndexOf("-")), schema);
    if (!created.ok) return { ...created, retried: true };
    return { ...(await this.#call("POST", "/publish", body)), retried: true };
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
