/** A failed call to the Cloudflare Queues REST API. */
export class QueueApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(`Queues API ${status}: ${message}`);
    this.name = "QueueApiError";
    this.status = status;
  }
}
