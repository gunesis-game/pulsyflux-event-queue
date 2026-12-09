import { OpenAPIHono, type RouteConfig } from "@hono/zod-openapi";
import type { Context, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { ApiDocument } from "./api-document.ts";
import type { ApiEnv } from "./api-env.ts";
import type { ResponseContract } from "./response-contract.ts";
import type { SecuritySchemes } from "./security-schemes.ts";

/**
 * Builds the router a handler file serves its generated route on. Everything here is
 * read from the route or the OpenAPI document, never written per operation:
 *
 * 1. every answer is checked against the route's documented responses (an
 *    undocumented status, media type or body is logged and becomes a 500);
 * 2. the operation's security requirement in the OpenAPI document (its own
 *    `security`, or the document's) is applied before anything else reads the request;
 * 3. a body over `maxBodyBytes` is refused with 413;
 * 4. then `@hono/zod-openapi` validates the request against the route's schemas,
 *    and a request that fails is answered 400 with what is wrong;
 * 5. errors become the spec's error answers (an HTTPException keeps its status).
 */
export class OperationRouter {
  readonly #document: ApiDocument;
  readonly #security: SecuritySchemes;
  readonly #contract: ResponseContract;
  readonly #maxBodyBytes: number;

  constructor(document: ApiDocument, security: SecuritySchemes, contract: ResponseContract, maxBodyBytes: number) {
    this.#document = document;
    this.#security = security;
    this.#contract = contract;
    this.#maxBodyBytes = maxBodyBytes;
  }

  router(route: RouteConfig): OpenAPIHono<ApiEnv> {
    const app = new OpenAPIHono<ApiEnv>({
      defaultHook: (result, c) => {
        if (!result.success) return c.json({ error: this.#describe(result.target, result.error.issues) }, 400);
      },
    });
    app.onError((err, c) => {
      if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
      console.error(route.operationId, err);
      return c.json({ error: "internal error" }, 500);
    });
    const path = route.path.replaceAll(/\/{(.+?)}/g, "/:$1");
    const schemes = this.#schemes(route);
    app.on(
      route.method.toUpperCase(),
      path,
      (c, next) => this.#keepContract(route, c, next),
      async (c, next) => {
        if (schemes.length === 0) return next();
        const refused = await this.#security.verify(schemes, c.req.raw, c.env);
        if (refused) return refused;
        await next();
      },
      bodyLimit({
        maxSize: this.#maxBodyBytes,
        onError: (c) => c.json({ error: `body over ${this.#maxBodyBytes} bytes` }, 413),
      }),
    );
    return app;
  }

  /** The scheme names the operation's security requirement allows (any one of them passes). */
  #schemes(route: RouteConfig): string[] {
    const operation = this.#document.paths[route.path]?.[route.method];
    if (!operation) throw new Error(`${route.method} ${route.path} is not in the OpenAPI document`);
    const requirement = operation.security ?? this.#document.security ?? [];
    return requirement.flatMap((alternative) => Object.keys(alternative));
  }

  async #keepContract(route: RouteConfig, c: Context<ApiEnv>, next: Next): Promise<void> {
    await next();
    const problem = await this.#contract.problem(route, c.res);
    if (!problem) return;
    console.error(`${route.operationId} ${problem}`);
    c.res = undefined;
    c.res = c.json({ error: "internal error" }, 500);
  }

  #describe(target: string, issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
    const where = target === "json" ? "body" : target;
    return issues.map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : where}: ${issue.message}`).join("; ");
  }
}
