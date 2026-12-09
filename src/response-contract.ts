import type { RouteConfig } from "@hono/zod-openapi";

/**
 * Checks an answer against what its generated route documents: the status, the
 * media type, and a JSON body against the status's schema. Event streams are not
 * read: only their status and media type are checked.
 */
export class ResponseContract {
  /** Why the answer breaks the route's contract, or null if it keeps it. */
  async problem(route: RouteConfig, res: Response): Promise<string | null> {
    const documented = route.responses[String(res.status)];
    if (!documented) return `answered ${res.status}, which the spec doesn't document`;
    const content = "content" in documented ? documented.content : undefined;
    if (!content) return null;

    const type = (res.headers.get("Content-Type") ?? "").split(";")[0].trim();
    const media = content[type];
    if (!media) return `answered ${res.status} as "${type}", which the spec doesn't document`;
    if (type !== "application/json") return null;

    const schema = ("schema" in media ? media.schema : undefined) as { safeParse?: (value: unknown) => { success: boolean; error?: { message: string } } };
    if (typeof schema?.safeParse !== "function") return null;
    const body = await res.clone().json().catch(() => undefined);
    const result = schema.safeParse(body);
    return result.success ? null : `answered ${res.status} with a body that breaks its schema: ${result.error?.message}`;
  }
}
