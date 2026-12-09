import { defineConfig } from "hono-takibi";

// `pnpm generate` (tools/generate-api.ts) runs this: the API layer is generated from
// the OpenAPI document. src/api/routes.ts, src/api/index.ts and src/api/handlers/index.ts
// are regenerated every time and git-ignored; the handler files beside them are ours.
export default defineConfig({
  input: "public/docs/openapi.json",
  output: "src/api/routes.ts",
  template: {},
});
