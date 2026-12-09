import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiGenerator } from "./api-generator.ts";

// `pnpm generate`: the API layer from public/docs/openapi.json (see hono-takibi.config.ts).
new ApiGenerator(
  fileURLToPath(new URL("..", import.meta.url)),
  "node_modules/hono-takibi/dist/cli.js",
  ["src/api/routes.ts", "src/api/index.ts", "src/api/handlers/index.ts"],
  spawnSync,
  rmSync,
).generate();
