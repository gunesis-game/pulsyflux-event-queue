/** A message returned by an HTTP pull; acknowledge it with its lease_id. */
export interface PulledMessage {
  readonly id: string;
  readonly lease_id: string;
  readonly body: string;
}
