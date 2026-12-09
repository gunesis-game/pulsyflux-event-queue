import type { RouteConfig, RouteHandler } from "@hono/zod-openapi";
import type { ApiEnv } from "./api-env.ts";

/**
 * What an operation's handler gets for a generated route: the request input the
 * generated validators have already checked (`c.req.valid(...)`), and `c.json(...)`
 * typed to the statuses and bodies the spec documents for it.
 */
export type OperationContext<R extends RouteConfig> = Parameters<RouteHandler<R, ApiEnv>>[0];
