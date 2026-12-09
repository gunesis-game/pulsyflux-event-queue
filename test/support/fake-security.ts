import type { Env } from "../../src/env.ts";
import type { SecuritySchemes } from "../../src/security-schemes.ts";

/** Stands in for the security schemes: lets every request through unless `refusal` is set. */
export class FakeSecurity implements SecuritySchemes {
  readonly calls: (readonly string[])[] = [];
  refusal: Response | null = null;

  async verify(schemes: readonly string[], _request: Request, _env: Env): Promise<Response | null> {
    this.calls.push(schemes);
    return this.refusal;
  }
}
