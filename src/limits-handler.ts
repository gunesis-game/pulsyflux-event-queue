import type { getLimitsRoute } from "./api/routes.ts";
import type { OperationContext } from "./operation-context.ts";
import type { ServiceLimits } from "./service-limits.ts";

/**
 * The spec's `getLimits` (GET /limits): the limits and quotas the service runs under,
 * `{ "limits": { ... } }`. Costs no subrequest.
 */
export class LimitsHandler {
  readonly #limits: ServiceLimits;

  constructor(limits: ServiceLimits) {
    this.#limits = limits;
  }

  handle(c: OperationContext<typeof getLimitsRoute>) {
    return c.json({ limits: this.#limits }, 200);
  }
}
