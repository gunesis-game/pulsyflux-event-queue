import type { ServiceApi } from "./generated/service-api.ts";
import type { ServiceLimits } from "./service-limits.ts";

/**
 * GET /limits — the limits and quotas the service runs under: `{ "limits": { ... } }`.
 * Costs no subrequest. Implements the generated ServiceApi.
 */
export class LimitsHandler implements ServiceApi {
  readonly #limits: ServiceLimits;

  constructor(limits: ServiceLimits) {
    this.#limits = limits;
  }

  getLimits(): Response {
    return Response.json({ limits: this.#limits });
  }
}
