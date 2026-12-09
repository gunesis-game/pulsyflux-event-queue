import type { registerHooks } from "node:module";

/**
 * Lets Node load the generated API layer in tests. hono-takibi writes its imports
 * without extensions (`../routes`, `./handlers`), which wrangler's bundler resolves
 * but Node's ESM loader doesn't: a relative import that isn't found is tried again as
 * `<name>.ts`, then `<name>/index.ts`.
 */
export class ExtensionlessImports {
  readonly #register: typeof registerHooks;

  constructor(register: typeof registerHooks) {
    this.#register = register;
  }

  register(): void {
    this.#register({
      resolve: (specifier, context, next) => {
        try {
          return next(specifier, context);
        } catch (err) {
          if (!specifier.startsWith(".") || /\.[cm]?[jt]s$|\.json$/.test(specifier)) throw err;
          for (const candidate of [`${specifier}.ts`, `${specifier}/index.ts`]) {
            try {
              return next(candidate, context);
            } catch {
              // try the next form
            }
          }
          throw err;
        }
      },
    });
  }
}
