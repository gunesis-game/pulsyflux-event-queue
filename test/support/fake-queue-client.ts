import type { PulledMessage } from "../../src/pulled-message.ts";
import type { QueueInfo } from "../../src/queue-info.ts";

/** Stands in for QueueClient: records calls and serves scripted results. */
export class FakeQueueClient {
  queues: QueueInfo[] = [];
  pulls: PulledMessage[][] = [];
  failAddPullConsumer = false;
  /** How many isPullable checks answer false before the queue is ready. */
  notPullableFor = 0;
  readonly calls: { method: string; args: unknown[] }[] = [];

  async listQueues(): Promise<QueueInfo[]> {
    this.#record("listQueues");
    return [...this.queues];
  }

  async createQueue(queueName: string): Promise<QueueInfo> {
    this.#record("createQueue", queueName);
    const queue = { queue_id: `id-${queueName}`, queue_name: queueName };
    this.queues.push(queue);
    return queue;
  }

  async addPullConsumer(queueId: string): Promise<void> {
    this.#record("addPullConsumer", queueId);
    if (this.failAddPullConsumer) throw new Error("consumer failed");
  }

  async isPullable(queueId: string): Promise<boolean> {
    this.#record("isPullable", queueId);
    if (this.notPullableFor <= 0) return true;
    this.notPullableFor--;
    return false;
  }

  async deleteQueue(queueId: string): Promise<void> {
    this.#record("deleteQueue", queueId);
    this.queues = this.queues.filter((q) => q.queue_id !== queueId);
  }

  async sendMessage(queueId: string, body: string): Promise<void> {
    this.#record("sendMessage", queueId, body);
  }

  async pullMessages(queueId: string, batchSize: number, visibilityTimeoutMs: number): Promise<PulledMessage[]> {
    this.#record("pullMessages", queueId, batchSize, visibilityTimeoutMs);
    return this.pulls.shift() ?? [];
  }

  async ackMessages(queueId: string, leaseIds: string[]): Promise<void> {
    this.#record("ackMessages", queueId, leaseIds);
  }

  callsTo(method: string): unknown[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  #record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }
}
