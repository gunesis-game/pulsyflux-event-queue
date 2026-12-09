import { ApiDocsPage } from "./api-docs-page.js";

new ApiDocsPage(window.SwaggerUIBundle, "/docs/openapi.json", "swagger-ui").start();
