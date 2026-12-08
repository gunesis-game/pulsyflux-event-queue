import type { PulledMessage } from "./pulled-message.ts";
import { QueueApiError } from "./queue-api-error.ts";
import type { QueueInfo } from "./queue-info.ts";

/**
 * Client for the Cloudflare Queues REST API, authorised with a token that has
 * Queues Read + Write. Channels are created at runtime, so their queues have no
 * bindings: creating, sending, pulling and acking all go through here.
 */
export class QueueClient {
  readonly #baseUrl: string;
  readonly #apiToken: string;
  readonly #perPage: number;

  /**
   * @param apiBase  e.g. https://api.cloudflare.com/client/v4
   * @param perPage  queues per list page (the API allows up to 500)
   */
  constructor(apiBase: string, accountId: string, apiToken: string, perPage: number) {
    this.#baseUrl = `${apiBase}/accounts/${accountId}/queues`;
    this.#apiToken = apiToken;
    this.#perPage = perPage;
  }

  /** Every queue in the account. Each page is one subrequest. */
  async listQueues(): Promise<QueueInfo[]> {
    const all: QueueInfo[] = [];
    for (let page = 1; ; page++) {
      const { result, info } = await this.#request<QueueInfo[]>("GET", `?page=${page}&per_page=${this.#perPage}`);
      all.push(...result.map(({ queue_id, queue_name }) => ({ queue_id, queue_name })));
      if (result.length < this.#perPage || page >= (info?.total_pages ?? page)) return all;
    }
  }

  async createQueue(queueName: string): Promise<QueueInfo> {
    const { result } = await this.#request<QueueInfo>("POST", "", { queue_name: queueName });
    return { queue_id: result.queue_id, queue_name: result.queue_name };
  }

  async addPullConsumer(queueId: string): Promise<void> {
    await this.#request("POST", `/${queueId}/consumers`, { type: "http_pull" });
  }

  /**
   * Whether the queue's pull consumer is live yet: a new consumer takes a moment to
   * switch the queue to pull mode, and until then a pull answers 405. Costs one Queue
   * read; call it only on a queue nobody has published to (it may lease a message).
   */
  async isPullable(queueId: string): Promise<boolean> {
    try {
      await this.pullMessages(queueId, 1, 1_000);
      return true;
    } catch (err) {
      if (err instanceof QueueApiError && err.status === 405) return false;
      throw err;
    }
  }

  async deleteQueue(queueId: string): Promise<void> {
    await this.#request("DELETE", `/${queueId}`);
  }

  async sendMessage(queueId: string, body: string): Promise<void> {
    await this.#request("POST", `/${queueId}/messages`, { body, content_type: "text" });
  }

  async pullMessages(queueId: string, batchSize: number, visibilityTimeoutMs: number): Promise<PulledMessage[]> {
    const { result } = await this.#request<{ messages?: PulledMessage[] }>("POST", `/${queueId}/messages/pull`, {
      batch_size: batchSize,
      visibility_timeout_ms: visibilityTimeoutMs,
    });
    return result.messages ?? [];
  }

  async ackMessages(queueId: string, leaseIds: string[]): Promise<void> {
    if (leaseIds.length === 0) return;
    await this.#request("POST", `/${queueId}/messages/ack`, {
      acks: leaseIds.map((lease_id) => ({ lease_id })),
      retries: [],
    });
  }

  async #request<T = unknown>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<{ result: T; info?: { total_pages?: number } }> {
    const res = await fetch(`${this.#baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.#apiToken}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { result?: T; result_info?: { total_pages?: number } };
    if (!res.ok) throw new QueueApiError(res.status, `${method} ${path} ${JSON.stringify(json)}`);
    return { result: json.result ?? ({} as T), info: json.result_info };
  }
}
