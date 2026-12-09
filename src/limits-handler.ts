import type { ServiceLimits } from "./service-limits.ts";

/** GET /limits — the limits and quotas the service runs under: `{ "limits": { ... } }`. Costs no subrequest. */
export class LimitsHandler {
  readonly #limits: ServiceLimits;

  constructor(limits: ServiceLimits) {
    this.#limits = limits;
  }

  handle(): Response {
    return Response.json({ limits: this.#limits });
  }
}
