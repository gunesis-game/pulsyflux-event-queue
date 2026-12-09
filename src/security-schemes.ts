import type { Env } from "./env.ts";

/** Applies an operation's security requirement, as its generated route names it. */
export interface SecuritySchemes {
  /**
   * Null if the request satisfies one of the schemes; otherwise the response that
   * refuses it. Throws for a scheme it doesn't know, so an operation is never served
   * with a requirement nobody checks.
   */
  verify(schemes: readonly string[], request: Request, env: Env): Promise<Response | null>;
}
