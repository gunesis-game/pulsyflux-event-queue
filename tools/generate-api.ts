import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ApiCodegen } from "./api-codegen.ts";
import { CodegenJar } from "./codegen-jar.ts";
import { Downloader } from "./downloader.ts";
import { JavaRuntime } from "./java-runtime.ts";

// `pnpm generate`: builds src/generated/ from public/docs/openapi.json with Swagger Codegen.
await new ApiCodegen(
  fileURLToPath(new URL("..", import.meta.url)),
  new JavaRuntime(
    process.env,
    process.platform,
    spawnSync,
    new Downloader(fetch),
    {
      platform: "win32",
      url: "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip",
      sha256: "e15ee1e54a5a3b38027a09cedfa87bc3348d7dd3ce50866dd3d9671d7fffc6c1",
      home: "jdk-21.0.13.1+2-jre",
    },
    fileURLToPath(new URL("../node_modules/.cache/temurin-21/", import.meta.url)),
    11,
  ),
  new CodegenJar(
    "3.0.86",
    "027a5691b165bda6250d4d488877b19e94875aa24d166bccd49cb3087c36df37",
    fileURLToPath(new URL("../node_modules/.cache/swagger-codegen/", import.meta.url)),
    new Downloader(fetch),
  ),
  spawnSync,
  {
    spec: "public/docs/openapi.json",
    templates: "codegen/templates",
    staging: "node_modules/.cache/swagger-codegen/out",
    output: "src/generated",
    implementationClass: "Container",
    implementationModule: "../container.ts",
    supportingFiles: {
      "api.module.ts": "api-gateway.ts",
      "index.ts": "api-entry.ts",
      "configuration.ts": "api-implementation.ts",
      "variables.ts": "api-call.ts",
    },
  },
).generate();
